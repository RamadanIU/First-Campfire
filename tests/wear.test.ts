/**
 * Trodden ground in the running world (step 3.6, GDD §6.1): people wear a way from the fire to the
 * water by walking it, an abandoned one grows over, graves, the camp and wild animals keep out of it.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { TIME } from '../src/sim/calendar.ts';
import { hashState } from '../src/sim/hash.ts';
import { coverVersion, isWater, tileIndex, type WorldMap } from '../src/sim/map.ts';
import { placeObject, TRODDEN } from '../src/sim/objects.ts';
import { findPath, type Tile, tileSpeed } from '../src/sim/path.ts';
import { loadWorld, saveWorld } from '../src/sim/save.ts';
import { orderWalk } from '../src/sim/villagers.ts';
import {
  countCover,
  coverAt,
  isYard,
  mudFactor,
  tooWornToBuild,
  trailToWater,
  tread,
  wearAt,
  wearDay,
} from '../src/sim/wear.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';
import { meadow, worldOn } from './scenario.ts';

const YEAR = TIME.ticksPerDay * TIME.daysPerSeason * 4;
const WEAR = DATA.balance.wear;

/** Wear tile (x, y) down to `points`, without anyone walking there. */
function wearDown(map: WorldMap, x: number, y: number, points: number): void {
  map.fields.wear[tileIndex(map, x, y)] = points * 100;
}

/**
 * The most trodden way from the fire to a tile at the water: the least worn of its tiles is worn as
 * much as possible (`least`; the tile of the fire itself does not count — no one steps there).
 */
function mostTroddenWay(world: World): { tiles: Tile[]; least: number } {
  const { map, objects, camp } = world;
  const least = new Map<number, number>([[tileIndex(map, camp.x, camp.y), Number.MAX_VALUE]]);
  const from = new Map<number, number>();
  const done = new Set<number>();
  for (;;) {
    let best = -1;
    for (const [index, worn] of least) {
      if (!done.has(index) && (best < 0 || worn > least.get(best)!)) best = index;
    }
    if (best < 0) return { tiles: [], least: 0 };
    done.add(best);
    const x = best % map.width;
    const y = (best - x) / map.width;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (isWater(map, x + dx, y + dy)) {
          const tiles: Tile[] = [];
          for (let at: number | undefined = best; at !== undefined; at = from.get(at)) {
            tiles.push({ x: at % map.width, y: Math.floor(at / map.width) });
          }
          return { tiles: tiles.reverse(), least: least.get(best)! };
        }
        const next = tileIndex(map, x + dx, y + dy);
        if (done.has(next) || !(tileSpeed(map, objects, x + dx, y + dy) > 0)) continue;
        const worn = Math.min(least.get(best)!, wearAt(map, x + dx, y + dy));
        if (worn <= (least.get(next) ?? -1)) continue;
        least.set(next, worn);
        from.set(next, best);
      }
    }
  }
}

describe('тропа к воде', () => {
  it('за 5 лет между костром и водой протоптан сплошной путь, местами уже до голой земли', () => {
    for (const seed of [1, 7, 12]) {
      const world = createWorld(seed);
      expect(mostTroddenWay(world).least, `мир ${seed}, начало`).toBe(0);
      runTicks(world, 5 * YEAR);
      const way = mostTroddenWay(world);
      // Every tile of the way is worn at least to trampled grass: the line shows from end to end.
      expect(way.least, `мир ${seed}`).toBeGreaterThanOrEqual(DATA.covers.get('trampled').from);
      expect(way.tiles.length).toBeGreaterThan(DATA.balance.fire.crowdTiles);
      expect(countCover(world.map, 'trail'), `мир ${seed}`).toBeGreaterThan(0);
      expect(countCover(world.map, 'yard'), `мир ${seed}`).toBeGreaterThan(0);
    }
  }, 60_000);

  it('у озера рядом со стоянкой за те же 5 лет — тропинка голой земли от края стоянки до воды', () => {
    // World 10, as in step 3.6 (step 3.2 took world 1; with roofs — step 3.3 — people sleep farther from
    // the lake there, and its trail is not whole by then).
    const world = createWorld(10);
    expect(trailToWater(world)).toBeNull();
    runTicks(world, 5 * YEAR);
    const trail = trailToWater(world)!;
    expect(trail).not.toBeNull();
    for (const { x, y } of trail) expect(coverAt(world.map, x, y).bare).toBe(true);
    expect(isYard(world, trail[0]!.x, trail[0]!.y)).toBe(true);
    const end = trail.at(-1)!;
    const shore = [-1, 0, 1].some((dy) =>
      [-1, 0, 1].some((dx) => isWater(world.map, end.x + dx, end.y + dy)),
    );
    expect(shore).toBe(true);
  }, 60_000);
});

