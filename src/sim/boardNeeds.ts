/**
 * The needs of the settlement (step 3.2): for every record of data/board.json — how it is counted,
 * how loudly one complains of it, what a villager could do about it and where. The board itself —
 * who takes what, bookings, priorities — is ./board.ts; a new need is a record there and one here.
 */
import { DATA } from '../data/index.ts';
import type { Blocked, Job, NeedWork, Spot, Tally } from './board.ts';
import { booked } from './board.ts';
import { isBuildingMaterial } from './building.ts';
import { shelterWork } from './buildingWork.ts';
import { calendarAt, PHASE_START, TIME } from './calendar.ts';
import { chooseCraft, isCrafter, isWanted, lacksOf, quarriesOf, readyThings } from './craft.ts';
import { canDoErrands, handsOf, isChild, mouthsOf } from './family.ts';
import { burnPerTick, eveningStart, hearthOf, isBurning, knowsFire, WOOD } from './fire.ts';
import { toolSpeed } from './gear.ts';
import { inPile, inStore, keeps, pileHasRoom } from './items.ts';
import { searchFrontier } from './memory.ts';
import {
  anyLoose,
  besideTest,
  coldReach,
  eveningWork,
  type Found,
  lateTrip,
  pickSearch,
  scoutReach,
  searchLoose,
  sidesOf,
  TOWARDS_MOST,
} from './minds.ts';
import { urgency, warmthPerTick } from './needs.ts';
import { findNearest, straightWay, type Tile } from './path.ts';
import { occupancyFor, type Source, type Villager } from './villagers.ts';
import { airTemperature } from './weather.ts';
import { BENCHES } from './workshop.ts';
import type { World } from './world.ts';

const NOTHING: Tally = { have: 0, want: 0, coming: 0, blocked: null };

// ── Wood ─────────────────────────────────────────────────────────────────────────────────────

/** Branches the fire burns in `days` days from now, by their seasons, and those to light it again. */
function nearWood(world: World, days: number): number {
  const { fuelPerDay, kindleBranches } = DATA.balance.fire;
  let sum = kindleBranches;
  for (let day = 0; day < days; day++) {
    sum += fuelPerDay[calendarAt(world.tick + day * TIME.ticksPerDay).season];
  }
  return sum;
}

/** Nothing dry lies about to be carried home. */
function noWood(world: World): Blocked | null {
  return anyLoose(world, WOOD) ? null : 'no_wood';
}

/** The pile serves the coming days first, what is over them — the winter; so do the loads on their way. */
function countWood(world: World): { near: Tally; winter: Tally } {
  if (!knowsFire(world)) return { near: NOTHING, winter: NOTHING };
  const { nearDays, winterSpare } = DATA.balance.board;
  const pile = inPile(world, WOOD);
  const coming = booked(world, 'firewood') + booked(world, 'winter_wood');
  const near = nearWood(world, nearDays);
  const toNear = Math.min(coming, Math.max(0, near - pile));
  const { season } = calendarAt(world.tick);
  const winter =
    season === 'autumn'
      ? Math.ceil(DATA.balance.fire.fuelPerDay.winter * TIME.daysPerSeason * winterSpare)
      : 0;
  const blocked = noWood(world);
  return {
    near: { have: Math.min(pile, near), want: near, coming: toNear, blocked },
    winter: {
      have: Math.min(winter, Math.max(0, pile - near)),
      want: winter,
      coming: coming - toNear,
      blocked,
    },
  };
}

function coldVoice(_world: World, villager: Villager, lack: number): number {
  return lack * (1 + DATA.balance.board.coldVoice * urgency(villager.needs.warmth));
}

/** Carrying an armful of dry branches to the pile. */
function offerWood(world: World, villager: Villager): Job | null {
  if (isChild(world, villager) && !canDoErrands(world, villager)) return null;
  return {
    activity: 'haul',
    count: handsOf(world, villager, WOOD),
    resource: WOOD,
    own: false,
    craft: null,
  };
}

/** The nearest armful within `maxCost`. */
function looseWood(world: World, villager: Villager, maxCost: number): Found | null {
  return searchLoose(world, villager, {
    resource: WOOD,
    maxCost: Math.min(maxCost, errandReach(world, villager), coldReach(world, villager)),
  });
}

/** A child goes no farther on an errand. */
function errandReach(world: World, villager: Villager): number {
  return isChild(world, villager) ? DATA.balance.family.childErrandTiles : Number.POSITIVE_INFINITY;
}

/**
 * 1 — home with the load before the evening at the fire; 0 — not: such an errand can wait. (One already
 * away from the camp has to walk home anyway: only the way to the goal counts, twice — `lateTrip`.)
 */
function byEvening(world: World, found: Found): number {
  return lateTrip(world, found.cost, 0) < 1 ? 0 : 1;
}

// ── Food ─────────────────────────────────────────────────────────────────────────────────────

