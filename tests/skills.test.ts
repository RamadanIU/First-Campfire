/**
 * Skills in the world (step 2.7, GDD §4.6, §4.3): practice makes the skilled, and the skilled teach
 * the young who work and tag beside them (that half — tests/teaching.ts). Real worlds of the generator: one history is copied (a
 * save and a load) and the copies differ only in what the adults can do.
 */
import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../src/sim/calendar.ts';
import { skillFor } from '../src/sim/skills.ts';
import type { Villager } from '../src/sim/villagers.ts';
import { createWorld, stepWorld, type World } from '../src/sim/world.ts';
import { copyOf, setAdults } from './teaching.ts';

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
