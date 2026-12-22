/** Scenarios of step 3.1: things of one's own — made at the workshop, carried, worn out, conserved. */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import { chooseCraft, isCrafter, lacksOf } from '../src/sim/craft.ts';
import { handsOf } from '../src/sim/family.ts';
import { carryFactor, giveGear, hasGear } from '../src/sim/gear.ts';
import { countAll, lay } from '../src/sim/items.ts';
import { FULL } from '../src/sim/needs.ts';
import { objectAt } from '../src/sim/objects.ts';
import type { Villager } from '../src/sim/villagers.ts';
import { isWorkshopTile, shelves } from '../src/sim/workshop.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules, meadow, worldOn } from './scenario.ts';

const TOOLS = ['hand_axe', 'stone_knife', 'stake_spear'];
const fitted = (villager: Villager) =>
  hasGear(villager, 'bast_basket') && TOOLS.some((tool) => hasGear(villager, tool));

/** Lay `count` of `resource` on (x, y) of `world` as if it had fallen there. */
function drop(world: World, resource: string, count: number, x: number, y: number): void {
  world.items.made += lay(world, resource, count, x, y, world.items.nextId++);
}

describe('критерий: с корзиной житель несёт вдвое больше', () => {
  /** The most branches one carries at once from a spread of them, with these `things` of its own. */
  function mostCarried(things: readonly string[]): number {
    const world = worldOn(meadow(40, 30), [
      { x: 20, y: 15 },
      { x: 21, y: 15 },
    ]);
    const [man, woman] = world.villagers.list as [Villager, Villager];
    // She waits; he does nothing but haul (crafts need materials — there are none on the meadow).
    woman.action = { kind: 'idle', until: Number.MAX_SAFE_INTEGER };
    for (const thing of things) giveGear(man, thing);
    world.items.crafted += things.length;
    for (let i = 0; i < 6; i++) drop(world, 'branches', 10, 28 + i, 12);
    let most = 0;
    for (let tick = 0; tick < TIME.ticksPerDay; tick++) {
      stepWorld(world);
      for (const v of world.villagers.list) v.needs = { ...v.needs, food: FULL, water: FULL };
      expect(brokenRules(world)).toEqual([]);
      if (man.load?.resource === 'branches') most = Math.max(most, man.load.count);
    }
    return most;
  }

  it('за ветками: без корзины — охапка, с корзиной — две; рубило ноши не прибавляет', () => {
    const armful = DATA.resources.get('branches').stack;
    expect(mostCarried([])).toBe(armful);
    expect(mostCarried(['hand_axe'])).toBe(armful);
    expect(mostCarried(['bast_basket'])).toBe(2 * armful);
  });

  it('любой ноши — вдвое: руки с корзиной вмещают две стопки каждого ресурса', () => {
    const world = createWorld(1);
    const [man] = world.villagers.list as [Villager];
    const bare = DATA.resources.records.map((r) => handsOf(world, man, r.id));
    giveGear(man, 'bast_basket');
    expect(carryFactor(man)).toBe(2);
    expect(DATA.resources.records.map((r) => handsOf(world, man, r.id))).toEqual(
      bare.map((count) => 2 * count),
    );
  });
});

describe('критерий: через год у каждого взрослого корзина и орудие, количество предметов сохраняется', () => {
  it('8 миров × год: оба с корзиной и орудием; каждый тик счёт предметов сходится', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const world = createWorld(seed);
      for (let tick = 0; tick < TICKS_PER_YEAR; tick++) {
        stepWorld(world);
        const broken = brokenRules(world);
        if (broken.length > 0) expect(broken, `мир ${seed}`).toEqual([]);
      }
      const grown = world.villagers.list.filter((v) => isCrafter(world, v));
      expect(grown.length, `мир ${seed}`).toBeGreaterThanOrEqual(2);
      for (const villager of grown) {
        const things = villager.gear.map((thing) => thing.resource).join(', ');
        expect(fitted(villager), `мир ${seed}, ${villager.name}: ${things}`).toBe(true);
      }
      expect(world.items.crafted, `мир ${seed}`).toBeGreaterThanOrEqual(4);
    }
  }, 60_000);
});

