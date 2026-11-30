/**
 * Traits of character in the world (step 2.6, GDD §4.5, §2.3): «a lazy one and a hard worker can be
 * told apart by what they do». Real worlds of the generator; the first pair is given the traits
 * compared (and nothing else), the man and the woman taking turns at each of them, so that the
 * difference is the trait's, not the sex's (a mother with an infant works at half).
 */
import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/sim/calendar.ts';
import type { WorldEvent } from '../src/sim/events.ts';
import type { Character } from '../src/sim/traits.ts';
import type { Villager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, type World } from '../src/sim/world.ts';
import { brokenRules } from './scenario.ts';

const WORLDS = 10;

function events<T extends WorldEvent['type']>(world: World, type: T) {
  return world.events.list.filter((e): e is Extract<WorldEvent, { type: T }> => e.type === type);
}

function only(id: string): Character {
  return { traits: [{ id, origin: 'birth', from: null }], forming: 0 };
}

/** World `seed` with the first pair given traits `a` and `b` (by turns: odd seeds — the man has `a`). */
function pairOf(
  seed: number,
  a: string,
  b: string,
): { world: World; one: Villager; other: Villager } {
  const world = createWorld(seed);
  const [man, woman] = world.villagers.list as [Villager, Villager];
  const [one, other] = seed % 2 === 1 ? [man, woman] : [woman, man];
  one.character = only(a);
  other.character = only(b);
  return { world, one, other };
}

describe('критерий: трудолюбивый за год приносит заметно больше, чем ленивый', () => {
  it(`${WORLDS} миров × 1 год: трудолюбивый приносит в кучу и в запас хотя бы вдвое больше ленивого`, () => {
    let hard = 0;
    let lazy = 0;
    let more = 0;
    const lines: string[] = [];
    for (let seed = 1; seed <= WORLDS; seed++) {
      const { world, one, other } = pairOf(seed, 'hardworking', 'lazy');
      runTicks(world, TICKS_PER_YEAR);
      expect(brokenRules(world), `мир ${seed}`).toEqual([]);
      // Nobody freezes for laziness: short of wood, the lazy one works like anyone.
      expect(
        events(world, 'villager_died').filter((e) => e.reason === 'cold'),
        `мир ${seed}`,
      ).toEqual([]);
      hard += one.brought;
      lazy += other.brought;
      if (one.brought > other.brought) more += 1;
      lines.push(`${seed}: ${one.brought}/${other.brought}`);
    }
    // Measured on step 2.6: ≈ 5 times as much (36 against 7 a year); the threshold — twice.
    expect(hard, lines.join(', ')).toBeGreaterThan(2 * lazy);
    expect(more, lines.join(', ')).toBe(WORLDS);
    // The lazy one does work, though: when the fire would go out without it.
    expect(lazy, lines.join(', ')).toBeGreaterThan(0);
  }, 120_000);
});

describe('общительного и замкнутого видно по разговорам', () => {
  it(`${WORLDS} миров × 1 год: общительный заводит разговор чаще замкнутого`, () => {
    let sociable = 0;
    let reserved = 0;
    for (let seed = 1; seed <= WORLDS; seed++) {
      const { world, one, other } = pairOf(seed, 'sociable', 'reserved');
      runTicks(world, TICKS_PER_YEAR);
      for (const talk of events(world, 'villagers_talked')) {
        if (talk.villager === one.id) sociable += 1;
        if (talk.villager === other.id) reserved += 1;
      }
    }
    expect(sociable).toBeGreaterThan(1.5 * reserved);
  }, 120_000);
});
