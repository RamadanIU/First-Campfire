/**
 * Scenarios of step 3.2 — the board of needs:
 *   - a shortage of wood by itself sends people for wood, enough of it stops them;
 *   - nobody idles while there is work it could do, nobody goes for what another goes for;
 *   - every task names the need it is for, and so do the events of the work;
 *   - one's own needs come first; a task given up — or its villager dead — is free again.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { booked, countNeeds, needOf, stir } from '../src/sim/board.ts';
import { TIME } from '../src/sim/calendar.ts';
import { inPile, lay } from '../src/sim/items.ts';
import { killVillager } from '../src/sim/life.ts';
import { METRICS } from '../src/sim/metrics.ts';
import { FULL } from '../src/sim/needs.ts';
import { createStats, finishStats, recordTick } from '../src/sim/stats.ts';
import type { Villager } from '../src/sim/villagers.ts';
import { createWorld, stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules, meadow, worldOn } from './scenario.ts';

const DAY = TIME.ticksPerDay;
const PLACES = [
  { x: 20, y: 15 },
  { x: 21, y: 15 },
];

/** Lay `count` branches on (x, y) as if they had fallen there. */
function drop(world: World, count: number, x: number, y: number): void {
  world.items.made += lay(world, 'branches', count, x, y, world.items.nextId++);
}

/** Ten armfuls lie about a meadow; nothing else to do there. */
function woodland(): World {
  const world = worldOn(meadow(44, 32), PLACES);
  for (let i = 0; i < 10; i++) drop(world, 10, 28 + (i % 5) * 2, 8 + Math.floor(i / 5) * 12);
  return world;
}

/** One tick with everyone fed, warm, rested and content; every rule of the world is checked. */
function calm(world: World): void {
  stepWorld(world);
  for (const { needs } of world.villagers.list) {
    for (const need of Object.keys(needs) as (keyof typeof needs)[]) needs[need] = FULL;
  }
  const broken = brokenRules(world);
  if (broken.length > 0) throw new Error(broken.join('; '));
}

describe('критерий: дефицит дров сам порождает сбор, при достатке сбор прекращается', () => {
  it('пусто в куче — несут, пока не наберётся нужное; дальше ветки лежат нетронутыми', () => {
    const world = woodland();
    calm(world);
    const need = needOf(world, 'firewood');
    expect(need.have).toBe(0);
    expect(need.want).toBeGreaterThan(5);
    expect(need.voices).toBe(2);
    let fetched = 0;
    const short = () => {
      const { have, want } = needOf(world, 'firewood');
      return want - have;
    };
    for (let tick = 0; tick < 2 * DAY && short() > 0; tick++) {
      calm(world);
      if (world.villagers.list.some((v) => v.task?.need === 'firewood')) fetched += 1;
    }
    expect(fetched).toBeGreaterThan(0);
    // The last armfuls come home, then nobody goes for more, though a lot still lies about.
    for (let tick = 0; tick < DAY / 2; tick++) calm(world);
    expect(inPile(world, 'branches')).toBeGreaterThanOrEqual(need.want - 1);
    expect(needOf(world, 'firewood').voices).toBe(0);
    const still = world.items.list.filter((item) => item.place === 'ground').length;
    expect(still).toBeGreaterThan(2);
    for (let tick = 0; tick < DAY; tick++) {
      calm(world);
      for (const { task } of world.villagers.list) expect(task?.need).not.toBe('firewood');
      // The fire is kept from eating the pile: the need stays met.
      world.fire.fuel = DATA.balance.fire.maxFuel;
    }
    // Take the wood away — and they go again.
    world.items.list = world.items.list.filter((item) => {
      if (item.place !== 'pile') return true;
      world.items.rotted += item.count;
      return false;
    });
    stir(world);
    let again = false;
    for (let tick = 0; tick < DAY && !again; tick++) {
      calm(world);
      again = world.villagers.list.some((v) => v.task?.need === 'firewood');
    }
    expect(again).toBe(true);
  });
});

describe('критерий: нет простоя при невыполненных нуждах и толпы на одной задаче', () => {
  it('6 миров × год: без дела при посильной работе — меньше 4 % дня, двое за одной вещью — никогда', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const world = createWorld(seed);
      const stats = createStats(world, METRICS);
      for (let tick = 0; tick < 12 * DAY; tick++) {
        stepWorld(world);
        recordTick(stats, world);
      }
      const metrics = finishStats(stats, world).totals;
      // Over 40 worlds 1.5 %, at most 2.7 %: the moments before the next thought.
      expect(metrics.idle_needed, `мир ${seed}`).toBeLessThan(0.04);
      expect(metrics.task_same, `мир ${seed}`).toBe(0);
      expect(metrics.tasks_done, `мир ${seed}`).toBeGreaterThan(10);
    }
  }, 60_000);

  it('осталось дел на одну охапку — идёт один, второй занят другим', () => {
    const world = woodland();
    countNeeds(world);
    // All but one branch of what is wanted is in the pile already.
    const { want } = needOf(world, 'firewood');
    const pile = { x: world.camp.x + 1, y: world.camp.y + 2 };
    drop(world, Math.min(10, want - 1), pile.x, pile.y);
    drop(world, Math.max(0, want - 11), pile.x + 1, pile.y);
    stir(world);
    let most = 0;
    for (let tick = 0; tick < DAY / 2; tick++) {
      calm(world);
      const busy = world.villagers.list.filter((v) => v.task?.need === 'firewood');
      most = Math.max(most, busy.length);
    }
    expect(most).toBe(1);
  });
});

