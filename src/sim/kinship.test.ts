import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import { canUnite, pregnancyTicks } from './family.ts';
import { genomeOf } from './genetics.ts';
import {
  banApplies,
  childGeneration,
  forbidden,
  frailChance,
  kinshipBy,
  kinshipOf,
  linesOf,
  type Parents,
  tooClose,
} from './kinship.ts';
import { killVillager } from './life.ts';
import { meet } from './social.ts';
import { addNewborn, type Sex, type Villager } from './villagers.ts';
import { createWorld, stepWorld, type World } from './world.ts';

/**
 * A family tree drawn by hand: each line — a person and its parents (`-` — unknown).
 *
 *            1 ─┬─ 2            the founders
 *       ┌──────┼──────┐
 *       3      4      5         children of 1 and 2 (3 and 4 — full siblings)
 *     3+20   4+21   5+22        each marries an outsider (20, 21, 22)
 *       6      7      8         grandchildren: first cousins
 *     6+23   7+24               marry outsiders
 *       9     10                great-grandchildren: second cousins (троюродные)
 *     9+25  10+26
 *      11     12                great-great-grandchildren: third cousins
 *
 *   13 — a child of 3 and 21 (half-sibling of 6 through 3, of 7 through 21);
 *   14, 15 — children of 6 and 7 (first cousins who married — kin married kin).
 */
const TREE: Record<number, [number | null, number | null]> = {
  3: [2, 1],
  4: [2, 1],
  5: [2, 1],
  6: [20, 3],
  7: [21, 4],
  8: [22, 5],
  9: [23, 6],
  10: [24, 7],
  11: [25, 9],
  12: [26, 10],
  13: [21, 3],
  14: [7, 6],
  15: [7, 6],
};

function lookup(id: number): Parents | null {
  const parents = TREE[id];
  return parents ? { mother: parents[0], father: parents[1] } : null;
}

const DEPTH = DATA.balance.kinship.depth;
const kin = (a: number, b: number, depth = DEPTH) => kinshipBy(lookup, a, b, depth);

describe('коэффициент родства (GDD §4.4, шаг 2.9) на составленном вручную древе', () => {
  it('родные: родитель и ребёнок ½, брат и сестра ½, дед и внук ¼, дядя и племянник ¼', () => {
    expect(kin(3, 1)).toBe(0.5);
    expect(kin(1, 3)).toBe(0.5);
    expect(kin(3, 4)).toBe(0.5);
    expect(kin(6, 1)).toBe(0.25);
    expect(kin(9, 2)).toBe(0.125);
    expect(kin(4, 6)).toBe(0.25);
    expect(kin(3, 3)).toBe(1);
  });

  it('двоюродные 1/8, троюродные 1/32, четвероюродные 1/128; через поколение — 1/16 и 1/64', () => {
    expect(kin(6, 7)).toBe(1 / 8);
    expect(kin(6, 8)).toBe(1 / 8);
    expect(kin(9, 10)).toBe(1 / 32);
    expect(kin(11, 12)).toBe(1 / 128);
    // First cousins once removed; second cousins once removed.
    expect(kin(6, 10)).toBe(1 / 16);
    expect(kin(9, 12)).toBe(1 / 64);
  });

  it('единокровные (один общий родитель) ¼; чужие — 0; супруги без общих предков — 0', () => {
    expect(kin(6, 13)).toBe(0.25);
    // 7 and 13: one mother (21, ¼) — and their fathers 4 and 3 are brothers (+1/8).
    expect(kin(7, 13)).toBe(0.25 + 0.125);
    expect(kin(6, 22)).toBe(0);
    expect(kin(20, 21)).toBe(0);
    expect(kin(1, 2)).toBe(0);
  });

  it('родня поженилась: дети двоюродных родны больше, чем просто братья и сёстры', () => {
    // 14 and 15: full siblings (½) whose parents are first cousins — their common
    // great-grandparents 1 and 2 add 4 more lines of 6 steps (4 × 1/64).
    expect(kin(14, 15)).toBe(0.5 + 4 / 64);
    // 14 and its uncle 4: through its mother 7 (¼) and through its father 6 (1/8).
    expect(kin(14, 4)).toBe(0.25 + 0.125);
  });

  it('глубина 4 поколения: прапрадеды в счёт, дальше — нет', () => {
    // 11 and 12 share 1 and 2 four generations back — counted at depth 4, not at 3.
    expect(kin(11, 12, 4)).toBe(1 / 128);
    expect(kin(11, 12, 3)).toBe(0);
    expect(linesOf(lookup, 11, 4).some((line) => line.at(-1) === 1 && line.length === 5)).toBe(
      true,
    );
    expect(DEPTH).toBe(4);
  });

  it('запрет — ближе троюродных: двоюродные и ближе нельзя, троюродные и дальше можно', () => {
    expect(tooClose(kin(3, 4))).toBe(true);
    expect(tooClose(kin(4, 6))).toBe(true);
    expect(tooClose(kin(6, 7))).toBe(true);
    expect(tooClose(kin(6, 10))).toBe(true);
    expect(tooClose(kin(9, 10))).toBe(false);
    expect(tooClose(kin(9, 12))).toBe(false);
    expect(tooClose(kin(6, 22))).toBe(false);
  });

  it('слабое здоровье у ребёнка родни: брат и сестра — 50 %, двоюродные — 12,5 %, чужие — 0', () => {
    expect(frailChance(0.5)).toBe(0.5);
    expect(frailChance(1 / 8)).toBe(0.125);
    expect(frailChance(0)).toBe(0);
    expect(frailChance(2)).toBe(1);
  });
});

