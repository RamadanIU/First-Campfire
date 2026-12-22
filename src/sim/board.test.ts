import { describe, expect, it } from 'vitest';
import { knowAll, meadow, plenty, worldOn } from '../../tests/scenario.ts';
import { DATA } from '../data/index.ts';
import { askBoard, countNeeds, hasWorkFor, isOpen, leftOf, needOf, releaseTask } from './board.ts';
import { NEED_WORK } from './boardNeeds.ts';
import { TICKS_PER_YEAR, TIME } from './calendar.ts';
import { giveGear } from './gear.ts';
import { inPile, lay } from './items.ts';
import { findSource } from './minds.ts';
import { leastWayTo, towardsWater } from './nearness.ts';
import { findPath, isShutIn } from './path.ts';
import type { Villager } from './villagers.ts';
import { createWorld, runTicks, type World } from './world.ts';

/** A meadow with branches at (x, y), the two at `places`; both have all things of their own. */
function field(
  places = [
    { x: 14, y: 12 },
    { x: 15, y: 12 },
  ],
  at = [{ x: 24, y: 12 }],
): { world: World; man: Villager; woman: Villager } {
  const world = worldOn(meadow(40, 24), places);
  const [man, woman] = world.villagers.list as [Villager, Villager];
  for (const { x, y } of at) {
    world.items.made += lay(world, 'branches', 10, x, y, world.items.nextId++);
  }
  for (const villager of [man, woman]) {
    for (const thing of ['bast_basket', 'hand_axe']) giveGear(villager, thing);
    villager.skills = {};
    villager.character = { traits: [], forming: 0 };
  }
  countNeeds(world);
  return { world, man, woman };
}

const ask = (world: World, villager: Villager, bar = 0) =>
  askBoard(world, villager, 1, bar, false, () => {});

describe('доска нужд', () => {
  it('у каждой нужды из data/board.json есть код и наоборот; занятия — те, что даёт код', () => {
    expect(Object.keys(NEED_WORK).sort()).toEqual(DATA.board.records.map(({ id }) => id).sort());
    expect(createWorld(1).board.needs.map(({ id }) => id)).toEqual(
      DATA.board.records.map(({ id }) => id),
    );
  });

  it('приоритет — сумма жалоб: чем меньше дров и чем холоднее людям, тем громче', () => {
    const { world, man, woman } = field();
    const need = needOf(world, 'firewood');
    expect(need.voices).toBe(2);
    const empty = need.priority;
    man.needs.warmth = 20;
    woman.needs.warmth = 20;
    countNeeds(world);
    expect(need.priority).toBeGreaterThan(empty);
    man.needs.warmth = 100;
    woman.needs.warmth = 100;
    const { camp } = world;
    world.items.made += lay(world, 'branches', 7, camp.x + 1, camp.y + 2, world.items.nextId++);
    countNeeds(world);
    expect(inPile(world, 'branches')).toBe(7);
    expect(need.priority).toBeLessThan(empty);
    expect(need.priority).toBeGreaterThan(0);
  });

  it('since — с какого тика не хватает; хватает — жалоб нет, дела нет', () => {
    const { world } = field();
    const need = needOf(world, 'firewood');
    expect(need.since).toBe(world.tick);
    expect(isOpen(need)).toBe(true);
    const { camp } = world;
    for (const dx of [0, 1, 2]) {
      world.items.made += lay(world, 'branches', 10, camp.x + dx, camp.y + 2, world.items.nextId++);
    }
    countNeeds(world);
    expect(need).toMatchObject({ since: -1, voices: 0, priority: 0 });
    expect(leftOf(need)).toBe(0);
    expect(isOpen(need)).toBe(false);
  });

  it('задача помнит нужду, сколько было и сколько надо, и кому', () => {
    const { world, man } = field();
    const work = ask(world, man);
    expect(work?.kind).toBe('haul');
    const need = needOf(world, 'firewood');
    expect(work?.task).toMatchObject({
      need: 'firewood',
      since: world.tick,
      resource: 'branches',
      own: false,
      have: 0,
      want: need.want,
      voices: 2,
    });
  });

  it('дорогу уступают свободному, кто умелее; если он занят — идёт и неумелый', () => {
    const { world, man, woman } = field();
    const { id } = DATA.skills.records.find((one) =>
      (one.activities as readonly string[]).includes('haul'),
    )!;
    woman.skills = { [id]: skill(95) };
    man.skills = { [id]: skill(0) };
    // Work for one pair of hands only.
    const { camp } = world;
    const need = needOf(world, 'firewood');
    world.items.made += lay(world, 'branches', 10, camp.x + 1, camp.y + 2, world.items.nextId++);
    countNeeds(world);
    expect(leftOf(need)).toBeGreaterThan(0);
    expect(ask(world, man)).toBeNull();
    expect(ask(world, woman)?.kind).toBe('haul');
    woman.plan.activity = 'sit';
    man.declined = {};
    expect(ask(world, man)?.kind).toBe('haul');
  });

  it('идёт тот, кто ближе, когда умения равны', () => {
    const { world, man, woman } = field([
      { x: 4, y: 12 },
      { x: 22, y: 12 },
    ]);
    const { camp } = world;
    world.items.made += lay(world, 'branches', 10, camp.x + 1, camp.y + 2, world.items.nextId++);
    countNeeds(world);
    expect(ask(world, man)).toBeNull();
    expect(ask(world, woman)?.kind).toBe('haul');
  });

  it('ленивому дело стоит меньше, трудолюбивому — больше', () => {
    const { world, man } = field();
    // With no wood at all even the lazy one goes like anyone (step 2.6).
    const { camp } = world;
    world.items.made += lay(world, 'branches', 7, camp.x + 1, camp.y + 2, world.items.nextId++);
    countNeeds(world);
    const plain = ask(world, man)!.utility;
    man.character = { traits: [{ id: 'lazy', origin: 'birth', from: null }], forming: 0 };
    const lazy = ask(world, man)?.utility ?? 0;
    man.declined = {};
    man.character = { traits: [{ id: 'hardworking', origin: 'birth', from: null }], forming: 0 };
    expect(lazy).toBeLessThan(plain);
    expect(ask(world, man)!.utility).toBeGreaterThan(plain);
  });

  it('кто истосковался по обществу или отдыху, за общее дело не берётся — пока дрова на исходе не требуют', () => {
    const { world, man } = field();
    const { camp } = world;
    world.items.made += lay(world, 'branches', 10, camp.x + 1, camp.y + 2, world.items.nextId++);
    countNeeds(world);
    expect(hasWorkFor(world, man)).toBe(true);
    man.needs.social = DATA.balance.board.spiritLeft - 5;
    expect(hasWorkFor(world, man)).toBe(false);
    expect(ask(world, man)).toBeNull();
  });

  it('дело, не удавшееся жителю, он не берёт снова сразу; брошенное ради своей нужды — может', () => {
    const { world, man } = field();
    man.task = ask(world, man)!.task!;
    releaseTask(world, man, 'failed');
    expect(man.task).toBeNull();
    expect(man.declined.firewood).toBeGreaterThan(world.tick);
    man.declined = {};
    man.task = ask(world, man)!.task!;
    releaseTask(world, man, 'dropped');
    expect(man.declined).toEqual({});
    expect(world.board.dropped.firewood).toBe(2);
    expect(world.board.stale).toBe(true);
  });
});

