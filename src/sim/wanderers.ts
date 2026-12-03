/**
 * Wanderers (step 2.9, GDD §2.5, §4.9, §8.7): new blood comes to the camp — the answer to «the
 * problem of Adam and Eve».
 *
 *   - Once a day (at the start of the day) the strangers may come: not sooner than
 *     `wanderers.years.min` years after the last ones (or the creation of the world), and not later
 *     than `wanderers.years.max`; in between each day with the chance of the camp's visibility /
 *     (`wanderers.spreadYears` × days of the year) — at the usual visibility they come in
 *     `years.min + spreadYears` years on the average.
 *   - The visibility of the camp (GDD §2.5: «the smoke, the number of fires, people»): 1 when the fire
 *     burns (else `wanderers.noFire`), + `wanderers.perPerson` for every one living over the first
 *     two, at most `wanderers.mostVisible`.
 *   - The appeal of the camp (step 2.12, GDD §4.9: «a thriving settlement draws wanderers»): one where
 *     somebody starved to death in the last `wanderers.hungerYears` years draws them
 *     `wanderers.famineAppeal` times as often, one whose land feeds its mouths poorly (./family.ts
 *     `landYearsPerMouth` under `family.landTightYears`) — `wanderers.tightAppeal` times; and the
 *     «surely by `years.max`» does not hold for them: nobody comes to share a hunger.
 *   - They come 1–3 (`wanderers.group` — weights) out of the forest at the edge of the land, on a tile
 *     from which the camp can be reached, as young adults (`wanderers.age`) of no known parents —
 *     the first generation (./kinship.ts), with genes, traits and skills of their own (GDD §4.4:
 *     new genes). An event `wanderers_seen` with the cause the rule `wanderers`. Those who came
 *     together know each other (`wanderers.companions`).
 *   - They walk to the camp (the activity `come`, ./minds.ts: given, not chosen; its home is the camp)
 *     and are taken in when within `wanderers.welcomeTiles` of its middle: an event
 *     `villager_arrived` (the cause — the event they were seen by; the newcomer remembers it), and the
 *     people of the camp meet it as a stranger (GDD §8.7: at first one keeps away — the relation
 *     `wanderers.strangerRelation`). One who died on the way is not taken in.
 *
 * Every draw is of the stream `wanderers`; meeting the companions draws their chemistry of the stream
 * `social` (./social.ts), as every meeting does.
 */
import { DATA } from '../data/index.ts';
import { DAYS_PER_YEAR, PHASE_START, TICKS_PER_YEAR, TIME } from './calendar.ts';
import { emit } from './events.ts';
import { landYearsPerMouth } from './family.ts';
import { isBurning } from './fire.ts';
import { firstGenome } from './genetics.ts';
import { inside } from './map.ts';
import { findPath, type Tile } from './path.ts';
import { firstComer } from './profile.ts';
import { chance, intRange, type Rng, weightedIndex } from './rng.ts';
import { firstSkills } from './skills.ts';
import { meet } from './social.ts';
import { strangerCharacter } from './traits.ts';
import {
  addComer,
  comeToCamp,
  findVillager,
  freeTileNear,
  isTaken,
  type Sex,
  type Villager,
} from './villagers.ts';
import type { System, World } from './world.ts';

/** One on its way to the camp, not yet taken in: who, and the event its group was seen by. */
export interface Coming {
  villager: number;
  event: number;
}

/** The state of the wanderers in the world. */
export interface Wanderers {
  /** The tick the last wanderers came out (0 — none yet: counted from the creation). */
  last: number;
  /** Wanderers on their way to the camp, not yet taken in, in the order they came. */
  coming: Coming[];
}

export function createWanderers(): Wanderers {
  return { last: 0, coming: [] };
}

/** Tries to find a tile on the edge of the land the camp can be reached from. */
const EDGE_TRIES = 24;

/** How visible the camp is from afar (see the comment at the top): 1 — as usual. */
export function visibilityOf(world: World): number {
  const { noFire, perPerson, mostVisible } = DATA.balance.wanderers;
  const fire = isBurning(world) ? 1 : noFire;
  const people = 1 + perPerson * Math.max(0, world.villagers.list.length - 2);
  return Math.min(mostVisible, fire * people);
}

