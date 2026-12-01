/**
 * Old age (step 2.8, GDD §4.3): «с 50 лет скорость и сила падают; естественная смерть — вероятностная
 * кривая: с 45 лет ежегодный шанс растёт».
 *
 *   - An elder (`life.elderAge`, 50+) weakens year by year: its strength — the share of an adult's
 *     work it does, how much its hands hold (`aging.work`, ./family.ts `workEfficiency`) — and its
 *     pace (`aging.speed`, ./villagers.ts `stepTicks`) fall from `start` at 50 by `perYear` to `min`.
 *   - From `aging.deathFrom` (45) a villager may die of old age: the yearly chance is
 *     `aging.deathChance` % at that age, `aging.deathGrowth` times more with every year after (a
 *     Gompertz curve), × its inherited longevity (data/heredity.json, `affects: old_age`). Once a day,
 *     at its start, each villager that old draws from the stream `aging` with a twelfth of it (a year
 *     is 12 days); a death of `old_age`, its cause — the rule `age`.
 *
 * The average life of epoch 0 is about 35 years (GDD §4.3) — with the deaths of infancy, of
 * childbirth and of cold; old age itself takes most of those who live past 45 by their sixties.
 */
import { DATA } from '../data/index.ts';
import { DAYS_PER_YEAR } from './calendar.ts';
import { heredityFactor } from './genetics.ts';
import { killVillager } from './life.ts';
import { ageOf } from './profile.ts';
import { chance } from './rng.ts';
import type { Villager } from './villagers.ts';
import type { System, World } from './world.ts';

/** A share that falls with the years of old age (`aging.work`, `aging.speed`). */
interface Decline {
  readonly start: number;
  readonly perYear: number;
  readonly min: number;
}

/** What is left of `curve` at `years` of age: 1 before old age (`life.elderAge`). */
function declineAt(curve: Decline, years: number): number {
  const elder = DATA.balance.life.elderAge;
  if (!Number.isFinite(years) || years < elder) return 1;
  return Math.max(curve.min, curve.start - curve.perYear * (years - elder));
}

/** How much of an adult's work an elder does at `tick` (1 — not an elder; GDD §4.3: strength). */
export function elderWork(villager: Pick<Villager, 'born'>, tick: number): number {
  return declineAt(DATA.balance.aging.work, ageOf(villager, tick));
}

/** How fast an elder walks at `tick`, of an adult's pace (1 — not an elder). */
export function elderPace(villager: Pick<Villager, 'born'>, tick: number): number {
  return declineAt(DATA.balance.aging.speed, ageOf(villager, tick));
}

/**
 * The yearly chance (0…1) to die of old age at `years` of age with inherited `longevity` (a
 * factor, 1 — none): 0 before `aging.deathFrom`.
 */
export function oldAgeChance(years: number, longevity = 1): number {
  const { deathFrom, deathChance, deathGrowth } = DATA.balance.aging;
  if (!Number.isFinite(years) || years < deathFrom) return 0;
  let chanceOf = deathChance / 100;
  // Exact arithmetic only (ADR-009): the growth year by year.
  for (let year = deathFrom; year < years && chanceOf < 1; year++) chanceOf *= deathGrowth;
  return Math.min(1, chanceOf * longevity);
}

/** The villager's yearly chance to die of old age at `tick` (with its longevity). */
export function oldAgeChanceOf(villager: Pick<Villager, 'born' | 'genes'>, tick: number): number {
  return oldAgeChance(ageOf(villager, tick), heredityFactor(villager.genes, 'old_age'));
}

/** Once a day: the old may die of old age (see the comment at the top). */
export const agingSystem: System = {
  id: 'aging',
  step(world: World) {
    if (world.tick % DATA.balance.time.ticksPerDay !== 0) return;
    const from = DATA.balance.aging.deathFrom;
    // A copy: the dead leave the list.
    for (const villager of [...world.villagers.list]) {
      if (ageOf(villager, world.tick) < from) continue;
      const yearly = oldAgeChanceOf(villager, world.tick);
      if (chance(world.rng.aging, yearly / DAYS_PER_YEAR)) {
        killVillager(world, villager, 'old_age', { kind: 'rule', rule: 'age' });
      }
    }
  },
};
