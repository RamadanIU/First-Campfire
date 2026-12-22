/**
 * Skills in the world (step 2.7, GDD §4.6, §4.3): practice makes the skilled, and the skilled teach
 * the young who work and tag beside them. Real worlds of the generator: one history is copied (a
 * save and a load) and the copies differ only in what the adults can do.
 */
import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/sim/calendar.ts';
import type { WorldEvent } from '../src/sim/events.ts';
import { ageOf } from '../src/sim/profile.ts';
import { loadWorld, saveWorld } from '../src/sim/save.ts';
import { skillFor, skillOf } from '../src/sim/skills.ts';
import { findVillager, type Villager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules } from './scenario.ts';

function events<T extends WorldEvent['type']>(world: World, type: T) {
  return world.events.list.filter((e): e is Extract<WorldEvent, { type: T }> => e.type === type);
}

/** A copy of the world: the same history from here on, unless something in it is changed. */
function copyOf(world: World): World {
  const loaded = loadWorld(saveWorld(world));
  if (!loaded.ok) throw new Error(`копия мира не открылась: ${JSON.stringify(loaded.error)}`);
  return loaded.world;
}

/** Everyone alive grown up (15+) is given `value` of foraging. */
function setAdults(world: World, value: number): void {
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

describe('критерий: ребёнок, росший рядом с умелым родителем, к 15 годам превосходит сироту', () => {
  it('12 миров: сын или дочь мастеров к 15 годам собирает лучше такого же ребёнка, которому не у кого учиться', () => {
    // The orphan's case: the same child in the same world, but no one around it can do more than
    // it can (its parents' skill taken away — like a child raised by the unskilled). The taught
    // one: its parents are masters (90) from its birth.
    // Stage 3 (agreed with the owner, 2026-12-22): 12 worlds, ahead in 10 at least, instead of all of 4.
    // A child of masters may grow a dreamer and work less (world 1: 31.5 against 31.8); over 40 worlds
    // the taught one is ahead in 31 pairs of 32, 53.6 against 46.0 on the average.
    const lines: string[] = [];
    let pairs = 0;
    let ahead = 0;
    let taughtSum = 0;
    let orphanSum = 0;
    for (let seed = 1; pairs < 12 && seed <= 24; seed++) {
      const start = firstChild(seed);
      if (!start) continue;
      const taught = copyOf(start.world);
      const orphan = copyOf(start.world);
      setAdults(taught, 90);
      setAdults(orphan, 0);
      const born = findVillager(start.world, start.child)!.born;
      const until = born + 15 * TICKS_PER_YEAR;
      runTicks(taught, until - taught.tick);
      runTicks(orphan, until - orphan.tick);
      const a = findVillager(taught, start.child);
      const b = findVillager(orphan, start.child);
      // Childhood took it in one of the histories — the world says nothing of teaching.
      if (!a || !b) continue;
      expect(brokenRules(taught), `мир ${seed}`).toEqual([]);
      const own = skillOf(a, 'foraging');
      const alone = skillOf(b, 'foraging');
      lines.push(`мир ${seed}: ${own.toFixed(1)} против ${alone.toFixed(1)}`);
      if (own > alone) ahead += 1;
      pairs += 1;
      taughtSum += own;
      orphanSum += alone;
    }
    expect(pairs, lines.join('; ')).toBe(12);
    expect(ahead, lines.join('; ')).toBeGreaterThanOrEqual(10);
    // Ahead almost everywhere (above) and well ahead on the whole, not by a hair: measured on step
    // 2.7 — 47 against 37 on the average (×1.27); the threshold — a sixth more.
    expect(taughtSum, lines.join('; ')).toBeGreaterThan(1.15 * orphanSum);
  }, 240_000);
});

/** Ticks the villager spent this year at work of foraging (the plan's activity is foraging's). */
function forage(world: World, ticks: number): Map<number, number> {
  const busy = new Map<number, number>();
  for (let tick = 0; tick < ticks; tick++) {
    stepWorld(world);
    for (const villager of world.villagers.list) {
      if (skillFor(villager.plan.activity)?.id === 'foraging') {
        busy.set(villager.id, (busy.get(villager.id) ?? 0) + 1);
      }
    }
  }
  return busy;
}

describe('критерий: навык заметно влияет на результат труда', () => {
  it('10 миров × год: мастера приносят в кучу и в запас на час работы заметно больше новичков', () => {
    let master = { brought: 0, ticks: 0 };
    let novice = { brought: 0, ticks: 0 };
    const lines: string[] = [];
    for (let seed = 1; seed <= 10; seed++) {
      const base = createWorld(seed);
      const skilled = copyOf(base);
      const unskilled = copyOf(base);
      setAdults(skilled, 90);
      setAdults(unskilled, 0);
      const sum = (world: World, busy: Map<number, number>) => {
        const pair = world.villagers.list.filter((v) => v.id <= 2) as Villager[];
        return {
          brought: pair.reduce((total, v) => total + v.brought, 0),
          ticks: pair.reduce((total, v) => total + (busy.get(v.id) ?? 0), 0),
        };
      };
      const a = sum(skilled, forage(skilled, TICKS_PER_YEAR));
      const b = sum(unskilled, forage(unskilled, TICKS_PER_YEAR));
      lines.push(
        `${seed}: ${((a.brought * 400) / a.ticks).toFixed(1)} / ${((b.brought * 400) / b.ticks).toFixed(1)}`,
      );
      master = { brought: master.brought + a.brought, ticks: master.ticks + a.ticks };
      novice = { brought: novice.brought + b.brought, ticks: novice.ticks + b.ticks };
    }
    const perDayMaster = (master.brought * 400) / master.ticks;
    const perDayNovice = (novice.brought * 400) / novice.ticks;
    // Things brought in a day's work: measured on step 2.7 — ×1.8; the threshold — a quarter more.
    expect(perDayMaster, lines.join(', ')).toBeGreaterThan(1.25 * perDayNovice);
  }, 240_000);
});
