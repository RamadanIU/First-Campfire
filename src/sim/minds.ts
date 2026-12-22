/**
 * The mind of a villager, level 1 of GDD §2.3 (steps 1.4–1.8): what to do now — rest and stroll
 * near home, sleep, eat, drink, work — and how firmly to hold on to what it has begun.
 *
 *   - Every activity is a description (`ACTIVITY`): the need behind it, its utility, how its plan
 *     holds on, and the plan itself — a few steps («walk to the branches → pick them up → gather
 *     more → carry them to the pile → put them down»). ./villagers.ts carries the plans out.
 *   - Utility = need × availability × character × context (GDD §2.3): the need is urgency²
 *     (./needs.ts — 1 when the scale is at zero), squared so that the slightly hungry stay put and
 *     the very hungry drop everything; availability is 1 next to the source and ½ on a path of
 *     `ai.halfAvailabilityTiles` tiles of grass — nearer sources win; character — what the
 *     villager's traits put on it (step 2.6, ./traits.ts: a hard worker works more); context — the phase of the day for sleep; the family (step 2.3,
 *     ./family.ts `workFactor`) — work at half with an infant in arms, no heavy work near one's term. Rest has a constant
 *     utility, `ai.restUtility`; work — `ai.haulUtility`.
 *   - A little randomness keeps the two from acting like robots: every option's utility is
 *     multiplied by 1 ± `ai.jitterPercent` %, one draw per option from the stream `minds`, always
 *     the same number of draws whatever is chosen.
 *   - Finding a source costs a search of the map (./path.ts `findNearest`), so an activity is
 *     looked into only if its best possible utility (availability 1) could beat the best found so
 *     far — a fed villager never searches at all — and only as far as a source could still win
 *     (`reachFor`). A search in vain (nothing anywhere, or nothing near enough) is not repeated for
 *     `ai.retryTicks` (work — `ai.workRetryTicks`): needs change slowly.
 *   - Precaution: before a trip, if another need would fall below `ai.reservePoints` by the time
 *     the villager is back (there and back, plus the meal) and there is room to top it up, that
 *     need is met first — one drinks before walking far for berries.
 *   - Hysteresis (step 1.8): a villager thinks over its plan every `ai.thinkTicks` whatever it is
 *     doing (`reconsider`). A begun meal, drink or work (`firm`) is broken off only for an option
 *     better than its hold by `ai.keepMargin` — the hold is the utility it was chosen with, or its
 *     need now if that grew: the slightly hungry carry their load home, the very hungry drop it
 *     (it stays on the ground) and go to eat. Sleep holds on by the wish to sleep now plus a little
 *     (`ai.sleepHold`); rest gives way to anything better; the observer's order is not thought
 *     over.
 *   - Every decision goes to the villager's journal of decisions (`Decision`, the last
 *     `ai.logSize`): the options with their scores, the plan given up and the bar it set — any act
 *     can be explained by it (the debug view `debug=mind`).
 *
 * Work (step 1.7): carrying things lying loose to the pile at the camp — `ai.haulUtility` ×
 * availability of the nearest loose item whose resource has room in the pile. It beats rest, so
 * free time goes to work, and loses to a pressing need. The need of wood (step 1.9) makes it worth
 * more while the pile holds less than `fire.woodReserve` branches. In the cold (step 1.10) one does
 * not go farther for work than one's warmth lasts there and back (`coldReach`).
 *
 * The fire (step 1.9, ./fire.ts): `kindle` — light it when it does not burn and the pile holds
 * branches enough (worth more than work); `stoke` — feed it, the more urgent the less wood is left
 * in it, more so in the evening (it has to last the night); one villager at a time tends it. Both
 * take wood from the pile, carry it to the fire and put it in; in the evening the fire is fed to
 * last the night, and whoever comes home late feeds it before lying down (step 3.6, `bankFire`).
 * `sit` — in the evening sit at the
 * burning fire, facing it (leisure: a begun meal, drink or work is not broken off for it, and
 * work that would last into the evening is worth less, `fire.eveningWork`); at night sleep wins, and one goes to sleep beside the fire (the step
 * `bed` of the plan of sleep — if the hearth is near enough, else where one stands).
 *
 * Where: food is a bush (an object with `harvest` in data/objects.json) that still has some, and
 * the villager stands on a tile beside it — on one of its four sides, facing it; water is drunk
 * from a tile beside the water, the same way. The spot must be free of other villagers and not
 * the goal another one is walking to.
 */
import { DATA } from '../data/index.ts';
import {
  anyUnburied,
  canBury,
  type Deceased,
  funeralFor,
  graveToVisit,
  spotNear,
  unburied,
} from './burial.ts';
import { calendarAt, PHASE_START } from './calendar.ts';
import {
  type Craftwork,
  chooseCraft,
  isCrafter,
  lacksOf,
  quarriesOf,
  readyThings,
} from './craft.ts';
import {
  canDoErrands,
  guardianOf,
  handsOf,
  hungryChildFor,
  isCarrying,
  isChild,
  mouthsOf,
  workFactor,
} from './family.ts';
import {
  burnPerTick,
  eveningStart,
  fireRoom,
  fuelTillMorning,
  hearthOf,
  isBurning,
  isEvening,
  isEveningOrNight,
  knowsFire,
  tendedByOther,
  WOOD,
} from './fire.ts';
import { toolSpeed } from './gear.ts';
import {
  type Item,
  inPile,
  inStore,
  isFood,
  isPileTile,
  itemAt,
  keeps,
  pileHasRoom,
  pileTiles,
} from './items.ts';
import { inside, isWater } from './map.ts';
import { believedFood, believesFood, searchFrontier } from './memory.ts';
import {
  FULL,
  fallPerTick,
  isSated,
  isShivering,
  type Meal,
  type Need,
  portionOf,
  portionTicks,
  type Soul,
  urgency,
  warmthPerTick,
} from './needs.ts';
import { defOf, hasFood, type MapObject, objectAt, TRODDEN } from './objects.ts';
import {
  DIAGONAL,
  findNearest,
  findPath,
  leastCost,
  straightWay,
  type Tile,
  tileSpeed,
} from './path.ts';
import { floatRange, intRange } from './rng.ts';
import { traitFactor } from './traits.ts';
import {
  isGoalOfAnother,
  isStepping,
  isTaken,
  occupancyFor,
  paceOf,
  type Source,
  type Villager,
} from './villagers.ts';
import { airTemperature, isFreezing, isRaining } from './weather.ts';
import { BENCHES } from './workshop.ts';
import type { World } from './world.ts';

/** The four sides of a tile, in a fixed order: north, east, south, west. */
const SIDES: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Where to go to meet a need: the source, the spot beside it and the way there. */
export interface Found {
  source: Source;
  /** The tile to stand on. */
  goal: Tile;
  /** Tiles to step on to get there; empty if the villager stands there already. */
  path: Tile[];
  /** Cost of the way, tiles of grass. */
  cost: number;
}

/**
 * What meets a need on the tile beside (x, y), if anything: a bush with food (`food` — of these
 * only), the water.
 */
function sourceBeside(
  world: World,
  need: Meal,
  x: number,
  y: number,
  food: (object: MapObject) => boolean,
): Source | null {
  const { map, objects } = world;
  for (const [dx, dy] of SIDES) {
    const sx = x + dx;
    const sy = y + dy;
    if (!inside(map, sx, sy)) continue;
    if (need === 'water') {
      if (isWater(map, sx, sy)) return { kind: 'water', x: sx, y: sy };
      continue;
    }
    const object = objectAt(map, objects, sx, sy);
    if (object && food(object)) {
      return { kind: 'bush', object: object.id, x: sx, y: sy };
    }
  }
  return null;
}

/**
 * Up to how many bushes a search heads for them (A*, ./path.ts `towards`); more — it floods the map
 * in rings (each step of A* weighs every side of every bush).
 */
const TOWARDS_MOST = 12;

/** The tiles beside `bushes` (their four sides inside the map). */
function sidesOf(world: World, bushes: readonly MapObject[]): Tile[] {
  const tiles: Tile[] = [];
  for (const object of bushes) {
    for (const [dx, dy] of SIDES) {
      const x = object.x + dx;
      const y = object.y + dy;
      if (inside(world.map, x, y)) tiles.push({ x, y });
    }
  }
  return tiles;
}

/** Marks of tiles beside a bush with food, reused by every search (not part of the world). */
let marks: { size: number; stamp: number; at: Uint32Array } | null = null;

/**
 * A fast «is a source beside (x, y)?» for one search — it is asked of every tile the search
 * looks at. Water: the four sides by the ground's code. Food: the sides of every bush in `bushes`
 * are marked once, before the search (a map has a couple of dozen bushes).
 */
function besideTest(
  world: World,
  need: Meal,
  bushes: readonly MapObject[],
): (x: number, y: number) => boolean {
  const { map } = world;
  const { width, height } = map;
  if (need === 'water') {
    const wet = map.groundTypes.map((id) => !DATA.terrain.get(id).walkable);
    const ground = map.ground;
    return (x, y) =>
      (y > 0 && wet[ground[(y - 1) * width + x]!]!) ||
      (x < width - 1 && wet[ground[y * width + x + 1]!]!) ||
      (y < height - 1 && wet[ground[(y + 1) * width + x]!]!) ||
      (x > 0 && wet[ground[y * width + x - 1]!]!);
  }
  const size = width * height;
  if (marks === null || marks.size !== size || marks.stamp >= 0xfffffff0) {
    marks = { size, stamp: 0, at: new Uint32Array(size) };
  }
  marks.stamp += 1;
  const { stamp, at } = marks;
  for (const object of bushes) {
    for (const [dx, dy] of SIDES) {
      const x = object.x + dx;
      const y = object.y + dy;
      if (inside(map, x, y)) at[y * width + x] = stamp;
    }
  }
  return (x, y) => at[y * width + x] === stamp;
}

export interface FindOptions {
  /**
   * Keep clear of the other villagers (their tiles and the goals they walk to) — for a real
   * trip; without it — could the source be reached at all (a death's «was food in reach?»).
   */
  others?: boolean;
  /** Do not look farther than this, tiles of grass: a source beyond would be of no use. */
  maxCost?: number;
  /**
   * Food the villager knows of only (step 1.11b, ./memory.ts — it believes there is some on it), the
   * default; false — any bush that has food (the truth: a death's «was food in reach?»).
   */
  known?: boolean;
  /** Of the food objects, only these (step 1.11b: picking food to store — what keeps). */
  only?: (object: MapObject) => boolean;
}

/** A search for a source: found, nowhere in reach at all, or not within `maxCost`. */
export type SourceSearch = ({ ok: true } & Found) | { ok: false; reason: 'nowhere' | 'too_far' };

/** The nearest place by path where `villager` can meet `need`. */
export function searchSource(
  world: World,
  villager: Villager,
  need: Meal,
  { others = true, maxCost, known = true, only }: FindOptions = {},
): SourceSearch {
  const from = { x: villager.x, y: villager.y };
  // What it knows (a bush believed full may turn out picked by another: one sees it on the way,
  // ./villagers.ts), or the truth.
  const { season } = calendarAt(world.tick);
  const truth = known
    ? (object: MapObject) => believesFood(world, villager, object)
    : (object: MapObject) => hasFood(object, season);
  const food = only ? (object: MapObject) => truth(object) && only(object) : truth;
  const bushes =
    need === 'water'
      ? []
      : (known ? believedFood(world, villager) : world.objects.list).filter(food);
  // No food known at all: nothing to search for.
  if (need === 'food' && bushes.length === 0) return { ok: false, reason: 'nowhere' };
  const beside = besideTest(world, need, bushes);
  // A few bushes known (step 1.11b): head for them rather than flood the map.
  const towards = need === 'food' && bushes.length <= TOWARDS_MOST ? sidesOf(world, bushes) : null;
  const occupied = others ? occupancyFor(world, villager) : null;
  const result = findNearest(
    world.map,
    world.objects,
    from,
    (x, y) => beside(x, y) && !occupied?.busy(x, y),
    {
      ...(occupied ? { avoid: occupied.taken } : {}),
      ...(maxCost === undefined ? {} : { maxCost }),
      ...(towards === null ? {} : { towards }),
    },
  );
  if (!result.ok)
    return {
      ok: false,
      reason: result.reason === 'too_far' ? 'too_far' : 'nowhere',
    };
  const source = sourceBeside(world, need, result.tile.x, result.tile.y, food)!;
  return {
    ok: true,
    source,
    goal: result.tile,
    path: result.path,
    cost: result.cost,
  };
}

/** The nearest place by path where `villager` can meet `need`, or null if there is none. */
export function findSource(
  world: World,
  villager: Villager,
  need: Meal,
  options: FindOptions = {},
): Found | null {
  const search = searchSource(world, villager, need, options);
  if (!search.ok) return null;
  const { ok: _, ...found } = search;
  return found;
}

/**
 * The nearest stack of food in the store at the camp (step 1.11b) that `villager` can eat or take
 * from: it stands on its tile; nobody else stands there or walks there. Null — none within `maxCost`.
 */
export function searchStore(
  world: World,
  villager: Villager,
  maxCost?: number,
  only?: (item: Item) => boolean,
): Found | null {
  const { width } = world.map;
  const stacks = new Map<number, Item>();
  for (const item of world.items.list) {
    if (item.place !== 'pile' || !isFood(item.resource)) continue;
    if (only && !only(item)) continue;
    if (isTaken(world, item.x, item.y, villager)) continue;
    if (isGoalOfAnother(world, { x: item.x, y: item.y }, villager)) continue;
    stacks.set(item.y * width + item.x, item);
  }
  if (stacks.size === 0) return null;
  const result = findNearest(
    world.map,
    world.objects,
    { x: villager.x, y: villager.y },
    (x, y) => stacks.has(y * width + x),
    {
      avoid: occupancyFor(world, villager).taken,
      ...(maxCost === undefined ? {} : { maxCost }),
      towards: [...stacks.values()],
    },
  );
  if (!result.ok) return null;
  const item = stacks.get(result.tile.y * width + result.tile.x)!;
  return {
    source: {
      kind: 'store',
      item: item.id,
      resource: item.resource,
      x: item.x,
      y: item.y,
    },
    goal: result.tile,
    path: result.path,
    cost: result.cost,
  };
}