describe('износ и зарастание', () => {
  it('шаг прибавляет износ, сутки снимают долю, больше предела не копится', () => {
    const world = worldOn(meadow(20, 12));
    tread(world, 2, 2);
    tread(world, 2, 2);
    expect(wearAt(world.map, 2, 2)).toBe(2 * WEAR.perStep);
    wearDay(world);
    expect(wearAt(world.map, 2, 2)).toBeCloseTo(
      2 * WEAR.perStep * (1 - WEAR.decayPercent / 100),
      1,
    );
    for (let i = 0; i < 1000; i++) tread(world, 2, 2);
    expect(wearAt(world.map, 2, 2)).toBe(WEAR.most);
    // A step off the map or beside it wears nothing.
    expect(wearAt(world.map, -1, 0)).toBe(0);
    expect(wearAt(world.map, 3, 2)).toBe(0);
  });

  it('стадии по порогам: примятая трава → тропинка → дорога', () => {
    const world = worldOn(meadow(20, 12));
    const stages: string[] = [];
    for (const wear of [10, 25, 70, 200]) {
      wearDown(world.map, 1, 1, wear);
      wearDay(world);
      stages.push(coverAt(world.map, 1, 1).id);
    }
    expect(stages).toEqual(['untouched', 'trampled', 'trail', 'road']);
  });

  it('заброшенная тропа зарастает: дорога → тропинка → примятая трава → ничего, и цветы возвращаются', () => {
    const rows = [...meadow(20, 12)];
    rows[1] = '.*..................';
    const world = worldOn(rows);
    const { map } = world;
    const flowers = world.objects.list[0]!;
    wearDown(map, 1, 1, 200);
    const stages: string[] = [];
    let days = 0;
    for (; days < 400 && (days === 0 || coverAt(map, 1, 1).id !== 'untouched'); days++) {
      wearDay(world);
      const { id, bare } = coverAt(map, 1, 1);
      if (stages.at(-1) !== id) stages.push(id);
      expect(flowers.state === TRODDEN).toBe(bare);
    }
    expect(stages).toEqual(['road', 'trail', 'trampled', 'untouched']);
    // About ten years: a trail is remembered longer than those who trod it, but not for ever.
    expect(days / (4 * TIME.daysPerSeason)).toBeGreaterThan(5);
    expect(days / (4 * TIME.daysPerSeason)).toBeLessThan(15);
  });

  it('покрытие не мигает: держится, пока износ не упал заметно ниже порога', () => {
    const world = worldOn(meadow(20, 12));
    const { from } = DATA.covers.get('trail');
    wearDown(world.map, 1, 1, from + 2);
    wearDay(world);
    const version = coverVersion(world.map);
    // Around the threshold, day after day: a step a day keeps it.
    for (let day = 0; day < 20; day++) {
      wearDown(world.map, 1, 1, from + (day % 2 === 0 ? -3 : 3));
      wearDay(world);
      expect(coverAt(world.map, 1, 1).id).toBe('trail');
    }
    expect(coverVersion(world.map)).toBe(version);
  });

  it('карта скоростей пересчитывается не чаще раза в сутки', () => {
    const world = createWorld(3);
    let changes = 0;
    for (let tick = 0; tick < 60 * TIME.ticksPerDay; tick++) {
      const before = coverVersion(world.map);
      stepWorld(world);
      if (coverVersion(world.map) === before) continue;
      expect(world.tick % TIME.ticksPerDay).toBeLessThanOrEqual(1);
      expect(coverVersion(world.map)).toBe(before + 1);
      changes++;
    }
    expect(changes).toBeGreaterThan(0);
  }, 30_000);
});

describe('где тропы не бывает', () => {
  it('у могил земля не изнашивается, а готовая тропа зарастает сразу', () => {
    const world = worldOn(meadow(20, 12));
    wearDown(world.map, 15, 8, 200);
    wearDay(world);
    expect(coverAt(world.map, 15, 8).id).toBe('road');
    placeObject(world.map, world.objects, 'grave', 16, 8);
    // Graves are looked for once somebody has died.
    world.dead.list.push({} as never);
    tread(world, 15, 8);
    tread(world, 16, 9);
    expect(wearAt(world.map, 16, 9)).toBe(0);
    wearDay(world);
    expect(coverAt(world.map, 15, 8).id).toBe('untouched');
    expect(wearAt(world.map, 15, 8)).toBe(0);
    // Two tiles away — as anywhere.
    tread(world, 13, 8);
    expect(wearAt(world.map, 13, 8)).toBe(WEAR.perStep);
  });

  it('на стоянке — вытоптанная площадка, никогда не тропа и не дорога', () => {
    const world = worldOn(meadow(20, 12));
    const { x, y } = world.camp;
    wearDown(world.map, x + 1, y, 500);
    wearDown(world.map, x + 2, y + 1, 70);
    wearDay(world);
    expect(coverAt(world.map, x + 1, y).id).toBe('yard');
    expect(coverAt(world.map, x + 2, y + 1).id).toBe('yard');
    // Under the fire — as round it, though no one steps into it.
    expect(coverAt(world.map, x, y).id).toBe('yard');
  });

  it('звери троп не топчут: без людей за месяц земля нетронута', () => {
    const world = createWorld(12);
    world.villagers.list.length = 0;
    const where = () => world.animals.groups.map((group) => hashState(group)).join();
    const before = where();
    runTicks(world, 3 * TIME.ticksPerDay);
    expect(where()).not.toBe(before);
    expect(world.map.fields.wear.every((wear) => wear === 0)).toBe(true);
  });
});

