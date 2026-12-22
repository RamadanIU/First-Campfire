/**
 * The dead and their graves (step 2.8, GDD §4.3: «тело несут к месту погребения, семья и друзья
 * собираются, могила с камнем; кладбище хранит имена — по нему можно читать историю»).
 *
 *   - The archive of the dead (`world.dead.list`, in the order of death): what the living keep of
 *     one who died — its profile (name, sex, years, kin, memory), genes, character and skills, when
 *     and of what it died — and where its body is (`rest`). The card of a dead villager and the
 *     grave read from here (src/ui/hud.ts); the journal is not needed for it (step 2.10 decides
 *     what the journal keeps).
 *   - Its close ones (`close`), fixed at the death: the kin (mother, father, spouse, children) and
 *     the friends (relation ≥ `burial.friendRelation` — the relations of the dead are forgotten
 *     right after, ./profile.ts). They see it off and visit its grave.
 *   - The body lies where it died (`lying`) till an adult carries it (`carried`, the villager's
 *     `bearing`) to a plot of the burial ground, lays it down and covers it (`burying`); then a
 *     grave — the map object `grave` with a stone — stands there (`buried`). The minds
 *     (./minds.ts `bury`, `mourn`, `visit`) and the actions (./villagers.ts `lift`, `bury`, `mourn`)
 *     do it; one who stops carrying (a pressing need, death) lays the body down where it stands.
 *   - The burial ground (`world.dead.ground`) is chosen at the first burial: outside the camp,
 *     `burial.groundTiles` from its middle, where `burial.groundRoom` of the 25 tiles around are
 *     free land, the nearest such by the way from the camp. Plots go in rows `burial.plotStep`
 *     apart around it, the nearest free first.
 *   - A grave is fresh earth for `burial.freshDays`, then grows over with grass (`burialSystem`). One
 *     may step over it (data/objects.json: walkable — rows of graves never cut a way off), but no one
 *     stands on it, nothing is laid on it.
 */
import { DATA } from '../data/index.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import type { DeathReason } from './events.ts';
import { isAdult, isNearTerm } from './family.ts';
import type { Genome } from './genetics.ts';
import { inside } from './map.ts';
import { defOf, findObject, objectAt, placeObject, removeObject } from './objects.ts';
import { findNearest, type Tile, tileSpeed } from './path.ts';
import { isKin, type Memory } from './profile.ts';
import type { Skills } from './skills.ts';
import { relationOf } from './social.ts';
import type { Character } from './traits.ts';
import {
  findVillager,
  freeTileNear,
  isCarried,
  isGoalOfAnother,
  isTaken,
  occupancyFor,
  type Sex,
  type Villager,
} from './villagers.ts';
import { isWorkshopTile } from './workshop.ts';
import type { System, World } from './world.ts';

/**
 * Where the body of one who died is: lying on a tile; carried by villager `by` to the plot (x, y);
 * being laid in the earth of plot (x, y) by `by`; buried there — under grave object `grave` since `tick`.
 */
export type Rest =
  | { kind: 'lying'; x: number; y: number }
  | { kind: 'carried'; by: number; x: number; y: number }
  | { kind: 'burying'; by: number; x: number; y: number }
  | { kind: 'buried'; x: number; y: number; grave: number; tick: number };

/** One who died: what the living keep of it (see the comment at the top). */
export interface Deceased {
  id: number;
  name: string;
  sex: Sex;
  born: number;
  birthplace: Tile;
  mother: number | null;
  father: number | null;
  spouse: number | null;
  children: number[];
  memories: Memory[];
  /** Its generation and when it came from outside (step 2.9, as `Villager`). */
  generation: number;
  came: number | null;
  genes: Genome;
  character: Character;
  skills: Skills;
  /** The tick of its death. */
  died: number;
  reason: DeathReason;
  /** The journal event of its death. */
  event: number;
  /** Its kin and friends at its death, by ids in order: they see it off and visit its grave. */
  close: number[];
  rest: Rest;
}

