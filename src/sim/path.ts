/**
 * Paths over the tiles of the map (step 1.3): A* on the grid of tiles, eight directions; the
 * nearest tile of a kind (step 1.4: where to eat, where to drink) — `findNearest`.
 *
 *   - Water and objects that block the way (trees, stumps, bushes, boulders) cannot be entered
 *     (`isPassable`, ./objects.ts); flowers and tall grass can.
 *   - No cutting corners: a diagonal step needs both tiles beside it passable too — nobody walks
 *     through the corner of a tree or of the water.
 *   - A step costs its length (1 or √2) divided by the speed of the ground it enters
 *     (data/terrain.json, `speed`): sand is slower than grass. A trodden tile is faster (step 3.6,
 *     GDD §6.1: × the `speed` of its cover, data/covers.json), so ways are drawn to trails and wear
 *     them deeper — trails feed themselves.
 *   - The search looks at no more than `limit` tiles (data/balance.json, `movement.pathSearchTiles`):
 *     a target too far or out of reach is given up instead of hanging the game (GDD §2.4).
 *
 * The result depends only on the map, the objects and the arguments: the order of neighbours
 * and every tie in the open list are fixed, so one seed gives one path. Scratch arrays are kept
 * between searches (they are not part of the world) and reset by stamps, not by clearing.
 */
import { DATA } from '../data/index.ts';
import { coverVersion, inside, mapVersion, type WorldMap } from './map.ts';
import { defOf, findObject, type MapObjects } from './objects.ts';

export interface Tile {
  x: number;
  y: number;
}

/** Why there is no path: the target itself is blocked, it cannot be reached, or the search gave up. */
export type PathFailure = 'blocked' | 'unreachable' | 'too_far';

export type PathResult =
  | {
      ok: true;
      /** Tiles to step on, from the first step to the target; empty if already there. */
      path: Tile[];
      /** Cost of the path: tiles of grass it is worth (a diagonal is √2, sand 1/0.8). */
      cost: number;
      /** How many tiles the search looked at. */
      explored: number;
    }
  | { ok: false; reason: PathFailure; explored: number };

export interface PathOptions {
  /** Most tiles the search may look at; default — `movement.pathSearchTiles`. */
  limit?: number;
  /**
   * `findNearest` only: give up (`too_far`) beyond this cost, tiles of grass — a source farther
   * away would be of no use anyway. Default — no bound.
   */
  maxCost?: number;
  /** Tiles that must not be stepped on besides the map's own obstacles (other villagers). */
  avoid?: (x: number, y: number) => boolean;
  /**
   * `findNearest` only (step 1.11b): every tile `isGoal` may hold for is among these — a few known
   * places. The search then heads for them (A* to the nearest of them) instead of flooding the map
   * in rings; the answer is a nearest goal all the same.
   */
  towards?: readonly Tile[];
  /**
   * `findNearest` only (step 3.2), instead of `towards`: no goal is nearer to (x, y) than so many
   * tiles of a straight way (sides and diagonals) — a guide known beforehand.
   */
  atLeast?: (x: number, y: number) => number;
}

/** Length of a diagonal step, tiles. */
export const DIAGONAL = Math.sqrt(2);

/** Neighbours in a fixed order: the sides first, then the corners. */
const STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

/** Speed of each type of ground of the map (index — as in `map.ground`), 0 — cannot walk. */
function groundSpeeds(map: WorldMap): number[] {
  return map.groundTypes.map((id) => {
    const terrain = DATA.terrain.get(id);
    return terrain.walkable && terrain.speed !== null ? terrain.speed : 0;
  });
}

/** Speed of each cover of the map (index — as in `map.cover`), × the speed of the ground under it. */
function coverSpeeds(map: WorldMap): number[] {
  return map.coverTypes.map((id) => DATA.covers.get(id).speed);
}

/**
 * The way from `from` to `to` over open grass, tiles: straight and diagonal steps, nothing in the
 * way. An estimate of a walk before its path is known (the way back to the camp in a frost).
 */
export function straightWay(from: Tile, to: Tile): number {
  const dx = Math.abs(from.x - to.x);
  const dy = Math.abs(from.y - to.y);
  return Math.abs(dx - dy) + DIAGONAL * Math.min(dx, dy);
}

/**
 * The least a way from `from` to `to` can cost: `straightWay` as if all of it went over the fastest
 * ground of the map (step 3.6: a trail, a road) — no path is cheaper: a quick «too far?» before a
 * search.
 */
export function leastCost(map: WorldMap, from: Tile, to: Tile): number {
  return straightWay(from, to) / fastestOn(map);
}

