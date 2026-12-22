/**
 * The family (step 2.3) — the criteria of the step as scenarios:
 *   - two free adults close enough begin to live together during a talk (an event, both remember);
 *   - a wife conceives at the start of a season with the chance of GDD §4.8; a pregnancy lasts three
 *     seasons, shows after the first, the last one she carries nothing heavy;
 *   - a birth: a child in the world, carried in its mother's sling, in the kin lists of both parents
 *     and in their memories; the mother may die of it — death of `childbirth`, caused by the birth;
 *   - an infant is where its carrier is, takes no tile, needs nothing; its carrier eats for two and
 *     works at half; at three it is put down;
 *   - in the runs the first child is born in years 1–3 on most worlds, children two years apart.
 */

import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { TICKS_PER_SEASON, TICKS_PER_YEAR } from '../src/sim/calendar.ts';
import { findEvent } from '../src/sim/events.ts';
import {
  birthDeathChance,
  canUnite,
  carriedBy,
  chanceOf,
  foodPerMouth,
  handsOf,
  isNearTerm,
  landFactor,
  landYearsPerMouth,
  mouthsOf,
  showsPregnancy,
  tryUnite,
  workFactor,
  workTicks,
} from '../src/sim/family.ts';
import { carryFactor } from '../src/sim/gear.ts';
import { type Genome, lookOf, variantsOf } from '../src/sim/genetics.ts';
import { setGround } from '../src/sim/map.ts';
import { moodWork } from '../src/sim/mood.ts';
import { FULL, fallPerTick } from '../src/sim/needs.ts';
import { ageOf } from '../src/sim/profile.ts';
import { skillSpeed } from '../src/sim/skills.ts';
import { changeRelation, relationOf } from '../src/sim/social.ts';
import { findVillager, isTaken, type Villager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules, meadow, plenty, stepWarm, worldOn } from './scenario.ts';

/** Events of a type in the journal. */
function events<T extends World['events']['list'][number]['type']>(world: World, type: T) {
  return world.events.list.filter((e) => e.type === type) as Extract<
    World['events']['list'][number],
    { type: T }
  >[];
}

/** Run until `done` or `limit` ticks; true if it came. */
function runUntil(world: World, done: () => boolean, limit: number): boolean {
  for (let i = 0; i < limit; i++) {
    if (done()) return true;
    stepWorld(world);
  }
  return done();
}

/** Two adults on a meadow with a few bushes, a man and a woman (ids 1 and 2). */
function pair(): { world: World; man: Villager; woman: Villager } {
  const rows = meadow(24, 12).map((row, y) =>
    y === 2 || y === 9 ? `${row.slice(0, 4)}B${row.slice(5, 18)}B${row.slice(19)}` : row,
  );
  const world = worldOn(rows, [
    { x: 6, y: 6 },
    { x: 8, y: 6 },
  ]);
  const [man, woman] = world.villagers.list as [Villager, Villager];
  return { world, man, woman };
}

/** Run with berries plenty on every bush (food for years: no hunger, the chance at its best). */
function runFed(world: World, done: () => boolean, limit: number): boolean {
  for (let i = 0; i < limit; i++) {
    if (done()) return true;
    plenty(world);
    stepWarm(world);
  }
  return done();
}

/** Make the two husband and wife (as a union during a talk would). */
function marry(world: World, man: Villager, woman: Villager): void {
  changeRelation(world, man.id, woman.id, 90);
  expect(tryUnite(world, man, woman, 0)).toBe(true);
}

/** The world's first birth: a world run until a child is born (seed 1 — in year 3). */
function firstBirth(seed: number): World {
  const world = createWorld(seed);
  const born = runUntil(world, () => events(world, 'villager_born').length > 0, 6 * TICKS_PER_YEAR);
  expect(born, `мир ${seed}: ребёнок родился`).toBe(true);
  return world;
}

