/**
 * «A child beside masters outgrows an orphan of teaching» (step 2.7): one pair of histories, and the
 * helpers the skill tests share. No vitest here — tests/teachingWorker.ts runs this in plain node.
 */
import { TICKS_PER_YEAR } from '../src/sim/calendar.ts';
import type { WorldEvent } from '../src/sim/events.ts';
import { ageOf } from '../src/sim/profile.ts';
import { loadWorld, saveWorld } from '../src/sim/save.ts';
import { skillOf } from '../src/sim/skills.ts';
import { findVillager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules } from './scenario.ts';

function events<T extends WorldEvent['type']>(world: World, type: T) {
  return world.events.list.filter((e): e is Extract<WorldEvent, { type: T }> => e.type === type);
}

/** A copy of the world: the same history from here on, unless something in it is changed. */
export function copyOf(world: World): World {
  const loaded = loadWorld(saveWorld(world));
  if (!loaded.ok) throw new Error(`копия мира не открылась: ${JSON.stringify(loaded.error)}`);
  return loaded.world;
}

/** Everyone alive grown up (15+) is given `value` of foraging. */
export function setAdults(world: World, value: number): void {
  for (const villager of world.villagers.list) {
    if (ageOf(villager, world.tick) >= 15) villager.skills.foraging!.value = value;
  }
}

/** Run till the first child is born (at most 6 years); null — none was. */
function firstChild(seed: number): { world: World; child: number } | null {
  const world = createWorld(seed);
  for (let tick = 0; tick < 6 * TICKS_PER_YEAR; tick++) {
    stepWorld(world);
    const born = events(world, 'villager_born')[0];
    if (born) return { world, child: born.villager };
  }
  return null;
}

/** Foraging at 15 of the child of masters and of the same child with no one to learn from. */
export interface TaughtPair {
  readonly seed: number;
  readonly taught: number;
  readonly orphan: number;
  /** Rules of the world broken in the taught history — must be none. */
  readonly broken: readonly string[];
}

/**
 * The orphan's case: the same child in the same world, but no one around it can do more than it can
 * (its parents' skill taken away — like a child raised by the unskilled). The taught one: its
 * parents are masters (90) from its birth. null — no child was born, or childhood took it in one of
 * the histories: the world says nothing of teaching.
 */
export function taughtPair(seed: number): TaughtPair | null {
  const start = firstChild(seed);
  if (!start) return null;
  const taught = copyOf(start.world);
  const orphan = copyOf(start.world);
  setAdults(taught, 90);
  setAdults(orphan, 0);
  const until = findVillager(start.world, start.child)!.born + 15 * TICKS_PER_YEAR;
  runTicks(taught, until - taught.tick);
  runTicks(orphan, until - orphan.tick);
  const a = findVillager(taught, start.child);
  const b = findVillager(orphan, start.child);
  if (!a || !b) return null;
  return {
    seed,
    taught: skillOf(a, 'foraging'),
    orphan: skillOf(b, 'foraging'),
    broken: brokenRules(taught),
  };
}
