import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { elderPace, elderWork, oldAgeChance, oldAgeChanceOf } from './aging.ts';
import { DAYS_PER_YEAR, TICKS_PER_YEAR } from './calendar.ts';
import { workEfficiency } from './family.ts';
import { genomeOf } from './genetics.ts';
import { chance, createRng } from './rng.ts';
import { createWorld } from './world.ts';

/** One born `years` years before tick 0 (a whole year ago to the tick). */
const aged = (years: number) => ({ born: -years * TICKS_PER_YEAR });

/**
 * Ages at death of old age of `count` people who lived to `aging.deathFrom`, drawn day by day as the
 * system draws (`oldAgeChance` / 12 a day) — the Monte Carlo of the curve.
 */
function deathAges(count: number, longevity = 1): number[] {
  const rng = createRng(7, 'aging-test');
  const ages: number[] = [];
  for (let i = 0; i < count; i++) {
    let years = DATA.balance.aging.deathFrom;
    for (;;) {
      const daily = oldAgeChance(years, longevity) / DAYS_PER_YEAR;
      let died = false;
      for (let day = 0; day < DAYS_PER_YEAR && !died; day++) died = chance(rng, daily);
      if (died) break;
      years += 1;
    }
    ages.push(years);
  }
  return ages;
}

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe('старость (шаг 2.8, GDD §4.3)', () => {
  it('с 50 лет сила и скорость падают год от года, но не ниже предела', () => {
    const { work, speed } = DATA.balance.aging;
    expect(elderWork(aged(30), 0)).toBe(1);
    expect(elderWork(aged(49), 0)).toBe(1);
    expect(elderWork(aged(50), 0)).toBeCloseTo(work.start);
    expect(elderWork(aged(55), 0)).toBeCloseTo(work.start - 5 * work.perYear);
    expect(elderWork(aged(90), 0)).toBe(work.min);
    expect(elderPace(aged(49), 0)).toBe(1);
    expect(elderPace(aged(50), 0)).toBeCloseTo(speed.start);
    expect(elderPace(aged(60), 0)).toBeLessThan(elderPace(aged(52), 0));
    expect(elderPace(aged(95), 0)).toBe(speed.min);
  });

  it('старик работает слабее взрослого, и тем слабее, чем старше', () => {
    const world = createWorld(1);
    const villager = world.villagers.list[0]!;
    villager.born = -40 * TICKS_PER_YEAR;
    expect(workEfficiency(world, villager)).toBe(1);
    villager.born = -52 * TICKS_PER_YEAR;
    const at52 = workEfficiency(world, villager);
    villager.born = -64 * TICKS_PER_YEAR;
    const at64 = workEfficiency(world, villager);
    expect(at52).toBeLessThan(1);
    expect(at64).toBeLessThan(at52);
  });

  it('шанс смерти от старости: до 45 — ноль, с 45 растёт каждый год; долгожительство его снижает', () => {
    const { deathFrom, deathChance } = DATA.balance.aging;
    expect(oldAgeChance(deathFrom - 1)).toBe(0);
    expect(oldAgeChance(20)).toBe(0);
    expect(oldAgeChance(deathFrom)).toBeCloseTo(deathChance / 100);
    for (let years = deathFrom; years < 70; years++) {
      expect(oldAgeChance(years + 1)).toBeGreaterThan(oldAgeChance(years));
    }
    expect(oldAgeChance(200)).toBe(1);
    const factor = DATA.heredity.get('longevity').factor;
    expect(DATA.heredity.get('longevity').affects).toBe('old_age');
    expect(oldAgeChance(60, factor)).toBeCloseTo(oldAgeChance(60) * factor);
    const plain = { ...aged(60), genes: genomeOf() };
    const long = { ...aged(60), genes: { ...genomeOf(), heredity: ['longevity'] } };
    expect(oldAgeChanceOf(long, 0)).toBeLessThan(oldAgeChanceOf(plain, 0));
  });

  it('распределение возраста смерти от старости: средний — около 55–60 лет, до 80 почти никто', () => {
    const ages = deathAges(4000);
    const average = mean(ages);
    expect(average).toBeGreaterThan(54);
    expect(average).toBeLessThan(61);
    expect(ages.filter((age) => age >= 80).length / ages.length).toBeLessThan(0.005);
    // Most who reach 45 are gone by 65; a few see 70.
    expect(ages.filter((age) => age < 65).length / ages.length).toBeGreaterThan(0.85);
    expect(ages.some((age) => age >= 68)).toBe(true);
    // Inherited longevity adds years.
    expect(mean(deathAges(4000, DATA.heredity.get('longevity').factor))).toBeGreaterThan(
      average + 2,
    );
  });

  it('средняя продолжительность жизни эпохи 0 — около 35 лет (GDD §4.3): с детской смертностью и смертями взрослых', () => {
    // A life table of epoch 0 as the world has it: 30 % die in early childhood (at ~1.5 years),
    // of the rest a share dies grown-up of childbirth and cold (the runs: ~20 % at ~30 years), the
    // others of old age by the curve.
    const old = mean(deathAges(4000));
    const childhood = DATA.balance.family.childDeath / 100;
    const grownUp = 0.2;
    const expected = childhood * 1.5 + (1 - childhood) * (grownUp * 30 + (1 - grownUp) * old);
    expect(expected).toBeGreaterThan(30);
    expect(expected).toBeLessThan(42);
  });
});
