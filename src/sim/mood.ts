/**
 * Mood (step 2.7, GDD §4.2): how a villager feels — the weighted mean of its needs (0…100, the
 * weights — `mood.needs`), plus the memories that still colour it (`mood.memories`: «a child was
 * born +15 for a year», «the mother died −20 for a season»), times its traits' `mood` factor
 * (cheerful, gloomy); held within 0…100. Above `mood.neutral` work goes faster, below — slower, by
 * up to `mood.work` % (GDD: ±25 %); skills grow faster or slower the same way (./skills.ts).
 *
 * It is not kept in the world: it follows from the needs and the memories at every moment.
 */
import { DATA } from '../data/index.ts';
import { NEEDS } from './needs.ts';
import type { Memory } from './profile.ts';
import { traitFactor } from './traits.ts';
import type { Villager } from './villagers.ts';

/** The memories that colour the mood (keys of `mood.memories`). */
export type MoodMemory = keyof typeof DATA.balance.mood.memories;

/** A memory colouring the mood now: which, how much, and the memory itself. */
export interface MoodPart {
  kind: MoodMemory;
  points: number;
  memory: Memory;
}

export interface Mood {
  /** The mood, 0…100. */
  value: number;
  /** The weighted mean of the needs, 0…100. */
  needs: number;
  /** The memories that colour it, the freshest first. */
  parts: MoodPart[];
  /** The factor of its traits (1 — none weighs it). */
  traits: number;
  /** Points fear takes off it (step 3.9): it feels less safe than `danger.safety.scared`. */
  fear: number;
}

/** What a memory of the villager is for the mood; null — nothing. */
function moodKind(villager: Villager, memory: Memory): MoodMemory | null {
  switch (memory.kind) {
    case 'union':
      return 'union';
    case 'child':
      return 'child';
    case 'loss': {
      const id = memory.villager;
      const kin =
        id === villager.mother ||
        id === villager.father ||
        id === villager.spouse ||
        villager.children.includes(id) ||
        // A widow's spouse is gone from `spouse`, but not from the memory of their union.
        villager.memories.some((m) => m.kind === 'union' && m.villager === id);
      return kin ? 'lossKin' : 'loss';
    }
    case 'near_death':
      return 'nearDeath';
    case 'fainted':
      return 'fainted';
    case 'first_fire':
      return 'firstFire';
    case 'mauled':
      return 'mauled';
    case 'slayer':
      return 'slayer';
    default:
      return null;
  }
}

/** The weighted mean of the villager's needs, 0…100. */
export function needsMood(villager: Pick<Villager, 'needs'>): number {
  const weights = DATA.balance.mood.needs;
  let sum = 0;
  let total = 0;
  for (const need of NEEDS) {
    sum += villager.needs[need] * weights[need];
    total += weights[need];
  }
  return total > 0 ? sum / total : DATA.balance.mood.neutral;
}

/** Points fear takes off the mood: for each point of safety below `danger.safety.scared`. */
function fearOf(villager: Pick<Villager, 'safety'>): number {
  const { scared, mood } = DATA.balance.danger.safety;
  return Math.max(0, scared - villager.safety) * mood;
}

/** The villager's mood at `tick` and what it is made of. */
export function moodOf(villager: Villager, tick: number): Mood {
  const { memories } = DATA.balance.mood;
  const dayTicks = DATA.balance.time.ticksPerDay;
  const needs = needsMood(villager);
  const parts: MoodPart[] = [];
  let points = 0;
  for (let i = villager.memories.length - 1; i >= 0; i--) {
    const memory = villager.memories[i]!;
    const kind = moodKind(villager, memory);
    if (kind === null) continue;
    const effect = memories[kind];
    if (tick - memory.tick >= effect.days * dayTicks || tick < memory.tick) continue;
    parts.push({ kind, points: effect.points, memory });
    points += effect.points;
  }
  // Step 3.9: fear (GDD §4.2 «безопасность»).
  const fear = fearOf(villager);
  points -= fear;
  const traits = traitFactor(villager, 'mood');
  const value = Math.max(0, Math.min(100, (needs + points) * traits));
  return { value, needs, parts, traits, fear };
}

/**
 * The factor of the mood on work and learning (GDD §4.2): 1 at `mood.neutral`, 1 + `mood.work` %
 * at 100, 1 − `mood.work` % at 0; by a straight line between.
 */
export function moodFactor(value: number): number {
  const { neutral, work } = DATA.balance.mood;
  const span = value >= neutral ? 100 - neutral : neutral;
  if (span <= 0) return 1;
  return 1 + ((work / 100) * (value - neutral)) / span;
}

/** The mood's factor on the villager's work now (./family.ts `workTicks`). */
export function moodWork(villager: Villager, tick: number): number {
  return moodFactor(moodOf(villager, tick).value);
}