/** The dead of the world and their burial ground. */
export interface Dead {
  /** Every one who died, in the order of death. */
  list: Deceased[];
  /** The middle of the burial ground; null — not chosen yet (no one was buried). */
  ground: Tile | null;
}

export function createDead(): Dead {
  return { list: [], ground: null };
}

/** One who died, by its villager id. */
export function findDeceased(world: World, id: number): Deceased | undefined {
  return world.dead.list.find((dead) => dead.id === id);
}

/** Kin or friend of villager `villager` at the death of `of` (alive then) — sorted ids. */
function closeOnes(world: World, of: Villager): number[] {
  const { friendRelation } = DATA.balance.burial;
  const close: number[] = [];
  for (const other of world.villagers.list) {
    if (other.id === of.id) continue;
    const relation = relationOf(world, of.id, other.id);
    if (
      isKin(of, other.id) ||
      isKin(other, of.id) ||
      (relation && relation.value >= friendRelation)
    ) {
      close.push(other.id);
    }
  }
  return close;
}

/**
 * Keep the dead villager in the archive (called as it dies, before it leaves the world — ./life.ts
 * `killVillager`): its body lies where it was — an infant in a sling, where its carrier is.
 */
export function archive(world: World, villager: Villager, reason: DeathReason, event: number) {
  const carrier =
    isCarried(villager) && villager.carrier !== null
      ? findVillager(world, villager.carrier)
      : undefined;
  // Out of a shelter (step 3.3) it has been carried already.
  const at = carrier && carrier.inside === null ? carrier : villager;
  world.dead.list.push({
    id: villager.id,
    name: villager.name,
    sex: villager.sex,
    born: villager.born,
    birthplace: { ...villager.birthplace },
    mother: villager.mother,
    father: villager.father,
    spouse: villager.spouse,
    children: [...villager.children],
    memories: villager.memories.map((memory) => ({ ...memory })),
    generation: villager.generation,
    came: villager.came,
    genes: structuredClone(villager.genes),
    character: structuredClone(villager.character),
    skills: structuredClone(villager.skills),
    died: world.tick,
    reason,
    event,
    close: closeOnes(world, villager),
    rest: { kind: 'lying', x: at.x, y: at.y },
  });
}

/** Whole years one who died lived. */
export function yearsLived(dead: Pick<Deceased, 'born' | 'died'>): number {
  return Math.max(0, Math.floor((dead.died - dead.born) / TICKS_PER_YEAR));
}

/** Bodies lying unburied (no one carries them), in the order of death. */
export function unburied(world: World): Deceased[] {
  return world.dead.list.filter((dead) => dead.rest.kind === 'lying');
}

/** Is any body lying unburied? */
export function anyUnburied(world: World): boolean {
  return world.dead.list.some((dead) => dead.rest.kind === 'lying');
}

/**
 * Can `villager` carry and bury the dead: a grown-up, not near her term, not carrying another body?
 * One with an infant in the sling can too (a widow may be the only grown-up left), but is less keen
 * (./minds.ts `buryWorth`).
 */
export function canBury(world: World, villager: Villager): boolean {
  return isAdult(world, villager) && !isNearTerm(villager, world.tick) && villager.bearing === null;
}

/** The body villager `villager` carries, if any. */
export function bodyOf(world: World, villager: Villager): Deceased | undefined {
  return villager.bearing === null ? undefined : findDeceased(world, villager.bearing);
}

/** The bearer lays the body down on the tile it stands on (stopped carrying it, or died). */
export function layDown(world: World, villager: Villager): void {
  const dead = bodyOf(world, villager);
  villager.bearing = null;
  if (dead && dead.rest.kind !== 'buried')
    dead.rest = { kind: 'lying', x: villager.x, y: villager.y };
}

