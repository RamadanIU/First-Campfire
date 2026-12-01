/**
 * Growing up and child behaviour (step 2.4, GDD §4.3, §4.8, §2.5, §13.2):
 *
 *   - Life stages at the right ages: infant (0–2), child (3–7), teen (8–14), adult (15–49),
 *     elder (50+), each with its own sprite size and elder grey hair.
 *   - Age rations: child ½, teen and elder ¾, adult 1 — satiety falls accordingly.
 *   - Child (3–7): plays, follows parents/guardians, takes no adult tasks; from 5 years helps
 *     with light twig errands near camp.
 *   - Teen (8–14): works at 30–60 % efficiency (`workEfficiency`, `handsOf`, `workTicks`) and
 *     helps with tasks.
 *   - Parents/guardians feed children; orphans are taken in by kin or community — children never
 *     die of hunger while parents/guardians are fed.
 *   - Childhood mortality (GDD §4.8: 30 % before age 5, halved by charm while pop < 12) uses
 *     restrained cause `childhood` and is not counted as an AI mistake.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { asleepOf, bodyOf, swapOf, villagerPose } from '../src/render/villagers.ts';
import { TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import {
  canDoErrands,
  childDeathSeasonChance,
  guardianOf,
  handsOf,
  rationOf,
  stageOf,
  workEfficiency,
  workFactor,
  workTicks,
} from '../src/sim/family.ts';
import { inheritGenome } from '../src/sim/genetics.ts';
import { inPile } from '../src/sim/items.ts';
import { liveTick } from '../src/sim/needs.ts';
import { ageOf } from '../src/sim/profile.ts';
import { addNewborn, placeVillager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, type World } from '../src/sim/world.ts';
import { brokenRules, fillStore, knowAll, meadow, worldOn } from './scenario.ts';

function addChildOfAge(world: World, ageYears: number, sex: 'male' | 'female' = 'female') {
  const mother = world.villagers.list.find((v) => v.sex === 'female')!;
  const father = world.villagers.list.find((v) => v.sex === 'male')!;
  const child = addNewborn(
    world,
    sex,
    mother,
    inheritGenome(world.rng.genetics, mother.genes, father.genes).genome,
    { traits: [], forming: 0 },
    {
      name: sex === 'male' ? 'Ярослав' : 'Милада',
      born: world.tick - ageYears * TICKS_PER_YEAR,
      birthplace: { x: mother.x, y: mother.y },
      mother: mother.id,
      father: father.id,
      spouse: null,
      children: [],
      memories: [],
      generation: 2,
      came: null,
    },
  );
  mother.children.push(child.id);
  father.children.push(child.id);
  if (ageYears >= DATA.balance.life.childAge) {
    child.carrier = null;
    placeVillager(world, child, mother.x + 1, mother.y);
  }
  return child;
}

describe('стадии жизни и спрайты (GDD §4.3)', () => {
  it('ребёнок проходит все пять стадий в положенные годы со своими спрайтами', () => {
    const world = createWorld(1);
    const child = addChildOfAge(world, 0, 'female');
    const checks: [number, string, string][] = [
      [0, 'infant', 'woman'],
      [2, 'infant', 'woman'],
      [3, 'child', 'girl'],
      [7, 'child', 'girl'],
      [8, 'teen', 'teen_girl'],
      [14, 'teen', 'teen_girl'],
      [15, 'adult', 'woman'],
      [49, 'adult', 'woman'],
      [50, 'elder', 'elder_woman'],
    ];
    for (const [years, expectedStage, expectedBody] of checks) {
      const tick = child.born + years * TICKS_PER_YEAR;
      expect(ageOf(child, tick), `возраст ${years}`).toBe(years);
      expect(stageOf(child, tick), `стадия в ${years} лет`).toBe(expectedStage);
      if (expectedStage !== 'infant') {
        expect(bodyOf(child, tick), `спрайт в ${years} лет`).toBe(expectedBody);
      }
      if (expectedStage === 'elder') {
        expect(swapOf(child, tick).hair_brown).toBe('bone');
      }
    }
  });

  it('дети и подростки во сне используют свои детские и подростковые спрайты', () => {
    const world = createWorld(1);
    const boy = addChildOfAge(world, 5, 'male');
    const girl = addChildOfAge(world, 5, 'female');
    const teenBoy = addChildOfAge(world, 11, 'male');
    const teenGirl = addChildOfAge(world, 11, 'female');
    for (const v of [boy, girl, teenBoy, teenGirl]) {
      v.action = { kind: 'sleep', fainted: false };
    }
    expect(asleepOf(boy, world.tick)).toBe('boy_asleep');
    expect(asleepOf(girl, world.tick)).toBe('girl_asleep');
    expect(asleepOf(teenBoy, world.tick)).toBe('teen_boy_asleep');
    expect(asleepOf(teenGirl, world.tick)).toBe('teen_girl_asleep');
    expect(villagerPose(girl, 1, 0.25, null, world.tick).sprite).toBe('girl_asleep');
    expect(villagerPose(boy, 1, 0.25, null, world.tick).sprite).toBe('boy_asleep');
    expect(villagerPose(teenGirl, 1, 0.25, null, world.tick).sprite).toBe('teen_girl_asleep');
    expect(villagerPose(teenBoy, 1, 0.25, null, world.tick).sprite).toBe('teen_boy_asleep');
  });

  it('рацион по возрасту (GDD §13.2): ребёнок ½, подросток и старик ¾, взрослый 1', () => {
    const world = createWorld(1);
    const child = addChildOfAge(world, 4, 'male');
    const teen = addChildOfAge(world, 10, 'female');
    const adult = world.villagers.list[0]!;
    const elder = addChildOfAge(world, 55, 'male');

    expect(rationOf(child, world.tick)).toBe(0.5);
    expect(rationOf(teen, world.tick)).toBe(0.75);
    expect(rationOf(adult, world.tick)).toBe(1);
    expect(rationOf(elder, world.tick)).toBe(0.75);

    const nChild = { food: 100, water: 100, sleep: 100, warmth: 100, social: 100, leisure: 100 };
    const nAdult = { ...nChild };
    liveTick(nChild, 100, false, 20, rationOf(child, world.tick));
    liveTick(nAdult, 100, false, 20, rationOf(adult, world.tick));
    const childDrop = 100 - nChild.food;
    const adultDrop = 100 - nAdult.food;
    expect(childDrop).toBeCloseTo(adultDrop * 0.5, 10);
  });
});

describe('поведение детей и подростков (GDD §4.3)', () => {
  it('ребёнок 3–4 не работает, с 5 лет берёт хворост; подросток работает на 30–60 %', () => {
    const world = createWorld(1);
    const young = addChildOfAge(world, 4, 'male');
    const helper = addChildOfAge(world, 6, 'female');
    const teen8 = addChildOfAge(world, 8, 'male');
    const teen14 = addChildOfAge(world, 14, 'female');

    expect(canDoErrands(world, young)).toBe(false);
    expect(workFactor(world, young, 'haul')).toBe(0);
    expect(workFactor(world, young, 'store')).toBe(0);
    expect(workFactor(world, young, 'kindle')).toBe(0);

    expect(canDoErrands(world, helper)).toBe(true);
    expect(workFactor(world, helper, 'haul')).toBe(1);
    expect(workFactor(world, helper, 'store')).toBe(1);
    expect(workFactor(world, helper, 'kindle')).toBe(0);

    expect(workEfficiency(world, teen8)).toBeCloseTo(0.3, 5);
    expect(workEfficiency(world, teen14)).toBeCloseTo(0.6, 5);
    expect(handsOf(world, teen8, 'branches')).toBeLessThan(DATA.resources.get('branches').stack);
    expect(workTicks(world, teen8, 10)).toBeGreaterThan(10);
    expect(workTicks(world, teen14, 10)).toBeLessThan(workTicks(world, teen8, 10));
  });

  it('ребёнок с 5 лет собирает ягоды у стоянки и носит их в запас', () => {
    const rows = meadow(14, 14).map((r) => [...r]);
    rows[3]![6] = 'B';
    rows[3]![7] = 'B';
    const world = worldOn(rows.map((r) => r.join('')));
    const helper = addChildOfAge(world, 6, 'female');
    helper.needs.leisure = 100;
    helper.needs.social = 100;
    knowAll(world);
    let storedBerries = false;
    // Day 1 of spring ripens 0.125 rations on a berry bush; by day 2 (0.25) a full handful is ripe.
    for (let i = 0; i < 2 * TIME.ticksPerDay; i++) {
      runTicks(world, 1);
      if (inPile(world, 'berries') > 0) {
        storedBerries = true;
        break;
      }
    }
    expect(storedBerries).toBe(true);
    expect(brokenRules(world)).toEqual([]);
  });

  it('критерий: ребёнок играет и ходит за родителями; подросток помогает с поручениями', () => {
    const world = createWorld(1);
    const child = addChildOfAge(world, 4, 'female');
    const teen = addChildOfAge(world, 11, 'male');
    let played = false;
    let teenWorked = false;
    for (let i = 0; i < 3 * TIME.ticksPerDay; i++) {
      runTicks(world, 1);
      if (child.action.kind === 'play' || child.plan.activity === 'play') played = true;
      if (
        teen.plan.activity === 'haul' ||
        teen.plan.activity === 'stoke' ||
        teen.plan.activity === 'kindle' ||
        teen.plan.activity === 'store'
      ) {
        teenWorked = true;
      }
      if (played && teenWorked) break;
    }
    expect(played).toBe(true);
    expect(teenWorked).toBe(true);
  });
});

describe('опека, кормление и детская смертность (GDD §4.7, §4.8, §2.5)', () => {
  it('родитель не телепортирует сытость на расстоянии, когда еды нет', () => {
    const world = worldOn(meadow(16, 16), [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ]);
    const father = world.villagers.list.find((v) => v.sex === 'male')!;
    const mother = world.villagers.list.find((v) => v.sex === 'female')!;
    const child = addChildOfAge(world, 4, 'female');
    placeVillager(world, child, 13, 13);
    child.needs.food = 15;
    child.needs.water = 20;
    const motherFoodBefore = mother.needs.food;
    const fatherFoodBefore = father.needs.food;
    runTicks(world, 20);
    // Without any food or water on the map, child satiety must not rise magically and parents must not be drained.
    expect(child.needs.food).toBeLessThanOrEqual(15);
    expect(child.needs.water).toBeLessThanOrEqual(20);
    expect(motherFoodBefore - mother.needs.food).toBeLessThan(2);
    expect(fatherFoodBefore - father.needs.food).toBeLessThan(2);
    expect(brokenRules(world)).toEqual([]);
  });

  it('критерий: родитель подходит с едой из запаса и кормит ребёнка лично без потерь предметов', () => {
    const world = createWorld(1);
    fillStore(world);
    const child = addChildOfAge(world, 4, 'female');
    child.needs.food = 15;
    child.needs.water = 20;
    let sawInPersonFeed = false;
    const eatenBefore = world.items.eaten;
    for (let i = 0; i < TIME.ticksPerDay; i++) {
      runTicks(world, 1);
      if (
        world.villagers.list.some((v) => v.action.kind === 'feed' && v.action.child === child.id)
      ) {
        sawInPersonFeed = true;
      }
      if (sawInPersonFeed && child.needs.food > 40 && child.needs.water > 40) break;
    }
    expect(world.villagers.list.some((v) => v.id === child.id)).toBe(true);
    expect(sawInPersonFeed).toBe(true);
    expect(world.items.eaten).toBeGreaterThan(eatenBefore);
    expect(child.needs.food).toBeGreaterThan(40);
    expect(child.needs.water).toBeGreaterThan(40);
    expect(brokenRules(world)).toEqual([]);
  });

  it('сироту берёт под опеку старший родственник или взрослый общины', () => {
    const world = createWorld(1);
    const mother = world.villagers.list.find((v) => v.sex === 'female')!;
    const father = world.villagers.list.find((v) => v.sex === 'male')!;
    const olderSibling = addChildOfAge(world, 18, 'male');
    const orphan = addChildOfAge(world, 4, 'female');
    // Remove both parents — older adult sibling should become guardian.
    world.villagers.list = world.villagers.list.filter(
      (v) => v.id !== mother.id && v.id !== father.id,
    );
    const guardian = guardianOf(world, orphan);
    expect(guardian?.id).toBe(olderSibling.id);
  });

  it('детская смертность соответствует 30 % до 5 лет и ослабляется оберегом вдвое (< 12 жителей)', () => {
    const world = createWorld(1);
    const charmedSeason = childDeathSeasonChance(world);
    // Cumulative over 20 seasons (5 years) with charm (pop < 12) should be ~15 %.
    const charmedCum = 1 - (1 - charmedSeason) ** 20;
    expect(charmedCum).toBeCloseTo(0.15, 3);

    // Grow population to 12+: charm turns off, cumulative should be ~30 %.
    for (let i = 0; i < 12; i++) addChildOfAge(world, 20, i % 2 === 0 ? 'male' : 'female');
    const normalSeason = childDeathSeasonChance(world);
    const normalCum = 1 - (1 - normalSeason) ** 20;
    expect(normalCum).toBeCloseTo(0.3, 3);
  });
});