/**
 * Speed of walking onto tile (x, y) relative to grass: 0 — one cannot (water, a tree, outside
 * the map), otherwise the ground's speed (data/terrain.json) × its cover's (data/covers.json).
 */
export function tileSpeed(map: WorldMap, objects: MapObjects, x: number, y: number): number {
  return inside(map, x, y) ? speedGrid(map, objects)[y * map.width + x]! : 0;
}

/**
 * Can one step from (x, y) by (dx, dy) — one tile in one of eight directions: the target is
 * passable and, for a diagonal, both tiles beside the step too (no cutting corners).
 */
export function canStep(
  map: WorldMap,
  objects: MapObjects,
  x: number,
  y: number,
  dx: number,
  dy: number,
): boolean {
  if (tileSpeed(map, objects, x + dx, y + dy) === 0) return false;
  if (dx === 0 || dy === 0) return true;
  return tileSpeed(map, objects, x + dx, y) > 0 && tileSpeed(map, objects, x, y + dy) > 0;
}

/**
 * What is worked out from the layers of a map and kept until they change, outside the world, like the
 * scratch arrays: `passable` — the ground's speed of each tile, 0 — blocked: water, a tree… (step
 * 2.12; rebuilt after `touchMap`, ./map.ts); `speeds` — the same × the cover's speed (step 3.6;
 * rebuilt after `touchCover` too — cheaply, trails change every few days); `fastest` — the fastest
 * ground and cover lying anywhere on the map: the heuristic must never overestimate the cost.
 */
interface Grids {
  version: number;
  coverVersion: number;
  objects: MapObjects;
  passable: Float64Array;
  speeds: Float64Array;
}

const grids = new WeakMap<WorldMap, Grids>();

function speedGrid(map: WorldMap, objects: MapObjects): Float64Array {
  const version = mapVersion(map);
  const cover = coverVersion(map);
  const kept = grids.get(map);
  const same = kept !== undefined && kept.version === version && kept.objects === objects;
  if (same && kept.coverVersion === cover) return kept.speeds;
  const passable = same ? kept.passable : passableGrid(map, objects);
  const byCover = coverSpeeds(map);
  const speeds = new Float64Array(passable.length);
  for (let index = 0; index < speeds.length; index++) {
    speeds[index] = passable[index]! * byCover[map.cover[index]!]!;
  }
  grids.set(map, { version, coverVersion: cover, objects, passable, speeds });
  return speeds;
}

function passableGrid(map: WorldMap, objects: MapObjects): Float64Array {
  const speeds = groundSpeeds(map);
  const grid = new Float64Array(map.width * map.height);
  for (let index = 0; index < grid.length; index++) {
    let speed = speeds[map.ground[index]!]!;
    if (speed > 0) {
      const id = map.object[index]!;
      if (id !== 0) {
        const object = findObject(objects, id);
        if (object && !defOf(object).walkable) speed = 0;
      }
    }
    grid[index] = speed;
  }
  return grid;
}

/**
 * The fastest ground with its cover anywhere on the map (objects aside): while no trail is trodden
 * searches look no wider than before; a single road on the map makes every estimate more careful.
 */
const fastest = new WeakMap<WorldMap, { version: number; coverVersion: number; speed: number }>();

function fastestOn(map: WorldMap): number {
  const version = mapVersion(map);
  const cover = coverVersion(map);
  const kept = fastest.get(map);
  if (kept && kept.version === version && kept.coverVersion === cover) return kept.speed;
  const ground = groundSpeeds(map);
  const byCover = coverSpeeds(map);
  let speed = 0;
  for (let index = 0; index < map.ground.length; index++) {
    const here = ground[map.ground[index]!]! * byCover[map.cover[index]!]!;
    if (here > speed) speed = here;
  }
  // A map of water alone: nowhere to go, any speed will do.
  if (speed === 0) speed = 1;
  fastest.set(map, { version, coverVersion: cover, speed });
  return speed;
}

/**
 * The tiles one can walk to from `from` (1 — reachable), by the rules of `findPath` (a diagonal
 * step needs both tiles beside it, so four sides are enough to tell): step 2.12 — the land beyond a
 * river (no fords yet) gives the camp nothing. Rebuilt only when the map's layers change
 * (`touchMap`) or the starting tile is another; kept outside the world.
 */
const regions = new WeakMap<
  WorldMap,
  { version: number; objects: MapObjects; start: number; region: Uint8Array }
>();