/** Is a food that passes `test` on bushes in this season (data/objects.json, `harvest`)? */
function inSeason(world: World, test: (food: string) => boolean): boolean {
  const { season } = calendarAt(world.tick);
  return DATA.objects.records.some(
    ({ harvest }) =>
      harvest !== null &&
      test(harvest.food) &&
      (harvest.seasons as readonly string[]).includes(season),
  );
}

/** Handfuls of food `villager` brings at once. */
function offerFood(world: World, villager: Villager, resource: string): Job {
  return {
    activity: 'store',
    count: handsOf(world, villager, resource),
    resource,
    own: false,
    craft: null,
  };
}

/** The nearest bush to pick from; for the winter store, if none is known, — land to look for one. */
function placeFood(world: World, villager: Villager, job: Job, maxCost: number): Spot | null {
  const child = isChild(world, villager);
  const reach = Math.min(maxCost, coldReach(world, villager), errandReach(world, villager));
  const search = pickSearch(world, villager, reach);
  if (search.ok) {
    const { ok: _, ...found } = search;
    const picking = (DATA.balance.stores.pickTicks / toolSpeed(villager, 'store')) * job.count;
    return { found, purpose: 'pick', context: lateTrip(world, found.cost, picking) };
  }
  // Children stay near the camp and do not scout.
  if (search.reason !== 'nowhere' || child) return null;
  const { busy } = occupancyFor(world, villager);
  const frontier = searchFrontier(world, villager, busy, reach);
  if (!frontier.ok) return null;
  const { tile, path, cost } = frontier;
  return {
    activity: 'scout',
    purpose: 'scout',
    found: { source: { kind: 'spot', x: tile.x, y: tile.y }, goal: tile, path, cost },
    context: lateTrip(world, scoutReach(world, tile, cost), 0),
  };
}

// ── Things of one's own (./craft.ts) ─────────────────────────────────────────────────────────

/** The things the people need, those they have, those being made or taken now. */
function countTools(world: World): Tally {
  if (world.camp.workshop === null) return NOTHING;
  let have = 0;
  let want = 0;
  for (const villager of world.villagers.list) {
    if (!isCrafter(world, villager)) continue;
    want += DATA.gear.records.filter((thing) => isWanted(world, villager, thing)).length;
    have -= lacksOf(world, villager).length;
  }
  have += want;
  let coming = 0;
  for (const { task, plan } of world.villagers.list) {
    if (task?.need === 'tools' && plan.activity !== 'supply') coming += task.count;
  }
  return { have, want, coming, blocked: fireFirst(world) };
}

/** The fire comes first: it burns, and two thirds of the wood for the coming days are there or on their way. */
function fireFirst(world: World): Blocked | null {
  if (!knowsFire(world)) return null;
  if (!isBurning(world)) return 'no_fire';
  const { near } = countWood(world);
  return near.blocked === null && 2 * near.want > 3 * (near.have + near.coming)
    ? 'wood_first'
    : null;
}

/** A roof is for when there is wood to spare (step 3.3): the pile full, or nothing left to bring to it. */
function woodFirst(world: World): Blocked | null {
  const { near } = countWood(world);
  const short = near.blocked === null && near.have + near.coming < near.want;
  return fireFirst(world) ?? (short ? 'wood_first' : null);
}

function placeCraft(world: World, villager: Villager, job: Job, maxCost: number): Spot | null {
  const work = job.craft!;
  const found = craftPlace(world, villager, job, Math.min(maxCost, coldReach(world, villager)));
  if (!found) return null;
  const busy =
    work.kind === 'craft'
      ? DATA.recipes.get(work.recipe).work
      : work.kind === 'supply'
        ? DATA.materials.get(work.resource).ticks * work.count
        : DATA.balance.craft.equipTicks;
  // The workshop is by the camp: the thing is done before the night; raw materials are at home
  // before the evening at the hearth, there and back.
  const { tickOfDay } = calendarAt(world.tick);
  const walk = found.cost * DATA.balance.movement.walkTicksPerTile;
  const evening =
    work.kind === 'supply' && hearthOf(world) ? eveningStart(world.tick) : PHASE_START.night;
  const away = (work.kind === 'supply' ? 2 : 1) * walk + busy;
  const inTime = tickOfDay + away <= evening;
  const loss = -warmthPerTick(airTemperature(world));
  const warm = villager.needs.warmth - loss * busy >= DATA.balance.ai.reservePoints;
  // Nor will the fire go out meanwhile: it is fed first.
  const { fuelLeft } = DATA.balance.craft;
  const burning = !isBurning(world) || world.fire.fuel - burnPerTick(world) * away >= fuelLeft;
  const purpose = work.kind === 'craft' ? 'bench' : work.kind === 'supply' ? 'quarry' : 'ready';
  return { found, purpose, context: inTime && warm && burning ? 1 : 0 };
}

