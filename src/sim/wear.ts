/**
 * Trodden ground: wear, trails, roads (step 3.6, GDD §6.1 «линии желания»; ADR-052).
 *
 *   - Every step of a villager onto a tile adds `wear.perStep` to its wear (`tread`, called by
 *     ./villagers.ts); a `wear.decayPercent` of it grows over every day. Nobody plans a trail: people
 *     walk where they need to, walking is faster where it is trodden (./path.ts), so ways run together
 *     into trails that feed themselves — and grow over when no one walks there any more.
 *   - Once a day, at its start (`wearSystem`), the wear of each tile makes its cover — a record of
 *     data/covers.json: untouched land, trampled grass, a trail, a road. A cover once there holds
 *     till the wear falls below `wear.keepShare` of its threshold, so a trail does not flicker. Only
 *     when some cover changed are the speeds of the map worked out anew (`touchCover`, ./map.ts).
 *   - The camp (`isYard`: where people sit and sleep round the fire) wears down into a yard of bare
 *     earth, never into a trail or a road: no way is trodden over the sleepers. By the graves
 *     (`wear.graveTiles`) the ground does not wear at all. Wild animals tread nothing down.
 *   - Flowers and tall grass on bare ground are trodden down (`TRODDEN`, ./objects.ts) and come back
 *     with the grass.
 *   - Where the wear is above `wear.noBuildAbove` one must not build (`tooWornToBuild`): steps 3.3
 *     and 3.5 ask it — a road once trodden keeps its place among the houses (GDD §6.1, 5).
 *
 * The wear lives on the map as a tile field (`map.fields.wear`) in whole hundredths: fading by per
 * cent stays exact and the save small.
 */
import { DATA } from '../data/index.ts';
import type { Cover } from '../data/tables.ts';
import { inside, isWater, mapVersion, tileIndex, touchCover, type WorldMap } from './map.ts';
import { defOf, findObject, TRODDEN } from './objects.ts';
import { type Tile, tileSpeed } from './path.ts';
import { isRaining } from './weather.ts';
import type { System, World } from './world.ts';

/** Units of `map.fields.wear` in one point of wear. */
const UNIT = 100;

/** The wear of tile (x, y), points of GDD §6.1 (0 — untouched; outside the map — 0). */
export function wearAt(map: WorldMap, x: number, y: number): number {
  return inside(map, x, y) ? map.fields.wear[tileIndex(map, x, y)]! / UNIT : 0;
}

/** The cover of tile (x, y): a record of data/covers.json (outside the map — untouched land). */
export function coverAt(map: WorldMap, x: number, y: number): Cover {
  const code = inside(map, x, y) ? map.cover[tileIndex(map, x, y)]! : 0;
  return DATA.covers.get(map.coverTypes[code]!);
}

/**
 * Must one not build on tile (x, y) because it is too worn (GDD §6.1, 5: a road is protected)? For
 * the choice of a place for a building (steps 3.3, 3.5).
 */
export function tooWornToBuild(map: WorldMap, x: number, y: number): boolean {
  return wearAt(map, x, y) > DATA.balance.wear.noBuildAbove;
}

/** Is tile (x, y) of the camp: where people sit and sleep round the fire (`fire.crowdTiles`)? */
export function isYard(world: World, x: number, y: number): boolean {
  const dx = x - world.camp.x;
  const dy = y - world.camp.y;
  return dx * dx + dy * dy <= DATA.balance.fire.crowdTiles * DATA.balance.fire.crowdTiles;
}

/**
 * How the rain changes the speed on tile (x, y): a road turns to mud (`wetSpeed` of its cover,
 * data/covers.json), × its speed when dry. Ways are chosen as if it were dry: the weather passes.
 */
export function mudFactor(world: World, x: number, y: number): number {
  if (!isRaining(world)) return 1;
  const { speed, wetSpeed } = coverAt(world.map, x, y);
  return wetSpeed / speed;
}

/** Tiles about the graves, 1 — kept from wear; worked out anew when the objects of the map change. */
const hallowed = new WeakMap<WorldMap, { version: number; tiles: Uint8Array }>();

function hallowedTiles(world: World): Uint8Array {
  const { map, dead, objects } = world;
  const version = mapVersion(map);
  const kept = hallowed.get(map);
  if (kept && kept.version === version) return kept.tiles;
  const tiles = new Uint8Array(map.width * map.height);
  const reach = DATA.balance.wear.graveTiles;
  // A grave is an object of the map; only the dead buried have one, so there is none before them.
  if (dead.list.length > 0) {
    for (const object of objects.list) {
      if (object.def !== 'grave') continue;
      for (let y = object.y - reach; y <= object.y + reach; y++) {
        for (let x = object.x - reach; x <= object.x + reach; x++) {
          if (inside(map, x, y)) tiles[tileIndex(map, x, y)] = 1;
        }
      }
    }
  }
  hallowed.set(map, { version, tiles });
  return tiles;
}

