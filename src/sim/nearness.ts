/**
 * How near a source may be at best — told without searching the map (step 3.2: speed). Most
 * searches for a meal or a drink used to end in «not worth the way»: now a mind first asks for the
 * least the way could cost, over open ground, and searches only if even that is worth it. No path is
 * shorter, so nothing worth taking is missed.
 *
 * The straight way to the nearest water is one table for everybody: worked out once for a map (two
 * passes over it) and kept until its layers change (`touchMap`, ./map.ts), outside the world.
 */
import { isFood } from './items.ts';
import { isWater, mapVersion, type WorldMap } from './map.ts';
import { believedFood } from './memory.ts';
import type { Meal } from './needs.ts';
import { DIAGONAL, leastCost, type Tile } from './path.ts';
import type { Villager } from './villagers.ts';
import type { World } from './world.ts';

const tables = new WeakMap<WorldMap, { version: number; ways: Float64Array }>();

/** Tiles of the straight way (sides and diagonals) from every tile of the map to the nearest water. */
function waterWays(map: WorldMap): Float64Array {
  const version = mapVersion(map);
  const kept = tables.get(map);
  if (kept && kept.version === version) return kept.ways;
  const { width, height } = map;
  const ways = new Float64Array(width * height).fill(Number.POSITIVE_INFINITY);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (isWater(map, x, y)) ways[y * width + x] = 0;
  }
  const relax = (index: number, x: number, y: number, step: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const way = ways[y * width + x]! + step;
    if (way < ways[index]!) ways[index] = way;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      relax(index, x - 1, y, 1);
      relax(index, x, y - 1, 1);
      relax(index, x - 1, y - 1, DIAGONAL);
      relax(index, x + 1, y - 1, DIAGONAL);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const index = y * width + x;
      relax(index, x + 1, y, 1);
      relax(index, x, y + 1, 1);
      relax(index, x + 1, y + 1, DIAGONAL);
      relax(index, x - 1, y + 1, DIAGONAL);
    }
  }
  tables.set(map, { version, ways });
  return ways;
}

/** The straight way from any tile to a tile beside the nearest water: a guide of a search for it. */
export function towardsWater(map: WorldMap): (x: number, y: number) => number {
  const ways = waterWays(map);
  const { width } = map;
  return (x, y) => Math.max(0, ways[y * width + x]! - 1);
}

/**
 * The least the way of `villager` to its next meal or drink can cost (as `cost` of a path):
 * beside the nearest water; beside the nearest bush it believes in or at the nearest food of the store.
 */
export function leastWayTo(world: World, villager: Villager, need: Meal): number {
  if (need === 'water') {
    const way = towardsWater(world.map)(villager.x, villager.y);
    return leastCost(world.map, { x: 0, y: 0 }, { x: way, y: 0 });
  }
  let least = Number.POSITIVE_INFINITY;
  const from: Tile = villager;
  // One picks from beside a bush: a step nearer (over the fastest ground).
  const step = leastCost(world.map, { x: 0, y: 0 }, { x: 1, y: 0 });
  for (const bush of believedFood(world, villager)) {
    least = Math.min(least, Math.max(0, leastCost(world.map, from, bush) - step));
  }
  for (const item of world.items.list) {
    if (item.place !== 'pile' || !isFood(item.resource)) continue;
    least = Math.min(least, leastCost(world.map, from, item));
  }
  return least;
}
