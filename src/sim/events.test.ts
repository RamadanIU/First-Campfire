import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import {
  createJournal,
  type EventBody,
  type EventJournal,
  findEvent,
  foldRoutine,
  indexOfEvent,
  isRoutine,
  ROUTINE_EVENTS,
  routineCount,
  type WorldEvent,
} from './events.ts';
import { createWorld, SYSTEMS, stepWorld } from './world.ts';

/** A journal with events of the given bodies at the given ticks. */
function journalOf(...entries: [number, EventBody][]): EventJournal {
  const journal = createJournal();
  for (const [tick, body] of entries) {
    journal.list.push({
      ...body,
      id: journal.nextId,
      tick,
      cause: { kind: 'rule', rule: 'calendar' },
    } as WorldEvent);
    journal.nextId += 1;
  }
  return journal;
}

const talk = (quarrel: boolean): EventBody => ({
  type: 'villagers_talked',
  villager: 1,
  other: 2,
  x: 0,
  y: 0,
  seated: false,
  relation: 10,
  quarrel,
});

describe('журнал событий: будни — сводкой (шаг 2.10, ADR-044)', () => {
  it('будничные события старых лет уходят в сводку по годам, жизнь остаётся целиком', () => {
    const year = TICKS_PER_YEAR;
    const journal = journalOf(
      [0, { type: 'world_created', seed: 1 }],
      [5, { type: 'phase_started', phase: 'day', day: 1 }],
      [6, talk(false)],
      [7, talk(true)],
      [8, { type: 'need_ran_out', villager: 1, need: 'food' }],
      [9, { type: 'need_ran_out', villager: 1, need: 'social' }],
      [year + 5, { type: 'phase_started', phase: 'day', day: 13 }],
      [year + 6, { type: 'year_started', year: 2 }],
      [2 * year + 1, { type: 'phase_started', phase: 'night', day: 25 }],
    );
    // Before year 3: years 1 and 2 are folded.
    expect(foldRoutine(journal, 3)).toBe(4);
    // Hunger may kill — kept; longing for company — routine.
    expect(journal.list.map((e) => e.id)).toEqual([1, 4, 5, 8, 9]);
    const phase = ROUTINE_EVENTS.indexOf('phase_started');
    const talked = ROUTINE_EVENTS.indexOf('villagers_talked');
    expect(journal.digest.map((d) => d.year)).toEqual([1, 2]);
    expect(journal.digest[0]!.counts[phase]).toBe(1);
    expect(journal.digest[0]!.counts[talked]).toBe(1);
    expect(journal.digest[1]!.counts[phase]).toBe(1);
    expect(routineCount(journal, 'phase_started')).toBe(3);
    // A quarrel is an event of life (GDD §8.7): kept.
    expect(isRoutine(journal.list[1]!)).toBe(false);
    // Folding again changes nothing.
    expect(foldRoutine(journal, 3)).toBe(0);
  });

  it('поиск по номеру работает и после сворачивания', () => {
    const journal = journalOf(
      [0, { type: 'world_created', seed: 1 }],
      [1, { type: 'phase_started', phase: 'day', day: 1 }],
      [2, { type: 'year_started', year: 1 }],
    );
    foldRoutine(journal, 2);
    expect(indexOfEvent(journal.list, 1)).toBe(0);
    expect(indexOfEvent(journal.list, 2)).toBe(1);
    expect(indexOfEvent(journal.list, 3)).toBe(1);
    expect(indexOfEvent(journal.list, 4)).toBe(2);
    const world = { events: journal } as Parameters<typeof findEvent>[0];
    expect(findEvent(world, 2)).toBeUndefined();
    expect(findEvent(world, 3)?.type).toBe('year_started');
  });

  it('мир на 4 года: будни хранятся за последний полный год, остальное — сводка, история та же', () => {
    const keep = DATA.balance.journal.keepYears;
    const world = createWorld(3);
    const counted = new Map<string, number>();
    const life: number[] = [];
    let next = 1;
    for (let tick = 0; tick < 4 * TICKS_PER_YEAR; tick++) {
      if (tick > 0) stepWorld(world);
      const list = world.events.list;
      for (let i = indexOfEvent(list, next); i < list.length; i++) {
        const event = list[i]!;
        counted.set(event.type, (counted.get(event.type) ?? 0) + 1);
        if (!isRoutine(event)) life.push(event.id);
      }
      next = world.events.nextId;
    }
    // Every event of life is still in the journal.
    expect(world.events.list.filter((e) => !isRoutine(e)).map((e) => e.id)).toEqual(life);
    // Routine ones: only of the last full years and of this one.
    const oldest = (4 - keep) * TICKS_PER_YEAR - TICKS_PER_YEAR;
    for (const event of world.events.list) {
      if (isRoutine(event)) expect(event.tick).toBeGreaterThanOrEqual(oldest);
    }
    // Nothing is lost from the counts.
    for (const type of ROUTINE_EVENTS) {
      const all = counted.get(type) ?? 0;
      expect(routineCount(world.events, type), type).toBe(all);
    }
    expect(world.events.digest.length).toBeGreaterThan(0);
  });

  it('сворачивание не меняет историю: мир с ним и без него идёт одинаково', () => {
    const folded = createWorld(11);
    const whole = createWorld(11);
    for (let tick = 0; tick < 3 * TICKS_PER_YEAR + 10; tick++) {
      stepWorld(folded);
      // The same step without the journal's system.
      whole.tick += 1;
      for (const system of SYSTEMS) if (system.id !== 'journal') system.step(whole);
    }
    expect(folded.events.digest.length).toBe(2);
    expect(whole.events.digest).toEqual([]);
    expect(folded.villagers).toEqual(whole.villagers);
    expect(folded.dead).toEqual(whole.dead);
    expect(folded.events.list).toEqual(
      whole.events.list.filter((e) => folded.events.list.some((f) => f.id === e.id)),
    );
    expect(folded.events.list.length).toBeLessThan(whole.events.list.length / 2);
  });
});