export function reachableFrom(map: WorldMap, objects: MapObjects, from: Tile): Uint8Array {
  const { width, height } = map;
  const start = from.y * width + from.x;
  const version = mapVersion(map);
  const kept = regions.get(map);
  if (kept && kept.version === version && kept.objects === objects && kept.start === start) {
    return kept.region;
  }
  const grid = speedGrid(map, objects);
  const region = new Uint8Array(width * height);
  const stack = [start];
  region[start] = 1;
  while (stack.length > 0) {
    const node = stack.pop()!;
    const x = node % width;
    const y = (node - x) / width;
    for (let side = 0; side < 4; side++) {
      const [dx, dy] = STEPS[side]!;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (region[next] === 1 || grid[next] === 0) continue;
      region[next] = 1;
      stack.push(next);
    }
  }
  regions.set(map, { version, objects, start, region });
  return region;
}

/** Can one stand beside tile (x, y) on a tile of `region` (a bush is gathered from its side)? */
export function besideRegion(map: WorldMap, region: Uint8Array, x: number, y: number): boolean {
  const { width, height } = map;
  for (let side = 0; side < 4; side++) {
    const [dx, dy] = STEPS[side]!;
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && region[ny * width + nx] === 1) {
      return true;
    }
  }
  return false;
}

// --- Scratch memory -------------------------------------------------------------------------

/** Arrays of one size of map, reused by every search; a stamp marks what the current search set. */
interface Scratch {
  size: number;
  search: number;
  /** Stamp of the search that last touched the tile; g and parent are valid only with it. */
  seen: Uint32Array;
  closed: Uint32Array;
  g: Float64Array;
  parent: Int32Array;
  /** The heuristic of the tile for the search of `hStamp` (computed once per search, step 2.12). */
  hStamp: Uint32Array;
  h: Float64Array;
}

let scratch: Scratch | null = null;

function scratchFor(size: number): Scratch {
  if (scratch === null || scratch.size !== size || scratch.search >= 0xfffffff0) {
    scratch = {
      size,
      search: 0,
      seen: new Uint32Array(size),
      closed: new Uint32Array(size),
      g: new Float64Array(size),
      parent: new Int32Array(size),
      hStamp: new Uint32Array(size),
      h: new Float64Array(size),
    };
  }
  scratch.search += 1;
  return scratch;
}

/**
 * The open list: a binary heap of entries ordered by f, then h (closer to the target first),
 * then age — a total order, so ties never depend on the heap's inner workings. Entries live in
 * typed arrays that grow as needed and are kept between searches (step 2.12: speed).
 */
class OpenList {
  /** Entry ids in heap order. An entry id is its age: entries are numbered as they come. */
  private heap = new Int32Array(1024);
  private node = new Int32Array(1024);
  private f = new Float64Array(1024);
  private h = new Float64Array(1024);
  /** Entries in the heap. */
  size = 0;
  /** Entries pushed since `clear` (the next entry id). */
  private count = 0;

  clear(): void {
    this.size = 0;
    this.count = 0;
  }

  private grow(): void {
    const capacity = this.node.length * 2;
    const heap = new Int32Array(capacity);
    heap.set(this.heap);
    this.heap = heap;
    const node = new Int32Array(capacity);
    node.set(this.node);
    this.node = node;
    const f = new Float64Array(capacity);
    f.set(this.f);
    this.f = f;
    const h = new Float64Array(capacity);
    h.set(this.h);
    this.h = h;
  }

  private before(a: number, b: number): boolean {
    const f = this.f;
    const fa = f[a]!;
    const fb = f[b]!;
    if (fa !== fb) return fa < fb;
    const h = this.h;
    const ha = h[a]!;
    const hb = h[b]!;
    if (ha !== hb) return ha < hb;
    return a < b;
  }

  push(node: number, f: number, h: number): void {
    if (this.count >= this.node.length) this.grow();
    const entry = this.count;
    this.count += 1;
    this.node[entry] = node;
    this.f[entry] = f;
    this.h[entry] = h;
    const heap = this.heap;
    let i = this.size;
    this.size += 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.before(entry, heap[up]!)) break;
      heap[i] = heap[up]!;
      i = up;
    }
    heap[i] = entry;
  }

  pop(): number {
    const heap = this.heap;
    const top = heap[0]!;
    this.size -= 1;
    const size = this.size;
    const last = heap[size]!;
    if (size > 0) {
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        if (left >= size) break;
        const right = left + 1;
        const child = right < size && this.before(heap[right]!, heap[left]!) ? right : left;
        if (!this.before(heap[child]!, last)) break;
        heap[i] = heap[child]!;
        i = child;
      }
      heap[i] = last;
    }
    return this.node[top]!;
  }
}

const open = new OpenList();

