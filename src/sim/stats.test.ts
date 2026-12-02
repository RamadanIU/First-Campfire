import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from './calendar.ts';
import type { WorldEvent } from './events.ts';
import { hashState } from './hash.ts';
import { METRICS, timeOf } from './metrics.ts';
import {
  checkMetrics,
  count,
  createStats,
  finishStats,
  gauge,
  type Metric,
  max,
  mean,
  min,
  recordTick,
  type StatsReport,
  share,
  sum,
} from './stats.ts';
import { createWorld, runTicks, stepWorld, type World } from './world.ts';

const TEST_METRICS: readonly Metric[] = [
  count('events', 'Событий', 'any'),
  count('phases', 'Фаз суток', 'phase_started'),
  count('nights', 'Ночей', 'phase_started', (e) => e.phase === 'night'),
  count('seasons', 'Сезонов', 'season_started'),
  sum('fireflies', 'Светлячков', 'fireflies_rose', (e) => e.count),
  mean('swarm_mean', 'Рой: среднее', 'fireflies_rose', (e) => e.count),
  max('swarm_max', 'Рой: больше всего', 'fireflies_rose', (e) => e.count),
  min('swarm_min', 'Рой: меньше всего', 'fireflies_rose', (e) => e.count),
  sum('big_swarms', 'Светлячков в больших роях', 'fireflies_rose', (e) =>
    e.count >= 15 ? e.count : null,
  ),
  gauge('journal', 'Записей в журнале', (world) => world.events.list.length),
];

/**
 * Every event the world recorded (step 2.10: the journal folds old routine events into its digest,
 * so the test keeps its own copy) and the length of the journal at the end of each tick.
 */
const seen = new WeakMap<World, { all: WorldEvent[]; journal: Map<number, number> }>();

function record(world: World, ticks: number, metrics = TEST_METRICS): StatsReport {
  const stats = createStats(world, metrics);
  const log = { all: [...world.events.list], journal: new Map<number, number>() };
  seen.set(world, log);
  for (let i = 0; i < ticks; i++) {
    const next = world.events.nextId;
    stepWorld(world);
    recordTick(stats, world);
    log.all.push(...world.events.list.filter((e) => e.id >= next));
    log.journal.set(world.tick, world.events.list.length);
  }
  return finishStats(stats, world);
}

/** Events of a closed period (fromTick, toTick]; the first period also has the creation. */
function eventsIn(world: World, fromTick: number, toTick: number): WorldEvent[] {
  return (seen.get(world)?.all ?? world.events.list).filter(
    (e) => (e.tick > fromTick || (fromTick === 0 && e.tick === 0)) && e.tick <= toTick,
  );
}

const swarmSizes = (events: WorldEvent[]) =>
  events.flatMap((e) => (e.type === 'fireflies_rose' ? [e.count] : []));