/** Someone stepped onto tile (x, y). */
export function tread(world: World, x: number, y: number): void {
  const { map } = world;
  const index = tileIndex(map, x, y);
  if (hallowedTiles(world)[index] === 1) return;
  const { perStep, most } = DATA.balance.wear;
  const { wear } = map.fields;
  wear[index] = Math.min(Math.round(most * UNIT), wear[index]! + Math.round(perStep * UNIT));
}

/** Wear (in units) left of `wear` after a day: `decayPercent` less, at least one unit. */
function faded(wear: number): number {
  return Math.max(0, wear - Math.max(1, Math.round((wear * DATA.balance.wear.decayPercent) / 100)));
}

/** The covers that lie on the camp or on the ways, the least worn first, as codes of the map. */
function ladders(map: WorldMap): Record<'ways' | 'camp', { code: number; cover: Cover }[]> {
  const all = map.coverTypes.map((id, code) => ({ code, cover: DATA.covers.get(id) }));
  const of = (place: 'ways' | 'camp') =>
    all
      .filter(({ cover }) => cover.place === 'anywhere' || cover.place === place)
      .sort((a, b) => a.cover.from - b.cover.from);
  return { ways: of('ways'), camp: of('camp') };
}

/** The greatest wear (in units) of the eight tiles round `tile`. */
function mostAround(map: WorldMap, tile: Tile): number {
  let most = 0;
  for (let y = tile.y - 1; y <= tile.y + 1; y++) {
    for (let x = tile.x - 1; x <= tile.x + 1; x++) {
      if ((x === tile.x && y === tile.y) || !inside(map, x, y)) continue;
      most = Math.max(most, map.fields.wear[tileIndex(map, x, y)]!);
    }
  }
  return most;
}

/** One day of the ground: the wear fades, covers appear and grow over. */
export function wearDay(world: World): void {
  const { map, objects } = world;
  const { wear } = map.fields;
  const { keepShare } = DATA.balance.wear;
  const holy = hallowedTiles(world);
  const { ways, camp } = ladders(map);
  // No one steps into the fire: the ground under it is as worn as the ground round it.
  wear[tileIndex(map, world.camp.x, world.camp.y)] = mostAround(map, world.camp);
  let changed = false;
  for (let index = 0; index < wear.length; index++) {
    const before = map.cover[index]!;
    if (wear[index] === 0 && before === 0) continue;
    const points = holy[index] === 1 ? 0 : faded(wear[index]!);
    wear[index] = points;
    const x = index % map.width;
    const ladder = isYard(world, x, (index - x) / map.width) ? camp : ways;
    let next = 0;
    for (const { code, cover } of ladder) {
      // The cover lying there already holds a little below its threshold.
      const from = cover.from * UNIT * (code === before ? keepShare : 1);
      if (points >= from) next = code;
    }
    if (next === before) continue;
    map.cover[index] = next;
    changed = true;
    const id = map.object[index]!;
    const object = id === 0 ? undefined : findObject(objects, id);
    if (object && defOf(object).states.includes(TRODDEN)) {
      const bare = DATA.covers.get(map.coverTypes[next]!).bare;
      object.state = bare ? TRODDEN : defOf(object).states[0]!;
    }
  }
  if (changed) touchCover(map);
}

/** How many tiles lie under cover `id` (data/covers.json). */
export function countCover(map: WorldMap, id: string): number {
  const code = map.coverTypes.indexOf(id);
  let count = 0;
  for (const cover of map.cover) if (cover === code) count++;
  return count;
}

/**
 * The trail from the camp to the water (GDD §12, «тропа к реке»): bare trodden tiles one after
 * another (eight sides) from the edge of the camp to a tile beside water, the nearest to the camp
 * first; null — there is none yet.
 */
export function trailToWater(world: World): Tile[] | null {
  const { map, objects, camp } = world;
  const bare = (x: number, y: number) =>
    inside(map, x, y) && coverAt(map, x, y).bare && tileSpeed(map, objects, x, y) > 0;
  const from = new Map<number, number>();
  const queue: number[] = [];
  const reach = DATA.balance.fire.crowdTiles;
  for (let y = camp.y - reach; y <= camp.y + reach; y++) {
    for (let x = camp.x - reach; x <= camp.x + reach; x++) {
      if (!isYard(world, x, y) || !bare(x, y)) continue;
      from.set(tileIndex(map, x, y), -1);
      queue.push(tileIndex(map, x, y));
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]!;
    const x = index % map.width;
    const y = (index - x) / map.width;
    let shore = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!inside(map, x + dx, y + dy)) continue;
        if (isWater(map, x + dx, y + dy)) shore = true;
        const next = tileIndex(map, x + dx, y + dy);
        if (from.has(next) || !bare(x + dx, y + dy)) continue;
        from.set(next, index);
        queue.push(next);
      }
    }
    if (!shore) continue;
    const way: Tile[] = [];
    for (let at = index; at !== -1; at = from.get(at)!) {
      way.push({ x: at % map.width, y: Math.floor(at / map.width) });
    }
    return way.reverse();
  }
  return null;
}

/** At the start of every day the ground fades and its covers are set (the day's walks go by them). */
export const wearSystem: System = {
  id: 'wear',
  step(world) {
    if (world.tick % DATA.balance.time.ticksPerDay === 0) wearDay(world);
  },
};