/** Did anybody of the camp starve to death in the last `wanderers.hungerYears` years? */
export function starvedLately(world: World): boolean {
  const since = world.tick - DATA.balance.wanderers.hungerYears * TICKS_PER_YEAR;
  const dead = world.dead.list;
  // In the order of death: the latest are at the end.
  for (let i = dead.length - 1; i >= 0 && dead[i]!.died >= since; i--) {
    if (dead[i]!.reason === 'hunger') return true;
  }
  return false;
}

/** How much the camp draws wanderers (see the comment at the top): 1 — as usual. */
export function appealOf(world: World): number {
  const { tightAppeal, famineAppeal } = DATA.balance.wanderers;
  if (starvedLately(world)) return famineAppeal;
  if (landYearsPerMouth(world) < DATA.balance.family.landTightYears) return tightAppeal;
  return 1;
}

/**
 * The chance (0…1) that wanderers come today, `since` ticks after the last ones (or the creation),
 * at the camp's visibility `visibility` and appeal `appeal`.
 */
export function comeChance(since: number, visibility: number, appeal = 1): number {
  const { years, spreadYears } = DATA.balance.wanderers;
  const sinceYears = since / TICKS_PER_YEAR;
  if (sinceYears < years.min) return 0;
  if (sinceYears >= years.max && appeal >= 1) return 1;
  return Math.min(1, (visibility * appeal) / (spreadYears * DAYS_PER_YEAR));
}

/** How many come: 1–3 by the weights `wanderers.group`. */
function groupSize(rng: Rng): number {
  const { one, two, three } = DATA.balance.wanderers.group;
  return weightedIndex(rng, [one, two, three]) + 1;
}

/** A tile on the edge of the land: a side and a place along it. */
function edgeTile(world: World, rng: Rng): Tile {
  const { width, height } = world.map;
  const side = intRange(rng, 0, 3);
  if (side === 0) return { x: intRange(rng, 0, width - 1), y: 0 };
  if (side === 1) return { x: width - 1, y: intRange(rng, 0, height - 1) };
  if (side === 2) return { x: intRange(rng, 0, width - 1), y: height - 1 };
  return { x: 0, y: intRange(rng, 0, height - 1) };
}

/**
 * Where the wanderers come out: a free tile at the edge of the land (or the nearest free one to it)
 * from which there is a way to the camp; null — none found in a few tries.
 */
function entryOf(world: World, rng: Rng): Tile | null {
  const camp = { x: world.camp.x, y: world.camp.y };
  for (let i = 0; i < EDGE_TRIES; i++) {
    const edge = edgeTile(world, rng);
    const tile = freeTileNear(world, edge.x, edge.y);
    if (!tile) return null;
    // Not too far in from the edge: it comes out of the forest, not out of nowhere.
    if (Math.max(Math.abs(tile.x - edge.x), Math.abs(tile.y - edge.y)) > 3) continue;
    const near = freeTileNear(world, camp.x, camp.y);
    if (!near) return null;
    const way = findPath(world.map, world.objects, tile, near, {
      limit: world.map.width * world.map.height,
    });
    if (way.ok) return tile;
  }
  return null;
}

/**
 * Wanderers come out at the edge (see the comment at the top) and set off to the camp. Returns the
 * event they were seen by, or null if no way in was found (they will come another day).
 */