describe('тропа и дело', () => {
  /** A meadow with a trodden road along row 1. */
  function withRoad(): World {
    const world = worldOn(meadow(24, 14));
    for (let x = 0; x < 24; x++) wearDown(world.map, x, 1, 300);
    wearDay(world);
    return world;
  }

  it('скорость — из таблицы: ×1,05 · ×1,15 · ×1,3; путь сворачивает на дорогу', () => {
    const world = withRoad();
    const { map, objects } = world;
    expect(tileSpeed(map, objects, 3, 1)).toBeCloseTo(1.3, 9);
    expect(tileSpeed(map, objects, 3, 4)).toBe(1);
    expect(['trampled', 'trail', 'road'].map((id) => DATA.covers.get(id).speed)).toEqual([
      1.05, 1.15, 1.3,
    ]);
    const path = findPath(map, objects, { x: 0, y: 3 }, { x: 23, y: 3 });
    expect(path.ok).toBe(true);
    if (!path.ok) return;
    // Straight ahead it is 23 tiles of grass; up to the road, along it and back down is quicker.
    expect(path.path.filter((tile) => tile.y === 1).length).toBeGreaterThan(15);
    expect(path.cost).toBeLessThan(23);
  });

  it('под дождём дорогу развозит — медленнее травы; тропинке дождь не помеха', () => {
    const world = withRoad();
    wearDown(world.map, 5, 5, 80);
    wearDay(world);
    world.weather.kind = 'clear';
    expect(mudFactor(world, 3, 1)).toBe(1);
    world.weather.kind = 'rain';
    expect(tileSpeed(world.map, world.objects, 3, 1) * mudFactor(world, 3, 1)).toBeCloseTo(0.8, 9);
    expect(mudFactor(world, 5, 5)).toBe(1);
  });

  it('по дороге дошёл быстрее, чем по траве, и оставил след на каждом тайле', () => {
    const ticksTo = (wear: number) => {
      const world = worldOn(meadow(24, 14), [
        { x: 0, y: 1 },
        { x: 12, y: 12 },
      ]);
      for (let x = 0; x < 24; x++) wearDown(world.map, x, 1, wear);
      wearDay(world);
      const walker = world.villagers.list[0]!;
      const before = wearAt(world.map, 5, 1);
      expect(orderWalk(world, walker, { x: 10, y: 1 }).ok).toBe(true);
      let ticks = 0;
      while ((walker.x !== 10 || walker.y !== 1) && ticks < 200) {
        stepWorld(world);
        ticks++;
      }
      expect(wearAt(world.map, 5, 1)).toBeGreaterThan(before);
      return ticks;
    };
    const grass = ticksTo(0);
    const road = ticksTo(300);
    expect(grass).toBeLessThan(200);
    expect(road).toBeLessThan(grass * 0.85);
  });

  it('на сильно изношенном тайле строить нельзя (GDD §6.1: износ выше 150)', () => {
    const world = worldOn(meadow(20, 12));
    wearDown(world.map, 1, 1, WEAR.noBuildAbove);
    wearDown(world.map, 2, 1, WEAR.noBuildAbove + 1);
    expect(WEAR.noBuildAbove).toBe(150);
    expect(tooWornToBuild(world.map, 1, 1)).toBe(false);
    expect(tooWornToBuild(world.map, 2, 1)).toBe(true);
    expect(tooWornToBuild(world.map, 3, 1)).toBe(false);
    expect(tooWornToBuild(world.map, -1, -1)).toBe(false);
  });

  it('износ и тропы живут в сохранении: загруженный мир идёт той же историей', () => {
    const world = createWorld(12);
    runTicks(world, YEAR + 137);
    expect(countCover(world.map, 'trampled')).toBeGreaterThan(0);
    const loaded = loadWorld(saveWorld(world));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(hashState(loaded.world)).toBe(hashState(world));
    runTicks(world, 2 * TIME.ticksPerDay);
    runTicks(loaded.world, 2 * TIME.ticksPerDay);
    expect(hashState(loaded.world)).toBe(hashState(world));
  }, 30_000);
});