describe('союз (GDD §4.7): стали жить вместе', () => {
  it('отношения + химия выше порога — союз при разговоре: событие с причиной, супруги, память обоих', () => {
    const { world, man, woman } = pair();
    changeRelation(world, man.id, woman.id, 5);
    expect(canUnite(world, man, woman)).toBe(false);
    changeRelation(world, man.id, woman.id, 60);
    const relation = relationOf(world, man.id, woman.id)!;
    const { unionRelation, unionChemistry } = DATA.balance.family;
    expect(relation.value + unionChemistry * relation.chemistry).toBeGreaterThan(unionRelation);
    expect(canUnite(world, man, woman)).toBe(true);
    // They talk — and begin to live together.
    const union = runUntil(world, () => events(world, 'villagers_united').length > 0, 4000);
    expect(union).toBe(true);
    const event = events(world, 'villagers_united')[0]!;
    expect(findEvent(world, (event.cause as { event: number }).event)?.type).toBe(
      'villagers_talked',
    );
    expect(man.spouse).toBe(woman.id);
    expect(woman.spouse).toBe(man.id);
    stepWorld(world);
    expect(man.memories.find((m) => m.kind === 'union')).toMatchObject({
      villager: woman.id,
      name: woman.name,
    });
    expect(woman.memories.find((m) => m.kind === 'union')).toMatchObject({ villager: man.id });
    // Once: they are not free any more.
    runTicks(world, 2000);
    expect(events(world, 'villagers_united')).toHaveLength(1);
  });

  it('не сходятся: те же полы, ребёнок, младенец на руках, занятый; вдова свободна снова', () => {
    const { world, man, woman } = pair();
    changeRelation(world, man.id, woman.id, 90);
    const other: Villager = { ...man, id: 9, sex: 'male' };
    world.villagers.list.push(other);
    changeRelation(world, man.id, other.id, 90);
    expect(canUnite(world, man, other)).toBe(false);
    woman.mother = null;
    woman.father = man.id;
    expect(canUnite(world, man, woman)).toBe(false);
    woman.father = null;
    expect(canUnite(world, man, woman)).toBe(true);
    // A child is not an adult.
    const born = woman.born;
    woman.born = world.tick - 10 * TICKS_PER_YEAR;
    expect(canUnite(world, man, woman)).toBe(false);
    woman.born = born;
    // Married to another, living — not free; the other dead — a widow is free again.
    woman.spouse = other.id;
    changeRelation(world, woman.id, other.id, 1);
    expect(canUnite(world, man, woman)).toBe(false);
    world.villagers.list.splice(world.villagers.list.indexOf(other), 1);
    expect(canUnite(world, man, woman)).toBe(true);
  });
});

