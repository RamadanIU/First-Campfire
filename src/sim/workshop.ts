/**
 * The workshop on the ground (step 3.1, GDD §7.4): a flat place 5×5 beside the camp. In its middle
 * lies a hide with a flat stone (the object `workshop`, laid when it is first needed); those who
 * make things squat on the eight tiles around it, facing it; on the outer ring lie raw materials
 * and things made for others. Nothing else is put there.
 *
 *   s s s s s     s — store of the workshop (the outer ring)
 *   s o o o s     o — a place to work at
 *   s o W o s     W — the hide with the stone (`camp.workshop`)
 *   s o o o s
 *   s s s s s
 *
 * Where it is — `craft.workshopOffset` from the middle of the camp, or the flat place nearest to
 * it; a map without one has no workshop (tests' small maps) and nobody makes anything there.
 */
import { DATA } from '../data/index.ts';
import type { WorldMap } from './map.ts';
import { inside } from './map.ts';
import { type MapObjects, objectAt, placeObject } from './objects.ts';
import { reachableFrom, type Tile, tileSpeed } from './path.ts';
import type { World } from './world.ts';

/** Id of the workshop's record in data/objects.json. */
const WORKSHOP = 'workshop';
/** The outer ring of the place: where things lie. */
const RING = 2;
/**
 * How flat the place must be — free benches (of 8) and free tiles of the ring (of 16): a fully open
 * one is looked for first, then, in a thicket or by the water, one just good enough.
 */
const FLATNESS = [
  { benches: 8, shelves: 10 },
  { benches: 5, shelves: 6 },
] as const;

/** The places to work at, from the workshop's middle: the sides first, then the corners. */
export const BENCHES: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, 1],
  [0, -1],
  [-1, 1],
  [1, 1],
  [-1, -1],
  [1, -1],
];

/** Tiles of the ring in the order they fill: by the sides, then above and below, the corners last. */
const SHELVES: readonly (readonly [number, number])[] = [
  [-2, 0],
  [2, 0],
  [-2, -1],
  [2, -1],
  [-2, 1],
  [2, 1],
  [0, -2],
  [-1, -2],
  [1, -2],
  [0, 2],
  [-1, 2],
  [1, 2],
  [-2, -2],
  [2, -2],
  [-2, 2],
  [2, 2],
];

/** Raw materials and things of the recipes: they are kept at the workshop. */
const KEPT: ReadonlySet<string> = new Set(
  DATA.recipes.records.flatMap((recipe) => [
    recipe.product,
    ...recipe.needs.map((need) => need.resource),
  ]),
);

/** Is `resource` kept at the workshop of this world (it has one, and a recipe uses or makes it)? */
export function isKeptAtWorkshop(world: World, resource: string): boolean {
  return world.camp.workshop !== null && KEPT.has(resource);
}

/** How far (x, y) is from the workshop's middle, rings of tiles; none — infinity. */
function ringOf(world: World, x: number, y: number): number {
  const place = world.camp.workshop;
  if (place === null) return Number.POSITIVE_INFINITY;
  return Math.max(Math.abs(x - place.x), Math.abs(y - place.y));
}

/** Is (x, y) a tile of the workshop: a place to work at, or of its store? */
export function isWorkshopTile(world: World, x: number, y: number): boolean {
  return ringOf(world, x, y) <= RING;
}

/** Is (x, y) on the ring where the workshop's things lie? */
export function isShelf(world: World, x: number, y: number): boolean {
  return ringOf(world, x, y) === RING;
}

/** Can things lie on (x, y): land one can walk on, no object there. */
function isFlat(map: WorldMap, objects: MapObjects, x: number, y: number): boolean {
  return (
    inside(map, x, y) &&
    tileSpeed(map, objects, x, y) > 0 &&
    objectAt(map, objects, x, y) === undefined
  );
}

/** The tiles of the workshop's store that can hold things, in the order they fill. */
export function shelves(world: World): Tile[] {
  const place = world.camp.workshop;
  if (place === null) return [];
  return SHELVES.map(([dx, dy]) => ({ x: place.x + dx, y: place.y + dy })).filter((tile) =>
    isFlat(world.map, world.objects, tile.x, tile.y),
  );
}

/**
 * The place of the workshop of a new camp with its fire at `middle`: the nearest to
 * `craft.workshopOffset` of the flat places (`FLATNESS`) clear of
 * the fire's circle, the pile and the store (`keepOff` — their middles, `apart` — how far to keep),
 * reachable, within `craft.workshopReach` of the fire. Null — none.
 */
export function chooseWorkshop(
  map: WorldMap,
  objects: MapObjects,
  middle: Tile,
  keepOff: readonly Tile[],
  apart: number,
): Tile | null {
  const { workshopOffset, workshopReach } = DATA.balance.craft;
  const region = reachableFrom(map, objects, middle);
  const wanted = { x: middle.x + workshopOffset.x, y: middle.y + workshopOffset.y };
  const clear = DATA.balance.fire.nearTiles + RING + 1;
  /** The nearest to the wanted tile that passes `test`, within the reach. */
  const nearest = (test: (x: number, y: number) => boolean): Tile | null => {
    let best: Tile | null = null;
    let least = Number.POSITIVE_INFINITY;
    for (let y = middle.y - workshopReach; y <= middle.y + workshopReach; y++) {
      for (let x = middle.x - workshopReach; x <= middle.x + workshopReach; x++) {
        const far = (x - wanted.x) * (x - wanted.x) + (y - wanted.y) * (y - wanted.y);
        if (far >= least || !inside(map, x, y) || !test(x, y)) continue;
        best = { x, y };
        least = far;
      }
    }
    return best;
  };
  const flat = (tiles: readonly (readonly [number, number])[], x: number, y: number) =>
    tiles.filter(([dx, dy]) => isFlat(map, objects, x + dx, y + dy)).length;
  for (const least of FLATNESS) {
    const place = nearest(
      (x, y) =>
        region[y * map.width + x] === 1 &&
        Math.max(Math.abs(x - middle.x), Math.abs(y - middle.y)) >= clear &&
        keepOff.every((tile) => Math.max(Math.abs(x - tile.x), Math.abs(y - tile.y)) > apart) &&
        isFlat(map, objects, x, y) &&
        flat(BENCHES, x, y) >= least.benches &&
        flat(SHELVES, x, y) >= least.shelves,
    );
    if (place) return place;
  }
  return null;
}

/** Lay the hide and the stone in the middle of the workshop, if not yet: it is in use now. */
export function openWorkshop(world: World): void {
  const place = world.camp.workshop;
  if (place === null || objectAt(world.map, world.objects, place.x, place.y) !== undefined) return;
  placeObject(world.map, world.objects, WORKSHOP, place.x, place.y);
}
