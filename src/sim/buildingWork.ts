/**
 * The need «a roof over the head» of the board (step 3.3): how it is counted, who complains and what
 * one can do about it — fetch poles and boughs to the plot (`timber`), work on the building (`build`).
 * The building itself — ./building.ts. A record of `NEED_WORK` (./boardNeeds.ts).
 */
import { DATA } from '../data/index.ts';
import type { Job, NeedWork, Spot, Tally } from './board.ts';
import {
  armfulOf,
  type Building,
  bedsOf,
  doorTiles,
  freeBeds,
  kindOf,
  lacksMaterial,
  materialsOf,
  openSite,
  ringTiles,
  sleepersOf,
  stageOf,
} from './building.ts';
import { calendarAt, PHASE_START } from './calendar.ts';
import { quarriesOf } from './craft.ts';
import { isChild } from './family.ts';
import { burnPerTick, isBurning } from './fire.ts';
import { besideTest, coldReach, type Found, searchLoose, sidesOf, TOWARDS_MOST } from './minds.ts';
import { urgency, warmthPerTick } from './needs.ts';
import { findNearest, type Tile } from './path.ts';
import { occupancyFor, type Villager } from './villagers.ts';
import { airTemperature } from './weather.ts';
import type { World } from './world.ts';

/** Labour is counted on the board in pieces of so many ticks: «дело». */
const PIECE = 10;

const pieces = (ticks: number) => Math.ceil(ticks / PIECE);

/** Everything of `resource` on its way to the plot: in the hands of those who fetch it and still ahead. */
function comingTo(world: World, resource: string): number {
  let sum = 0;
  for (const { task, plan, load } of world.villagers.list) {
    if (task?.need !== 'shelter' || plan.activity !== 'timber') continue;
    if (load) sum += load.resource === resource ? load.count : 0;
    else if (task.resource === resource) sum += task.count;
  }
  return sum;
}

/** The labour the builders are at now, pieces. */
function atWork(world: World): number {
  let sum = 0;
  for (const { task, plan } of world.villagers.list) {
    if (task?.need === 'shelter' && plan.activity === 'build') sum += task.count;
  }
  return sum;
}

/** How the stage under way stands: materials brought, or the labour done. */
export function tallyOf(world: World, building: Building): Omit<Tally, 'blocked'> {
  const stage = stageOf(building);
  if (stage) {
    const want = pieces(stage.work);
    return { have: want - pieces(stage.work - building.work), want, coming: atWork(world) };
  }
  let have = 0;
  let want = 0;
  let coming = 0;
  for (const { resource, count } of materialsOf(building)) {
    const lacks = lacksMaterial(building, resource);
    want += count;
    have += count - lacks;
    coming += Math.min(lacks, comingTo(world, resource));
  }
  return { have, want, coming };
}

function offer(world: World, villager: Villager): Job | null {
  const site = openSite(world);
  if (!site || isChild(world, villager)) return null;
  const job = { own: false, craft: null } as const;
  const stage = stageOf(site);
  if (stage) {
    const shift = pieces(DATA.balance.building.shiftTicks);
    const left = pieces(stage.work - site.work);
    return { ...job, activity: 'build', count: Math.max(1, Math.min(shift, left)), resource: null };
  }
  for (const { resource } of materialsOf(site)) {
    const short = lacksMaterial(site, resource) - comingTo(world, resource);
    if (short <= 0) continue;
    const { felled } = DATA.materials.get(resource);
    const count = felled ? felled.count : Math.min(short, armfulOf(world, villager, resource));
    return { ...job, activity: 'timber', count, resource };
  }
  return null;
}

/**
 * The nearest free tile round the plot to work or to put a load down from: by the sides or in front of
 * the building, not next to another builder; no such — any in front, then behind it.
 */
export function searchSite(
  world: World,
  villager: Villager,
  site: Building,
  maxCost?: number,
): Found | null {
  const occupied = occupancyFor(world, villager);
  const free = ringTiles(site).filter(({ x, y }) => !occupied.busy(x, y));
  const seen = free.filter(({ y }) => y > site.y - kindOf(site).size.depth);
  const others = world.villagers.list.flatMap((other) => {
    if (other === villager || other.task?.need !== 'shelter') return [];
    return [other.action.kind === 'walk' ? other.action.goal : other];
  });
  const roomy = seen.filter(({ x, y }) =>
    others.every((other) => Math.max(Math.abs(other.x - x), Math.abs(other.y - y)) > 1),
  );
  const ring = [roomy, seen, free].find((tiles) => tiles.length > 0);
  if (!ring) return null;
  const isRing = (x: number, y: number) => ring.some((tile) => tile.x === x && tile.y === y);
  const result = findNearest(world.map, world.objects, { x: villager.x, y: villager.y }, isRing, {
    avoid: occupied.taken,
    towards: ring,
    ...(maxCost === undefined ? {} : { maxCost }),
  });
  if (!result.ok) return null;
  const { tile, path, cost } = result;
  return { source: { kind: 'site', building: site.id, ...tile }, goal: tile, path, cost };
}