/** The bearer takes up the body of `dead` (it is carried towards no plot yet). */
export function takeUp(villager: Villager, dead: Deceased): void {
  villager.bearing = dead.id;
  dead.rest = { kind: 'carried', by: villager.id, x: villager.x, y: villager.y };
}

/**
 * Free land with nothing standing on it (a low decoration — flowers, tall grass — may be trampled;
 * a grave may not: one may step over it, but no one is laid on another).
 */
function isOpen(world: World, x: number, y: number): boolean {
  const { map, objects } = world;
  if (!inside(map, x, y) || tileSpeed(map, objects, x, y) <= 0) return false;
  // Step 3.1: no graves in the workshop.
  if (isWorkshopTile(world, x, y)) return false;
  const object = objectAt(map, objects, x, y);
  if (object === undefined) return true;
  return object.def !== 'grave' && defOf(object).walkable && defOf(object).harvest === null;
}

/** How many of the 25 tiles around (x, y) are open land: room for graves. */
function roomAround(world: World, x: number, y: number): number {
  let room = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) if (isOpen(world, x + dx, y + dy)) room++;
  }
  return room;
}

/**
 * Choose the burial ground (see the comment at the top): the nearest by the way from the camp of
 * the tiles `burial.groundTiles` from its middle with room enough; with less room if there is none.
 */
export function chooseGround(world: World): Tile | null {
  const { groundTiles, groundRoom } = DATA.balance.burial;
  const { camp, map, objects } = world;
  const start = freeTileNear(world, camp.x, camp.y);
  if (!start) return null;
  const min2 = groundTiles.min * groundTiles.min;
  const max2 = groundTiles.max * groundTiles.max;
  for (let room = groundRoom; room >= 1; room = room > 9 ? room - 4 : room - 1) {
    const found = findNearest(map, objects, start, (x, y) => {
      const dx = x - camp.x;
      const dy = y - camp.y;
      const d2 = dx * dx + dy * dy;
      return d2 >= min2 && d2 <= max2 && isOpen(world, x, y) && roomAround(world, x, y) >= room;
    });
    if (found.ok) return found.tile;
  }
  return null;
}

/**
 * Would one standing (dx, dy) from a grave hide it from the viewer: right below it, a figure's
 * height (24 px — a tile and a half) covers the grave.
 */
function hides(dx: number, dy: number): boolean {
  return dx === 0 && dy > 0 && dy <= 2;
}

/** Offsets of the plots around the middle of the burial ground, the nearest first. */
const PLOT_RINGS = 6;
let plotOffsets: Tile[] | null = null;
function offsets(): Tile[] {
  if (plotOffsets) return plotOffsets;
  const out: Tile[] = [];
  for (let j = -PLOT_RINGS; j <= PLOT_RINGS; j++) {
    for (let i = -PLOT_RINGS; i <= PLOT_RINGS; i++) out.push({ x: i, y: j });
  }
  out.sort((a, b) => a.x * a.x + a.y * a.y - (b.x * b.x + b.y * b.y) || a.y - b.y || a.x - b.x);
  plotOffsets = out;
  return out;
}

/** Is (x, y) a plot another body is carried or laid to? */
function isPlotOfAnother(world: World, x: number, y: number, self: Deceased): boolean {
  return world.dead.list.some(
    (dead) =>
      dead !== self &&
      (dead.rest.kind === 'carried' || dead.rest.kind === 'burying') &&
      dead.rest.x === x &&
      dead.rest.y === y,
  );
}

/** The four sides of a tile, the one below (in front of the stone) first. */
const SIDES = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
] as const;

/** A tile to stand on beside (x, y) (four sides), if any. */
function hasSide(world: World, x: number, y: number): boolean {
  for (const [dx, dy] of SIDES) {
    if (
      isOpen(world, x + dx, y + dy) &&
      objectAt(world.map, world.objects, x + dx, y + dy) === undefined
    )
      return true;
  }
  return false;
}