/** A person of the world: an adult (25 years) of `generation` with the given parents, standing. */
function person(
  world: World,
  sex: Sex,
  parents: [number | null, number | null],
  generation: number,
): Villager {
  const holder = world.villagers.list[0]!;
  const villager = addNewborn(
    world,
    sex,
    holder,
    genomeOf(),
    { traits: [], forming: 0 },
    {
      name: `Житель${world.villagers.nextId}`,
      born: world.tick - 25 * TICKS_PER_YEAR,
      birthplace: { x: 0, y: 0 },
      mother: parents[0],
      father: parents[1],
      spouse: null,
      children: [],
      memories: [],
      generation,
      came: parents[0] === null ? world.tick : null,
    },
  );
  villager.carrier = null;
  villager.action = { kind: 'idle', until: world.tick };
  return villager;
}

/** They like each other well enough to unite. */
function inLove(world: World, a: Villager, b: Villager): void {
  meet(world, a.id, b.id).value = 100;
}

describe('запрет близкородственных браков в мире (GDD §2.5: с третьего поколения)', () => {
  /** World 1: the first pair (1, 2), their children, outsiders, grandchildren — cousins. */
  function family() {
    const world = createWorld(1);
    const [man, woman] = world.villagers.list as [Villager, Villager];
    const son = person(world, 'male', [woman.id, man.id], 2);
    const daughter = person(world, 'female', [woman.id, man.id], 2);
    const other = person(world, 'male', [woman.id, man.id], 2);
    const wifeOfSon = person(world, 'female', [null, null], 1);
    const husbandOfDaughter = person(world, 'male', [null, null], 1);
    const grandson = person(world, 'male', [wifeOfSon.id, son.id], 3);
    const granddaughter = person(world, 'female', [daughter.id, husbandOfDaughter.id], 3);
    const stranger = person(world, 'female', [null, null], 1);
    return { world, man, woman, son, daughter, other, grandson, granddaughter, stranger };
  }

  it('дети первой пары (2-е поколение) могут сойтись — «мифологическая условность»', () => {
    const { world, son, daughter } = family();
    inLove(world, son, daughter);
    expect(kinshipOf(world, son.id, daughter.id)).toBe(0.5);
    expect(banApplies(son, daughter)).toBe(false);
    expect(forbidden(world, son, daughter)).toBe(false);
    expect(canUnite(world, son, daughter)).toBe(true);
  });

  it('двоюродные внуки (3-е поколение) не сходятся, даже влюблённые; с неродной — сходятся', () => {
    const { world, grandson, granddaughter, stranger } = family();
    inLove(world, grandson, granddaughter);
    inLove(world, grandson, stranger);
    expect(kinshipOf(world, grandson.id, granddaughter.id)).toBe(1 / 8);
    expect(forbidden(world, grandson, granddaughter)).toBe(true);
    expect(canUnite(world, grandson, granddaughter)).toBe(false);
    expect(canUnite(world, grandson, stranger)).toBe(true);
  });

  it('с третьего поколения и дядя с племянницей не сходятся (запрет касается пары, где младший — 3-е)', () => {
    const { world, other, granddaughter } = family();
    inLove(world, other, granddaughter);
    expect(kinshipOf(world, other.id, granddaughter.id)).toBe(0.25);
    expect(canUnite(world, other, granddaughter)).toBe(false);
  });

  it('предки ищутся и среди умерших: дед и бабка в архиве — внуки всё так же двоюродные', () => {
    const { world, man, woman, grandson, granddaughter } = family();
    killVillager(world, man, 'old_age', { kind: 'rule', rule: 'age' });
    killVillager(world, woman, 'old_age', { kind: 'rule', rule: 'age' });
    expect(world.villagers.list.some((v) => v.id === man.id)).toBe(false);
    expect(world.dead.list.map((dead) => dead.id)).toEqual([man.id, woman.id]);
    expect(kinshipOf(world, grandson.id, granddaughter.id)).toBe(1 / 8);
    inLove(world, grandson, granddaughter);
    expect(canUnite(world, grandson, granddaughter)).toBe(false);
  });

  it('поколение ребёнка — на одно больше старшего из родителей (живого или умершего)', () => {
    const { world, man, son, grandson, stranger } = family();
    expect(childGeneration(world, stranger.id, grandson.id)).toBe(4);
    expect(childGeneration(world, stranger.id, son.id)).toBe(3);
    killVillager(world, son, 'old_age', { kind: 'rule', rule: 'age' });
    expect(childGeneration(world, stranger.id, son.id)).toBe(3);
    expect(childGeneration(world, stranger.id, man.id)).toBe(2);
  });
});

