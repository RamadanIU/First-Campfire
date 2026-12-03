/**
 * Wanderers (step 2.9, GDD §2.5, §8.7) — the criteria of the step as scenarios: strangers come once
 * in 2–5 years, 1–3 at a time, out of the forest at the edge of the land; they walk to the camp and
 * are taken in there — seen in the journal with its cause; the people of the camp meet them as
 * strangers. And the rules behind it: the chance by the camp's visibility.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { DAYS_PER_YEAR, TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import { indexOfEvent, type WorldEvent } from '../src/sim/events.ts';
import { landYearsPerMouth } from '../src/sim/family.ts';
import { relationOf } from '../src/sim/social.ts';
import { findVillager } from '../src/sim/villagers.ts';
import {
  appealOf,
  comeChance,
  crowdIn,
  visibilityOf,
  wanderersCome,
} from '../src/sim/wanderers.ts';
import { createWorld, stepWorld } from '../src/sim/world.ts';
import { brokenRules } from './scenario.ts';

const { years, spreadYears, strangerRelation, welcomeTiles, companions } = DATA.balance.wanderers;

type Seen = Extract<WorldEvent, { type: 'wanderers_seen' }>;

describe('шансы прихода (GDD §2.5: раз в 2–5 лет, шанс растёт с заметностью)', () => {
  it('раньше 2 лет — никогда, с 5 лет — непременно; между — заметность / (spreadYears × дней в году)', () => {
    expect(comeChance(0, 1)).toBe(0);
    expect(comeChance(years.min * TICKS_PER_YEAR - 1, 2)).toBe(0);
    expect(comeChance(years.min * TICKS_PER_YEAR, 1)).toBeCloseTo(
      1 / (spreadYears * DAYS_PER_YEAR),
    );
    expect(comeChance(3 * TICKS_PER_YEAR, 1.5)).toBeCloseTo(1.5 / (spreadYears * DAYS_PER_YEAR));
    expect(comeChance(years.max * TICKS_PER_YEAR, 0.1)).toBe(1);
  });

  it('голодная стоянка не притягивает (шаг 2.12, GDD §4.9): реже и без «непременно через 5 лет»', () => {
    const { tightAppeal, famineAppeal } = DATA.balance.wanderers;
    expect(comeChance(years.max * TICKS_PER_YEAR, 1, tightAppeal)).toBeCloseTo(
      tightAppeal / (spreadYears * DAYS_PER_YEAR),
    );
    expect(comeChance(3 * TICKS_PER_YEAR, 1, famineAppeal)).toBeCloseTo(
      famineAppeal / (spreadYears * DAYS_PER_YEAR),
    );
    expect(comeChance(years.min * TICKS_PER_YEAR - 1, 2, famineAppeal)).toBe(0);
    // A new world feeds its two well; take the bushes' crop away and the land is tight.
    const world = createWorld(1);
    expect(appealOf(world)).toBe(1);
    for (const object of world.objects.list) {
      if (object.def !== 'campfire') object.def = 'boulder';
    }
    expect(landYearsPerMouth(world)).toBeLessThan(DATA.balance.family.landTightYears);
    expect(appealOf(world)).toBe(tightAppeal);
    // One starved to death: a hungry camp for `hungerYears` years.
    const hungry = createWorld(2);
    const villager = hungry.villagers.list[0]!;
    villager.needs.food = 0;
    villager.health = 0.001;
    for (let i = 0; i < 50 && hungry.dead.list.length === 0; i++) stepWorld(hungry);
    expect(hungry.dead.list[0]?.reason).toBe('hunger');
    expect(appealOf(hungry)).toBe(famineAppeal);
    hungry.tick += DATA.balance.wanderers.hungerYears * TICKS_PER_YEAR + 1;
    expect(appealOf(hungry)).toBe(1);
  });

  it('отладка `crowd=` (шаг 2.12): разом приходит не меньше заказанного, все идут к стоянке', () => {
    const world = createWorld(3);
    const came = crowdIn(world, 20);
    expect(came).toBeGreaterThanOrEqual(20);
    expect(came).toBeLessThanOrEqual(22);
    expect(world.villagers.list.length).toBe(2 + came);
    expect(world.wanderers.coming.length).toBe(came);
  });

  it('заметность: горит костёр — больше, чем без огня; чем больше людей, тем больше', () => {
    const world = createWorld(1);
    world.fire.lit = 0;
    const dark = visibilityOf(world);
    world.fire.lit = 1;
    const lit = visibilityOf(world);
    expect(dark).toBe(DATA.balance.wanderers.noFire);
    expect(lit).toBe(1);
    // Two more people make the camp more visible.
    wanderersCome(world);
    expect(world.villagers.list.length).toBeGreaterThan(2);
    expect(visibilityOf(world)).toBeGreaterThan(lit);
    expect(visibilityOf(world)).toBeLessThanOrEqual(DATA.balance.wanderers.mostVisible);
  });
});

describe('критерий: приход странников виден и записан в журнале', () => {
  it('6 миров × 11 лет: приходят раз в 2–5 лет по 1–3, с края земли, их принимают у костра как чужаков', () => {
    const lines: string[] = [];
    let groups = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const world = createWorld(seed);
      const seen: Seen[] = [];
      const welcomed = new Map<number, number>();
      let checked = 1;
      for (let tick = 0; tick < 11 * TICKS_PER_YEAR; tick++) {
        stepWorld(world);
        const from = checked;
        checked = world.events.nextId;
        const list = world.events.list;
        // Step 2.10: old routine events leave the list — read the new ones by id.
        for (let i = indexOfEvent(list, from); i < list.length; i++) {
          const event = list[i]!;
          if (event.type === 'wanderers_seen') {
            seen.push(event);
            // They came out at the edge of the land (or a tile or three in — from the forest).
            const { width, height } = world.map;
            const edge = Math.min(event.x, event.y, width - 1 - event.x, height - 1 - event.y);
            expect(edge, `мир ${seed}: у края`).toBeLessThanOrEqual(3);
            expect(event.cause).toEqual({ kind: 'rule', rule: 'wanderers' });
            expect(calendarDay(event.tick), `мир ${seed}: днём`).toBe(true);
            for (const id of event.villagers) {
              const newcomer = findVillager(world, id)!;
              expect(newcomer.mother).toBeNull();
              expect(newcomer.father).toBeNull();
              expect(newcomer.generation).toBe(1);
              expect(newcomer.came).toBe(event.tick);
              expect(newcomer.plan.activity, `мир ${seed}: идёт к стоянке`).toBe('come');
              // The companions know each other.
              for (const other of event.villagers) {
                if (other !== id) expect(relationOf(world, id, other)?.value).toBe(companions);
              }
            }
          }
          if (event.type === 'villager_arrived' && event.tick > 0) {
            const group = seen.find((s) => s.villagers.includes(event.villager));
            expect(group, `мир ${seed}: принят тот, кто пришёл`).toBeDefined();
            expect(event.cause).toEqual({ kind: 'event', event: group!.id });
            const dx = Math.abs(event.x - world.camp.x);
            const dy = Math.abs(event.y - world.camp.y);
            expect(Math.max(dx, dy), `мир ${seed}: у стоянки`).toBeLessThanOrEqual(welcomeTiles);
            welcomed.set(event.villager, event.tick);
            // The people of the camp keep away from the stranger at first (GDD §8.7).
            for (const local of world.villagers.list) {
              if (group!.villagers.includes(local.id) || local.action.kind === 'carried') continue;
              const relation = relationOf(world, event.villager, local.id);
              expect(relation, `мир ${seed}: знакомы`).toBeDefined();
              expect(relation!.value).toBeLessThanOrEqual(strangerRelation);
            }
            // It remembers coming to the camp.
            const newcomer = findVillager(world, event.villager)!;
            expect(newcomer.memories.at(-1)?.kind ?? 'arrived').toBe('arrived');
          }
        }
      }
      expect(brokenRules(world), `мир ${seed}`).toEqual([]);
      expect(seen.length, `мир ${seed}: приходили`).toBeGreaterThanOrEqual(2);
      // Once in 2–5 years: the first not before year 2 is over, each next 2–5 years after.
      let last = 0;
      for (const event of seen) {
        const gap = event.tick - last;
        expect(gap, `мир ${seed}`).toBeGreaterThanOrEqual(years.min * TICKS_PER_YEAR);
        expect(gap, `мир ${seed}`).toBeLessThanOrEqual(
          years.max * TICKS_PER_YEAR + TIME.ticksPerDay,
        );
        expect(event.villagers.length).toBeGreaterThanOrEqual(1);
        expect(event.villagers.length).toBeLessThanOrEqual(3);
        last = event.tick;
      }
      // Every one who came was taken in within a few days (or died on the way).
      for (const event of seen) {
        for (const id of event.villagers) {
          const at = welcomed.get(id);
          const died = world.dead.list.some((dead) => dead.id === id);
          expect(at !== undefined || died, `мир ${seed}: ${id} принят`).toBe(true);
          if (at !== undefined) expect(at - event.tick).toBeLessThan(2 * TIME.ticksPerDay);
        }
      }
      groups += seen.length;
      lines.push(
        `${seed}: ${seen.map((s) => `${(s.tick / TICKS_PER_YEAR).toFixed(1)}×${s.villagers.length}`).join(' ')}`,
      );
    }
    expect(groups, lines.join(' | ')).toBeGreaterThanOrEqual(12);
  }, 180_000);
});

/** Is the tick in the day (not dawn, dusk or night): they come out by daylight. */
function calendarDay(tick: number): boolean {
  const ofDay = tick % TIME.ticksPerDay;
  return ofDay >= 40 && ofDay < 240;
}