describe('зачатие (GDD §4.8): шанс в сезон × множители', () => {
  it('базовые 25 % × место в доме × еда; голод, возраст, много детей — меньше', () => {
    const { world, woman } = pair();
    const { conception, room, plenty, scarce, hunger, age } = DATA.balance.family;
    // Four bushes for two — the land is tight (step 2.11): its brake is in every number below.
    expect(landFactor(world)).toBe(DATA.balance.family.landTight);
    const base = (conception / 100) * room * landFactor(world);
    // The bushes bare, the store empty — scarce.
    for (const object of world.objects.list) object.stock = 0;
    expect(foodPerMouth(world)).toBe(0);
    expect(chanceOf(world, woman)).toBeCloseTo(base * scarce);
    // Food for years: plenty (a store of nuts piled at the camp — rations per mouth).
    for (const object of world.objects.list) object.stock = 0;
    const store = (rations: number) => {
      world.items.list = [];
      const unit = DATA.balance.eating.biteRations;
      world.items.list.push({
        id: 999,
        resource: 'nuts',
        count: Math.round(rations / unit),
        x: world.camp.store.x,
        y: world.camp.store.y,
        place: 'pile',
        spoils: 0,
      });
    };
    store(10);
    expect(foodPerMouth(world)).toBeCloseTo(5);
    expect(chanceOf(world, woman)).toBeCloseTo(base * plenty);
    store(1);
    expect(chanceOf(world, woman)).toBeCloseTo(base);
    // Hungry: she trudges.
    woman.needs.food = 10;
    expect(chanceOf(world, woman)).toBeCloseTo(base * hunger);
    woman.needs.food = FULL;
    // Older: 35 — ×0.6, 43 — ×0.15, 50 — none.
    for (const [years, factor] of [
      [35, age.mature],
      [43, age.late],
      [50, 0],
    ] as const) {
      woman.born = world.tick - years * TICKS_PER_YEAR - 1;
      expect(ageOf(woman, world.tick)).toBe(years);
      expect(chanceOf(world, woman), `${years} лет`).toBeCloseTo(base * factor);
    }
  });

  it('земля (шаг 2.11, GDD §4.9): годовой урожай округи на рот; мало — тесно, совсем мало — голод', () => {
    const { world } = pair();
    const { landTightYears, landTight, landFamineYears, landFamine } = DATA.balance.family;
    const bushes = [...world.objects.list];
    const withBushes = (count: number) => {
      world.objects.list = Array.from({ length: count }, (_, i) => bushes[i % bushes.length]!);
      return landYearsPerMouth(world);
    };
    const one = withBushes(1);
    expect(one).toBeGreaterThan(0);
    const seen = new Set<number>();
    for (let count = 0; count <= 12; count++) {
      const years = withBushes(count);
      // The crop of the year, not what is ripe now: the same with the bushes bare.
      for (const object of world.objects.list) object.stock = 0;
      expect(landYearsPerMouth(world)).toBeCloseTo(count * one);
      const factor = years < landFamineYears ? landFamine : years < landTightYears ? landTight : 1;
      expect(landFactor(world), `${count} кустов`).toBe(factor);
      seen.add(factor);
    }
    expect([...seen].sort()).toEqual([landFamine, landTight, 1].sort());
    // Nobody to feed — no brake.
    world.villagers.list = [];
    expect(landFactor(world)).toBe(1);
  });

  it('земля за рекой не кормит (шаг 2.12): урожай на рот — только с кустов, до которых можно дойти', () => {
    const { world } = pair();
    const before = landYearsPerMouth(world);
    // A river across the land, cutting the bushes on the right (x = 18) off from the camp.
    for (let y = 0; y < world.map.height; y++) setGround(world.map, 15, y, 'deep_water');
    expect(landYearsPerMouth(world)).toBeCloseTo(before / 2);
  });

  it('в начале сезона у жены — одна попытка; удача — беременность с причиной «союз»', () => {
    const { world, man, woman } = pair();
    marry(world, man, woman);
    // Many seasons: she conceives at a start of a season, by her husband.
    const conceived = runFed(world, () => woman.pregnancy !== null, 12 * TICKS_PER_SEASON);
    expect(conceived).toBe(true);
    expect(woman.pregnancy!.since % TICKS_PER_SEASON).toBe(0);
    expect(woman.pregnancy!.father).toBe(man.id);
    const event = findEvent(world, woman.pregnancy!.event)!;
    expect(event).toMatchObject({ type: 'villager_conceived', villager: woman.id, father: man.id });
    expect(event.cause).toEqual({ kind: 'event', event: events(world, 'villagers_united')[0]!.id });
  });
});

describe('беременность: три сезона, видна со второго, в последний — без тяжёлых работ', () => {
  it('силуэт, тяжёлая работа, роды ровно через 3 сезона', () => {
    const { world, man, woman } = pair();
    marry(world, man, woman);
    expect(runFed(world, () => woman.pregnancy !== null, 12 * TICKS_PER_SEASON)).toBe(true);
    const since = woman.pregnancy!.since;
    expect(showsPregnancy(woman, since + TICKS_PER_SEASON - 1)).toBe(false);
    expect(showsPregnancy(woman, since + TICKS_PER_SEASON)).toBe(true);
    expect(isNearTerm(woman, since + 2 * TICKS_PER_SEASON - 1)).toBe(false);
    expect(isNearTerm(woman, since + 2 * TICKS_PER_SEASON)).toBe(true);
    world.tick = since + 2 * TICKS_PER_SEASON;
    expect(workFactor(world, woman, 'haul')).toBe(0);
    expect(workFactor(world, woman, 'store')).toBe(0);
    // The fire is light work: she tends it.
    expect(workFactor(world, woman, 'stoke')).toBe(1);
    expect(workFactor(world, man, 'haul')).toBe(1);
    world.tick = since + 3 * TICKS_PER_SEASON - 2;
    stepWarm(world);
    expect(events(world, 'villager_born')).toEqual([]);
    stepWarm(world);
    expect(events(world, 'villager_born').length).toBeGreaterThan(0);
    expect(woman.pregnancy).toBeNull();
  });
});