describe('статистика мира', () => {
  it('итог и срез за каждый год совпадают с журналом событий', () => {
    const world = createWorld(5);
    const report = record(world, 2 * TICKS_PER_YEAR);

    expect(report).toMatchObject({ fromTick: 0, toTick: 2 * TICKS_PER_YEAR });
    expect(report.years.map(({ year, fromTick, toTick }) => [year, fromTick, toTick])).toEqual([
      [1, 0, TICKS_PER_YEAR],
      [2, TICKS_PER_YEAR, 2 * TICKS_PER_YEAR],
    ]);

    for (const period of report.years) {
      const events = eventsIn(world, period.fromTick, period.toTick);
      const sizes = swarmSizes(events);
      expect(period.values).toEqual({
        events: events.length,
        phases: events.filter((e) => e.type === 'phase_started').length,
        nights: 12,
        seasons: 4,
        fireflies: sizes.reduce((a, b) => a + b, 0),
        swarm_mean: sizes.reduce((a, b) => a + b, 0) / sizes.length,
        swarm_max: Math.max(...sizes),
        swarm_min: Math.min(...sizes),
        big_swarms: sizes.filter((n) => n >= 15).reduce((a, b) => a + b, 0),
        journal: seen.get(world)!.journal.get(period.toTick),
      });
    }

    const everything = seen.get(world)!.all;
    const all = swarmSizes(everything);
    expect(report.totals).toEqual({
      events: everything.length,
      phases: 2 * 12 * 4,
      nights: 24,
      seasons: 8,
      fireflies: all.reduce((a, b) => a + b, 0),
      swarm_mean: all.reduce((a, b) => a + b, 0) / all.length,
      swarm_max: Math.max(...all),
      swarm_min: Math.min(...all),
      big_swarms: all.filter((n) => n >= 15).reduce((a, b) => a + b, 0),
      journal: world.events.list.length,
    });
  });

  it('счётчики и суммы за год складываются в итог', () => {
    const report = record(createWorld(8), 3 * TICKS_PER_YEAR);
    for (const id of ['events', 'phases', 'nights', 'seasons', 'fireflies', 'big_swarms']) {
      const byYear = report.years.reduce((total, year) => total + (year.values[id] ?? 0), 0);
      expect(byYear, id).toBe(report.totals[id]);
    }
  });

  it('событие на рубеже года относится к году, который закончился (шаги 1…4800 — первый год)', () => {
    const report = record(createWorld(1), TICKS_PER_YEAR + 1);
    // Seasons start at ticks 1200, 2400, 3600 and 4800 (spring of year 2) — all four in year 1.
    expect(report.years[0]?.values.seasons).toBe(4);
    expect(report.years[1]).toMatchObject({ year: 2, fromTick: 4800, toTick: 4801 });
  });

  it('нет событий — среднее, максимум и минимум пусты (null), счётчики и суммы — ноль', () => {
    const report = record(createWorld(3), 100); // night (and the first swarm) is at tick 280
    expect(report.totals).toMatchObject({
      fireflies: 0,
      swarm_mean: null,
      swarm_max: null,
      swarm_min: null,
      big_swarms: 0,
    });
    expect(report.years).toHaveLength(1);
    expect(report.years[0]).toMatchObject({ year: 1, fromTick: 0, toTick: 100 });
  });

  it('незаконченный год закрывается в конце прогона', () => {
    const report = record(createWorld(3), TICKS_PER_YEAR + 1234);
    expect(report.years.map((y) => y.toTick - y.fromTick)).toEqual([TICKS_PER_YEAR, 1234]);
  });

  it('запись, начатая посреди истории, считает только новые события', () => {
    const world = createWorld(4);
    runTicks(world, 1000);
    const before = world.events.list.length;
    const report = record(world, TICKS_PER_YEAR - 1000);
    expect(report.totals.events).toBe(world.events.list.length - before);
    expect(report.years).toEqual([
      expect.objectContaining({ year: 1, fromTick: 1000, toTick: 4800 }),
    ]);
  });

  it('запись, разрезанная на любом тике, складывается в ту же статистику, что и целая', () => {
    const whole = record(createWorld(5), 2 * TICKS_PER_YEAR);
    // 4 800 — the new year: several events happen on that very tick; 7 000 — an ordinary tick.
    for (const cut of [TICKS_PER_YEAR, 7_000, 280]) {
      const world = createWorld(5);
      const before = record(world, cut);
      const after = record(world, 2 * TICKS_PER_YEAR - cut);
      for (const id of ['events', 'nights', 'fireflies']) {
        expect(before.totals[id]! + after.totals[id]!, `${id}, разрез на тике ${cut}`).toBe(
          whole.totals[id],
        );
      }
      if (cut === TICKS_PER_YEAR) expect(after.years).toEqual([whole.years[1]]);
    }
  });

  it('запись не меняет мир: хэш тот же, что без неё', () => {
    const watched = createWorld(9);
    record(watched, TICKS_PER_YEAR);
    const plain = createWorld(9);
    runTicks(plain, TICKS_PER_YEAR);
    expect(hashState(watched)).toBe(hashState(plain));
  });

  it('одно зерно — одна статистика, разные зёрна — разная', () => {
    const a = record(createWorld(12), TICKS_PER_YEAR);
    expect(record(createWorld(12), TICKS_PER_YEAR)).toEqual(a);
    expect(record(createWorld(13), TICKS_PER_YEAR).totals.fireflies).not.toBe(a.totals.fireflies);
  });

  it('ошибки в списке показателей названы по-русски', () => {
    const broken: Metric[] = [
      count('nights', 'Ночей', 'phase_started'),
      count('nights', 'Ещё ночи', 'phase_started'),
      gauge('Journal-Size', 'Журнал', () => 0),
      count('empty', ' ', 'any'),
    ];
    expect(checkMetrics(broken)).toEqual([
      'показатель «nights» объявлен дважды',
      'показатель «Journal-Size»: id — латиница snake_case (например, food_trips)',
      'показатель «empty»: нет названия',
    ]);
    expect(() => createStats(createWorld(1), broken)).toThrow(/Ошибки в списке показателей/);
  });
});