/** Where a search ended up: the path to tile `end` (an index) and its cost. */
type SearchResult =
  | { ok: true; end: number; path: Tile[]; cost: number; explored: number }
  | { ok: false; reason: 'unreachable' | 'too_far'; explored: number };

/**
 * The search itself, shared by `findPath` and `findNearest`: from tile `from` over the passable
 * tiles (eight directions, no cutting corners, a step costs its length over the ground's speed)
 * until a tile for which `isGoal` holds is taken from the open list — the cheapest one, as long
 * as `heuristic` never overestimates (0 makes it Dijkstra's search). The starting tile is tested
 * too, but never checked for being passable: one may always leave the tile one stands on.
 */
function search(
  map: WorldMap,
  objects: MapObjects,
  from: Tile,
  isGoal: (node: number, x: number, y: number) => boolean,
  heuristic: (x: number, y: number) => number,
  limit: number,
  avoid: ((x: number, y: number) => boolean) | undefined,
  maxCost = Number.POSITIVE_INFINITY,
): SearchResult {
  const { width } = map;
  const s = scratchFor(map.width * map.height);
  const stamp = s.search;
  const { seen, closed, g: costs, parent, hStamp, h: guesses } = s;
  const grid = speedGrid(map, objects);
  const height = map.height;
  /** Speed of entering a tile (0 — blocked or outside the map). */
  const speedAt = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : grid[y * width + x]!;

  /** The heuristic of a tile, computed once per search: it is the same every time it is asked. */
  const hOf = (node: number, x: number, y: number): number => {
    if (hStamp[node] === stamp) return guesses[node]!;
    const h = heuristic(x, y);
    hStamp[node] = stamp;
    guesses[node] = h;
    return h;
  };
  const bounded = maxCost < Number.POSITIVE_INFINITY;

  const start = from.y * width + from.x;
  open.clear();
  seen[start] = stamp;
  costs[start] = 0;
  parent[start] = -1;
  const startH = hOf(start, from.x, from.y);
  open.push(start, startH, startH);
  let explored = 0;

  while (open.size > 0) {
    const node = open.pop();
    if (closed[node] === stamp) continue; // a stale entry: the tile was reached cheaper
    closed[node] = stamp;
    const x = node % width;
    const y = (node - x) / width;
    // Tiles come out in order of the least possible cost of a way through them (the heuristic
    // never overestimates): everything left is farther still.
    if (bounded && costs[node]! + hOf(node, x, y) > maxCost) {
      return { ok: false, reason: 'too_far', explored };
    }
    if (isGoal(node, x, y)) {
      const path: Tile[] = [];
      for (let at = node; at !== start; at = parent[at]!) {
        const px = at % width;
        path.push({ x: px, y: (at - px) / width });
      }
      path.reverse();
      return { ok: true, end: node, path, cost: costs[node]!, explored };
    }
    explored += 1;
    if (explored >= limit) return { ok: false, reason: 'too_far', explored };

    const g = costs[node]!;
    for (let side = 0; side < STEPS.length; side++) {
      const step = STEPS[side]!;
      const nx = x + step[0];
      const ny = y + step[1];
      const speed = speedAt(nx, ny);
      if (speed === 0) continue;
      const next = ny * width + nx;
      if (closed[next] === stamp) continue;
      const diagonal = step[0] !== 0 && step[1] !== 0;
      if (diagonal && (speedAt(nx, y) === 0 || speedAt(x, ny) === 0)) continue;
      const cost = g + (diagonal ? DIAGONAL : 1) / speed;
      if (seen[next] === stamp && costs[next]! <= cost) continue;
      if (avoid?.(nx, ny)) continue;
      seen[next] = stamp;
      costs[next] = cost;
      parent[next] = node;
      const h = hOf(next, nx, ny);
      open.push(next, cost + h, h);
    }
  }
  return { ok: false, reason: 'unreachable', explored };
}

/** So many tiles about the goal `isShutIn` looks at. */
const POCKET = 24;

/**
 * Is tile `to` shut in a little pocket (by water, trees, people) away from `from` (step 3.2)? Told by
 * going from it backwards: a pocket is over in a few tiles — instead of searching the whole land
 * about `from` in vain. Steps are the same both ways (`search`). False — not known.
 */