export function wanderersCome(world: World): number | null {
  const rng = world.rng.wanderers;
  const entry = entryOf(world, rng);
  if (!entry) return null;
  const count = groupSize(rng);
  const home = { x: world.camp.x, y: world.camp.y };
  const group: Villager[] = [];
  for (let i = 0; i < count; i++) {
    const tile = i === 0 ? entry : freeTileNear(world, entry.x, entry.y);
    if (!tile || !inside(world.map, tile.x, tile.y) || isTaken(world, tile.x, tile.y)) break;
    const sex: Sex = chance(rng, 0.5) ? 'male' : 'female';
    const profile = firstComer(
      world,
      sex,
      tile,
      world.villagers.list,
      rng,
      DATA.balance.wanderers.age,
    );
    const genes = firstGenome(rng, rng);
    const character = strangerCharacter(rng);
    const skills = firstSkills(rng, genes);
    group.push(addComer(world, sex, tile, home, { profile, genes, character, skills }));
  }
  if (group.length === 0) return null;
  // Those who came together know each other.
  for (let i = 0; i < group.length; i++) {
    for (let j = i + 1; j < group.length; j++) {
      meet(world, group[i]!.id, group[j]!.id).value = DATA.balance.wanderers.companions;
    }
  }
  const seen = emit(
    world,
    {
      type: 'wanderers_seen',
      villagers: group.map((villager) => villager.id),
      names: group.map((villager) => villager.name),
      sexes: group.map((villager) => villager.sex),
      x: entry.x,
      y: entry.y,
    },
    { kind: 'rule', rule: 'wanderers' },
  );
  for (const villager of group) {
    comeToCamp(world, villager);
    world.wanderers.coming.push({ villager: villager.id, event: seen.id });
  }
  world.wanderers.last = world.tick;
  return seen.id;
}

/**
 * Debug and measurements (step 2.12): `count` more people come at once — groups of wanderers called
 * one after another until that many came (or the edge of the land has no way in). Returns how many
 * came. Not a rule of the world: only the address parameter `crowd=` and the speed checks use it.
 */
export function crowdIn(world: World, count: number): number {
  const before = world.villagers.list.length;
  for (let tries = 0; tries < 3 * count; tries++) {
    if (world.villagers.list.length - before >= count) break;
    wanderersCome(world);
  }
  return world.villagers.list.length - before;
}

/** Is the villager near enough to the middle of the camp to be taken in? */
function atCamp(world: World, villager: Villager): boolean {
  const near = DATA.balance.wanderers.welcomeTiles;
  return Math.max(Math.abs(villager.x - world.camp.x), Math.abs(villager.y - world.camp.y)) <= near;
}

/**
 * The wanderer is taken in (see the comment at the top): an event `villager_arrived` caused by
 * `cause`, and the people of the camp (not its companions, not infants in arms) meet it as a
 * stranger.
 */
function welcome(world: World, villager: Villager, cause: number): void {
  emit(
    world,
    {
      type: 'villager_arrived',
      villager: villager.id,
      name: villager.name,
      sex: villager.sex,
      x: villager.x,
      y: villager.y,
    },
    { kind: 'event', event: cause },
  );
  const stranger = DATA.balance.wanderers.strangerRelation;
  for (const other of world.villagers.list) {
    if (other === villager || other.action.kind === 'carried' || other.came === villager.came) {
      continue;
    }
    const relation = meet(world, villager.id, other.id);
    // Met on the way, or just now: still a stranger.
    if (relation.since >= (villager.came ?? 0)) relation.value = Math.min(relation.value, stranger);
  }
}

/** Is it a stranger to the camp still (`wanderers.strangerYears` since it came; not the first pair)? */
export function isStranger(villager: Pick<Villager, 'came'>, tick: number): boolean {
  const { came } = villager;
  if (came === null || came === 0) return false;
  return tick - came < DATA.balance.wanderers.strangerYears * TICKS_PER_YEAR;
}

/**
 * The system: those on their way are taken in at the camp (every tick: there are few of them); at the
 * start of every day the wanderers may come.
 */
export const wanderersSystem: System = {
  id: 'wanderers',
  step(world) {
    const { wanderers } = world;
    if (wanderers.coming.length > 0) {
      wanderers.coming = wanderers.coming.filter((coming) => {
        const villager = findVillager(world, coming.villager);
        if (!villager) return false;
        if (!atCamp(world, villager)) return true;
        welcome(world, villager, coming.event);
        return false;
      });
    }
    if (world.tick % TIME.ticksPerDay !== PHASE_START.day) return;
    // No one left to see the camp's smoke and come to: a dead world draws no one.
    if (world.villagers.list.length === 0) return;
    const p = comeChance(world.tick - wanderers.last, visibilityOf(world), appealOf(world));
    if (p > 0 && chance(world.rng.wanderers, p)) wanderersCome(world);
  },
};