/**
 * Can the body of `dead` be laid in the earth of (x, y): open land in the open (`inTheOpen`), no one
 * standing there, no other body lying there or going there, a side to stand on, outside the camp.
 */
export function isPlot(world: World, x: number, y: number, dead: Deceased): boolean {
  // Outside the camp: no nearer to its middle than the burial ground itself, less a tile.
  const near = DATA.balance.burial.groundTiles.min - 1;
  const dx = x - world.camp.x;
  const dy = y - world.camp.y;
  if (dx * dx + dy * dy < near * near) return false;
  if (!isOpen(world, x, y) || isTaken(world, x, y)) return false;
  if (isPlotOfAnother(world, x, y, dead)) return false;
  const lying = world.dead.list.some(
    (other) =>
      other !== dead && other.rest.kind === 'lying' && other.rest.x === x && other.rest.y === y,
  );
  return !lying && hasSide(world, x, y) && inTheOpen(world, x, y);
}

/**
 * Is (x, y) in the open: no tree, bush or boulder beside it, nor two tiles below it (a crown there
 * would hide the grave and those who stand at it). Graves beside it do not count.
 */
function inTheOpen(world: World, x: number, y: number): boolean {
  const { map, objects } = world;
  for (let dy = -1; dy <= 2; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dy === 2 && dx !== 0) continue;
      const object = objectAt(map, objects, x + dx, y + dy);
      if (object && !defOf(object).walkable && object.def !== 'grave') return false;
    }
  }
  return true;
}

/** How many of the nearest free plots a bearer considers (the one it reaches first is taken). */
const PLOTS_TRIED = 8;

/** The nearest free plots around the burial ground, in order (the ground is chosen now if none yet). */
export function plotsFor(world: World, dead: Deceased, most = PLOTS_TRIED): Tile[] {
  world.dead.ground ??= chooseGround(world);
  const ground = world.dead.ground;
  if (!ground) return [];
  const step = DATA.balance.burial.plotStep;
  const plots: Tile[] = [];
  for (const offset of offsets()) {
    const x = ground.x + offset.x * step;
    const y = ground.y + offset.y * step;
    if (isPlot(world, x, y, dead)) plots.push({ x, y });
    if (plots.length >= most) break;
  }
  return plots;
}

/**
 * Where `villager` carries the body of `dead`: of the nearest free plots (`plotsFor`) the one beside
 * which it can stand and that it reaches first — the plot, the tile beside it and the way there. If
 * it can reach none of them (across the water) or the ground is full, the free plot of the same rows
 * it reaches first within `burial.groundSpread` of the middle of the ground — the burial ground grows.
 * Null — no plot it can reach.
 */
export function plotFor(
  world: World,
  villager: Villager,
  dead: Deceased,
): { plot: Tile; goal: Tile; path: Tile[]; cost: number } | null {
  return wayToPlot(world, villager, plotsFor(world, dead)) ?? anyPlot(world, villager, dead);
}

/** Beside a free plot of the rows of the ground, reached first (see `plotFor`). */
function anyPlot(
  world: World,
  villager: Villager,
  dead: Deceased,
): { plot: Tile; goal: Tile; path: Tile[]; cost: number } | null {
  const ground = world.dead.ground;
  if (!ground) return null;
  const { plotStep, groundSpread } = DATA.balance.burial;
  const isPlotHere = (x: number, y: number) =>
    (x - ground.x) % plotStep === 0 &&
    (y - ground.y) % plotStep === 0 &&
    Math.max(Math.abs(x - ground.x), Math.abs(y - ground.y)) <= groundSpread &&
    isPlot(world, x, y, dead);
  const plotBeside = (x: number, y: number): Tile | null => {
    if (objectAt(world.map, world.objects, x, y) !== undefined) return null;
    if (isGoalOfAnother(world, { x, y }, villager)) return null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx === 0 && dy === 0) || hides(-dx, -dy)) continue;
        if (isPlotHere(x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
    }
    return null;
  };
  const result = findNearest(
    world.map,
    world.objects,
    { x: villager.x, y: villager.y },
    (x, y) => plotBeside(x, y) !== null,
    { avoid: (x: number, y: number) => isTaken(world, x, y, villager) },
  );
  if (!result.ok) return null;
  const plot = plotBeside(result.tile.x, result.tile.y)!;
  return { plot, goal: result.tile, path: result.path, cost: result.cost };
}