/**
 * Where `villager` goes to eat (step 1.11b): the nearest bush it knows to have food; the store at
 * the camp in winter (any food) or in other seasons for perishable food (berries brought by
 * children) if nearer, and in any season when no bush with food is known at all — long-keeping
 * winter stores (nuts) stay untouched while bushes bear.
 */
export function searchFood(world: World, villager: Villager, maxCost?: number): SourceSearch {
  const bush = searchSource(world, villager, 'food', maxCost === undefined ? {} : { maxCost });
  const winter = calendarAt(world.tick).season === 'winter';
  const reach = bush.ok ? Math.min(maxCost ?? Number.POSITIVE_INFINITY, bush.cost) : maxCost;
  const store =
    winter || (!bush.ok && bush.reason === 'nowhere')
      ? searchStore(world, villager, reach)
      : searchStore(world, villager, reach, (item) => !keeps(item.resource));
  if (store && (!bush.ok || store.cost < bush.cost)) return { ok: true, ...store };
  return bush;
}

/**
 * Is the source still there for a villager standing on (x, y): beside it, with food left; on the
 * item's tile, the item still lying loose there; on the tile of the pile; on the tile of the pile's
 * stack of wood, the stack still there; on its spot by the fire; beside the fire.
 */
export function canUse(world: World, source: Source, x: number, y: number): boolean {
  if (source.kind === 'item') {
    const item = itemAt(world, x, y);
    return source.x === x && source.y === y && item?.id === source.item && item.place === 'ground';
  }
  if (source.kind === 'pile') return source.x === x && source.y === y;
  if (source.kind === 'store') {
    const item = itemAt(world, x, y);
    return source.x === x && source.y === y && item?.id === source.item && item.place === 'pile';
  }
  if (source.kind === 'spot') return source.x === x && source.y === y;
  // The dead (step 2.8): checked by their own steps (./villagers.ts).
  if (source.kind === 'body' || source.kind === 'grave') return true;
  if (source.kind === 'villager') return true;
  // Crafts (step 3.1): checked when they begin (./craft.ts).
  if (source.kind === 'quarry' || source.kind === 'bench' || source.kind === 'ready') return true;
  if (Math.abs(source.x - x) + Math.abs(source.y - y) !== 1) return false;
  if (source.kind === 'fire') return world.camp.x === source.x && world.camp.y === source.y;
  if (source.kind === 'water') return isWater(world.map, source.x, source.y);
  const object = objectAt(world.map, world.objects, source.x, source.y);
  return (
    object !== undefined &&
    object.id === source.object &&
    hasFood(object, calendarAt(world.tick).season)
  );
}

/** Marks of tiles with loose items to carry, reused by every search (not part of the world). */
let looseMarks: { size: number; stamp: number; at: Uint32Array } | null = null;

export interface LooseOptions {
  /** Only items of this resource (gathering an armful); otherwise any with room in the pile. */
  resource?: string;
  /** Do not look farther than this, tiles of grass. */
  maxCost?: number;
}

/** Does anything lie loose on the ground that the pile has room for? */
export function anyLoose(world: World): boolean {
  const room = new Map<string, boolean>();
  for (const item of world.items.list) {
    if (item.place !== 'ground') continue;
    let fits = room.get(item.resource);
    if (fits === undefined) {
      fits = pileHasRoom(world, item.resource);
      room.set(item.resource, fits);
    }
    if (fits) return true;
  }
  return false;
}

/**
 * The nearest loose item (lying on the ground, not in the pile) that `villager` could carry to the
 * pile: its resource has room there, nobody else stands on it or walks to it. The villager stands
 * on the item's tile to pick it up. Null — none within reach.
 */
export function searchLoose(
  world: World,
  villager: Villager,
  { resource, maxCost }: LooseOptions = {},
): Found | null {
  const { map } = world;
  const size = map.width * map.height;
  if (looseMarks === null || looseMarks.size !== size || looseMarks.stamp >= 0xfffffff0) {
    looseMarks = { size, stamp: 0, at: new Uint32Array(size) };
  }
  looseMarks.stamp += 1;
  const { stamp, at } = looseMarks;
  const room = new Map<string, boolean>();
  let any = false;
  for (const item of world.items.list) {
    if (item.place !== 'ground') continue;
    if (resource !== undefined && item.resource !== resource) continue;
    let fits = room.get(item.resource);
    if (fits === undefined) {
      fits = pileHasRoom(world, item.resource);
      room.set(item.resource, fits);
    }
    if (!fits) continue;
    at[item.y * map.width + item.x] = stamp;
    any = true;
  }
  if (!any) return null;
  const occupied = occupancyFor(world, villager);
  const result = findNearest(
    world.map,
    world.objects,
    { x: villager.x, y: villager.y },
    (x, y) => at[y * map.width + x] === stamp && !occupied.busy(x, y),
    {
      avoid: occupied.taken,
      ...(maxCost === undefined ? {} : { maxCost }),
    },
  );
  if (!result.ok) return null;
  const item = itemAt(world, result.tile.x, result.tile.y) as Item;
  return {
    source: {
      kind: 'item',
      item: item.id,
      resource: item.resource,
      x: item.x,
      y: item.y,
    },
    goal: result.tile,
    path: result.path,
    cost: result.cost,
  };
}

/**
 * A stack of wood in the pile (step 1.9) that `villager` can take some from — the last one in the
 * order the pile fills (./items.ts `pileTiles`): a begun stack is used up first and the pile shrinks
 * from its edge, its middle stays full. Nobody else stands on it or walks to it. Null — none, or
 * not within `maxCost`.
 */
export function searchWood(world: World, villager: Villager, maxCost?: number): Found | null {
  const tiles = pileTiles(world);
  let target: Item | undefined;
  for (let i = tiles.length - 1; i >= 0 && !target; i--) {
    const { x, y } = tiles[i]!;
    const item = itemAt(world, x, y);
    if (item?.place !== 'pile' || item.resource !== WOOD) continue;
    if (isTaken(world, x, y, villager) || isGoalOfAnother(world, { x, y }, villager)) continue;
    target = item;
  }
  if (!target) return null;
  const item = target;
  const from = { x: villager.x, y: villager.y };
  if (maxCost !== undefined && leastCost(world.map, from, item) > maxCost) return null;
  const result = findPath(world.map, world.objects, from, item, {
    avoid: occupancyFor(world, villager).taken,
  });
  if (!result.ok || (maxCost !== undefined && result.cost > maxCost)) return null;
  return {
    source: {
      kind: 'store',
      item: item.id,
      resource: item.resource,
      x: item.x,
      y: item.y,
    },
    goal: { x: item.x, y: item.y },
    path: result.path,
    cost: result.cost,
  };
}

/**
 * The nearest free tile beside the fire for `villager` to stand on and put wood in (one of its four
 * sides). Null — none within `maxCost`.
 */
export function searchFireSide(world: World, villager: Villager, maxCost?: number): Found | null {
  const { camp } = world;
  const occupied = occupancyFor(world, villager);
  const result = findNearest(
    world.map,
    world.objects,
    { x: villager.x, y: villager.y },
    (x, y) =>
      Math.abs(x - camp.x) + Math.abs(y - camp.y) === 1 &&
      objectAt(world.map, world.objects, x, y) === undefined &&
      !occupied.busy(x, y),
    {
      avoid: occupied.taken,
      ...(maxCost === undefined ? {} : { maxCost }),
      towards: SIDES.map(([dx, dy]) => ({ x: camp.x + dx, y: camp.y + dy })),
    },
  );
  if (!result.ok) return null;
  return {
    source: { kind: 'fire', x: camp.x, y: camp.y },
    goal: result.tile,
    path: result.path,
    cost: result.cost,
  };
}

/**
 * Is (x, y) a place to sit or sleep at the fire within `ring` tiles of it (`ring` 0 — only straight
 * to its left and right, the best places): to its side (not straight above or below it — one sits
 * facing the fire sideways), bare, not the pile, nobody there or walking there.
 */
function isSeat(
  world: World,
  busy: (x: number, y: number) => boolean,
  x: number,
  y: number,
  ring: number,
): boolean {
  const { camp, map, objects } = world;
  const dx = x - camp.x;
  const dy = y - camp.y;
  // The far ring is round (step 1.11b): its corners are too far from the fire to warm one up in a
  // frost — one sitting there to warm up froze.
  const near =
    ring === 0
      ? Math.abs(dx) === 1 && dy === 0
      : Math.max(Math.abs(dx), Math.abs(dy)) <= ring &&
        (ring === 1 || dx * dx + dy * dy <= ring * ring);
  // The crowd (step 2.11): no places left — anywhere warm, straight above and below too.
  const crowd = ring > DATA.balance.fire.nearTiles;
  return (
    (dx !== 0 || crowd) &&
    near &&
    tileSpeed(map, objects, x, y) > 0 &&
    objectAt(map, objects, x, y) === undefined &&
    !isPileTile(world, x, y) &&
    !busy(x, y)
  );
}

/**
 * The ground about the camp (step 2.11): `fire.nearTiles` (`fire.crowdTiles`) + 2 tiles round the fire, where people
 * sit and sleep and the pile lies.
 */
function campWindow(world: World): { x0: number; y0: number; side: number } {
  const { nearTiles, crowdTiles } = DATA.balance.fire;
  const reach = Math.max(nearTiles, crowdTiles) + 2;
  return { x0: world.camp.x - reach, y0: world.camp.y - reach, side: 2 * reach + 1 };
}

/**
 * Would one sitting or lying on (x, y) keep the ways open (step 2.11)? In a tight clearing the
 * people by the fire once sat on the only ways in: one coming back from the water went 60 tiles
 * round the lake in a frost, the fire's sides and the pile were cut off. A place is taken only if
 * every free tile about the camp that could be reached from the edge of that ground (four sides —
 * as the paths go: no cutting corners) still can with it taken. `busy` — the tiles of the others.
 */