describe('доля времени (share)', () => {
  it('считает тики жителей, выбранные проверкой, — как ручной подсчёт после каждого тика', () => {
    const world = createWorld(3);
    const asleep = share('asleep', 'Спят', (v) => v.action.kind === 'sleep');
    const stats = createStats(world, [asleep]);
    let picked = 0;
    let all = 0;
    for (let i = 0; i < 2 * TICKS_PER_YEAR; i++) {
      stepWorld(world);
      recordTick(stats, world);
      for (const v of world.villagers.list) {
        all++;
        if (v.action.kind === 'sleep') picked++;
      }
    }
    const report = finishStats(stats, world);
    expect(report.totals.asleep).toBeCloseTo(picked / all, 12);
    expect(report.years).toHaveLength(2);
  });

  it('среди выбранных (шаг 2.6): доля только их времени; если их нет — пусто', () => {
    const world = createWorld(3);
    const first = share(
      'first_asleep',
      'Первый спит',
      (v) => v.action.kind === 'sleep',
      (v) => v.id === 1,
    );
    const nobody = share(
      'nobody',
      'Никто',
      () => true,
      () => false,
    );
    const stats = createStats(world, [first, nobody]);
    let picked = 0;
    let all = 0;
    for (let i = 0; i < TICKS_PER_YEAR; i++) {
      stepWorld(world);
      recordTick(stats, world);
      const v = world.villagers.list.find((villager) => villager.id === 1)!;
      all++;
      if (v.action.kind === 'sleep') picked++;
    }
    const report = finishStats(stats, world);
    expect(report.totals.first_asleep).toBeCloseTo(picked / all, 12);
    expect(report.totals.nobody).toBeNull();
  });

  it('никого нет — пусто (null), а не ноль', () => {
    const world = createWorld(3);
    world.villagers.list = [];
    const { totals } = record(world, 10, [share('any', 'Все', () => true)]);
    expect(totals.any).toBeNull();
  });

  it('работа, сон, еда и досуг делят всё время жителей без остатка (за год мира 1)', () => {
    const world = createWorld(1);
    const { totals } = record(world, TICKS_PER_YEAR, METRICS);
    const work = totals.time_work ?? 0;
    const sleep = totals.time_sleep ?? 0;
    const leisure = totals.time_leisure ?? 0;
    expect(work + sleep + leisure).toBeCloseTo(1, 12);
    expect(totals.time_meals ?? 0).toBeLessThanOrEqual(leisure);
    // Sleep is the day of GDD §13.1 (30 %); work and leisure — see docs/journal/1.13.md.
    expect(sleep).toBeGreaterThan(0.25);
    expect(sleep).toBeLessThan(0.35);
    expect(work).toBeGreaterThan(0.15);
    expect(['work', 'sleep', 'leisure']).toContain(timeOf(world.villagers.list[0]!));
  });
});

describe('показатели прогонов (src/sim/metrics.ts)', () => {
  it('список без ошибок: id уникальны и в snake_case, у каждого есть название', () => {
    expect(checkMetrics(METRICS)).toEqual([]);
  });

  it('за год пустого мира: 12 ночей и 12 роёв, событий столько же, сколько в журнале', () => {
    const world = createWorld(1);
    const { totals } = record(world, TICKS_PER_YEAR, METRICS);
    expect(totals).toMatchObject({ nights: 12, swarms: 12, events: world.events.list.length });
    expect(totals.journal).toBe(world.events.list.length);
    expect(totals.swarm_min).toBeLessThanOrEqual(totals.swarm_mean ?? 0);
    expect(totals.swarm_max).toBeGreaterThanOrEqual(totals.swarm_mean ?? 0);
  });
});