/** Of `plots`, the one `villager` reaches first standing beside it, and the way there; null — none. */
function wayToPlot(
  world: World,
  villager: Villager,
  plots: readonly Tile[],
): { plot: Tile; goal: Tile; path: Tile[]; cost: number } | null {
  if (plots.length === 0) return null;
  const { map, objects } = world;
  const beside = (plot: Tile, x: number, y: number) =>
    Math.max(Math.abs(x - plot.x), Math.abs(y - plot.y)) === 1;
  const sides: Tile[] = [];
  for (const plot of plots) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = plot.x + dx;
        const y = plot.y + dy;
        if ((dx === 0 && dy === 0) || hides(dx, dy) || !isOpen(world, x, y)) continue;
        if (objectAt(map, objects, x, y) !== undefined || isTaken(world, x, y, villager)) continue;
        if (isGoalOfAnother(world, { x, y }, villager)) continue;
        if (plots.some((other) => other.x === x && other.y === y)) continue;
        sides.push({ x, y });
      }
    }
  }
  const isSide = (x: number, y: number) => sides.some((tile) => tile.x === x && tile.y === y);
  const result =
    isSide(villager.x, villager.y) && villager.toX === villager.x && villager.toY === villager.y
      ? { ok: true as const, tile: { x: villager.x, y: villager.y }, path: [], cost: 0 }
      : findNearest(map, objects, { x: villager.x, y: villager.y }, isSide, {
          avoid: occupancyFor(world, villager).taken,
          towards: sides,
        });
  if (!result.ok) return null;
  const plot = plots.find((one) => beside(one, result.tile.x, result.tile.y))!;
  return { plot, goal: result.tile, path: result.path, cost: result.cost };
}

/**
 * The body is in the earth: a grave on (x, y) (a low decoration there is trampled), the body buried
 * under it. Returns the grave.
 */
export function makeGrave(world: World, dead: Deceased, x: number, y: number): number {
  const there = objectAt(world.map, world.objects, x, y);
  if (there) removeObject(world.map, world.objects, there.id);
  const grave = placeObject(world.map, world.objects, 'grave', x, y);
  dead.rest = { kind: 'buried', x, y, grave: grave.id, tick: world.tick };
  return grave.id;
}

/** The one buried in the grave on tile (x, y), if any (the card of the dead opens from it). */
export function buriedAt(world: World, x: number, y: number): Deceased | undefined {
  return world.dead.list.find(
    (dead) => dead.rest.kind === 'buried' && dead.rest.x === x && dead.rest.y === y,
  );
}

/** How close `villager` was to `dead`: kin, a friend, or not close. */
export function closeness(villager: Villager, dead: Deceased): 'kin' | 'friend' | null {
  if (!dead.close.includes(villager.id)) return null;
  return isKin(villager, dead.id) ? 'kin' : 'friend';
}

/**
 * A funeral `villager` would see: the body of one close to it carried to its plot or being laid in
 * the earth (the plot is known), the first in the order of death.
 */
export function funeralFor(world: World, villager: Villager): Deceased | undefined {
  return world.dead.list.find(
    (dead) =>
      (dead.rest.kind === 'carried' || dead.rest.kind === 'burying') &&
      dead.rest.by !== villager.id &&
      dead.close.includes(villager.id),
  );
}