describe('роды и младенец', () => {
  it('ребёнок — новый житель на руках у матери; в родне и памяти обоих родителей', () => {
    const world = firstBirth(1);
    const born = events(world, 'villager_born')[0]!;
    const child = findVillager(world, born.villager)!;
    const mother = findVillager(world, born.mother)!;
    const father = findVillager(world, born.father)!;
    expect(child.action).toEqual({ kind: 'carried' });
    expect(child.carrier).toBe(mother.id);
    expect(child.born).toBe(born.tick);
    expect(child.mother).toBe(mother.id);
    expect(child.father).toBe(father.id);
    expect(mother.children).toContain(child.id);
    expect(father.children).toContain(child.id);
    expect(child.name).toBe(born.name);
    expect(world.villagers.list.filter((v) => v.name === child.name)).toHaveLength(1);
    // Genes of its parents (step 2.5): an allele of hair from each, skin within a step of theirs.
    expect(mother.genes.looks.hair).toContain(child.genes.looks.hair[0]);
    expect(father.genes.looks.hair).toContain(child.genes.looks.hair[1]);
    const skin = (genes: Genome) => variantsOf('skin').indexOf(lookOf(genes, 'skin'));
    const [low, high] = [skin(mother.genes), skin(father.genes)].sort((a, b) => a - b);
    expect(skin(child.genes)).toBeGreaterThanOrEqual(low! - 1);
    expect(skin(child.genes)).toBeLessThanOrEqual(high! + 1);
    // Why: the conception, and why that — the union.
    const conceived = findEvent(world, (born.cause as { event: number }).event)!;
    expect(conceived.type).toBe('villager_conceived');
    stepWorld(world);
    expect(mother.memories.at(-1)).toMatchObject({ kind: 'child', villager: child.id });
    expect(father.memories.some((m) => m.kind === 'child' && m.villager === child.id)).toBe(true);
    expect(child.memories).toEqual([expect.objectContaining({ kind: 'born', tick: born.tick })]);
  });

  it('младенец там же, где мать, тайла не занимает, ни в чём не нуждается; мать ест за двоих и работает вполсилы', () => {
    // World 2 (step 3.2: in world 1 a wanderer is taken in meanwhile — the mouths are not three).
    const world = firstBirth(2);
    const born = events(world, 'villager_born')[0]!;
    const child = findVillager(world, born.villager)!;
    const mother = findVillager(world, born.mother)!;
    for (let i = 0; i < 2000; i++) {
      stepWorld(world);
      expect([child.x, child.y, child.toX, child.toY]).toEqual([
        mother.x,
        mother.y,
        mother.toX,
        mother.toY,
      ]);
      expect(child.facing).toBe(mother.facing);
      for (const need of ['food', 'water', 'sleep', 'social', 'leisure'] as const) {
        expect(child.needs[need]).toBe(FULL);
      }
      expect(child.needs.warmth).toBe(mother.needs.warmth);
    }
    // The tile is the mother's: another may not step there, she may.
    expect(isTaken(world, mother.x, mother.y, mother)).toBe(false);
    expect(carriedBy(world, mother)).toEqual([child]);
    expect(mouthsOf(world)).toBe(2 + DATA.balance.family.nursingRations);
    // Half an armful (twice as much with a basket of her own — step 3.1), work twice as long.
    expect(handsOf(world, mother, 'branches')).toBe(
      Math.floor(
        DATA.resources.get('branches').stack *
          DATA.balance.family.carrierWork *
          carryFactor(mother),
      ),
    );
    // Step 2.7: work goes as her mood and skill make it too — with the infant, at half of that.
    const own = moodWork(mother, world.tick) * skillSpeed(mother);
    expect(workTicks(world, mother, 8)).toBe(
      Math.round(8 / (DATA.balance.family.carrierWork * own)),
    );
    const father = findVillager(world, born.father)!;
    expect(handsOf(world, father, 'branches')).toBe(
      DATA.resources.get('branches').stack * carryFactor(father),
    );
    // She eats for two: her satiety falls faster than his by half an adult's.
    mother.needs.food = 80;
    father.needs.food = 80;
    const [m0, f0] = [mother.needs.food, father.needs.food];
    world.tick += 0;
    stepWorld(world);
    const nursing = fallPerTick('food') * DATA.balance.family.nursingRations;
    if (mother.action.kind !== 'eat' && father.action.kind !== 'eat') {
      expect(m0 - mother.needs.food).toBeCloseTo(f0 - father.needs.food + nursing, 6);
    }
    expect(brokenRules(world)).toEqual([]);
  });

  it('в три года младенца ставят на ноги — дальше он живёт сам (детство — шаг 2.4)', () => {
    const world = firstBirth(1);
    const child = findVillager(world, events(world, 'villager_born')[0]!.villager)!;
    const grown = child.born + DATA.balance.family.infantYears * TICKS_PER_YEAR;
    runTicks(world, grown - world.tick - 1);
    expect(child.action.kind).toBe('carried');
    runTicks(world, 2);
    expect(child.action.kind).not.toBe('carried');
    expect(child.carrier).toBeNull();
    // It stands on a tile of its own.
    expect(isTaken(world, child.x, child.y, child)).toBe(false);
    runTicks(world, 400);
    expect(findVillager(world, child.id)).toBeDefined();
    expect(brokenRules(world)).toEqual([]);
  });

  it('смерть в родах (мир 28): причина «роды» от события рождения, младенца берёт отец', () => {
    // World 2 lost its childbirth death when the adults began to feed children by hand (owner's
    // commit after 2.4 changed the histories), world 20 — with inherited features (step 2.5: the
    // chances of twins and of children's deaths); world 28 has one in its 2nd year.
    const world = createWorld(28);
    const died = () => events(world, 'villager_died').some((e) => e.reason === 'childbirth');
    expect(runUntil(world, died, 10 * TICKS_PER_YEAR)).toBe(true);
    const death = events(world, 'villager_died').find((e) => e.reason === 'childbirth')!;
    const cause = findEvent(world, (death.cause as { event: number }).event)!;
    expect(cause).toMatchObject({ type: 'villager_born', mother: death.villager });
    if (cause.type !== 'villager_born') return;
    // The same tick: she died giving birth.
    expect(cause.tick).toBe(death.tick);
    stepWorld(world);
    const child = findVillager(world, cause.villager)!;
    expect(child.carrier).toBe(cause.father);
    const father = findVillager(world, cause.father)!;
    expect(father.memories.at(-1)).toMatchObject({ kind: 'loss', reason: 'childbirth' });
    // The risk was the charmed one (GDD §2.5: halved while the people are few).
    const { birthDeath, charm } = DATA.balance.family;
    expect(birthDeathChance(world)).toBeCloseTo((birthDeath / 100) * charm);
  });

  it('близнецы (мир 11): двое в один день от одной матери, оба на руках', () => {
    const world = createWorld(11);
    const twins = () => events(world, 'villager_born').some((e) => e.twin);
    expect(runUntil(world, twins, 10 * TICKS_PER_YEAR)).toBe(true);
    const pair = events(world, 'villager_born').filter((e) => e.twin);
    expect(pair).toHaveLength(2);
    expect(pair[0]!.tick).toBe(pair[1]!.tick);
    expect(pair[0]!.mother).toBe(pair[1]!.mother);
    stepWorld(world);
    for (const born of pair)
      expect(findVillager(world, born.villager)?.action.kind).toBe('carried');
  });
});