describe('критерий: у каждой задачи видна нужда, породившая её', () => {
  it('3 мира × год: всякая работа — по нужде с доски, нехватка была; причины событий называют нужду', () => {
    const named = new Set<string>();
    for (const seed of [1, 2, 3]) {
      const world = createWorld(seed);
      for (let tick = 0; tick < 12 * DAY; tick++) {
        stepWorld(world);
        for (const { task, plan } of world.villagers.list) {
          if (['haul', 'store', 'craft', 'supply', 'equip'].includes(plan.activity)) {
            expect(task, `${plan.activity} без задачи`).not.toBeNull();
          }
          if (!task) continue;
          expect(DATA.board.has(task.need)).toBe(true);
          expect(task.want).toBeGreaterThan(task.have);
          expect(task.voices).toBeGreaterThan(0);
        }
      }
      for (const { type, cause } of world.events.list) {
        if (type !== 'item_crafted' && type !== 'food_stored') continue;
        expect(cause.kind).toBe('decision');
        const need = cause.kind === 'decision' ? cause.need : undefined;
        expect(need, type).toBeDefined();
        named.add(need!);
      }
    }
    expect([...named]).toContain('tools');
  }, 60_000);
});

describe('личные нужды и брошенные задачи', () => {
  /** A world where the first who takes to wood does so, and that villager. */
  function atWork(): { world: World; villager: Villager } {
    const world = woodland();
    for (let tick = 0; tick < DAY; tick++) {
      calm(world);
      const villager = world.villagers.list.find((v) => v.task?.need === 'firewood');
      if (villager) return { world, villager };
    }
    throw new Error('за дровами никто не пошёл');
  }

  it('жажда перебивает задачу, задача освобождается', () => {
    const rows = meadow(44, 32);
    rows[31] = '~'.repeat(44);
    const world = worldOn(rows, PLACES);
    for (let i = 0; i < 4; i++) drop(world, 10, 30, 8 + 2 * i);
    let villager: Villager | undefined;
    for (let tick = 0; tick < DAY && !villager; tick++) {
      calm(world);
      villager = world.villagers.list.find((v) => v.task?.need === 'firewood');
    }
    expect(booked(world, 'firewood')).toBeGreaterThan(0);
    for (let tick = 0; tick < 60 && villager!.plan.activity !== 'drink'; tick++) {
      stepWorld(world);
      villager!.needs.water = 4;
    }
    expect(villager!.plan.activity).toBe('drink');
    expect(villager!.task).toBeNull();
    expect(world.board.dropped.firewood).toBeGreaterThan(0);
  });

  it('умерший бронь не держит: дело снова свободно', () => {
    const { world, villager } = atWork();
    countNeeds(world);
    const before = needOf(world, 'firewood').coming;
    const held = booked(world, 'firewood');
    expect(before).toBeGreaterThan(0);
    killVillager(world, villager, 'hunger', { kind: 'rule', rule: 'calendar' });
    stepWorld(world);
    countNeeds(world);
    expect(booked(world, 'firewood')).toBeLessThan(held);
    expect(world.villagers.list.length).toBe(1);
  });

  it('весной орехов нет — нужда в еде ждёт сезона и никого никуда не шлёт', () => {
    const world = woodland();
    calm(world);
    expect(needOf(world, 'food_store').blocked).toBe('season');
    for (let tick = 0; tick < DAY; tick++) {
      calm(world);
      for (const { task } of world.villagers.list) expect(task?.need).not.toBe('food_store');
    }
  });
});

describe('за делом — с расчётом вернуться засветло', () => {
  it('12 миров × 3 года: вдали от стоянки с наступлением ночи ношу бросают реже раза в год', () => {
    let thrown = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const world = createWorld(seed);
      const loaded = new Set<number>();
      for (let tick = 0; tick < 36 * DAY; tick++) {
        stepWorld(world);
        for (const { id, load, plan, x, y } of world.villagers.list) {
          const far = Math.max(Math.abs(x - world.camp.x), Math.abs(y - world.camp.y)) > 4;
          if (loaded.has(id) && load === null && plan.activity === 'sleep' && far) thrown += 1;
          if (load) loaded.add(id);
          else loaded.delete(id);
        }
      }
    }
    // Before step 3.2 — 1.3 times a year in a world (24 worlds), now 0.2.
    expect(thrown / (12 * 3)).toBeLessThan(0.6);
  }, 60_000);
});
