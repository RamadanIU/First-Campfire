import { describe, expect, it } from 'vitest';
import { METRICS } from '../../src/sim/metrics.ts';
import { removeVillager } from '../../src/sim/villagers.ts';
import { stepWorld, type World } from '../../src/sim/world.ts';
import { GOALS, htmlReport } from './html.ts';
import { type RunMeta, summarize } from './report.ts';
import { runWorld } from './run.ts';

const META: RunMeta = {
  command: 'npm run sim -- --seeds 3,4 --years 2',
  seedsText: '3,4',
  years: 2,
  load: null,
  threads: 1,
  startedAt: '2026-12-02T00:00:00.000Z',
  seconds: 1,
  timerCostUs: 0,
  environment: { node: 'v22', platform: 'linux x64', cpus: 1, cpu: '' },
};

describe('HTML-отчёт прогонов (шаг 2.11)', () => {
  it('страница: итог этапа, графики населения, живых родов, причин смертей и пирамида; вымерший мир — «вымер»', () => {
    // World 3 dies out on tick 1 000; world 4 lives its two years.
    const dying = (world: World) => {
      stepWorld(world);
      if (world.tick === 1000) {
        for (const villager of [...world.villagers.list]) removeVillager(world, villager.id);
      }
    };
    const runs = [runWorld({ seed: 3, years: 2, step: dying }), runWorld({ seed: 4, years: 2 })];
    const page = htmlReport(summarize(runs, METRICS, META), runs);
    expect(page.startsWith('<!DOCTYPE html>')).toBe(true);
    for (const title of [
      'Итог этапа 2',
      'Население по годам',
      'Доля живых родов',
      'Рождения и смерти',
      'Смерти по причинам',
      'Возрастная пирамида',
    ]) {
      expect(page, title).toContain(title);
    }
    // One family of two alive at the end: 50 %, short of the goal.
    expect(page).toContain('Живы к 2-му году');
    expect(page).toContain('1 из 2 (50 %)');
    expect(page).toContain(`цель — не меньше ${GOALS.alivePercent} %`);
    expect(page).toContain('вымер на 1-м году');
    expect(page).toContain('<polyline');
    expect(page).not.toMatch(/NaN|undefined|Infinity/);
  });
});