export function isShutIn(
  map: WorldMap,
  objects: MapObjects,
  to: Tile,
  from: Tile,
  avoid?: (x: number, y: number) => boolean,
): boolean {
  if (from.x === to.x && from.y === to.y) return false;
  const pocket: Tile[] = [to];
  for (let at = 0; at < pocket.length; at++) {
    const { x, y } = pocket[at]!;
    for (const [dx, dy] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (dx !== 0 && dy !== 0) {
        if (tileSpeed(map, objects, nx, y) === 0 || tileSpeed(map, objects, x, ny) === 0) continue;
      }
      if (nx === from.x && ny === from.y) return false;
      if (tileSpeed(map, objects, nx, ny) === 0 || avoid?.(nx, ny)) continue;
      if (pocket.some((tile) => tile.x === nx && tile.y === ny)) continue;
      if (pocket.length >= POCKET) return false;
      pocket.push({ x: nx, y: ny });
    }
  }
  return true;
}

/**
 * The cheapest path from tile `from` to tile `to` (A*, eight directions, no cutting corners).
 * The starting tile itself is never checked: one may always leave the tile one stands on.
 */
export function findPath(
  map: WorldMap,
  objects: MapObjects,
  from: Tile,
  to: Tile,
  options: PathOptions = {},
): PathResult {
  const limit = options.limit ?? DATA.balance.movement.pathSearchTiles;
  const avoid = options.avoid;
  if (from.x === to.x && from.y === to.y) return { ok: true, path: [], cost: 0, explored: 0 };
  if (tileSpeed(map, objects, to.x, to.y) === 0 || avoid?.(to.x, to.y)) {
    return { ok: false, reason: 'blocked', explored: 0 };
  }
  const fastest = fastestOn(map);
  const goal = to.y * map.width + to.x;
  const result = search(
    map,
    objects,
    from,
    (node) => node === goal,
    (x, y) => {
      const dx = Math.abs(x - to.x);
      const dy = Math.abs(y - to.y);
      const straight = Math.abs(dx - dy);
      return (straight + DIAGONAL * Math.min(dx, dy)) / fastest;
    },
    limit,
    avoid,
  );
  if (!result.ok) return result;
  return { ok: true, path: result.path, cost: result.cost, explored: result.explored };
}

export type NearestResult =
  | {
      ok: true;
      /** The tile found: the nearest one where `isGoal` holds. */
      tile: Tile;
      /** Tiles to step on to get there; empty if already there. */
      path: Tile[];
      /** Cost of the path, tiles of grass (as in `PathResult`). */
      cost: number;
      explored: number;
    }
  | { ok: false; reason: 'unreachable' | 'too_far'; explored: number };

/**
 * The nearest tile by path — from `from` — for which `isGoal(x, y)` holds, and the way there
 * (step 1.4: a spot by a bush with berries, by the water). One flood of the map in rings of
 * growing cost (Dijkstra's search, the same steps and costs as `findPath`), so the nearest of
 * many candidates costs one search, not one per candidate. The starting tile counts too. Ties go
 * by a fixed order: one map — one answer. Tiles of `avoid` are neither crossed nor found.
 */
export function findNearest(
  map: WorldMap,
  objects: MapObjects,
  from: Tile,
  isGoal: (x: number, y: number) => boolean,
  options: PathOptions = {},
): NearestResult {
  const limit = options.limit ?? DATA.balance.movement.pathSearchTiles;
  const towards = options.towards;
  const fastest = fastestOn(map);
  // Asked of every tile looked at (step 3.2): the targets lie flat in one array, x and y in turn.
  const targets = Int32Array.from(towards?.flatMap(({ x, y }) => [x, y]) ?? []);
  const { atLeast } = options;
  const heuristic =
    towards === undefined
      ? atLeast === undefined
        ? () => 0
        : (x: number, y: number) => atLeast(x, y) / fastest
      : (x: number, y: number) => {
          let least = Number.POSITIVE_INFINITY;
          for (let i = 0; i < targets.length; i += 2) {
            const dx = Math.abs(x - targets[i]!);
            const dy = Math.abs(y - targets[i + 1]!);
            const way = dx > dy ? dx - dy + DIAGONAL * dy : dy - dx + DIAGONAL * dx;
            if (way < least) least = way;
          }
          return least / fastest;
        };
  if (
    towards !== undefined &&
    towards.length <= 2 &&
    towards.every((tile) => isShutIn(map, objects, tile, from, options.avoid))
  ) {
    return { ok: false, reason: 'unreachable', explored: 0 };
  }
  const result = search(
    map,
    objects,
    from,
    (_node, x, y) => isGoal(x, y),
    heuristic,
    limit,
    options.avoid,
    options.maxCost,
  );
  if (!result.ok) return result;
  const x = result.end % map.width;
  return {
    ok: true,
    tile: { x, y: (result.end - x) / map.width },
    path: result.path,
    cost: result.cost,
    explored: result.explored,
  };
}