/** The nearest armful of it: let go by someone on the way, or on a tree nobody else goes to. */
function searchTimber(world: World, villager: Villager, job: Job, maxCost: number): Found | null {
  const resource = job.resource!;
  const loose = searchLoose(world, villager, { resource, maxCost });
  if (loose) return loose;
  const { felled } = DATA.materials.get(resource);
  const taken = new Set<number>();
  if (felled) {
    for (const { action } of world.villagers.list) {
      if (action.kind === 'fell') taken.add(action.object);
      if (action.kind === 'walk' && action.source?.kind === 'quarry') {
        taken.add(action.source.object);
      }
    }
  }
  const trees = quarriesOf(world, resource).filter(({ id }) => !taken.has(id));
  if (trees.length === 0) return null;
  const occupied = occupancyFor(world, villager);
  const beside = besideTest(world, 'food', trees);
  const result = findNearest(
    world.map,
    world.objects,
    { x: villager.x, y: villager.y },
    (x, y) => beside(x, y) && !occupied.busy(x, y),
    {
      avoid: occupied.taken,
      maxCost,
      ...(trees.length <= TOWARDS_MOST ? { towards: sidesOf(world, trees) } : {}),
    },
  );
  if (!result.ok) return null;
  const { tile, path, cost } = result;
  const isBeside = (tree: Tile) => Math.abs(tree.x - tile.x) + Math.abs(tree.y - tile.y) === 1;
  const tree = trees.find(isBeside)!;
  return {
    source: { kind: 'quarry', object: tree.id, resource, count: job.count, x: tree.x, y: tree.y },
    goal: tile,
    path,
    cost,
  };
}

/** Is it in time (done before the night), warm enough, and the fire fed meanwhile? */
function isGoodTime(world: World, villager: Villager, away: number): boolean {
  const { tickOfDay } = calendarAt(world.tick);
  if (tickOfDay + away > PHASE_START.night) return false;
  const loss = -warmthPerTick(airTemperature(world));
  if (villager.needs.warmth - loss * away < DATA.balance.ai.reservePoints) return false;
  const { fuelLeft } = DATA.balance.craft;
  return !isBurning(world) || world.fire.fuel - burnPerTick(world) * away >= fuelLeft;
}

function place(world: World, villager: Villager, job: Job, maxCost: number): Spot | null {
  const site = openSite(world);
  if (!site) return null;
  const reach = Math.min(maxCost, coldReach(world, villager));
  const step = DATA.balance.movement.walkTicksPerTile;
  if (job.activity === 'build') {
    const found = searchSite(world, villager, site, reach);
    if (!found) return null;
    const away = found.cost * step + DATA.balance.building.shiftTicks;
    const good = isGoodTime(world, villager, away);
    return { found, purpose: 'site', context: good ? 1 : 0 };
  }
  const found = searchTimber(world, villager, job, reach);
  if (!found) return null;
  const { ticks, felled } = DATA.materials.get(job.resource!);
  const busy = found.source.kind === 'item' ? 0 : ticks * (felled ? 1 : job.count);
  const away = 2 * found.cost * step + busy + DATA.balance.building.unloadTicks;
  const purpose = found.source.kind === 'item' ? 'fetch' : 'timber';
  return { found, purpose, context: isGoodTime(world, villager, away) ? 1 : 0 };
}

/** The record of the need `shelter`; `first` — why the fire goes before it (./boardNeeds.ts). */
export function shelterWork(first: (world: World) => Tally['blocked']): NeedWork {
  return {
    count(world) {
      const site = openSite(world);
      if (site) return { ...tallyOf(world, site), blocked: first(world) };
      const short = Math.max(0, sleepersOf(world) - bedsOf(world));
      if (short === 0 || !world.buildings.noPlace) {
        return { have: 0, want: 0, coming: 0, blocked: null };
      }
      return { have: 0, want: short, coming: 0, blocked: 'no_place' };
    },
    // Everyone for those who sleep under the sky; louder — the cold ones.
    voice(world, villager) {
      const people = Math.max(1, sleepersOf(world));
      const homeless = Math.max(0, people - bedsOf(world)) / people;
      // In autumn — the food for the winter first (step 3.2).
      const store = world.board.needs.find((need) => need.id === 'food_store');
      const busy = store !== undefined && store.blocked === null && store.have < store.want;
      const quiet = busy ? DATA.balance.building.autumnVoice : 1;
      return quiet * homeless * (1 + DATA.balance.board.coldVoice * urgency(villager.needs.warmth));
    },
    offer,
    place,
    // Another brings what is short, or the place by the wall is free again in a moment.
    retry: 3 * DATA.balance.ai.thinkTicks,
  };
}

/**
 * A free bed under a finished roof within `building.bedTiles` (step 3.3): the way to its door. Null — none, or
 * one is cold and the fire burns: it warms better.
 */
export function searchBed(world: World, villager: Villager): Found | null {
  const { bedTiles: maxCost, coldPoints } = DATA.balance.building;
  const cold = villager.needs.warmth < coldPoints;
  if (cold && isBurning(world)) return null;
  const open = world.buildings.list.filter((building) => freeBeds(world, building, villager) > 0);
  if (open.length === 0) return null;
  const occupied = occupancyFor(world, villager);
  const doors = open.flatMap((building) =>
    doorTiles(building)
      .filter(({ x, y }) => !occupied.busy(x, y))
      .map((tile) => ({ ...tile, building: building.id })),
  );
  if (doors.length === 0) return null;
  const doorAt = (x: number, y: number) => doors.find((door) => door.x === x && door.y === y);
  const result = findNearest(
    world.map,
    world.objects,
    { x: villager.x, y: villager.y },
    (x, y) => doorAt(x, y) !== undefined,
    { avoid: occupied.taken, maxCost, towards: doors },
  );
  if (!result.ok) return null;
  const { tile, path, cost } = result;
  return { source: { kind: 'door', ...doorAt(tile.x, tile.y)! }, goal: tile, path, cost };
}