describe('ребёнок родни (GDD §4.4: растёт шанс слабого здоровья)', () => {
  it('40 миров: у брата и сестры ребёнок «со слабыми лёгкими» в ≈ половине родов; у чужих — как всегда', () => {
    const feature = DATA.balance.kinship.frailFeature;
    let kinBirths = 0;
    let frail = 0;
    let marked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const world = createWorld(seed);
      const [man, woman] = world.villagers.list as [Villager, Villager];
      const brother = person(world, 'male', [woman.id, man.id], 2);
      const sister = person(world, 'female', [woman.id, man.id], 2);
      sister.pregnancy = {
        since: world.tick - pregnancyTicks(),
        father: brother.id,
        event: 1,
        fatherGenes: genomeOf(),
        fatherTraits: [],
      };
      stepWorld(world);
      for (const event of world.events.list) {
        if (event.type !== 'villager_born') continue;
        kinBirths += 1;
        expect(event.kinship).toBe(0.5);
        expect(event.mother).toBe(sister.id);
        const child = world.villagers.list.find((v) => v.id === event.villager)!;
        expect(child.generation).toBe(3);
        if (event.frail) frail += 1;
        if (child.genes.heredity.includes(feature)) marked += 1;
        // A frail child has the feature; one born healthy may still have inherited it.
        if (event.frail) expect(child.genes.heredity).toContain(feature);
      }
    }
    expect(kinBirths).toBeGreaterThanOrEqual(40);
    // The chance is ½ (kinship ½ × frailFactor 1): 40 births — between a quarter and three quarters.
    expect(frail / kinBirths).toBeGreaterThan(0.25);
    expect(frail / kinBirths).toBeLessThan(0.75);
    expect(marked).toBeGreaterThanOrEqual(frail);
  });
});