describe('мастерская на земле у стоянки', () => {
  it('мастерят на ней: место у стоянки, шкура и камень появляются с началом работы; сначала костёр', () => {
    const world = createWorld(3);
    const place = world.camp.workshop!;
    const { workshopReach } = DATA.balance.craft;
    expect(Math.abs(place.x - world.camp.x)).toBeLessThanOrEqual(workshopReach);
    expect(Math.abs(place.y - world.camp.y)).toBeLessThanOrEqual(workshopReach);
    expect(objectAt(world.map, world.objects, place.x, place.y)).toBeUndefined();
    let worked = 0;
    let lit = false;
    for (let tick = 0; tick < TICKS_PER_YEAR; tick++) {
      stepWorld(world);
      lit ||= world.fire.lit !== 0;
      for (const { action, x, y } of world.villagers.list) {
        if (action.kind !== 'craft') continue;
        worked += 1;
        expect(isWorkshopTile(world, x, y)).toBe(true);
        expect(objectAt(world.map, world.objects, place.x, place.y)?.def).toBe('workshop');
        expect(lit, 'сначала костёр').toBe(true);
      }
    }
    expect(worked).toBeGreaterThan(0);
  });

  it('первая вещь в роду — событие для летописи, остальные — обычные; навык «ремесло» растёт', () => {
    const world = createWorld(5);
    runTicks(world, TICKS_PER_YEAR);
    const made = world.events.list.filter((e) => e.type === 'item_crafted');
    const firsts = made.filter((e) => e.first).map((e) => e.item);
    expect(new Set(firsts).size).toBe(firsts.length);
    expect([...firsts].sort()).toEqual([...world.crafts.made].sort());
    expect(made.length).toBeGreaterThan(firsts.length);
    expect(Math.max(...world.villagers.list.map((v) => v.skills.crafting!.value))).toBeGreaterThan(
      0,
    );
  });

  it('не умеет поселение — не делают: без «плетения» никто не берётся за корзину', () => {
    const world = createWorld(1);
    world.crafts.abilities = world.crafts.abilities.filter((id) => id !== 'weaving');
    runTicks(world, TICKS_PER_YEAR);
    expect(world.items.crafted).toBeGreaterThan(0);
    expect(world.crafts.made).not.toContain('bast_basket');
    expect(countAll(world).bast_basket ?? 0).toBe(0);
  });

  it('«что и кому мастерить» решает одна функция: себе — чего нет, потом другим; детям — ничего', () => {
    const world = createWorld(1);
    const [man, woman] = world.villagers.list as [Villager, Villager];
    const [one, two, three] = shelves(world).map(({ x, y }) => [x, y] as const);
    expect(chooseCraft(world, man)).toMatchObject({ kind: 'supply', own: true });
    // Everything for an axe is there: he makes one; a ready one he takes.
    drop(world, 'flint', 1, ...one!);
    drop(world, 'stones', 1, ...two!);
    expect(chooseCraft(world, man)).toEqual({ kind: 'craft', recipe: 'hand_axe', own: true });
    drop(world, 'hand_axe', 1, ...three!);
    expect(chooseCraft(world, man)).toEqual({ kind: 'equip', resource: 'hand_axe', own: true });
    // He has all he needs: he works for her.
    for (const thing of lacksOf(world, man)) giveGear(man, thing.id);
    expect(lacksOf(world, man)).toEqual([]);
    expect(chooseCraft(world, man)).toMatchObject({ own: false });
    woman.born = world.tick;
    expect(lacksOf(world, woman)).toEqual([]);
    expect(chooseCraft(world, woman)).toBeNull();
    expect(chooseCraft(world, man)).toBeNull();
  });
});