describe('критерий: в прогонах первый ребёнок — в 1–3 год на большинстве зёрен', () => {
  it('зёрна 1…20 × 5 лет: первый ребёнок к концу 3-го года больше чем в половине миров; дети одной матери — не чаще раза в 2 года', () => {
    const years: number[] = [];
    const gap = DATA.balance.life.minYearsBetweenChildren * TICKS_PER_YEAR;
    for (let seed = 1; seed <= 20; seed++) {
      const world = createWorld(seed);
      runTicks(world, 5 * TICKS_PER_YEAR);
      const born = events(world, 'villager_born');
      expect(born.length, `мир ${seed}: родился ребёнок`).toBeGreaterThan(0);
      years.push(Math.floor(born[0]!.tick / TICKS_PER_YEAR) + 1);
      const byMother = new Map<number, number>();
      for (const e of born) {
        const last = byMother.get(e.mother);
        if (last !== undefined && last !== e.tick) {
          expect(e.tick - last, `мир ${seed}: перерыв`).toBeGreaterThanOrEqual(gap);
        }
        byMother.set(e.mother, e.tick);
      }
      // Nobody dies of want with the family (a death in childbirth may come — GDD §4.8).
      expect(
        events(world, 'villager_died').filter(
          (e) => e.reason !== 'childbirth' && e.reason !== 'childhood',
        ),
        `мир ${seed}`,
      ).toEqual([]);
    }
    const early = years.filter((year) => year <= 3).length;
    expect(early, years.join(' ')).toBeGreaterThan(10);
    expect(Math.min(...years)).toBeGreaterThanOrEqual(1);
  }, 120_000);
});