function passageKeeper(
  world: World,
  busy: (x: number, y: number) => boolean,
): (x: number, y: number) => boolean {
  const { map, objects, camp } = world;
  const { x0, y0, side } = campWindow(world);
  const free = new Uint8Array(side * side);
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const x = x0 + i;
      const y = y0 + j;
      free[j * side + i] =
        (x !== camp.x || y !== camp.y) && tileSpeed(map, objects, x, y) > 0 && !busy(x, y) ? 1 : 0;
    }
  }
  const seen = new Uint8Array(side * side);
  const queue: number[] = [];
  /** How many free tiles are reached from the edge with `blocked` (an index, -1 — none) taken. */
  const reach = (blocked: number): number => {
    seen.fill(0);
    queue.length = 0;
    for (let k = 0; k < side; k++) {
      for (const index of [k, (side - 1) * side + k, k * side, k * side + side - 1]) {
        if (free[index] && index !== blocked && !seen[index]) {
          seen[index] = 1;
          queue.push(index);
        }
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const index = queue[head]!;
      const i = index % side;
      const j = (index - i) / side;
      for (const [di, dj] of SIDES) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= side || nj >= side) continue;
        const next = nj * side + ni;
        if (free[next] && next !== blocked && !seen[next]) {
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    return queue.length;
  };
  const open = reach(-1);
  const before = seen.slice();
  const verdict = new Map<number, boolean>();
  return (x, y) => {
    const i = x - x0;
    const j = y - y0;
    if (i < 0 || j < 0 || i >= side || j >= side) return true;
    const index = j * side + i;
    // Shut in already (or not free): taking it shuts nothing more.
    if (!before[index]) return true;
    let keeps = verdict.get(index);
    if (keeps === undefined) {
      keeps = reach(index) === open - 1;
      verdict.set(index, keeps);
    }
    return keeps;
  };
}

/**
 * A place by the fire for `villager` to sit or sleep (step 1.9): the nearest by path of the two
 * straight to its left and right (the two face each other across the fire), else of the tiles next
 * to it, else within `fire.nearTiles`, else (step 2.11: a crowd) anywhere within `fire.crowdTiles`;
 * never one that would shut the ways about the camp
 * (step 2.11, `passageKeeper`). Null — none within `maxCost`.
 */
export function searchSeat(world: World, villager: Villager, maxCost?: number): Found | null {
  const from = { x: villager.x, y: villager.y };
  const { nearTiles, crowdTiles } = DATA.balance.fire;
  const widest = Math.max(nearTiles, crowdTiles);
  // No seat is nearer than the fire less its ring: too far — no search.
  if (
    maxCost !== undefined &&
    leastCost(world.map, from, world.camp) - widest * DIAGONAL > maxCost
  ) {
    return null;
  }
  const occupied = occupancyFor(world, villager);
  const keeps = passageKeeper(world, occupied.busy);
  const seat = (x: number, y: number, ring: number) =>
    isSeat(world, occupied.busy, x, y, ring) && keeps(x, y);
  for (const ring of [0, 1, nearTiles, crowdTiles]) {
    // The places of the ring (step 1.11b): the search heads for them instead of flooding the map.
    const seats: Tile[] = [];
    for (let y = world.camp.y - ring - 1; y <= world.camp.y + ring + 1; y++) {
      for (let x = world.camp.x - ring - 1; x <= world.camp.x + ring + 1; x++) {
        if (inside(world.map, x, y) && seat(x, y, ring)) seats.push({ x, y });
      }
    }
    if (seats.length === 0) continue;
    const result = findNearest(world.map, world.objects, from, (x, y) => seat(x, y, ring), {
      avoid: occupied.taken,
      ...(maxCost === undefined ? {} : { maxCost }),
      towards: seats,
    });
    if (result.ok) {
      return {
        source: { kind: 'spot', x: result.tile.x, y: result.tile.y },
        goal: result.tile,
        path: result.path,
        cost: result.cost,
      };
    }
  }
  return null;
}

/** Availability of a source `cost` tiles of grass away: 1 beside it, ½ at the half distance. */
export function availability(cost: number): number {
  const half = DATA.balance.ai.halfAvailabilityTiles;
  return half / (half + cost);
}

/**
 * The farthest a source may be for an option of upper bound `ceiling` to beat `best`: beyond it
 * `ceiling × availability(cost)` is no more than `best` (the inverse of `availability`).
 */
export function reachFor(ceiling: number, best: number): number {
  return DATA.balance.ai.halfAvailabilityTiles * (ceiling / best - 1);
}

/** What a villager can set itself to do: every plan is one of these (step 1.8). */
export type Activity =
  | 'rest'
  | 'sleep'
  | 'eat'
  | 'drink'
  | 'haul'
  | 'kindle'
  | 'stoke'
  | 'sit'
  | 'warm'
  | 'scout'
  | 'store'
  | 'talk'
  | 'roam'
  | 'play'
  | 'follow'
  | 'feed'
  | 'bury'
  | 'mourn'
  | 'visit'
  | 'supply'
  | 'craft'
  | 'equip'
  | 'come'
  | 'order'
  | 'hide'
  | 'defend'
  | 'shield';

/**
 * Activities at the fire (step 1.9; `warm` — step 1.10): they need no search of the map for a
 * source of a need.
 */
export type FireActivity = 'kindle' | 'stoke' | 'sit' | 'warm';

/** Activities met at a source one walks to (step 1.4). */
export type ActivityId = 'eat' | 'drink';

/** A trip that may be put off for another need first (precaution): to eat, to drink, to scout. */
export type Ahead = ActivityId | 'scout';

/**
 * Activities the mind weighs (the observer's order is given, not chosen; so is a wanderer's way to
 * the camp — step 2.9, ./wanderers.ts — and what one does about a beast — step 3.9, ./alarm.ts).
 */
export type Option = Exclude<Activity, Given>;
export type Given = 'order' | 'come' | 'hide' | 'defend' | 'shield';

/**
 * A step of a plan (./villagers.ts carries them out): `stand` — rest standing a while; `stroll` —
 * walk to a free tile near home; `sleep` — on the ground; `go` — walk to the source of the plan
 * (the bush, the water, the observer's tile); `eat`, `drink` — beside it till full; `fetch` — walk
 * to an item lying loose; `pick_up`; `gather` — more of it near and the hands not full: `fetch`
 * and `pick_up` again; `carry` — walk to the pile; `put_down` — into the pile (what does not fit
 * is carried on). The fire (step 1.9): `fetch_wood` — walk to a stack of wood in the pile; `take` —
 * take as much as the fire takes; `to_fire` — walk to its side; `kindle` — light it; `stoke` — put
 * the wood in; `sit` — walk to a place by it and sit, facing it; `bed` — walk to a place by it to
 * sleep (if it is near enough; else sleep where one stands). The store (step 1.11b): `pick` — pick
 * food from the bush beside into the hands (`gather` then goes on to another bush near). Social life
 * (step 2.2): `talk` — beside the other one (or sitting at the fire), talk till the talk is over;
 * `gaze` — at the end of a stroll stand and look around a while. The dead (step 2.8): `lift` — take
 * up the body lying on the tile; `to_grave` — carry it beside a plot of the burial ground; `bury` —
 * lay it in the earth and raise the grave; `mourn` — stand at the grave (or the plot), head bowed.
 * Crafts (step 3.1, ./craft.ts): `collect` — take raw materials from the boulder or the tree beside;
 * `craft` — make a thing at the workshop; `equip` — take a ready one. A beast (step 3.9, ./alarm.ts):
 * `cower` — huddle by the fire; `guard` — stand facing it, the spear levelled.
 */
export type PlanStep =
  | 'stand'
  | 'stroll'
  | 'sleep'
  | 'go'
  | 'eat'
  | 'drink'
  | 'fetch'
  | 'pick_up'
  | 'gather'
  | 'carry'
  | 'put_down'
  | 'fetch_wood'
  | 'take'
  | 'to_fire'
  | 'kindle'
  | 'stoke'
  | 'sit'
  | 'bed'
  | 'pick'
  | 'talk'
  | 'gaze'
  | 'play'
  | 'fetch_food'
  | 'to_child'
  | 'feed'
  | 'lift'
  | 'to_grave'
  | 'bury'
  | 'mourn'
  | 'collect'
  | 'craft'
  | 'equip'
  | 'cower'
  | 'guard';

/**
 * How a begun plan holds on (hysteresis): `firm` — broken off only for an option better than its
 * hold (its utility when chosen, or now if that grew) by `ai.keepMargin`; `fresh` — held by what it
 * is worth now plus a little, `ai.sleepHold` (the wish to sleep fades towards morning: one gets up
 * rested; a pressing need wakes one at night);
 * `loose` — gives way to anything better (rest, the default plan); `fixed` — not thought over at
 * all (the observer's order).
 */
export type Hold = 'firm' | 'fresh' | 'loose' | 'fixed';

/** The description of an activity: its need, its utility, how it holds on and its plan. */
export interface ActivityDef {
  readonly id: Activity;
  /** The need it meets, if any. */
  readonly need: Need | null;
  /**
   * Need × character × context, before availability and the jitter: the upper bound of its
   * utility (null — never weighed: the order).
   */
  readonly utility: ((world: World, villager: Villager) => number) | null;
  readonly hold: Hold;
  /** Its plan, the steps in order (`gather` may repeat `fetch` and `pick_up`, rest loops). */
  readonly steps: readonly PlanStep[];
}

/** The need factor of a meal: urgency², 1 when the scale is at zero (GDD §2.3: the square). */
function pressingOf(need: Meal): (world: World, villager: Villager) => number {
  return (_world, villager) => {
    const pressing = urgency(villager.needs[need]);
    return pressing * pressing;
  };
}

/**
 * The need factor of a need of the soul (step 2.2): urgency² × `social.soulFactor` — weaker than a
 * meal's: longing for company does not keep one from the wood the fire needs.
 */
function pressingSoul(need: Soul): (world: World, villager: Villager) => number {
  return (_world, villager) => {
    const pressing = urgency(villager.needs[need]);
    return pressing * pressing * DATA.balance.social.soulFactor;
  };
}

/** Every activity, described. */
export const ACTIVITY: Readonly<Record<Activity, ActivityDef>> = {
  rest: {
    id: 'rest',
    need: null,
    utility: () => DATA.balance.ai.restUtility,
    hold: 'loose',
    steps: ['stand', 'stroll'],
  },
  sleep: {
    id: 'sleep',
    need: 'sleep',
    utility: (world, villager) => sleepWish(world, villager),
    hold: 'fresh',
    steps: ['bed', 'sleep'],
  },
  eat: {
    id: 'eat',
    need: 'food',
    utility: pressingOf('food'),
    hold: 'firm',
    steps: ['go', 'eat'],
  },
  drink: {
    id: 'drink',
    need: 'water',
    utility: pressingOf('water'),
    hold: 'firm',
    steps: ['go', 'drink'],
  },
  haul: {
    id: 'haul',
    need: null,
    utility: (world) => DATA.balance.ai.haulUtility * woodNeed(world),
    hold: 'firm',
    steps: ['fetch', 'pick_up', 'gather', 'carry', 'put_down'],
  },
  kindle: {
    id: 'kindle',
    need: null,
    utility: (world, villager) => kindleWorth(world, villager),
    hold: 'firm',
    steps: ['fetch_wood', 'take', 'to_fire', 'kindle'],
  },
  stoke: {
    id: 'stoke',
    need: null,
    utility: (world, villager) => stokeWorth(world, villager),
    hold: 'firm',
    steps: ['fetch_wood', 'take', 'to_fire', 'stoke'],
  },
  sit: {
    id: 'sit',
    need: null,
    utility: (world, villager) => sitWorth(world, villager),
    hold: 'fresh',
    steps: ['go', 'sit'],
  },
  warm: {
    id: 'warm',
    need: 'warmth',
    utility: (world, villager) => warmWorth(world, villager),
    hold: 'fresh',
    steps: ['go', 'sit'],
  },
  scout: {
    id: 'scout',
    need: 'food',
    utility: (world, villager) => pressingOf('food')(world, villager) * DATA.balance.ai.scoutFactor,
    hold: 'firm',
    steps: ['go'],
  },
  store: {
    id: 'store',
    need: null,
    utility: (world, villager) => storeWorth(world, villager),
    hold: 'firm',
    steps: ['go', 'pick', 'gather', 'carry', 'put_down'],
  },
  talk: {
    id: 'talk',
    need: 'social',
    utility: pressingSoul('social'),
    hold: 'firm',
    steps: ['go', 'talk'],
  },
  roam: {
    id: 'roam',
    need: 'leisure',
    utility: pressingSoul('leisure'),
    hold: 'firm',
    steps: ['go', 'gaze'],
  },
  play: {
    id: 'play',
    need: 'leisure',
    utility: (world, villager) =>
      isChild(world, villager)
        ? DATA.balance.family.childPlayUtility * (0.5 + 0.5 * urgency(villager.needs.leisure))
        : 0,
    hold: 'firm',
    steps: ['go', 'play'],
  },
  follow: {
    id: 'follow',
    need: 'social',
    utility: (world, villager) =>
      isChild(world, villager) && guardianOf(world, villager) !== undefined
        ? DATA.balance.family.childFollowUtility * (0.5 + 0.5 * urgency(villager.needs.social))
        : 0,
    hold: 'firm',
    steps: ['go'],
  },
  feed: {
    id: 'feed',
    need: null,
    utility: (world, villager) => feedWorth(world, villager),
    hold: 'firm',
    steps: ['fetch_food', 'take', 'to_child', 'feed'],
  },
  bury: {
    id: 'bury',
    need: null,
    utility: (world, villager) => buryWorth(world, villager),
    hold: 'firm',
    steps: ['go', 'lift', 'to_grave', 'bury'],
  },
  mourn: {
    id: 'mourn',
    need: null,
    utility: (world, villager) =>
      funeralFor(world, villager) && !isShivering(villager.needs.warmth)
        ? DATA.balance.burial.mournUtility
        : 0,
    hold: 'firm',
    steps: ['go', 'mourn'],
  },
  visit: {
    id: 'visit',
    need: 'leisure',
    utility: (world, villager) => visitWorth(world, villager),
    hold: 'firm',
    steps: ['go', 'mourn'],
  },
  /** Crafts (step 3.1, ./craft.ts): raw materials to the workshop, making things, taking a ready one. */
  supply: {
    id: 'supply',
    need: null,
    utility: (world, villager) =>
      isCrafter(world, villager) ? DATA.balance.craft.supplyUtility : 0,
    hold: 'firm',
    steps: ['go', 'collect', 'carry', 'put_down'],
  },
  craft: {
    id: 'craft',
    need: null,
    utility: (world, villager) => (isCrafter(world, villager) ? DATA.balance.craft.utility : 0),
    hold: 'firm',
    steps: ['go', 'craft'],
  },
  equip: {
    id: 'equip',
    need: null,
    utility: (world, villager) =>
      isCrafter(world, villager) ? DATA.balance.craft.equipUtility : 0,
    hold: 'firm',
    steps: ['go', 'equip'],
  },
  /** A wanderer comes up to the camp it saw from afar (step 2.9, ./wanderers.ts): given, not chosen. */
  come: {
    id: 'come',
    need: null,
    utility: null,
    hold: 'fixed',
    steps: ['go'],
  },
  order: {
    id: 'order',
    need: null,
    utility: null,
    hold: 'fixed',
    steps: ['go'],
  },
  /** A beast is near (step 3.9, ./alarm.ts): run to the fire; face it; see to a child. Given too. */
  hide: { id: 'hide', need: null, utility: null, hold: 'fixed', steps: ['go', 'cower'] },
  defend: { id: 'defend', need: null, utility: null, hold: 'fixed', steps: ['go', 'guard'] },
  shield: { id: 'shield', need: null, utility: null, hold: 'fixed', steps: ['go', 'cower'] },
};

/**
 * The context of work (step 1.9): the need of wood — 1 while the pile holds `fire.woodReserve`
 * branches or more, up to 1 + `fire.woodBoost` when it is empty (and the people know fire).
 */
export function woodNeed(world: World): number {
  const { woodReserve, woodBoost } = DATA.balance.fire;
  if (!knowsFire(world) || woodReserve <= 0) return 1;
  const shortage = Math.max(0, 1 - inPile(world, WOOD) / woodReserve);
  return 1 + woodBoost * shortage;
}

/**
 * The evening context of work (step 1.9): `fire.eveningWork` for a trip that would end in the
 * evening or at night (now, plus there and back by the way found, plus `busy` ticks there — step
 * 1.11b) once there is a hearth — one does
 * not set off for branches late in the day, one sits at the fire; else 1.
 */
export function eveningWork(world: World, cost: number, busy = 0): number {
  // Step 1.10: a hearth the rain put out does not keep one working into the night either.
  if (!hearthOf(world)) return 1;
  const away = Math.ceil(2 * cost * DATA.balance.movement.walkTicksPerTile + busy);
  // Back in the evening or at night — or after it (step 1.11b: a trip that takes the whole night).
  const late =
    isEveningOrNight(world.tick + away) ||
    isEvening(world.tick) ||
    (!isEveningOrNight(world.tick) && away >= untilEvening(world.tick));
  return late ? DATA.balance.fire.eveningWork : 1;
}

/**
 * The context of a meal or a drink (step 1.10), unless the need presses (the scale at
 * `ai.reservePoints` or below — then one goes all the same, and wakes at night for it; step 1.11b:
 * but a far trip into the night waits for the morning until the scale is below half the reserve):
 *   - in the cold, a trip too long for even full warmth to last there and back is worth nothing —
 *     it waits for a warmer day (satiety lasts weeks);
 *   - a trip that would end in the evening or at night is worth less, as work is (`eveningWork`):
 *     with winter food far away, a late trip would cost the night's sleep by the fire; one farther
 *     than `fire.sleepWalkTiles` is worth nothing (step 1.11b) — it waits for the morning.
 */
export function mealContext(world: World, villager: Villager, need: Meal, cost: number): number {
  const { reservePoints } = DATA.balance.ai;
  const now = villager.needs[need];
  // Below half the reserve: one goes whatever the hour and the weather.
  if (now <= reservePoints / 2) return 1;
  // The meal itself takes time too (step 1.11b).
  const late = lateTrip(world, cost, fillTicks(need, villager));
  // Pressing (the reserve or below): a far trip into the night waits for the morning (step 1.11b:
  // satiety lasts weeks, a night costs a point), anything else goes ahead.
  if (now <= reservePoints) return late === 0 ? 0 : 1;
  const loss = -warmthPerTick(airTemperature(world));
  if (loss > 0) {
    const longest = (FULL - reservePoints) / loss;
    if (2 * cost * DATA.balance.movement.walkTicksPerTile > longest) return 0;
  }
  return late;
}

/**
 * The evening context of a trip that is no work for the camp (step 1.11b: a meal, scouting, storing):
 * as `eveningWork` (`busy` — ticks spent there), but a trip farther than `fire.sleepWalkTiles` that
 * would run into the night (there, `busy` there and back by nightfall) is worth nothing — it waits
 * for the morning. One who knew only a far bush set off late and walked back to the fire all night.
 */
export function lateTrip(world: World, cost: number, busy: number): number {
  if (hearthOf(world) && cost > DATA.balance.fire.sleepWalkTiles) {
    const { tickOfDay } = calendarAt(world.tick);
    const away = 2 * cost * DATA.balance.movement.walkTicksPerTile + busy;
    if (tickOfDay >= PHASE_START.night || tickOfDay + away > PHASE_START.night) return 0;
  }
  return eveningWork(world, cost, busy);
}

/**
 * Store food for the winter (step 1.11b): `stores.utility` × how much the store lacks of
 * `stores.reserveRations` per mouth (step 2.3: an infant — `family.nursingRations` of one; a unit of
 * food — `eating.biteRations` rations); 0 when it holds as much.
 * Children 5–7 (`canDoErrands`) gather nearby berries for the camp store while berries are in season.
 */
export function storeWorth(world: World, villager?: Villager): number {
  if (villager && canDoErrands(world, villager)) {
    return berriesInSeason(world) && childBerryRoom(world) ? DATA.balance.ai.haulUtility * 1.05 : 0;
  }
  const { reserveRations, utility } = DATA.balance.stores;
  // Step 2.3: a reserve for every mouth at the camp.
  const reserve = reserveRations * mouthsOf(world);
  if (reserve <= 0) return 0;
  const stored = inStore(world) * DATA.balance.eating.biteRations;
  return utility * Math.max(0, 1 - stored / reserve);
}

/** Is a berry bush in season right now (children 5–7 gather berries for the camp store)? */
function berriesInSeason(world: World): boolean {
  const { season } = calendarAt(world.tick);
  for (const def of DATA.objects.records) {
    if (
      def.harvest?.food === 'berries' &&
      (def.harvest.seasons as readonly string[]).includes(season)
    ) {
      return true;
    }
  }
  return false;
}

/** Is there room in the camp store for fresh berries brought by children? */
function childBerryRoom(world: World): boolean {
  return (
    pileHasRoom(world, 'berries') &&
    inPile(world, 'berries') < Math.max(2, Math.ceil(mouthsOf(world)))
  );
}

/**
 * Utility for an adult to fetch food from the camp store (or nearest bush) and feed a hungry
 * child (3–7) in person: 0.48 when the child dips below `childFeedPoints`, rising to 0.95 at zero.
 */
export function feedWorth(world: World, villager: Villager): number {
  const child = hungryChildFor(world, villager);
  if (!child) return 0;
  const threshold = DATA.balance.family.childFeedPoints;
  const need = Math.min(1, Math.max(0, (threshold - child.needs.food) / threshold));
  return 0.48 + 0.47 * need;
}

/**
 * The worth of burying the dead (step 2.8): `burial.buryUtility` for a grown-up while a body lies
 * unburied — × `family.carrierWork` with an infant in the sling (others go first); 0 otherwise, and
 * in the evening and at night (the dead wait till the morning: a trip begun late ends in a night out
 * in the cold; a burial begun goes on).
 */
export function buryWorth(world: World, villager: Villager): number {
  if (!anyUnburied(world) || !canBury(world, villager)) return 0;
  if (hearthOf(world) ? isEveningOrNight(world.tick) : calendarAt(world.tick).phase === 'night') {
    return 0;
  }
  // Step 2.11: one shivering goes to the fire first — two elders once froze digging a grave.
  if (isShivering(villager.needs.warmth)) return 0;
  const { burial, family } = DATA.balance;
  return burial.buryUtility * (isCarrying(world, villager) ? family.carrierWork : 1);
}

/**
 * The worth of visiting the grave of one close (step 2.8): a leisure like a stroll (its need ×
 * `social.soulFactor`) × how much it is missed (./burial.ts `visitFactor`); not in the evening and at
 * night with a hearth (the time of the fire, as for a stroll), not when cold.
 */
export function visitWorth(world: World, villager: Villager): number {
  if (hearthOf(world) && isEveningOrNight(world.tick)) return 0;
  if (isShivering(villager.needs.warmth)) return 0;
  const grave = graveToVisit(world, villager);
  if (!grave) return 0;
  const pressing = urgency(villager.needs.leisure);
  return pressing * pressing * DATA.balance.social.soulFactor * grave.factor;
}

/**
 * The nearest food `villager` knows of that is worth storing (step 1.11b): it keeps
 * (`stores.keepDays`, ./items.ts `keeps`) for adults/teens, or berries for children 5–7, and the
 * store has room for it. Null — none within `maxCost`.
 */
export function searchPick(world: World, villager: Villager, maxCost?: number): Found | null {
  const search = pickSearch(world, villager, maxCost);
  if (!search.ok) return null;
  const { ok: _, ...found } = search;
  return found;
}

/** `searchPick` with why nothing was found: no such food known at all, or none near enough. */
function pickSearch(world: World, villager: Villager, maxCost?: number): SourceSearch {
  const child = isChild(world, villager);
  const unit = DATA.balance.eating.biteRations;
  const only = (object: MapObject) => {
    const food = defOf(object).harvest?.food;
    if (food === undefined || !pileHasRoom(world, food)) return false;
    if (object.stock < unit - 1e-9) return false;
    return child ? food === 'berries' : keeps(food);
  };
  return searchSource(world, villager, 'food', {
    only,
    ...(maxCost === undefined ? {} : { maxCost }),
  });
}

/**
 * Could food that keeps be on bushes now (step 1.11b): the season is one of the harvest seasons of
 * an object whose food keeps — in autumn and winter hazel bears nuts.
 */
function storableInSeason(world: World): boolean {
  const { season } = calendarAt(world.tick);
  for (const def of DATA.objects.records) {
    const harvest = def.harvest;
    if (harvest === null || !keeps(harvest.food)) continue;
    if ((harvest.seasons as readonly string[]).includes(season)) return true;
  }
  return false;
}

/**
 * Light the fire (step 1.9): `fire.kindleUtility` when it does not burn, the pile holds
 * `fire.kindleBranches` and nobody else tends it; else 0.
 */
export function kindleWorth(world: World, villager: Villager): number {
  const { kindleBranches, kindleUtility } = DATA.balance.fire;
  if (!knowsFire(world) || isBurning(world) || tendedByOther(world, villager)) return 0;
  // Step 1.10: wet wood does not catch in the rain; a cold villager wants the fire more.
  if (isRaining(world)) return 0;
  const cold = urgency(villager.needs.warmth);
  return inPile(world, WOOD) >= kindleBranches ? kindleUtility + cold * cold : 0;
}

/**
 * Feed the fire (step 1.9): `fire.stokeUtility` × (1 − fuel / max)² — the less wood is left, the
 * more urgent; in the evening, if what is left will not last till the morning and
 * `fire.nightReserve` armfuls more (step 2.11: not dying out at dawn, when all get up), at least
 * `fire.eveningStoke`; with less than an armful left — plus the villager's cold (step 3.6). Only
 * when it burns, takes an armful more, the pile has wood and nobody else tends it; else 0.
 */
export function stokeWorth(world: World, villager: Villager): number {
  const { maxFuel, stokeUtility, eveningStoke } = DATA.balance.fire;
  if (!isBurning(world) || fireRoom(world) < 1 || tendedByOther(world, villager)) return 0;
  if (inPile(world, WOOD) < 1) return 0;
  const { fuel } = world.fire;
  const empty = 1 - fuel / maxFuel;
  const worth = stokeUtility * empty * empty;
  const short = isEvening(world.tick) && lacksNightFuel(world);
  // Step 3.6: a dying fire warms no one for long — one who is cold feeds it as eagerly as it would
  // light it anew (`kindleWorth`), and only then sits down to warm up.
  const cold = fuel < 1 ? urgency(villager.needs.warmth) : 0;
  return (short ? Math.max(worth, eveningStoke) : worth) + cold * cold;
}

/**
 * Sit at the fire (step 1.9): `fire.sitUtility` in the evening and at night while it burns; else 0.
 * It is leisure: to one busy with a begun meal, drink or work (a firm plan) it is worth nothing.
 */
export function sitWorth(world: World, villager: Villager): number {
  if (ACTIVITY[villager.plan.activity].hold === 'firm') return 0;
  return isBurning(world) && isEveningOrNight(world.tick) ? DATA.balance.fire.sitUtility : 0;
}

/**
 * Warm oneself at the fire (step 1.10): the need of warmth — urgency², 1 at zero — while the fire
 * burns; else 0. Unlike sitting in the evening, it is a need: it may break off a begun plan if it
 * beats its hold. One sits at the fire, facing it, till warm enough for something else to win.
 */
export function warmWorth(world: World, villager: Villager): number {
  if (!isBurning(world)) return 0;
  const cold = urgency(villager.needs.warmth);
  return cold * cold;
}

/**
 * The character factor of the utility (GDD §2.3: a glutton eats sooner, a hard worker works
 * more): the product of what the villager's traits put on the activity (step 2.6, ./traits.ts,
 * data/traits.json `effects`); 1 — none of them weighs it.
 */
export function character(world: World, villager: Villager, activity: Option): number {
  const factor = traitFactor(villager, activity);
  // Need overrides reluctance: with too little wood in the pile to light the fire and keep it a
  // day, a lazy one carries and tends like anyone (a hard worker still more).
  if (factor < 1 && FIRE_WORK.has(activity) && woodShort(world)) return 1;
  // Nor does anyone go without a basket and tools of its own out of laziness (step 3.1).
  if (factor < 1 && CRAFT_WORK.has(activity) && lacksOf(world, villager).length > 0) return 1;
  return factor;
}

/** The work that keeps the fire: wood to the pile, lighting it, feeding it. */
const FIRE_WORK: ReadonlySet<Option> = new Set(['haul', 'kindle', 'stoke']);
/** Crafts (step 3.1, ./craft.ts). */
const CRAFT_WORK: ReadonlySet<Option> = new Set(['supply', 'craft', 'equip']);

/**
 * Is the camp short of wood (step 2.6): the pile holds less than lighting the fire takes
 * (`fire.kindleBranches`) and a day of its burning in this season (`fire.fuelPerDay`)?
 */
export function woodShort(world: World): boolean {
  const { kindleBranches, fuelPerDay } = DATA.balance.fire;
  return (
    knowsFire(world) &&
    inPile(world, WOOD) < kindleBranches + fuelPerDay[calendarAt(world.tick).season]
  );
}

/** Activities that need a source to walk to, in the order of the jitter draws. */
export const ACTIVITIES: readonly {
  readonly id: ActivityId;
  readonly need: Meal;
}[] = [
  { id: 'eat', need: 'food' },
  { id: 'drink', need: 'water' },
];

/** What the mind chose: rest on, sleep where it stands, go and meet a need, or go and haul. */
export type Choice =
  | { kind: 'rest'; utility: number }
  | { kind: 'sleep'; utility: number }
  | Trip
  | Scout
  | Haul
  | Stock
  | Tend
  | Chat
  | Roam
  | Play
  | Follow
  | Feed
  | Bury
  | Mourn
  | Crafting;

/** A child's choice to play near camp or another playing child (step 2.4). */
export type Play = { kind: 'play'; utility: number } & Found;

/** A child's choice to tag along behind its parent or guardian (step 2.4). */
export type Follow = { kind: 'follow'; utility: number; guardian: number } & Found;

/**
 * The dead (step 2.8): a choice to walk to the body of `dead` and carry it to the burial ground
 * (`bury`); to stand by the plot where it is laid in the earth (`mourn`) or at its grave (`visit`).
 */
export type Bury = { kind: 'bury'; utility: number; dead: number } & Found;
export type Mourn = { kind: 'mourn' | 'visit'; utility: number; dead: number } & Found;

/** A choice about a thing someone lacks (step 3.1): what it goes for is in the found source. */
export type Crafting = { kind: Craftwork['kind']; utility: number } & Found;

/** An adult's choice to fetch food (from the camp store or a bush) and feed a hungry child in person. */
export type Feed = { kind: 'feed'; utility: number; child: number } & Found;

/**
 * A choice to talk (step 2.2) with villager `partner`: walk to the tile beside it (the found
 * goal), or — both sitting at the fire near each other (`seated`) — talk without getting up.
 */
export type Chat = { kind: 'talk'; utility: number; partner: number; seated: boolean } & Found;

/** A choice to stroll (step 2.2): walk to a pretty place (the goal) and look around there. */
export type Roam = { kind: 'roam'; utility: number } & Found;

/**
 * A choice to scout (step 1.11b): no food known — walk to the edge of the known land (the goal),
 * looking around; the plan ends when food comes in sight.
 */
export type Scout = {
  kind: 'scout';
  need: 'food';
  utility: number;
  ahead?: Ahead;
} & Found;

/** A choice to pick food that keeps and carry it to the store (step 1.11b). */
export type Stock = { kind: 'store'; utility: number } & Found;

/**
 * A choice at the fire (step 1.9): `kindle` and `stoke` walk to wood in the pile first (the found
 * source is the stack), `sit` walks to its place by the fire.
 */
export type Tend = {
  kind: FireActivity;
  utility: number;
  ahead?: Ahead;
} & Found;

/** A choice to walk to a loose item and carry it to the pile (step 1.7). */
export type Haul = { kind: 'haul'; utility: number } & Found;

/**
 * A choice to walk to a source and eat or drink there; `ahead` — chosen ahead of that trip, by
 * precaution (drink before a long way to the berries): then `utility` is that trip's.
 */
export type Trip = {
  kind: ActivityId;
  need: Meal;
  utility: number;
  ahead?: Ahead;
} & Found;

/**
 * How much the villager wants to sleep now (step 1.5): `urgency² × factor + wish` of the phase
 * of the day (data/balance.json, `sleeping`). At night the wish alone outweighs rest — one goes to
 * sleep at nightfall and sleeps till dawn even when rested; by day only a sleepless one naps.
 */
export function sleepWish(world: World, villager: Villager): number {
  const { factor, wish } = DATA.balance.sleeping;
  const { phase } = calendarAt(world.tick);
  const pressing = urgency(villager.needs.sleep);
  return pressing * pressing * factor[phase] + wish[phase];
}

/** A scored option of one decision (the journal of decisions, the debug view and tests read them). */
export interface Considered {
  kind: Option;
  /**
   * Utility with the jitter; for an activity not looked into — its upper bound; for the current
   * plan — the bar another option has to clear to break it off.
   */
  utility: number;
  /** Was the source searched for (false — it could not win anyway)? */
  searched: boolean;
  /** Nowhere to meet the need (searched now and found nothing at all, or in vain a moment ago). */
  nowhere: boolean;
  /** Is it the plan being carried out (not searched again: it is kept unless outbid)? */
  current: boolean;
}

/**
 * Choose what `villager` does now: rest on, sleep, eat, drink or work (the highest utility).
 * `considered`, if given, receives every option with its score — the trail of the decision.
 */
export function choose(world: World, villager: Villager, considered?: Considered[]): Choice {
  const best = weigh(world, villager, considered, 0, null);
  if (best.kind === 'eat' || best.kind === 'drink' || best.kind === 'scout') {
    return precaution(world, villager, best, considered) ?? best;
  }
  if (best.kind === 'sleep') return bankFire(world, villager, best.utility, considered) ?? best;
  return best;
}

/**
 * Think over a plan under way (step 1.8): is anything better than going on with `current`? The
 * plan holds on with `bar` (./villagers.ts takes it from `holdOf`): another option must be worth
 * more than that; the current activity itself is not searched again. Null — go on as planned.
 */
export function reconsider(
  world: World,
  villager: Villager,
  current: Activity,
  bar: number,
  considered?: Considered[],
): Choice | null {
  const best = weigh(world, villager, considered, bar, current);
  // On the way to bed: what comes before it is looked at anew (step 3.6), as one draws near.
  if (current === 'sleep' && (best.kind === current || best.utility <= bar)) {
    return bankFire(world, villager, bar, considered);
  }
  if (best.kind === current || best.utility <= bar) return null;
  if (best.kind === 'sleep') {
    if (carriesOn(villager)) return null;
    // With wood for the night on its way to the fire, one puts it in and then goes to bed.
    if (current === 'stoke' && mustBank(world, villager)) return null;
    return bankFire(world, villager, best.utility, considered) ?? best;
  }
  if (best.kind === 'eat' || best.kind === 'drink' || best.kind === 'scout') {
    const first = precaution(world, villager, best, considered) ?? best;
    // «Drink first» while drinking already — that is the plan under way.
    return first.kind === current ? null : first;
  }
  return best;
}

/**
 * The bar a plan holds on with: what another option has to be worth to break it off. `firm` — its
 * utility when chosen, or what its need is worth now if that grew (one walking to a bush grows
 * hungrier), raised by `ai.keepMargin`; `fresh` — what it is worth now plus `ai.sleepHold` (at
 * dusk, as sleep comes back little by little, one does not get up and lie down again and again,
 * yet wakes when a need presses; the wish fades towards morning, and one gets up); `loose` — 0 (anything that wins the
 * choice); `fixed` — nothing breaks it.
 */
/** Plans one shivering drops at once when they are worth nothing now (step 2.11). */
const SHIVER_DROPS: ReadonlySet<Activity> = new Set<Activity>(['bury', 'mourn']);

export function holdOf(
  world: World,
  villager: Villager,
  plan: { activity: Activity; utility: number },
): number {
  const activity = ACTIVITY[plan.activity];
  switch (activity.hold) {
    case 'firm': {
      const now = activity.utility?.(world, villager) ?? 0;
      // Step 2.11: a burial or a funeral worth nothing now to one shivering holds nothing — one
      // goes to warm up. Only these: kindling the fire is the very way to get warm (seed 86 froze
      // dropping it again and again).
      if (now === 0 && SHIVER_DROPS.has(plan.activity) && isShivering(villager.needs.warmth)) {
        return 0;
      }
      return Math.max(plan.utility, now) * (1 + DATA.balance.ai.keepMargin);
    }
    case 'fresh':
      return (activity.utility?.(world, villager) ?? 0) + DATA.balance.ai.sleepHold;
    case 'loose':
      return 0;
    case 'fixed':
      return Number.POSITIVE_INFINITY;
  }
}

/**
 * The best option for `villager` now. `bar` — what an option has to beat besides the others (the
 * hold of the plan under way; 0 — none): no source is looked for farther than it could beat it,
 * and a source that is merely not worth the way against the plan is not remembered as in vain.
 * `current` — the activity under way: it is not searched for again.
 */
function weigh(
  world: World,
  villager: Villager,
  considered: Considered[] | undefined,
  bar: number,
  current: Activity | null,
): Choice {
  const rng = world.rng.minds;
  const jitter = DATA.balance.ai.jitterPercent / 100;
  // The family (step 2.3): one carrying an infant works at half, one near her term carries nothing.
  const score = (id: Option) =>
    ACTIVITY[id].utility!(world, villager) *
    character(world, villager, id) *
    workFactor(world, villager, id) *
    (1 + floatRange(rng, -jitter, jitter));
  const note = (entry: Omit<Considered, 'current'>) =>
    considered?.push({ ...entry, current: entry.kind === current });
  // The draws come first, one per option in a fixed order (rest, eat, drink, sleep, work), so the
  // stream does not depend on what is searched.
  let best: Choice = { kind: 'rest', utility: score('rest') };
  note({
    kind: 'rest',
    utility: best.utility,
    searched: false,
    nowhere: false,
  });
  const options = ACTIVITIES.map((activity, order) => ({
    ...activity,
    order,
    ceiling: score(activity.id),
  }));
  // Sleep needs no search: one lies down where one stands (beds and shelters — later steps).
  const sleep = score('sleep');
  note({ kind: 'sleep', utility: sleep, searched: false, nowhere: false });
  if (sleep > best.utility) best = { kind: 'sleep', utility: sleep };
  const work = score('haul');
  // The fire (step 1.9): drawn after the others, so their numbers stay as they were.
  const tending = FIRE_ACTIVITIES.map((id) => ({ id, ceiling: score(id) }));
  // What an option must beat to be of use: the best so far, and the plan under way.
  const beat = () => Math.max(best.utility, bar);
  // Not worth the way against the best of rest and sleep — a search in vain, remembered; against
  // sleep (dusk, night: by morning the source is worth the way again) or against the plan under
  // way — not.
  const vainIfFar = () => best.kind !== 'sleep' && bar <= best.utility;
  // The most promising first: once an upper bound cannot beat the best, neither can the rest.
  options.sort((a, b) => b.ceiling - a.ceiling || a.order - b.order);
  for (const option of options) {
    if (option.id === current) {
      note({ kind: option.id, utility: bar, searched: false, nowhere: false });
      continue;
    }
    if (option.ceiling <= beat()) {
      note({
        kind: option.id,
        utility: option.ceiling,
        searched: false,
        nowhere: false,
      });
      continue;
    }
    // Searched in vain not long ago (nothing at all, or nothing near enough to be worth it): needs
    // change slowly, so it is not worth searching again so soon.
    const vain = villager.nowhere[option.need];
    // Food ripens at the start of a day (step 1.11b): a search in vain before it is out of date.
    const ripened = option.need === 'food' && dayOf(vain) !== dayOf(world.tick);
    if (vain > 0 && !ripened && world.tick - vain < DATA.balance.ai.retryTicks) {
      note({ kind: option.id, utility: 0, searched: false, nowhere: true });
      continue;
    }
    // Nothing near enough to be worth the way a moment ago (step 1.11): not again so soon.
    const far = villager.tooFar[option.need];
    const stale = option.need === 'food' && dayOf(far) !== dayOf(world.tick);
    if (far > 0 && !stale && world.tick - far < DATA.balance.ai.farRetryTicks) {
      note({ kind: option.id, utility: 0, searched: false, nowhere: false });
      continue;
    }
    const childCap =
      isChild(world, villager) &&
      !(option.need === 'water' && villager.needs.water <= DATA.balance.ai.reservePoints)
        ? DATA.balance.family.childReachTiles
        : Number.POSITIVE_INFINITY;
    const maxCost = Math.min(reachFor(option.ceiling, beat()), childCap);
    // What it has to beat, before this option changes the best.
    const bound = beat();
    const vainFar = vainIfFar();
    // Food (step 1.11b): what the villager knows of — bushes, the store in winter.
    const search =
      option.need === 'food'
        ? searchFood(world, villager, maxCost)
        : searchSource(world, villager, option.need, { maxCost });
    let utility = search.ok
      ? option.ceiling *
        availability(search.cost) *
        mealContext(world, villager, option.need, search.cost)
      : 0;
    note({
      kind: option.id,
      utility,
      searched: true,
      nowhere: !search.ok && search.reason === 'nowhere',
    });
    let nowhere = !search.ok && search.reason === 'nowhere';
    if (search.ok && utility > best.utility) {
      const { ok: _, ...found } = search;
      best = { kind: option.id, need: option.need, utility, ...found };
    }
    // No food known anywhere (step 1.11b): go and look for some — scouting.
    if (option.need === 'food' && nowhere) {
      const scouted = scout(world, villager, option.ceiling, best, bound, current, note);
      nowhere = scouted.nowhere;
      utility = scouted.utility;
      if (scouted.choice) best = scouted.choice;
    }
    const inVain = nowhere || (!search.ok && utility === 0 && vainFar);
    villager.nowhere[option.need] = inVain ? world.tick : 0;
    // Found, but not worth the way yet, or nothing near enough to beat the plan under way.
    villager.tooFar[option.need] = !inVain && utility <= bound ? world.tick : 0;
  }
  for (const { id, ceiling } of tending) {
    if (id === current) {
      note({ kind: id, utility: bar, searched: false, nowhere: false });
      continue;
    }
    if (ceiling <= beat()) {
      note({ kind: id, utility: ceiling, searched: false, nowhere: false });
      continue;
    }
    const reach = reachFor(ceiling, beat());
    const found =
      id === 'sit' || id === 'warm'
        ? searchSeat(world, villager, reach)
        : searchWood(world, villager, reach);
    const utility = found ? ceiling * availability(found.cost) : 0;
    note({ kind: id, utility, searched: true, nowhere: found === null });
    if (found && utility > best.utility) best = { kind: id, utility, ...found };
  }
  // The store (step 1.11b): drawn after the fire, so the numbers before stay as they were.
  const storing = score('store');
  // Social life (step 2.2): drawn last.
  const talking = score('talk');
  const roaming = score('roam');
  if (current === 'store') {
    note({ kind: 'store', utility: bar, searched: false, nowhere: false });
  } else {
    best = stock(world, villager, storing, best, beat(), note) ?? best;
  }
  if (current === 'haul') {
    note({ kind: 'haul', utility: bar, searched: false, nowhere: false });
  } else {
    best = haul(world, villager, work, best, beat(), vainIfFar(), note) ?? best;
  }
  if (current === 'talk') {
    note({ kind: 'talk', utility: bar, searched: false, nowhere: false });
  } else {
    best = chat(world, villager, talking, best, beat(), note) ?? best;
  }
  if (current === 'roam') {
    note({ kind: 'roam', utility: bar, searched: false, nowhere: false });
  } else {
    best = roam(world, villager, roaming, best, beat(), note) ?? best;
  }
  // Children (3–7, step 2.4): play near camp or follow their parent/guardian. Drawn only for
  // children so adults' `minds` RNG stream stays untouched.
  if (isChild(world, villager)) {
    const playing = score('play');
    const following = score('follow');
    if (current === 'play') {
      note({ kind: 'play', utility: bar, searched: false, nowhere: false });
    } else {
      best = childPlay(world, villager, playing, best, beat(), note) ?? best;
    }
    if (current === 'follow') {
      note({ kind: 'follow', utility: bar, searched: false, nowhere: false });
    } else {
      best = childFollow(world, villager, following, best, beat(), note) ?? best;
    }
  }
  // Feeding a hungry child (3–7): drawn only when a child actually needs feeding so childless
  // worlds keep their exact `minds` RNG stream.
  if (feedWorth(world, villager) > 0) {
    const feeding = score('feed');
    if (current === 'feed') {
      note({ kind: 'feed', utility: bar, searched: false, nowhere: false });
    } else {
      best = feedChildOption(world, villager, feeding, best, beat(), note) ?? best;
    }
  }
  // The dead (step 2.8): drawn only while a body lies unburied, a funeral goes on or a grave of one
  // close is there to visit, so a world without its dead keeps its `minds` stream as it was.
  if (anyUnburied(world) && canBury(world, villager)) {
    const burying = score('bury');
    if (current === 'bury') {
      note({ kind: 'bury', utility: bar, searched: false, nowhere: false });
    } else {
      best = buryOption(world, villager, burying, best, beat(), note) ?? best;
    }
  }
  const funeral = funeralFor(world, villager);
  if (funeral) {
    const mourning = score('mourn');
    if (current === 'mourn') {
      note({ kind: 'mourn', utility: bar, searched: false, nowhere: false });
    } else {
      best = graveOption(world, villager, 'mourn', funeral, mourning, best, beat(), note) ?? best;
    }
  }
  const grave = graveToVisit(world, villager);
  if (grave) {
    const visiting = score('visit');
    if (current === 'visit') {
      note({ kind: 'visit', utility: bar, searched: false, nowhere: false });
    } else {
      best =
        graveOption(world, villager, 'visit', grave.dead, visiting, best, beat(), note) ?? best;
    }
  }
  // Crafts (step 3.1): drawn only when there is something to do about the things people lack.
  if (current === 'supply' || current === 'craft' || current === 'equip') {
    note({ kind: current, utility: bar, searched: false, nowhere: false });
  } else if (mayCraft(world, villager, beat())) {
    const work = chooseCraft(world, villager);
    if (work === null) villager.noCraft = world.tick;
    else best = crafting(world, villager, work, score(work.kind), best, beat(), note) ?? best;
  }
  return best;
}

/** Is it worth asking what to craft: no better plan under way, and not in vain a moment ago? */
function mayCraft(world: World, villager: Villager, beat: number): boolean {
  const { equipUtility, spiritLeft } = DATA.balance.craft;
  if (world.camp.workshop === null || !isCrafter(world, villager)) return false;
  // One who longs for company or for a rest of the soul is no crafter now.
  if (Math.min(villager.needs.social, villager.needs.leisure) < spiritLeft) return false;
  if (equipUtility * character(world, villager, 'craft') * 1.2 <= beat) return false;
  const vain = villager.noCraft;
  if (vain !== 0 && world.tick - vain < DATA.balance.ai.workRetryTicks) return false;
  return woodAtHand(world);
}

/** The fire comes first (step 3.1): it burns, and there is wood for it — or none to be gathered. */
function woodAtHand(world: World): boolean {
  if (!knowsFire(world)) return true;
  if (!isBurning(world)) return false;
  const wood = inPile(world, 'branches') + world.fire.fuel;
  return wood >= DATA.balance.craft.woodFirst || !anyLoose(world);
}

/**
 * Crafts (step 3.1): walk to a ready thing, to a free place at the workshop, or to the nearest
 * object raw materials are taken from — `ceiling` (less for others' things) × availability; only if
 * it is done before the evening and one's warmth lasts. Null — not chosen; asked again later.
 */
function crafting(
  world: World,
  villager: Villager,
  work: Craftwork,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Crafting | null {
  const worth = work.own ? ceiling : ceiling * DATA.balance.craft.othersFactor;
  if (worth <= beat) {
    note({ kind: work.kind, utility: worth, searched: false, nowhere: false });
    return null;
  }
  const maxCost = Math.min(reachFor(worth, beat), coldReach(world, villager));
  const found = craftPlace(world, villager, work, maxCost);
  const busy =
    work.kind === 'craft'
      ? DATA.recipes.get(work.recipe).work
      : work.kind === 'supply'
        ? DATA.materials.get(work.resource).ticks * work.count
        : DATA.balance.craft.equipTicks;
  // The workshop is by the camp: the thing is done before the night; raw materials are at home
  // before the evening at the hearth, there and back.
  const { tickOfDay } = calendarAt(world.tick);
  const walk = (found?.cost ?? 0) * DATA.balance.movement.walkTicksPerTile;
  const evening =
    work.kind === 'supply' && hearthOf(world) ? eveningStart(world.tick) : PHASE_START.night;
  const away = (work.kind === 'supply' ? 2 : 1) * walk + busy;
  const inTime = tickOfDay + away <= evening;
  const loss = -warmthPerTick(airTemperature(world));
  const warm = villager.needs.warmth - loss * busy >= DATA.balance.ai.reservePoints;
  // Nor will the fire go out meanwhile: it is fed first.
  const { fuelLeft } = DATA.balance.craft;
  const burning = !isBurning(world) || world.fire.fuel - burnPerTick(world) * away >= fuelLeft;
  const utility = found && inTime && warm && burning ? worth * availability(found.cost) : 0;
  const useful = found !== null && utility > best.utility;
  villager.noCraft = useful ? 0 : world.tick;
  note({ kind: work.kind, utility, searched: true, nowhere: found === null });
  return useful ? { kind: work.kind, utility, ...found } : null;
}

/** Where `villager` goes for `work`, and the way there; null — none within `maxCost`. */
function craftPlace(
  world: World,
  villager: Villager,
  work: Craftwork,
  maxCost: number,
): Found | null {
  const occupied = occupancyFor(world, villager);
  /** The way to the nearest free tile of `goals` and the source there. */
  const walk = (
    isGoal: (x: number, y: number) => boolean,
    towards: Tile[] | null,
    sourceAt: (tile: Tile) => Source,
  ): Found | null => {
    const result = findNearest(
      world.map,
      world.objects,
      { x: villager.x, y: villager.y },
      (x, y) => isGoal(x, y) && !occupied.busy(x, y),
      { avoid: occupied.taken, maxCost, ...(towards === null ? {} : { towards }) },
    );
    if (!result.ok) return null;
    const { tile, path, cost } = result;
    return { source: sourceAt(tile), goal: tile, path, cost };
  };
  if (work.kind === 'supply') {
    const quarries = quarriesOf(world, work.resource);
    if (quarries.length === 0) return null;
    const beside = besideTest(world, 'food', quarries);
    const near = quarries.length <= TOWARDS_MOST ? sidesOf(world, quarries) : null;
    return walk(beside, near, (tile) => {
      const object = quarries.find(
        (quarry) => Math.abs(quarry.x - tile.x) + Math.abs(quarry.y - tile.y) === 1,
      )!;
      const { resource, count } = work;
      return { kind: 'quarry', object: object.id, resource, count, x: object.x, y: object.y };
    });
  }
  if (work.kind === 'craft') {
    const place = world.camp.workshop!;
    const benches = BENCHES.map(([dx, dy]) => ({ x: place.x + dx, y: place.y + dy }));
    return walk(
      (x, y) => benches.some((bench) => bench.x === x && bench.y === y),
      benches,
      () => ({ kind: 'bench', recipe: work.recipe, x: place.x, y: place.y }),
    );
  }
  const things = readyThings(world, villager, work.resource);
  if (things.length === 0) return null;
  const at = (x: number, y: number) => things.find((thing) => thing.x === x && thing.y === y);
  return walk(
    (x, y) => at(x, y) !== undefined,
    things.map(({ x, y }) => ({ x, y })),
    ({ x, y }) => ({ kind: 'ready', item: at(x, y)!.id, resource: work.resource, x, y }),
  );
}

/**
 * Burying (step 2.8): walk to the nearest body lying unburied that no one else goes to (onto its
 * tile), worth `ceiling` × availability; in the cold — no farther than `coldReach`. Null — not chosen.
 */
function buryOption(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Bury | null {
  if (ceiling <= beat) {
    note({ kind: 'bury', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const bodies = unburied(world).filter(
    (dead) =>
      !isTaken(world, dead.rest.x, dead.rest.y, villager) &&
      !isGoalOfAnother(world, { x: dead.rest.x, y: dead.rest.y }, villager),
  );
  const at = (x: number, y: number) =>
    bodies.find((dead) => dead.rest.x === x && dead.rest.y === y);
  let found: Found | null = null;
  let dead: Deceased | undefined;
  const here = at(villager.x, villager.y);
  if (here && !isStepping(villager)) {
    dead = here;
    found = { source: bodySource(here), goal: { x: villager.x, y: villager.y }, path: [], cost: 0 };
  } else if (bodies.length > 0) {
    const result = findNearest(
      world.map,
      world.objects,
      { x: villager.x, y: villager.y },
      (x, y) => at(x, y) !== undefined,
      {
        avoid: occupancyFor(world, villager).taken,
        // In the cold no farther than one's warmth lasts there and back (as for work).
        maxCost: Math.min(reachFor(ceiling, beat), coldReach(world, villager)),
        towards: bodies.map((body) => ({ x: body.rest.x, y: body.rest.y })),
      },
    );
    if (result.ok) {
      dead = at(result.tile.x, result.tile.y)!;
      found = { source: bodySource(dead), goal: result.tile, path: result.path, cost: result.cost };
    }
  }
  const utility = found ? ceiling * availability(found.cost) : 0;
  note({ kind: 'bury', utility, searched: true, nowhere: found === null });
  if (!found || !dead || utility <= best.utility) return null;
  return { kind: 'bury', utility, dead: dead.id, ...found };
}

/** The body of `dead` lying on its tile, as what a walk leads to. */
function bodySource(dead: Deceased): Source {
  return { kind: 'body', dead: dead.id, x: dead.rest.x, y: dead.rest.y };
}

/**
 * Seeing off one close (`mourn`, step 2.8: by the plot where it is carried or laid, within
 * `burial.mournTiles`) or visiting its grave (`visit`: beside it, not in the evening); in the cold —
 * no farther than `coldReach`. Null — not chosen.
 */
function graveOption(
  world: World,
  villager: Villager,
  kind: 'mourn' | 'visit',
  dead: Deceased,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Mourn | null {
  if (ceiling <= beat) {
    note({ kind, utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const at = { x: dead.rest.x, y: dead.rest.y };
  const rings = kind === 'mourn' ? DATA.balance.burial.mournTiles : 1;
  // In the cold no farther than one's warmth lasts there and back (as for work and strolls).
  const maxCost = Math.min(reachFor(ceiling, beat), coldReach(world, villager));
  const spot = maxCost > 0 ? spotNear(world, villager, at, rings, maxCost) : null;
  const utility = spot ? ceiling * availability(spot.cost) : 0;
  note({ kind, utility, searched: true, nowhere: spot === null });
  if (!spot || utility <= best.utility) return null;
  return { kind, utility, dead: dead.id, source: { kind: 'grave', dead: dead.id, ...at }, ...spot };
}

/**
 * Bringing food to a hungry child (3–7): prefers real food from the camp store, falling back to
 * the nearest known ripe bush (or walking straight to the child if already carrying food).
 */
function feedChildOption(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Feed | null {
  if (ceiling <= beat) {
    note({ kind: 'feed', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const child = hungryChildFor(world, villager);
  if (!child) {
    note({ kind: 'feed', utility: 0, searched: false, nowhere: true });
    return null;
  }
  const toKid = searchBeside(world, villager, child);
  if (!toKid) {
    note({ kind: 'feed', utility: 0, searched: true, nowhere: true });
    return null;
  }
  const maxCost = reachFor(ceiling, beat);
  let found: Found | null = null;
  if (villager.load && isFood(villager.load.resource)) {
    found = toKid;
  } else {
    found = searchStore(world, villager, maxCost);
    if (!found) {
      const unit = DATA.balance.eating.biteRations;
      const bush = searchSource(world, villager, 'food', {
        maxCost,
        only: (object) => object.stock >= unit - 1e-9,
      });
      if (bush.ok) {
        const { ok: _, ...rest } = bush;
        found = rest;
      }
    }
  }
  const utility = found ? ceiling * availability(found.cost) : 0;
  note({ kind: 'feed', utility, searched: true, nowhere: found === null });
  if (!found || utility <= best.utility) return null;
  return { kind: 'feed', utility, child: child.id, ...found };
}

/**
 * A child's play (step 2.4): pick a free tile near camp (or near another playing child), walk
 * there and play; not at night or in freezing weather away from the fire.
 */
function childPlay(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Play | null {
  if (ceiling <= beat) {
    note({ kind: 'play', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  if (hearthOf(world) && isEveningOrNight(world.tick)) {
    note({ kind: 'play', utility: 0, searched: false, nowhere: false });
    return null;
  }
  const { map, objects, camp } = world;
  const rng = world.rng.minds;
  const playmate = world.villagers.list.find(
    (other) => other !== villager && other.action.kind === 'play' && isChild(world, other),
  );
  const center = playmate ? { x: playmate.x, y: playmate.y } : { x: camp.x, y: camp.y };
  const radius = playmate ? 2 : 4;
  let target: Tile | null = null;
  for (let tries = 0; tries < 8; tries++) {
    const x = center.x + intRange(rng, -radius, radius);
    const y = center.y + intRange(rng, -radius, radius);
    if (!inside(map, x, y)) continue;
    if (x === camp.x && y === camp.y) continue;
    if (tileSpeed(map, objects, x, y) <= 0) continue;
    if (objectAt(map, objects, x, y) !== undefined) continue;
    if (isTaken(world, x, y, villager) || isGoalOfAnother(world, { x, y }, villager)) continue;
    target = { x, y };
    break;
  }
  if (!target) {
    note({ kind: 'play', utility: 0, searched: true, nowhere: true });
    return null;
  }
  const result = findPath(map, objects, { x: villager.x, y: villager.y }, target, {
    avoid: occupancyFor(world, villager).taken,
  });
  if (!result.ok) {
    note({ kind: 'play', utility: 0, searched: true, nowhere: true });
    return null;
  }
  const utility = ceiling * availability(result.cost);
  note({ kind: 'play', utility, searched: true, nowhere: false });
  if (utility <= best.utility) return null;
  return {
    kind: 'play',
    utility,
    source: { kind: 'spot', x: target.x, y: target.y },
    goal: target,
    path: result.path,
    cost: result.cost,
  };
}

/**
 * A child following its parent or guardian (step 2.4): walks to a free tile within
 * `family.childFollowTiles` of the guardian when they are awake and within reach.
 */
function childFollow(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Follow | null {
  if (ceiling <= beat) {
    note({ kind: 'follow', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const guardian = guardianOf(world, villager);
  if (!guardian || guardian.action.kind === 'sleep') {
    note({ kind: 'follow', utility: 0, searched: false, nowhere: true });
    return null;
  }
  const maxDist = DATA.balance.family.childFollowTiles;
  const dist = Math.max(Math.abs(guardian.x - villager.x), Math.abs(guardian.y - villager.y));
  // Already tagging right behind the guardian — no need to start a new follow walk.
  if (dist <= maxDist) {
    note({ kind: 'follow', utility: 0, searched: false, nowhere: false });
    return null;
  }
  const maxCost = Math.min(
    reachFor(ceiling, beat),
    DATA.balance.family.childReachTiles,
    coldReach(world, villager),
  );
  const found = searchBeside(world, villager, guardian, maxCost);
  const utility = found ? ceiling * availability(found.cost) : 0;
  note({ kind: 'follow', utility, searched: true, nowhere: found === null });
  if (!found || utility <= best.utility) return null;
  return { kind: 'follow', utility, guardian: guardian.id, ...found };
}

/**
 * Could `other` be talked to now (step 2.2): if `seated` — it sits at the fire; else it is awake,
 * not in a talk already, and at rest (standing or strolling near home), or busy with something its
 * own wish to talk (urgency of company²) outweighs — one who longs for company leaves the
 * branches for a talk, one who does not goes on working.
 */
function canTalkTo(world: World, other: Villager, seated: boolean): boolean {
  const { action, plan } = other;
  // An infant in arms (step 2.3) does not talk yet.
  if (action.kind === 'carried') return false;
  if (seated) return action.kind === 'sit';
  if (action.kind === 'sleep' || action.kind === 'talk' || action.kind === 'await') return false;
  if (plan.activity === 'talk' || plan.activity === 'sleep') return false;
  if (plan.activity === 'rest') return action.kind === 'idle' || action.kind === 'walk';
  return ACTIVITY.talk.utility!(world, other) > holdOf(world, other, plan);
}

/**
 * Ticks left for a talk begun now (step 2.2): it ends by nightfall — at night one sleeps.
 */
export function talkRoom(tick: number): number {
  const { tickOfDay } = calendarAt(tick);
  return tickOfDay < PHASE_START.night ? PHASE_START.night - tickOfDay : 0;
}

/**
 * A talk (step 2.2), if it beats `best` and `beat`. Sitting at the fire with another one sitting
 * within `social.seatedTiles`: one talks without getting up — worth the need (`ceiling`) plus
 * sitting at the fire itself (`sitWorth`: talking there is sitting there too). Otherwise: walk to
 * the nearest one at rest within `social.reachTiles` (and the warmth of the cold) — `ceiling` ×
 * availability of the tile beside it. Null — not chosen.
 */
function chat(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Chat | null {
  // Not begun so late that it could not last its shortest before nightfall.
  if (talkRoom(world.tick) < DATA.balance.social.talkTicks.min) {
    note({ kind: 'talk', utility: 0, searched: false, nowhere: false });
    return null;
  }
  const others = world.villagers.list.filter((other) => other !== villager);
  if (villager.action.kind === 'sit') {
    const near = DATA.balance.social.seatedTiles;
    const seated = others
      .filter(
        (other) =>
          canTalkTo(world, other, true) &&
          Math.max(Math.abs(other.x - villager.x), Math.abs(other.y - villager.y)) <= near,
      )
      .sort((a, b) => straightWay(villager, a) - straightWay(villager, b) || a.id - b.id)[0];
    if (seated) {
      const utility = ceiling + sitWorth(world, villager);
      note({ kind: 'talk', utility, searched: true, nowhere: false });
      if (utility <= Math.max(best.utility, beat)) return null;
      return {
        kind: 'talk',
        utility,
        partner: seated.id,
        seated: true,
        source: { kind: 'villager', villager: seated.id, x: seated.x, y: seated.y },
        goal: { x: villager.x, y: villager.y },
        path: [],
        cost: 0,
      };
    }
  }
  if (ceiling <= beat) {
    note({ kind: 'talk', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const maxCost = Math.min(
    reachFor(ceiling, beat),
    DATA.balance.social.reachTiles,
    coldReach(world, villager),
  );
  const free = others
    .filter(
      (other) => canTalkTo(world, other, false) && leastCost(world.map, villager, other) <= maxCost,
    )
    .sort((a, b) => straightWay(villager, a) - straightWay(villager, b) || a.id - b.id);
  if (free.length === 0) {
    note({ kind: 'talk', utility: 0, searched: false, nowhere: true });
    return null;
  }
  const partner = free[0]!;
  const found = searchBeside(world, villager, partner, maxCost);
  const utility = found ? ceiling * availability(found.cost) : 0;
  note({ kind: 'talk', utility, searched: true, nowhere: found === null });
  if (!found || utility <= best.utility) return null;
  return { kind: 'talk', utility, partner: partner.id, seated: false, ...found };
}

/**
 * A tile beside villager `other` for `villager` to stand on and talk (step 2.2): to its left or
 * right (they face each other in profile), else above or below it; bare, nobody there or walking
 * there. Null — none within `maxCost`.
 */
export function searchBeside(
  world: World,
  villager: Villager,
  other: Villager,
  maxCost?: number,
): Found | null {
  const { map, objects } = world;
  const at = { x: other.toX, y: other.toY };
  const spot = (x: number, y: number) =>
    inside(map, x, y) &&
    (x !== world.camp.x || y !== world.camp.y) &&
    tileSpeed(map, objects, x, y) > 0 &&
    objectAt(map, objects, x, y) === undefined &&
    !isTaken(world, x, y, villager) &&
    !isGoalOfAnother(world, { x, y }, villager);
  for (const sides of [
    [
      [1, 0],
      [-1, 0],
    ],
    [
      [0, 1],
      [0, -1],
    ],
  ] as const) {
    const tiles = sides
      .map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }))
      .filter((tile) => spot(tile.x, tile.y));
    if (tiles.length === 0) continue;
    const here = tiles.find((tile) => tile.x === villager.x && tile.y === villager.y);
    const source = { kind: 'villager', villager: other.id, x: at.x, y: at.y } as const;
    if (here && !isStepping(villager)) return { source, goal: here, path: [], cost: 0 };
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
    if (result.ok) return { source, goal: result.tile, path: result.path, cost: result.cost };
  }
  return null;
}

/**
 * A stroll (step 2.2), if it beats `best` and `beat`: worth the need of leisure (`ceiling`) —
 * the way is the point of it, not a cost — but not in the evening or at night with a hearth (that
 * is the time of the fire), no farther than one gets back by the evening and than one's warmth
 * lasts. The goal — the prettiest of `leisure.roamTries` random places (`roamGoal`). Null — not
 * chosen.
 */
function roam(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Roam | null {
  if (ceiling <= beat) {
    note({ kind: 'roam', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  let maxCost = coldReach(world, villager);
  if (hearthOf(world)) {
    if (isEveningOrNight(world.tick)) {
      note({ kind: 'roam', utility: 0, searched: false, nowhere: false });
      return null;
    }
    const gaze = DATA.balance.leisure.gazeTicks.max;
    const spare = untilEvening(world.tick) - gaze;
    maxCost = Math.min(maxCost, spare / (2 * paceOf(villager)));
  }
  const found = maxCost > 0 ? roamGoal(world, villager, maxCost) : null;
  const utility = found ? ceiling : 0;
  note({ kind: 'roam', utility, searched: true, nowhere: found === null });
  if (!found || utility <= best.utility) return null;
  return { kind: 'roam', utility, ...found };
}

/** How pretty a place is to look around (step 2.2): water and flowers within 2 tiles. */
function beauty(world: World, x: number, y: number): number {
  const { map, objects } = world;
  let points = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!inside(map, tx, ty)) continue;
      if (isWater(map, tx, ty)) points += 1;
      const object = objectAt(map, objects, tx, ty);
      if (
        object &&
        (object.def === 'flowers' || object.def === 'tall_grass') &&
        object.state !== TRODDEN
      )
        points += 2;
    }
  }
  return points;
}

/**
 * Where to stroll (step 2.2): of `leisure.roamTries` random places `leisure.roamTiles` away from
 * where the villager stands (draws from the stream `social`), the prettiest it can reach within
 * `maxCost`; ties — the first drawn. Null — none.
 */
export function roamGoal(world: World, villager: Villager, maxCost: number): Found | null {
  const { roamTiles, roamTries } = DATA.balance.leisure;
  const { map, objects } = world;
  const rng = world.rng.social;
  // Step 2.6: a wanderer goes farther, a homebody stays near (the same draws, scaled).
  const reach = traitFactor(villager, 'roam_reach');
  const places: { tile: Tile; beauty: number }[] = [];
  for (let attempt = 0; attempt < roamTries; attempt++) {
    const dx = Math.round(intRange(rng, -roamTiles.max, roamTiles.max) * reach);
    const dy = Math.round(intRange(rng, -roamTiles.max, roamTiles.max) * reach);
    const far = Math.max(Math.abs(dx), Math.abs(dy));
    if (far < Math.round(roamTiles.min * reach)) continue;
    const x = villager.x + dx;
    const y = villager.y + dy;
    if (!inside(map, x, y) || (x === world.camp.x && y === world.camp.y)) continue;
    if (tileSpeed(map, objects, x, y) <= 0 || objectAt(map, objects, x, y) !== undefined) continue;
    if (isTaken(world, x, y, villager) || isGoalOfAnother(world, { x, y }, villager)) continue;
    if (leastCost(world.map, villager, { x, y }) > maxCost) continue;
    places.push({ tile: { x, y }, beauty: beauty(world, x, y) });
  }
  places.sort((a, b) => b.beauty - a.beauty);
  for (const place of places) {
    const result = findPath(map, objects, { x: villager.x, y: villager.y }, place.tile, {
      avoid: occupancyFor(world, villager).taken,
    });
    if (!result.ok || result.cost > maxCost) continue;
    return {
      source: { kind: 'spot', x: place.tile.x, y: place.tile.y },
      goal: place.tile,
      path: result.path,
      cost: result.cost,
    };
  }
  return null;
}

/**
 * Scouting (step 1.11b): no food known with something on it — walk to the nearest land not yet
 * explored (./memory.ts `searchFrontier`), worth the meal's `ceiling` × `ai.scoutFactor` ×
 * availability of that edge × the meal's context (the cold, the evening). `nowhere` — the whole
 * reachable land explored (then the search is not repeated for `ai.retryTicks`); `utility` — what
 * scouting is worth (0 — not looked into or nowhere to go); `choice` — chosen, it beats `best`.
 */
function scout(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  current: Activity | null,
  note: (entry: Omit<Considered, 'current'>) => void,
): { nowhere: boolean; utility: number; choice: Scout | null } {
  const top = ceiling * DATA.balance.ai.scoutFactor;
  if (current === 'scout') {
    note({ kind: 'scout', utility: beat, searched: false, nowhere: false });
    return { nowhere: false, utility: 0, choice: null };
  }
  if (top <= beat) {
    note({ kind: 'scout', utility: top, searched: false, nowhere: false });
    return { nowhere: false, utility: 0, choice: null };
  }
  const frontier = searchFrontier(world, villager, busyFor(world, villager), reachFor(top, beat));
  // In the cold, only as far as one's warmth lasts there and back to the camp — even starving.
  if (frontier.ok && !warmEnough(world, villager, frontier.tile, frontier.cost)) {
    note({ kind: 'scout', utility: 0, searched: true, nowhere: false });
    return { nowhere: false, utility: 0, choice: null };
  }
  if (!frontier.ok) {
    const nowhere = frontier.reason === 'unreachable';
    note({ kind: 'scout', utility: 0, searched: true, nowhere });
    return { nowhere, utility: 0, choice: null };
  }
  const utility =
    top *
    availability(frontier.cost) *
    mealContext(world, villager, 'food', scoutReach(world, frontier.tile, frontier.cost));
  note({ kind: 'scout', utility, searched: true, nowhere: false });
  const choice: Scout | null =
    utility > best.utility
      ? {
          kind: 'scout',
          need: 'food',
          utility,
          source: { kind: 'spot', x: frontier.tile.x, y: frontier.tile.y },
          goal: frontier.tile,
          path: frontier.path,
          cost: frontier.cost,
        }
      : null;
  return { nowhere: false, utility, choice };
}

/**
 * Does warmth last for a leg of scouting in the cold (step 1.11b): to `goal` (`cost` tiles of grass
 * by path) and from there back to the camp, warmth stays above `ai.reservePoints` at the temperature
 * of the air now. Warm weather — always.
 */
function warmEnough(world: World, villager: Villager, goal: Tile, cost: number): boolean {
  const loss = -warmthPerTick(airTemperature(world));
  if (loss <= 0) return true;
  const walk = (cost + straightWay(goal, world.camp)) * paceOf(villager);
  return villager.needs.warmth - walk * loss >= DATA.balance.ai.reservePoints;
}

/**
 * How far a leg of scouting really takes one, tiles of grass, for its context (the cold, the
 * evening — they count the way there and back): legs follow one another farther from the camp,
 * and the way back is to the camp — the longer of the leg and the way from its end to the camp.
 */
function scoutReach(world: World, goal: Tile, cost: number): number {
  return Math.max(cost, straightWay(goal, world.camp));
}

/**
 * Storing food for the winter (step 1.11b): pick food that keeps from a bush one knows of and carry
 * it to the store, if it beats `best` and `beat` — `ceiling` (the utility of storing with its
 * jitter) × availability of the nearest such bush × the evening. Searched only if it could win,
 * no farther than one's warmth lasts (`coldReach`), and not again for `ai.workRetryTicks` after a
 * search in vain. Null — not chosen.
 */
function stock(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  note: (entry: Omit<Considered, 'current'>) => void,
): Stock | Scout | null {
  if (ceiling <= beat) {
    note({ kind: 'store', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const child = isChild(world, villager);
  const vain = villager.noStore;
  const ripened = dayOf(vain) !== dayOf(world.tick);
  const inSeason = child
    ? berriesInSeason(world) && childBerryRoom(world)
    : storableInSeason(world);
  // Out of the seasons of food that keeps (spring, summer for adults) there is nothing to store.
  if (!inSeason || (vain > 0 && !ripened && world.tick - vain < DATA.balance.ai.retryTicks)) {
    note({ kind: 'store', utility: 0, searched: false, nowhere: true });
    return null;
  }
  const maxCost = Math.min(
    reachFor(ceiling, beat),
    coldReach(world, villager),
    child ? DATA.balance.family.childErrandTiles : Number.POSITIVE_INFINITY,
  );
  const search = pickSearch(world, villager, maxCost);
  // Picking takes time too: a handful every `stores.pickTicks`, an armful in the hands.
  const picking =
    (DATA.balance.stores.pickTicks / toolSpeed(villager, 'store')) *
    handsOf(world, villager, child ? 'berries' : 'nuts');
  const utility = search.ok
    ? ceiling * availability(search.cost) * lateTrip(world, search.cost, picking)
    : 0;
  const useful = search.ok && utility > best.utility;
  note({
    kind: 'store',
    utility,
    searched: true,
    nowhere: !search.ok && search.reason === 'nowhere',
  });
  if (search.ok) {
    // Storing is no pressing matter: not worth it now — not looked into again for a while.
    villager.noStore = useful ? 0 : world.tick;
    if (!useful) return null;
    const { ok: _, ...found } = search;
    return { kind: 'store', utility, ...found };
  }
  // No food that keeps known while it could be on bushes: go and look for some (scouting).
  // Children 5–7 stay near camp and do not scout.
  if (search.reason === 'nowhere' && !child) {
    const top = ceiling * DATA.balance.ai.scoutFactor;
    const frontier =
      top > beat ? searchFrontier(world, villager, busyFor(world, villager), maxCost) : null;
    if (frontier?.ok) {
      const worth =
        top *
        availability(frontier.cost) *
        lateTrip(world, scoutReach(world, frontier.tile, frontier.cost), 0);
      note({ kind: 'scout', utility: worth, searched: true, nowhere: false });
      if (worth > best.utility) {
        villager.noStore = 0;
        return {
          kind: 'scout',
          need: 'food',
          utility: worth,
          source: { kind: 'spot', x: frontier.tile.x, y: frontier.tile.y },
          goal: frontier.tile,
          path: frontier.path,
          cost: frontier.cost,
        };
      }
    }
  }
  // Scouting for food to store is no pressing matter: not looked into again for a while.
  villager.noStore = world.tick;
  return null;
}

/** Tiles another villager than `self` stands on or walks to. */
function busyFor(world: World, self: Villager): (x: number, y: number) => boolean {
  return occupancyFor(world, self).busy;
}

/** Activities at the fire, in the order of their jitter draws (after all the others; `warm` — 1.10). */
const FIRE_ACTIVITIES: readonly FireActivity[] = ['kindle', 'stoke', 'sit', 'warm'];

/**
 * Work (step 1.7): carry a loose item to the pile, if it beats `best` and `beat` — `ceiling` (the
 * utility of work with its jitter) × availability of the nearest such item. Searched only if it
 * could win, and not again for `ai.workRetryTicks` after a search in vain (`vainIfFar` — is
 * nothing near enough a search in vain, or only not worth it against the plan under way). Null —
 * not chosen.
 */
function haul(
  world: World,
  villager: Villager,
  ceiling: number,
  best: Choice,
  beat: number,
  vainIfFar: boolean,
  note: (entry: Omit<Considered, 'current'>) => void,
): Haul | null {
  if (ceiling <= beat) {
    note({ kind: 'haul', utility: ceiling, searched: false, nowhere: false });
    return null;
  }
  const vain = villager.noWork;
  if (!anyLoose(world)) {
    // Nothing lies loose that the pile has room for: no work at all, nothing to search.
    note({ kind: 'haul', utility: 0, searched: false, nowhere: true });
    return null;
  }
  if (vain > 0 && world.tick - vain < DATA.balance.ai.workRetryTicks) {
    note({ kind: 'haul', utility: 0, searched: false, nowhere: true });
    return null;
  }
  // Work that would last into the evening is worth less (step 1.9): if that is too little to win,
  // only work done by the evening is worth looking for — a shorter search.
  let maxCost = Math.min(
    reachFor(ceiling, beat),
    isChild(world, villager) ? DATA.balance.family.childErrandTiles : Number.POSITIVE_INFINITY,
  );
  if (hearthOf(world) && ceiling * DATA.balance.fire.eveningWork <= beat) {
    maxCost = Math.min(
      maxCost,
      untilEvening(world.tick) / (2 * DATA.balance.movement.walkTicksPerTile),
    );
  }
  maxCost = Math.min(maxCost, coldReach(world, villager));
  const found = searchLoose(world, villager, { maxCost });
  const utility = found ? ceiling * availability(found.cost) * eveningWork(world, found.cost) : 0;
  const useful = found !== null && utility > best.utility;
  villager.noWork = useful || !vainIfFar ? 0 : world.tick;
  note({ kind: 'haul', utility, searched: true, nowhere: found === null });
  if (!found || !useful) return null;
  return { kind: 'haul', utility, ...found };
}

/**
 * How far one may go for work in the cold (step 1.10), tiles of grass: to the item, from it to the
 * camp (no farther than there and back again plus where one stands now), warmth must stay above
 * `ai.reservePoints` at the temperature of the air now — in winter one works near the fire and warms
 * up first. Warm weather — no limit.
 */
export function coldReach(world: World, villager: Villager): number {
  const loss = -warmthPerTick(airTemperature(world));
  if (loss <= 0) return Number.POSITIVE_INFINITY;
  const spare = villager.needs.warmth - DATA.balance.ai.reservePoints;
  if (spare <= 0) return 0;
  const budget = spare / (loss * paceOf(villager));
  return Math.max(0, (budget - straightWay(villager, world.camp)) / 2);
}

/** The day a tick falls on, from 0. */
function dayOf(tick: number): number {
  return Math.floor(tick / DATA.balance.time.ticksPerDay);
}

/** Ticks from `tick` to the evening (step 1.9): 0 in the evening, till the next evening at night. */
function untilEvening(tick: number): number {
  const { tickOfDay } = calendarAt(tick);
  const evening = eveningStart(tick);
  if (tickOfDay < evening) return evening - tickOfDay;
  if (tickOfDay < PHASE_START.night) return 0;
  return DATA.balance.time.ticksPerDay - tickOfDay + evening;
}

/**
 * Before a trip: would another need fall below `ai.reservePoints` by the time the villager is
 * back (the way there and back, plus the meal or the drink itself)? Then meet that one first —
 * drink before walking far for berries; in the cold (step 1.10) — warm up at the fire before
 * walking far for nuts. Null — the trip may go ahead.
 */
function precaution(
  world: World,
  villager: Villager,
  trip: Trip | Scout,
  considered?: Considered[],
): Choice | null {
  const ticks = 2 * trip.cost * paceOf(villager) + fillTicks(trip.need, villager);
  for (const activity of ACTIVITIES) {
    if (activity.need === trip.need) continue;
    const now = villager.needs[activity.need];
    // Full already (no room to top up): go anyway — the trip is just long.
    if (isSated(now, activity.need)) continue;
    const left = now - ticks * fallPerTick(activity.need);
    if (left >= DATA.balance.ai.reservePoints) continue;
    const found = findSource(world, villager, activity.need);
    if (!found) continue;
    const pressing = urgency(villager.needs[activity.need]);
    const utility = pressing * pressing * availability(found.cost);
    considered?.push({
      kind: activity.id,
      utility,
      searched: true,
      nowhere: false,
      current: false,
    });
    // The trip put first is a trip too (step 1.12): in the cold, warm up before it as well — a
    // starving one sent for far food ahead of a drink froze on the way.
    const warm = warmFirst(world, villager, found.cost, found.goal, trip, considered);
    if (warm) return warm;
    // It is worth what the trip it goes ahead of is worth: that is what it holds on with.
    return {
      kind: activity.id,
      need: activity.need,
      utility: trip.utility,
      ahead: trip.kind,
      ...found,
    };
  }
  return warmFirst(world, villager, trip.cost, trip.goal, trip, considered);
}

/**
 * With a load, home already as night falls (step 3.6): does sleep wait till it is put down? Yes, a
 * step or two from the pile (`fire.nearTiles`), unless one is dropping with weariness
 * (`ai.reservePoints`): an armful carried from afar is not thrown down beside the fire (two loads of
 * a pair's year were thrown down for sleep — a third of them within five tiles of it). Farther off
 * night is night: the way with a load is slow, and it would cost the sleep.
 */
function carriesOn(villager: Villager): boolean {
  const { action, load, needs } = villager;
  if (load === null || needs.sleep <= DATA.balance.ai.reservePoints) return false;
  if (action.kind === 'put_down') return true;
  if (action.kind !== 'walk' || action.purpose !== 'carry') return false;
  return straightWay(villager, action.goal) <= DATA.balance.fire.nearTiles;
}

/**
 * Before lying down (step 3.6): a fire that will not last till the morning is fed first — whoever
 * comes to it late, its evening gone on a long way home, does not lie down beside dying embers with
 * a full pile at hand. Only from where one would walk to the fire to sleep (`bedReach`), and not one
 * dropping with weariness (`ai.reservePoints`). It is worth what the sleep it goes ahead of is.
 * Null — sleep may go ahead.
 */
function bankFire(
  world: World,
  villager: Villager,
  utility: number,
  considered?: Considered[],
): Choice | null {
  if (villager.action.kind === 'sleep' || !mustBank(world, villager)) return null;
  if (stokeWorth(world, villager) === 0) return null;
  const found = searchWood(world, villager, bedReach(world));
  if (!found) return null;
  considered?.push({
    kind: 'stoke',
    utility,
    searched: true,
    nowhere: false,
    current: false,
  });
  return { kind: 'stoke', utility, ...found };
}

/** Is it for `villager`, not yet asleep, to see that the fire lasts the night (step 3.6)? */
function mustBank(world: World, villager: Villager): boolean {
  return (
    isEveningOrNight(world.tick) &&
    isBurning(world) &&
    lacksNightFuel(world) &&
    villager.needs.sleep > DATA.balance.ai.reservePoints &&
    workFactor(world, villager, 'stoke') > 0
  );
}

/** Will what lies in the fire not last till the morning and `fire.nightReserve` armfuls more? */
function lacksNightFuel(world: World): boolean {
  return world.fire.fuel < fuelTillMorning(world) + DATA.balance.fire.nightReserve;
}

/**
 * How far one walks to sleep by the fire (step 1.9): `fire.sleepWalkTiles`; on a freezing night
 * (step 1.10) from afar, `fire.coldSleepWalkTiles`, or one may freeze in one's sleep.
 */
export function bedReach(world: World): number {
  const { sleepWalkTiles, coldSleepWalkTiles } = DATA.balance.fire;
  return isFreezing(world) ? coldSleepWalkTiles : sleepWalkTiles;
}

/**
 * In the cold (step 1.10): would warmth fall below the reserve on a trip of `cost` to `goal` and back
 * to the fire (step 1.11b: from afar — a scout far from the camp — the way back is longer; step 1.12:
 * at the villager's own pace)? Then warm up at the fire first, ahead of `trip`. Null — warm enough,
 * or no fire to warm at.
 */
function warmFirst(
  world: World,
  villager: Villager,
  cost: number,
  goal: Tile,
  trip: Trip | Scout,
  considered?: Considered[],
): Choice | null {
  const loss = -warmthPerTick(airTemperature(world));
  const back = Math.max(cost, straightWay(goal, world.camp));
  const walk = (cost + back) * paceOf(villager);
  if (loss <= 0 || villager.needs.warmth - walk * loss >= DATA.balance.ai.reservePoints) {
    return null;
  }
  const seat = isBurning(world) ? searchSeat(world, villager) : null;
  if (!seat) return null;
  considered?.push({
    kind: 'warm',
    utility: warmWorth(world, villager) * availability(seat.cost),
    searched: true,
    nowhere: false,
    current: false,
  });
  return { kind: 'warm', utility: trip.utility, ahead: trip.kind, ...seat };
}

/** About how many ticks it takes to fill a need from where it is now (bites, sips). */
export function fillTicks(need: Meal, villager: Villager): number {
  return ((FULL - villager.needs[need]) / portionOf(need)) * portionTicks(need);
}

/**
 * Why a plan began (the journal of decisions): `chose` — at a moment of thought it beat the plan
 * under way; `done` — the plan before was carried out (rest follows); `failed` — it could not go
 * on (the bush picked clean, the item gone, no way, no room in the pile; rest follows); `order` —
 * the observer sent the villager; `faint` — sleep ran out; `invited` — another one came to talk to
 * it (step 2.2); `alarm` — a beast is near (step 3.9).
 */
export type Why = 'chose' | 'done' | 'failed' | 'order' | 'faint' | 'invited' | 'came' | 'alarm';

/** A decision of the villager's mind: what it set itself to do, when, why, and what else it weighed. */
export interface Decision {
  tick: number;
  why: Why;
  /** The plan it left (null — none before). */
  from: Activity | null;
  /** The bar the new plan cleared to break off a firm plan under way (null — nothing broken off). */
  bar: number | null;
  plan: Activity;
  /** Utility of the new plan, with its jitter (0 — not chosen by utility: an order, a faint). */
  utility: number;
  /**
   * Chosen ahead of this option, which won (precaution: drink before a long way to the berries);
   * null — it won itself.
   */
  ahead: Option | null;
  /** Every option weighed, with its score (empty — not chosen: done, failed, an order, a faint). */
  options: Considered[];
}

/** Write a decision to the villager's journal, which keeps the last `ai.logSize`. */
export function remember(villager: Villager, decision: Decision): void {
  villager.log.push(decision);
  const extra = villager.log.length - DATA.balance.ai.logSize;
  if (extra > 0) villager.log.splice(0, extra);
}
