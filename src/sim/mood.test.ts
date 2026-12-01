/**
 * Mood (step 2.7, GDD §4.2): the weighted needs, the memories that colour it, the traits, and its
 * factor on work.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { workTicks } from './family.ts';
import { moodFactor, moodOf, needsMood } from './mood.ts';
import type { Memory } from './profile.ts';
import type { Villager } from './villagers.ts';
import { createWorld } from './world.ts';

const { mood: M } = DATA.balance;
const DAY = DATA.balance.time.ticksPerDay;

function villager(): { world: ReturnType<typeof createWorld>; v: Villager } {
  const world = createWorld(1);
  const v = world.villagers.list[0]!;
  v.character = { traits: [], forming: 0 };
  v.memories = [];
  for (const need of Object.keys(v.needs) as (keyof Villager['needs'])[]) v.needs[need] = 60;
  return { world, v };
}

function memory(fields: Partial<Memory> & Pick<Memory, 'kind'>, tick: number): Memory {
  return { tick, event: 1, villager: 99, name: 'Зоран', sex: 'male', ...fields } as Memory;
}

describe('настроение = взвешенные потребности + воспоминания (GDD §4.2)', () => {
  it('потребности — взвешенное среднее: насущные весят больше нужд души', () => {
    const { v } = villager();
    expect(needsMood(v)).toBeCloseTo(60, 9);
    v.needs.social = 0;
    v.needs.leisure = 0;
    const soulless = needsMood(v);
    v.needs.social = 60;
    v.needs.leisure = 60;
    v.needs.food = 0;
    v.needs.water = 0;
    expect(needsMood(v)).toBeLessThan(soulless);
    expect(M.needs.food).toBeGreaterThan(M.needs.social);
  });

  it('«родился ребёнок» +15 на год, «умерла мать» −20 на сезон, смерть знакомого — меньше', () => {
    const { world, v } = villager();
    const now = 20 * DAY;
    world.tick = now;
    v.memories = [memory({ kind: 'child' }, now - DAY)];
    let mood = moodOf(v, now);
    expect(mood.value).toBeCloseTo(60 + M.memories.child.points, 9);
    expect(mood.parts.map((p) => p.kind)).toEqual(['child']);
    // A year later — forgotten by the mood (not by the memory).
    expect(moodOf(v, now - DAY + M.memories.child.days * DAY).value).toBeCloseTo(60, 9);
    v.mother = 99;
    v.memories = [memory({ kind: 'loss', reason: 'hunger' }, now)];
    mood = moodOf(v, now);
    expect(mood.parts[0]!.kind).toBe('lossKin');
    expect(mood.value).toBeCloseTo(60 + M.memories.lossKin.points, 9);
    v.mother = null;
    mood = moodOf(v, now);
    expect(mood.parts[0]!.kind).toBe('loss');
    expect(M.memories.loss.points).toBeGreaterThan(M.memories.lossKin.points);
    // A widow: the spouse is gone from `spouse`, but their union is remembered.
    v.memories = [memory({ kind: 'union' }, 0), memory({ kind: 'loss', reason: 'cold' }, now)];
    expect(moodOf(v, now).parts.map((p) => p.kind)).toEqual(['lossKin']);
  });

  it('весёлый — в духе чаще, угрюмый — реже; не выше 100 и не ниже 0', () => {
    const { v } = villager();
    const even = moodOf(v, 0).value;
    v.character = { traits: [{ id: 'cheerful', origin: 'birth', from: null }], forming: 0 };
    expect(moodOf(v, 0).value).toBeGreaterThan(even);
    v.character = { traits: [{ id: 'gloomy', origin: 'birth', from: null }], forming: 0 };
    expect(moodOf(v, 0).value).toBeLessThan(even);
    for (const need of Object.keys(v.needs) as (keyof Villager['needs'])[]) v.needs[need] = 100;
    v.character = { traits: [{ id: 'cheerful', origin: 'birth', from: null }], forming: 0 };
    expect(moodOf(v, 0).value).toBe(100);
    for (const need of Object.keys(v.needs) as (keyof Villager['needs'])[]) v.needs[need] = 0;
    expect(moodOf(v, 0).value).toBe(0);
  });
});

describe('настроение и скорость труда (GDD §4.2: ±25 %)', () => {
  it('ровное — ×1, лучшее — +25 %, худшее — −25 %; в духе работа идёт быстрее', () => {
    expect(moodFactor(M.neutral)).toBe(1);
    expect(moodFactor(100)).toBeCloseTo(1 + M.work / 100, 9);
    expect(moodFactor(0)).toBeCloseTo(1 - M.work / 100, 9);
    const { world, v } = villager();
    v.plan = { activity: 'kindle', utility: 1, since: 0, steps: [] };
    for (const need of Object.keys(v.needs) as (keyof Villager['needs'])[]) v.needs[need] = 100;
    const glad = workTicks(world, v, 40);
    for (const need of Object.keys(v.needs) as (keyof Villager['needs'])[]) v.needs[need] = 5;
    expect(workTicks(world, v, 40)).toBeGreaterThan(glad);
  });
});