function skill(value: number) {
  const sample = Object.values(createWorld(1).villagers.list[0]!.skills)[0]!;
  return { ...sample, value };
}

describe('оценка «ближе не бывает» и карманы (поиск пути только там, где он нужен)', () => {
  it('оценка пути к еде и воде никогда не больше настоящего', () => {
    let checked = 0;
    for (const seed of [1, 4]) {
      const world = createWorld(seed);
      runTicks(world, Math.floor(TICKS_PER_YEAR / 3));
      plenty(world);
      knowAll(world);
      for (let day = 0; day < 4; day++) {
        runTicks(world, TIME.ticksPerDay + 37);
        for (const villager of world.villagers.list) {
          for (const need of ['food', 'water'] as const) {
            const found = findSource(world, villager, need);
            if (!found) continue;
            expect(leastWayTo(world, villager, need)).toBeLessThanOrEqual(found.cost + 1e-9);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(8);
  });

  it('прямая дорога до воды: рядом с водой — ноль, по диагонали — длиннее на √2', () => {
    const rows = meadow(12, 8);
    rows[7] = '~'.repeat(12);
    const { map } = worldOn(rows);
    const ways = towardsWater(map);
    expect(ways(5, 6)).toBe(0);
    expect(ways(5, 2)).toBeCloseTo(4);
  });

  it('место, запертое деревьями, видно сразу: пути туда нет', () => {
    const rows = meadow(16, 10);
    rows[4] = '.....TTT........';
    rows[5] = '.....T.T........';
    rows[6] = '.....TTT........';
    const { map, objects } = worldOn(rows);
    expect(isShutIn(map, objects, { x: 6, y: 5 }, { x: 1, y: 1 })).toBe(true);
    expect(isShutIn(map, objects, { x: 10, y: 5 }, { x: 1, y: 1 })).toBe(false);
    expect(findPath(map, objects, { x: 1, y: 1 }, { x: 6, y: 5 }).ok).toBe(false);
  });
});