/**
 * How much `villager` wants to visit the grave of `dead` (× the worth of a stroll): `burial.visitKin`
 * or `visitFriend` the first year, fading to × `visitFloor` of it over `visitYears`; 0 — not close.
 */
export function visitFactor(world: World, villager: Villager, dead: Deceased): number {
  const close = closeness(villager, dead);
  if (close === null || dead.rest.kind !== 'buried') return 0;
  const { visitKin, visitFriend, visitYears, visitFloor } = DATA.balance.burial;
  const base = close === 'kin' ? visitKin : visitFriend;
  const years = (world.tick - dead.died) / TICKS_PER_YEAR - 1;
  if (years <= 0) return base;
  const fade = visitYears > 0 ? Math.min(1, years / visitYears) : 1;
  return base * (1 - fade * (1 - visitFloor));
}

/** The grave `villager` most wants to visit and how much (null — none of its close ones lies in one). */
export function graveToVisit(
  world: World,
  villager: Villager,
): { dead: Deceased; factor: number } | null {
  let best: { dead: Deceased; factor: number } | null = null;
  for (const dead of world.dead.list) {
    if (dead.rest.kind !== 'buried') continue;
    const factor = visitFactor(world, villager, dead);
    if (factor > 0 && (!best || factor > best.factor)) best = { dead, factor };
  }
  return best;
}

/**
 * Where `villager` stands at the grave (or plot) on (x, y): a free tile in the rings around it, the
 * nearest ring first (not right below it — that would hide it), within `rings` and `maxCost`; null —
 * none.
 */
export function spotNear(
  world: World,
  villager: Villager,
  at: Tile,
  rings: number,
  maxCost?: number,
): { goal: Tile; path: Tile[]; cost: number } | null {
  const { map, objects } = world;
  const spot = (x: number, y: number) =>
    inside(map, x, y) &&
    (x !== at.x || y !== at.y) &&
    !hides(x - at.x, y - at.y) &&
    (x !== world.camp.x || y !== world.camp.y) &&
    tileSpeed(map, objects, x, y) > 0 &&
    objectAt(map, objects, x, y) === undefined &&
    !isTaken(world, x, y, villager) &&
    !isGoalOfAnother(world, { x, y }, villager);
  for (let ring = 1; ring <= rings; ring++) {
    const tiles: Tile[] = [];
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        if (spot(at.x + dx, at.y + dy)) tiles.push({ x: at.x + dx, y: at.y + dy });
      }
    }
    if (tiles.length === 0) continue;
    const here = tiles.find((tile) => tile.x === villager.x && tile.y === villager.y);
    if (here && villager.toX === villager.x && villager.toY === villager.y) {
      return { goal: here, path: [], cost: 0 };
    }
    const result = findNearest(
      map,
      objects,
      { x: villager.x, y: villager.y },
      (x, y) => tiles.some((tile) => tile.x === x && tile.y === y),
      {
        avoid: occupancyFor(world, villager).taken,
        ...(maxCost === undefined ? {} : { maxCost }),
        towards: tiles,
      },
    );
    if (result.ok) return { goal: result.tile, path: result.path, cost: result.cost };
  }
  return null;
}

/** The grave of `dead` as a map object (it is there while the grave stands). */
export function graveObject(world: World, dead: Deceased) {
  return dead.rest.kind === 'buried' ? findObject(world.objects, dead.rest.grave) : undefined;
}

/** Once a day: a fresh grave of `burial.freshDays` grows over with grass. */
export const burialSystem: System = {
  id: 'burial',
  step(world) {
    if (world.tick % DATA.balance.time.ticksPerDay !== 0) return;
    const fresh = DATA.balance.burial.freshDays * DATA.balance.time.ticksPerDay;
    for (const dead of world.dead.list) {
      if (dead.rest.kind !== 'buried' || world.tick - dead.rest.tick < fresh) continue;
      const grave = graveObject(world, dead);
      if (grave && grave.state === 'fresh') grave.state = 'old';
    }
  },
};