/** Where `villager` goes for `work`, and the way there; null — none within `maxCost`. */
function craftPlace(world: World, villager: Villager, job: Job, maxCost: number): Found | null {
  const work = job.craft!;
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

// ── Things let go on the way ──────────────────────────────────────────────────────────────────

/** Is `tile` near enough to the camp to tidy up there (`board.tidyTiles`)? */
function isNear(world: World, tile: Tile): boolean {
  return straightWay(world.camp, tile) <= DATA.balance.board.tidyTiles;
}

/**
 * Things lying loose near the camp (but branches: they have needs of their own) that there is room
 * for: nobody walks half the land for one nut let go on the way.
 */
function countScattered(world: World): Tally {
  const room = new Map<string, boolean>();
  let loose = 0;
  for (const item of world.items.list) {
    const { place, resource } = item;
    if (place !== 'ground' || resource === WOOD || !isNear(world, item)) continue;
    // Poles and boughs (step 3.3) wait for the next building.
    if (isBuildingMaterial(resource)) continue;
    if (!room.has(resource)) room.set(resource, pileHasRoom(world, resource));
    if (room.get(resource)) loose += 1;
  }
  // Those in the hands of the ones who carry them home are no longer loose.
  const coming = world.villagers.list.filter(
    ({ task, load }) => task?.need === 'scattered' && load === null,
  ).length;
  return { have: 0, want: loose, coming, blocked: null };
}

// ── The registry ─────────────────────────────────────────────────────────────────────────────

/** The needs by their ids in data/board.json (tests check that the two lists are the same). */
export const NEED_WORK: Readonly<Record<string, NeedWork>> = {
  firewood: {
    count: (world) => countWood(world).near,
    voice: coldVoice,
    offer: offerWood,
    // Nothing to feed the fire with, or to light it again: one goes for them late, too.
    place(world, villager, _job, maxCost) {
      const found = looseWood(world, villager, maxCost);
      if (!found) return null;
      const out = inPile(world, WOOD) < DATA.balance.fire.kindleBranches;
      const context = out ? eveningWork(world, found.cost) : byEvening(world, found);
      return { found, purpose: 'fetch', context };
    },
  },
  winter_wood: {
    count: (world) => countWood(world).winter,
    voice: coldVoice,
    offer: offerWood,
    // Can wait for the morning: nobody is to be caught by the night with an armful of branches.
    place(world, villager, _job, maxCost) {
      const found = looseWood(world, villager, maxCost);
      return (
        found && {
          found,
          purpose: 'fetch',
          context: byEvening(world, found),
        }
      );
    },
  },
  food_store: {
    count(world) {
      const { stores, eating } = DATA.balance;
      return {
        have: inStore(world),
        want: Math.ceil((stores.reserveRations * mouthsOf(world)) / eating.biteRations),
        coming: booked(world, 'food_store'),
        blocked: inSeason(world, keeps) ? null : 'season',
      };
    },
    voice: (_world, villager, lack) =>
      lack * (1 + DATA.balance.board.hungryVoice * urgency(villager.needs.food)),
    offer: (world, villager) =>
      isChild(world, villager) ? null : offerFood(world, villager, 'nuts'),
    place: placeFood,
    retry: DATA.balance.ai.retryTicks,
  },
  berries: {
    count(world) {
      const children = world.villagers.list.some((villager) => canDoErrands(world, villager));
      if (!children || !inSeason(world, (food) => food === 'berries')) return NOTHING;
      return {
        have: inPile(world, 'berries'),
        want: Math.max(2, Math.ceil(mouthsOf(world))),
        coming: booked(world, 'berries'),
        blocked: null,
      };
    },
    voice: (world, villager, lack) => (isChild(world, villager) ? lack : 0),
    offer: (world, villager) =>
      canDoErrands(world, villager) ? offerFood(world, villager, 'berries') : null,
    place: placeFood,
  },
  tools: {
    count: countTools,
    voice: (world, villager) => (lacksOf(world, villager).length > 0 ? 1 : 0),
    offer(world, villager) {
      const craft = chooseCraft(world, villager);
      if (craft === null) return null;
      const made = craft.kind === 'craft' ? DATA.recipes.get(craft.recipe) : null;
      return {
        activity: craft.kind,
        // In things: raw materials alone make none yet.
        count: made ? made.count : craft.kind === 'equip' ? 1 : 0,
        resource: made ? made.product : craft.kind === 'craft' ? null : craft.resource,
        own: craft.own,
        craft,
      };
    },
    place: placeCraft,
    // The fire is fed in a moment, and one may leave it: asked again soon.
    retry: 3 * DATA.balance.ai.thinkTicks,
  },
  scattered: {
    count: countScattered,
    voice: (_world, _villager, lack) => lack,
    offer: (world, villager) =>
      isChild(world, villager) && !canDoErrands(world, villager)
        ? null
        : { activity: 'haul', count: 1, resource: null, own: false, craft: null },
    place(world, villager, _job, maxCost) {
      const found = searchLoose(world, villager, {
        only: (item) =>
          item.resource !== WOOD && !isBuildingMaterial(item.resource) && isNear(world, item),
        maxCost: Math.min(maxCost, errandReach(world, villager), coldReach(world, villager)),
      });
      return found && { found, purpose: 'fetch', context: byEvening(world, found) };
    },
  },
  // A roof over the head (step 3.3): ./buildingWork.ts.
  shelter: shelterWork(woodFirst),
};
