/**
 * Villagers (step 1.3; needs — step 1.4; sleep — step 1.5): the people of the world. They walk,
 * rest and stroll near home, go to eat and to drink when hunger or thirst presses, and sleep on
 * the ground at night.
 *
 *   - A villager is an entity with an id, a sex, genes (step 2.5, ./genetics.ts: looks the renderer
 *     turns into palette swaps, hidden talents, marks and features), a position — the tile it stands on plus progress
 *     towards the next one — the way it faces, what it is doing (`action`), its needs (satiety
 *     and thirst, 0…100, ./needs.ts) and health. ./life.ts makes the needs fall and the health
 *     suffer, and writes deaths to the journal.
 *   - Walking: one tile per `movement.walkTicksPerTile` ticks on grass (GDD §13.1), slower on sand
 *     (data/terrain.json, `speed`), a diagonal step is √2 longer. Paths come from ./path.ts.
 *     Time left over after a step goes into the next one, so the pace is even.
 *   - Two people never stand on one tile: a villager occupies its tile and, while stepping, the
 *     next one too. One whose next tile is taken waits `villagers.giveWayTicks`, then looks for a
 *     way around; if there is none, it gives up and stands.
 *   - What to do is the mind's choice (./minds.ts, GDD §2.3), made into a plan (step 1.8): the
 *     villager carries out `plan` — the activity, the utility it was chosen with and the steps still
 *     ahead — step by step (`action` is the step under way, `nextStep` begins the next one). Every
 *     `ai.thinkTicks`, whatever it does (walking — at the first step after that moment), it thinks
 *     the plan over (./minds.ts `reconsider`) and changes it only for something better than the
 *     plan's hold (hysteresis); each change goes to its journal of decisions (`log`).
 *   - When hunger or thirst wins, it walks to the nearest bush with berries or to the water's edge,
 *     stands beside it facing it and eats (`eating.biteRations` every `eating.biteTicks`, straight
 *     from the bush — ./objects.ts `takeFood`) or drinks (`eating.sipPoints` every
 *     `eating.sipTicks`) until full; the bush picked clean turns empty.
 *   - At night (and when sleepless) it lies down where it stands and sleeps (step 1.5) — on the way
 *     too, if sleep outweighs the plan: sleep comes back, and it gets up at dawn, rested, or earlier
 *     if hunger or thirst press harder. Sleep at zero fells it where it stands — a faint, an event
 *     of the journal.
 *   - Free time is for work (step 1.7, ./items.ts): when the mind prefers it to rest, the villager
 *     walks to branches lying loose, picks them up (`items.pickUpTicks`), gathers an armful while
 *     more lie within `items.gatherTiles`, carries the load to the pile at the camp and puts it
 *     down (`items.putDownTicks`). A load is held only while the plan is to haul: one who does
 *     anything else (goes to eat, lies down to sleep, dies) lets it go where it stands — nothing is
 *     lost.
 *   - The fire (step 1.9, ./fire.ts): to light or feed it, the villager walks to a stack of wood in
 *     the pile, takes as much as the fire takes (`items.pickUpTicks`), carries it to a side of the
 *     fire and lights it (`fire.kindleTicks`) or puts it in (`fire.stokeTicks`). In the evening it
 *     walks to a place by the burning fire and sits facing it; at night it goes to sleep by the fire
 *     (if the hearth is within `fire.sleepWalkTiles`; on a freezing night — step 1.10 — within
 *     `fire.coldSleepWalkTiles`), else where it stands. A cold villager (step 1.10) warms itself
 *     sitting at the fire the same way (the plan `warm`).
 *   - Otherwise it rests (the default plan): stands `villagers.restTicks`, then walks to a free tile
 *     within `villagers.wanderRadius` of home, and again.
 *   - The observer's debug order (`orderWalk`, the scene `world` with `debug=1`) sends a villager
 *     to a tile; an unreachable one is refused at once and the villager goes on as before.
 *
 * Plain data (docs/ARCHITECTURE.md, rule 7); randomness — the streams `villagers` (looks, rest,
 * strolls) and `minds` (the choice). The position of the previous tick (`prevX`, `prevY`) is kept
 * for the renderer's smooth motion (loop.alpha), and the distance walked (`walked`) picks the
 * frame of the walking animation — legs move with the way covered, not with the clock, so they
 * keep pace at ×20.
 */
import type { BuildWork } from '../data/buildTables.ts';
import { DATA } from '../data/index.ts';
import { elderPace } from './aging.ts';
import { strike, type Wound, woundPace } from './alarm.ts';
import { bookTask, releaseTask, stir, type Task, workCause } from './board.ts';
import { beginBuildwork, doBuildwork, enterShelter, openSite, stepOut } from './building.ts';
import { searchBed, searchSite } from './buildingWork.ts';
import {
  bodyOf,
  type Deceased,
  findDeceased,
  isPlot,
  layDown,
  makeGrave,
  plotFor,
  takeUp,
} from './burial.ts';
import { calendarAt, PHASE_START } from './calendar.ts';
import { beginCraftwork, doCraftwork } from './craft.ts';
import { type Cause, emit } from './events.ts';
import { handsOf, hungryChildFor, isChild, tryUnite, workTicks } from './family.ts';
import {
  feedFire,
  fireRoom,
  hearthOf,
  isBurning,
  isEveningOrNight,
  lightFire,
  WOOD,
} from './fire.ts';
import { buryGear, type Gear, wearGear } from './gear.ts';
import { firstGenome, type Genome } from './genetics.ts';
import {
  dropLoad,
  findItem,
  isFood,
  isPileTile,
  lay,
  pileHasRoom,
  pileSpot,
  type Stack,
  spoilsAt,
  takeItem,
} from './items.ts';
import { inside } from './map.ts';
import { emptyMemory, type Known, look, noteFood, share } from './memory.ts';
import {
  ACTIVITY,
  type Activity,
  bedReach,
  type Choice,
  type Considered,
  canUse,
  coldReach,
  type Decision,
  type Found,
  holdOf,
  type Option,
  type PlanStep,
  reconsider,
  remember,
  searchBeside,
  searchFireSide,
  searchLoose,
  searchPick,
  searchSeat,
  searchWood,
  sitWorth,
  talkRoom,
  type Why,
} from './minds.ts';
import {
  FULL,
  fullNeeds,
  isSated,
  isShivering,
  type Meal,
  type PerNeed,
  perNeed,
  satietyPerRation,
} from './needs.ts';
import { findObject, hasFood, objectAt, takeFood } from './objects.ts';
import {
  canStep,
  DIAGONAL,
  findNearest,
  findPath,
  isShutIn,
  type PathResult,
  straightWay,
  type Tile,
  tileSpeed,
} from './path.ts';
import { firstComer, type Memory, type Profile } from './profile.ts';
import { chance, intRange } from './rng.ts';
import { firstSkills, gatherReach, noSkills, type Skills, skillSpeed } from './skills.ts';
import { changeRelation, meet, quarrelChance, talkDelta } from './social.ts';
import { type Character, firstCharacter } from './traits.ts';
import { mudFactor, tread } from './wear.ts';
import { isWorkshopTile, openWorkshop } from './workshop.ts';
import type { System, World } from './world.ts';

export const SEXES = ['male', 'female'] as const;
export type Sex = (typeof SEXES)[number];

/** Which way a villager faces: north (back to the viewer), east, south (face), west. */
export type Facing = 'n' | 'e' | 's' | 'w';

/**
 * Why a villager walks: to stroll near home, because the observer sent it (debug), to eat or to
 * drink (step 1.4), to fetch something lying loose or to carry the load to the pile (step 1.7); to
 * take wood from the pile, to carry it to the fire, to sit by the fire, to lie down by it (step 1.9);
 * to scout — to the edge of the known land, to pick food to store (step 1.11b).
 */
export type WalkPurpose =
  | 'wander'
  | 'order'
  | 'come'
  | 'eat'
  | 'drink'
  | 'fetch'
  | 'carry'
  | 'wood'
  | 'fire'
  | 'sit'
  | 'bed'
  | 'scout'
  | 'pick'
  | 'talk'
  | 'roam'
  | 'play'
  | 'follow'
  | 'fetch_food'
  | 'feed'
  | 'body'
  | 'bear'
  | 'mourn'
  /** Step 3.1: to a source of raw materials, to a place at the workshop, to a ready thing there. */
  | 'quarry'
  | 'bench'
  | 'ready'
  /** Step 3.3: to a tree for poles or boughs, to the plot of a building. */
  | 'timber'
  | 'site'
  /** Step 3.9 (./alarm.ts): to the fire from a beast; at it; to a child in danger. */
  | 'hide'
  | 'defend'
  | 'shield';

/** Walks one runs (step 3.9): from a beast or at it. */
const RUNS: ReadonlySet<WalkPurpose> = new Set(['hide', 'defend', 'shield']);

/** Walks that are a part of work (step 2.7): the skilled go about them nimbler. */
const WORK_WALKS: ReadonlySet<WalkPurpose> = new Set([
  'fetch',
  'carry',
  'pick',
  'fetch_food',
  'feed',
  'quarry',
  'timber',
  'site',
]);

/**
 * What a walk leads to. A need is met (step 1.4) beside a bush with food — object `object` on
 * its tile — or beside water; work (step 1.7) is done on the tile itself: picking up item `item`
 * lying there, putting the load down in the pile. The fire (step 1.9): taking wood from stack
 * `item` of the pile (`store`, on its tile), lighting or feeding the fire at (x, y) (`fire`, beside
 * it), sitting or sleeping on a place by it (`spot`, on the tile).
 */
export type Source =
  | { kind: 'bush'; object: number; x: number; y: number }
  | { kind: 'water'; x: number; y: number }
  | { kind: 'item'; item: number; resource: string; x: number; y: number }
  | { kind: 'pile'; resource: string; x: number; y: number }
  | { kind: 'store'; item: number; resource: string; x: number; y: number }
  | { kind: 'fire'; x: number; y: number }
  | { kind: 'spot'; x: number; y: number }
  /** Another villager to talk to (step 2.2), where it stood when chosen. */
  | { kind: 'villager'; villager: number; x: number; y: number }
  /** The body of one who died (step 2.8, ./burial.ts), lying on its tile. */
  | { kind: 'body'; dead: number; x: number; y: number }
  /** The plot or the grave of one who died (step 2.8): one stands beside it. */
  | { kind: 'grave'; dead: number; x: number; y: number }
  /**
   * Crafts (step 3.1, ./craft.ts): an object of the map to take `count` of raw material `resource`
   * from, standing beside it; the workshop's middle, to make a thing by `recipe` at a bench beside
   * it; thing `item` lying ready at the workshop, on its tile.
   */
  | { kind: 'quarry'; object: number; resource: string; count: number; x: number; y: number }
  | { kind: 'bench'; recipe: string; x: number; y: number }
  | { kind: 'ready'; item: number; resource: string; x: number; y: number }
  /** Building (step 3.3, ./building.ts): a place by the plot of `building`; the door of a finished one. */
  | { kind: 'site'; building: number; x: number; y: number }
  | { kind: 'door'; building: number; x: number; y: number };

export type VillagerAction =
  /** Stands (breathes) until tick `until`, thinking now and then (./minds.ts); then strolls. */
  | { kind: 'idle'; until: number }
  /**
   * Walks to `goal` along `path` (the tiles still ahead); `waited` — ticks spent giving way;
   * `source` — what it will eat or drink from there (null for a stroll or an order).
   */
  | {
      kind: 'walk';
      purpose: WalkPurpose;
      goal: Tile;
      path: Tile[];
      waited: number;
      source: Source | null;
    }
  /**
   * Picks food from the bush (object id) beside it and eats it (`food` — what it gives: berries,
   * nuts, roots — step 1.10); the next bite at `next`.
   */
  | { kind: 'eat'; bush: number; food: string; next: number }
  /** Eats from stack `item` of the store it stands on (step 1.11b); the next handful at `next`. */
  | { kind: 'eat_stored'; item: number; food: string; next: number }
  /** Picks food from the bush beside it into the hands, to store (step 1.11b); a handful at `next`. */
  | { kind: 'pick'; bush: number; food: string; next: number }
  /** Drinks from the water tile beside it; the next sip at `next`. */
  | { kind: 'drink'; water: Tile; next: number }
  /**
   * Sleeps on the ground where it stands (step 1.5); `fainted` — fell from want of sleep and
   * lies until `sleeping.faintWakePoints`, deaf to everything; otherwise wakes when the mind
   * prefers anything to sleep (rested by day, or hunger or thirst press harder).
   */
  | { kind: 'sleep'; fainted: boolean }
  /** Picks up item `item` (of `resource`) lying on its tile; done at tick `until` (step 1.7). */
  | { kind: 'pick_up'; item: number; resource: string; until: number }
  /** Puts its load of `resource` down on its tile of the pile; done at tick `until` (step 1.7). */
  | { kind: 'put_down'; resource: string; until: number }
  /** Takes wood from stack `item` of the pile on its tile; done at tick `until` (step 1.9). */
  | { kind: 'take'; item: number; resource: string; until: number }
  /** Lights the fire beside it with the wood it holds; done at tick `until` (step 1.9). */
  | { kind: 'kindle'; until: number }
  /** Puts the wood it holds into the burning fire beside it; done at tick `until` (step 1.9). */
  | { kind: 'stoke'; until: number }
  /** Sits by the fire, facing it, until the mind prefers anything else (step 1.9). */
  | { kind: 'sit' }
  /**
   * Talks with villager `with` (step 2.2), facing it, till tick `until`; `seated` — both sit at the
   * fire. Since `since` the two speak in turns of `social.turnTicks`, the one who came (`lead`)
   * first. `quarrel` (step 2.6) — the talk turned into a quarrel.
   */
  | {
      kind: 'talk';
      with: number;
      since: number;
      until: number;
      seated: boolean;
      lead: boolean;
      quarrel: boolean;
    }
  /** Waits for villager `with`, who comes to talk (step 2.2), facing it; gives up at tick `until`. */
  | { kind: 'await'; with: number; until: number }
  /** At the end of a stroll (step 2.2) stands and looks around till tick `until`. */
  | { kind: 'gaze'; until: number }
  /** A child (3–7, step 2.4) playing near camp or with another child till tick `until`. */
  | { kind: 'play'; until: number }
  /** Feeding a hungry child `child` in person from the carried food; next handful at `next`. */
  | { kind: 'feed'; child: number; next: number }
  /** Takes up the body of `dead` lying on its tile (step 2.8); done at tick `until`. */
  | { kind: 'lift'; dead: number; until: number }
  /**
   * Lays the body of `dead` in the earth of the plot (x, y) beside it and raises a grave over it
   * (step 2.8); done at tick `until`.
   */
  | { kind: 'bury'; dead: number; x: number; y: number; until: number }
  /**
   * Stands at the plot or the grave of `dead` on (x, y), head bowed (step 2.8): at a funeral
   * (`funeral`) till the body is buried and a while after (`burial.lingerTicks`), at most till
   * `until`; visiting the grave — till `until`.
   */
  | { kind: 'mourn'; dead: number; x: number; y: number; until: number; funeral: boolean }
  /**
   * Gathers raw material `resource` from map object `object` beside it (step 3.1), till it holds
   * `count`; the next unit at `next`.
   */
  | { kind: 'collect'; object: number; resource: string; count: number; next: number }
  /** Makes a thing by `recipe` at the workshop it faces (step 3.1); done at tick `until`. */
  | { kind: 'craft'; recipe: string; until: number }
  /** Takes thing `item` lying ready on its tile for its own (step 3.1); done at tick `until`. */
  | { kind: 'equip'; item: number; resource: string; until: number }
  /** Cuts down tree `object` beside it for `resource` (step 3.3, ./building.ts); it falls at tick `until`. */
  | { kind: 'fell'; object: number; resource: string; until: number }
  /** Puts its load down on the plot of `building` (step 3.3); done at tick `until`. */
  | { kind: 'unload'; building: number; until: number }
  /** Works on `building` beside its plot (step 3.3), till tick `until` or the end of the stage. */
  | { kind: 'build'; building: number; def: string; stage: BuildWork; until: number }
  /** Huddles by the fire while a beast is about (step 3.9, ./alarm.ts), till tick `until`. */
  | { kind: 'cower'; until: number }
  /** Stands facing the beasts, the spear levelled (step 3.9), till tick `until`. */
  | { kind: 'guard'; until: number }
  /** Strikes at beast `beast` (an animal's id) beside it; the blow falls at tick `until` (step 3.9). */
  | { kind: 'strike'; beast: number; until: number }
  /**
   * An infant (step 2.3, GDD §4.3): carried in a sling by `carrier` (./family.ts) — it does not walk
   * or think; it is where its carrier is.
   */
  | { kind: 'carried' };

/**
 * A pregnancy (step 2.3, GDD §4.8): since the tick of the conception, by `father`; `event` — the
 * journal event of the conception (the cause of the birth).
 */
export interface Pregnancy {
  since: number;
  father: number;
  event: number;
  /** The father's genes at the conception (step 2.5): the child gets them even if he dies before. */
  fatherGenes: Genome;
  /** The father's traits at the conception (step 2.6, ./traits.ts), ids. */
  fatherTraits: string[];
}

export interface Villager {
  id: number;
  /** Its name (step 2.1, ./names.ts): not repeated among the living. */
  name: string;
  sex: Sex;
  /**
   * The tick of its birth (step 2.1, ./profile.ts): its age goes with the calendar. The first pair
   * was born before the world — the tick is negative.
   */
  born: number;
  /** Where it was born; the first pair — the tile where it came to the world. */
  birthplace: Tile;
  /** Kin by ids (step 2.1): mother and father (null — unknown: the first pair), spouse, children. */
  mother: number | null;
  father: number | null;
  spouse: number | null;
  children: number[];
  /** The last significant events of its life, the oldest first (./profile.ts `Memory`). */
  memories: Memory[];
  /**
   * Its generation (step 2.9, ./kinship.ts): one who came from outside (the first pair, a wanderer)
   * — 1; a child — one more than the elder of its parents. The ban on marrying kin counts from it.
   */
  generation: number;
  /** The tick it came to the world from outside (the first pair — 0, a wanderer — step 2.9); null — born in it. */
  came: number | null;
  /** A woman with child (step 2.3, ./family.ts); null — not pregnant. */
  pregnancy: Pregnancy | null;
  /**
   * An infant (step 2.3, action `carried`): who carries it, by id; null — no one (it is not an
   * infant, or no adult is left to carry it).
   */
  carrier: number | null;
  /** Its genes (step 2.5, ./genetics.ts): looks, hidden talents, marks and heritable features. */
  genes: Genome;
  /** Its traits of character (step 2.6, ./traits.ts): what weighs its choices, how it gets on. */
  character: Character;
  /**
   * Things it carried to the pile and the store in its lifetime, units (step 2.6: a hard worker
   * brings more than a lazy one — tests and runs count it).
   */
  brought: number;
  /** Its skills (step 2.7, ./skills.ts): how well it does what it does, and who taught it. */
  skills: Skills;
  /** The shelter it sleeps in (step 3.3, ./building.ts), by id; null — it is under the sky. */
  inside: number | null;
  /** Where it came to the world: it wanders around this tile while there are no needs. */
  home: Tile;
  /** The tile it stands on, or leaves while stepping. */
  x: number;
  y: number;
  /** The tile of the current step; equals (x, y) when standing. */
  toX: number;
  toY: number;
  /** Share of the current step already done, 0…1. */
  progress: number;
  /** Position at the previous tick, tiles (fractional): the renderer interpolates. */
  prevX: number;
  prevY: number;
  facing: Facing;
  /** Tiles walked in a lifetime: the walking animation goes by distance (docs/ART.md). */
  walked: number;
  action: VillagerAction;
  /** Satiety and thirst, 0…100: 100 — fed, not thirsty (./needs.ts, GDD §4.2). */
  needs: PerNeed<number>;
  /** 0…100; at 0 the villager dies (./life.ts). */
  health: number;
  /**
   * While a need is at zero — the id of the journal event of it running out (the cause of a
   * death it leads to); 0 — the need is not at zero.
   */
  ranOut: PerNeed<number>;
  /**
   * The mind's memory (./minds.ts): the tick of the last search in vain for the need — no
   * source anywhere in reach, or none near enough to be worth the way; 0 — none. Not searched
   * again for `ai.retryTicks`.
   */
  nowhere: PerNeed<number>;
  /**
   * The tick of the last search that found no source near enough to beat the plan under way (step
   * 1.11: with the near bushes picked bare such a search goes far); 0 — none. Not searched again
   * for `ai.farRetryTicks` — the need grows slowly, the plan does not change every moment.
   */
  tooFar: PerNeed<number>;
  /** What it carries in its hands (step 1.7, ./items.ts): one stack at most, or nothing. */
  load: Stack | null;
  /** Things of its own (step 3.1, ./gear.ts): a basket on the back, tools — in the order of data/gear.json. */
  gear: Gear[];
  /** The task it took from the board of needs (step 3.2, ./board.ts): held as long as its plan; or null. */
  task: Task | null;
  /** By a need of the board: it found nothing to do about it and does not ask till this tick. */
  declined: Record<string, number>;
  /**
   * The land it explored (step 1.11b, ./memory.ts): a cell of `ai.cellTiles` per entry, row by row —
   * 1 once it was in sight whole, else 0.
   */
  seen: number[];
  /** The food objects it saw (step 1.11b, ./memory.ts), in the order of ids. */
  foods: Known[];
  /** What it set itself to do (step 1.8): `action` is the step of it under way. */
  plan: Plan;
  /** The tick it last thought its plan over (step 1.8): it thinks at its next moment after it. */
  thought: number;
  /** Its journal of decisions, the last `ai.logSize` (./minds.ts `Decision`). */
  log: Decision[];
  /** The body of one who died it carries to the burial ground (step 2.8, ./burial.ts), by id; or null. */
  bearing: number | null;
  /** How safe it feels, 0…100 (step 3.9, ./alarm.ts, GDD §4.2). */
  safety: number;
  /** The wound a beast left it (step 3.9); null — whole. */
  wound: Wound | null;
  /** The event of the last meeting with beasts it reacted to (step 3.9); 0 — none. */
  wary: number;
}

/**
 * A plan under way (step 1.8, ./minds.ts `ACTIVITY`): the activity, the utility it was chosen with
 * (with its jitter: what a firm plan holds on with), when, and the steps still ahead after the one
 * under way (`action`).
 */
export interface Plan {
  activity: Activity;
  utility: number;
  since: number;
  steps: PlanStep[];
}

export interface Villagers {
  /** Every villager, in the order of ids. */
  list: Villager[];
  nextId: number;
}

/** Tries to find a tile to wander to before resting again. */
const WANDER_TRIES = 8;
/** The same, far from home: each try may search the whole map. */
const HOMEWARD_TRIES = 2;
/** One who walks will clear the way: it is waited for this many times longer than one who stands. */
const WALKER_PATIENCE = 4;
/** Rounding slack of a step's progress (floating sums of 1/5, √2…). */
const EPSILON = 1e-9;

export function createVillagers(): Villagers {
  return { list: [], nextId: 1 };
}

export function findVillager(world: World, id: number): Villager | undefined {
  return world.villagers.list.find((villager) => villager.id === id);
}

/** Where a villager is now, tiles (fractional while stepping). */
export function positionOf(villager: Villager): { x: number; y: number } {
  return {
    x: villager.x + (villager.toX - villager.x) * villager.progress,
    y: villager.y + (villager.toY - villager.y) * villager.progress,
  };
}

/** Is the villager in the middle of a step? */
export function isStepping(villager: Villager): boolean {
  return villager.toX !== villager.x || villager.toY !== villager.y;
}

/** The way one faces stepping by (dx, dy): sideways wins on a diagonal (it reads better). */
export function facingOf(dx: number, dy: number): Facing {
  if (dx > 0) return 'e';
  if (dx < 0) return 'w';
  return dy < 0 ? 'n' : 's';
}

/** Take a villager out of the world (it died); its load and the body it carried stay on the ground. */
export function removeVillager(world: World, id: number): void {
  const list = world.villagers.list;
  const index = list.findIndex((villager) => villager.id === id);
  if (index < 0) return;
  dropLoad(world, list[index]!);
  buryGear(world, list[index]!);
  if (list[index]!.bearing !== null) layDown(world, list[index]!);
  list.splice(index, 1);
}

/**
 * Does the plan carry things (a load is held only while it does): work (step 1.7), lighting and
 * feeding the fire (step 1.9).
 */
export function carries(plan: Plan): boolean {
  return (
    plan.activity === 'haul' ||
    plan.activity === 'kindle' ||
    plan.activity === 'stoke' ||
    plan.activity === 'store' ||
    plan.activity === 'feed' ||
    plan.activity === 'supply' ||
    plan.activity === 'timber'
  );
}

/** Does another villager than `self` stand on tile (x, y) or step onto it? */
export function isTaken(world: World, x: number, y: number, self?: Villager): boolean {
  for (const other of world.villagers.list) {
    if (other === self || other.action.kind === 'carried') continue;
    if ((other.x === x && other.y === y) || (other.toX === x && other.toY === y)) return true;
  }
  return false;
}

/**
 * Marks of the tiles other villagers stand on, step onto (`taken`) or walk to (`goal`), shared by
 * every snapshot (not part of the world, step 2.11). A snapshot remembers its stamp; once a newer
 * one is taken, the old one falls back to asking every villager.
 */
let occupancy: { size: number; stamp: number; taken: Uint32Array; goal: Uint32Array } | null = null;

/** One snapshot of where the other villagers are (`occupancyFor`). */
export interface Occupancy {
  /** `isTaken(world, x, y, self)`. */
  taken: (x: number, y: number) => boolean;
  /** `isTaken(world, x, y, self) || isGoalOfAnother(world, { x, y }, self)`. */
  busy: (x: number, y: number) => boolean;
}

/**
 * A fast `isTaken` and `isGoalOfAnother` for one search (step 2.11): they are asked of every tile
 * the search looks at, and nobody moves while it runs. The villagers are marked once — the
 * answers are the same as asking each of them every time, at the cost of one pass over them
 * instead of one per tile.
 */
export function occupancyFor(world: World, self?: Villager): Occupancy {
  const { width, height } = world.map;
  const size = width * height;
  if (occupancy === null || occupancy.size !== size || occupancy.stamp >= 0xfffffff0) {
    occupancy = { size, stamp: 0, taken: new Uint32Array(size), goal: new Uint32Array(size) };
  }
  occupancy.stamp += 1;
  const marks = occupancy;
  const { stamp, taken, goal } = marks;
  const mark = (at: Uint32Array, x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) at[y * width + x] = stamp;
  };
  for (const other of world.villagers.list) {
    if (other === self) continue;
    if (other.action.kind !== 'carried') {
      mark(taken, other.x, other.y);
      mark(taken, other.toX, other.toY);
    }
    if (other.action.kind === 'walk') mark(goal, other.action.goal.x, other.action.goal.y);
  }
  const fresh = (x: number, y: number) =>
    occupancy === marks && marks.stamp === stamp && x >= 0 && y >= 0 && x < width && y < height;
  const isTakenNow = (x: number, y: number) =>
    fresh(x, y) ? taken[y * width + x] === stamp : isTaken(world, x, y, self);
  return {
    taken: isTakenNow,
    busy: (x, y) => {
      if (!fresh(x, y)) {
        return (
          isTaken(world, x, y, self) ||
          (self !== undefined && isGoalOfAnother(world, { x, y }, self))
        );
      }
      const index = y * width + x;
      return taken[index] === stamp || (self !== undefined && goal[index] === stamp);
    },
  };
}

/**
 * A tile to stand on: passable, bare (no flowers or bushes underfoot), nobody there, not the middle
 * of the camp (the place of the fire, step 1.9).
 */
function canStandOn(world: World, x: number, y: number, self?: Villager): boolean {
  return (
    (x !== world.camp.x || y !== world.camp.y) &&
    tileSpeed(world.map, world.objects, x, y) > 0 &&
    objectAt(world.map, world.objects, x, y) === undefined &&
    !isTaken(world, x, y, self)
  );
}

/**
 * The tile nearest to (x, y) to stand on (rings of growing radius, each in a fixed order), or
 * null if the map has none.
 */
export function freeTileNear(world: World, x: number, y: number, self?: Villager): Tile | null {
  const { map } = world;
  const most = Math.max(map.width, map.height);
  for (let r = 0; r < most; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = x + dx;
        const ty = y + dy;
        if (inside(map, tx, ty) && canStandOn(world, tx, ty, self)) return { x: tx, y: ty };
      }
    }
  }
  return null;
}

function restTicks(world: World): number {
  const { min, max } = DATA.balance.villagers.restTicks;
  return intRange(world.rng.villagers, min, max);
}

/**
 * Who comes from outside, made beforehand (step 2.9: a wanderer, ./wanderers.ts — every draw of its
 * own stream): its profile, genes, character, skills.
 */
export interface Newcomer {
  profile: Profile;
  genes: Genome;
  character: Character;
  skills: Skills;
}

/**
 * A new villager standing on `tile`, resting a moment before its first walk: one of the first pair
 * (drawn here), or a newcomer made beforehand (`made`, step 2.9).
 */
function addVillager(world: World, sex: Sex, tile: Tile, home: Tile, made?: Newcomer): Villager {
  const others = world.villagers.list.map((other) => other.genes);
  const genes = made?.genes ?? firstGenome(world.rng.genetics, world.rng.villagers, others);
  const character =
    made?.character ??
    firstCharacter(
      world.rng.character,
      world.villagers.list.map((other) => other.character),
    );
  const until = made ? world.tick : world.tick + restTicks(world);
  const profile = made?.profile ?? firstComer(world, sex, tile, world.villagers.list);
  const villager: Villager = {
    id: world.villagers.nextId,
    name: profile.name,
    sex,
    born: profile.born,
    birthplace: profile.birthplace,
    mother: profile.mother,
    father: profile.father,
    spouse: profile.spouse,
    children: profile.children,
    memories: profile.memories,
    generation: profile.generation,
    came: profile.came,
    pregnancy: null,
    carrier: null,
    genes,
    character,
    brought: 0,
    skills: made?.skills ?? firstSkills(world.rng.skills, genes),
    home: { ...home },
    x: tile.x,
    y: tile.y,
    toX: tile.x,
    toY: tile.y,
    progress: 0,
    prevX: tile.x,
    prevY: tile.y,
    // Facing home: the first two stand on either side of it and look at each other.
    facing: facingOf(home.x - tile.x, home.y - tile.y),
    walked: 0,
    action: { kind: 'idle', until },
    needs: fullNeeds(),
    health: FULL,
    ranOut: perNeed(0),
    nowhere: perNeed(0),
    tooFar: perNeed(0),
    load: null,
    task: null,
    declined: {},
    gear: [],
    ...emptyMemory(world.map),
    plan: restPlan(world),
    thought: world.tick,
    log: [],
    bearing: null,
    inside: null,
    safety: FULL,
    wound: null,
    wary: 0,
  };
  world.villagers.nextId += 1;
  world.villagers.list.push(villager);
  look(world, villager);
  return villager;
}

/**
 * A child born to `mother` (step 2.3, ./family.ts): an infant carried by her, on her tile, with the
 * `profile` the family made for it (name, birth, kin), the `genes` and `character` it inherited (step 2.5,
 * ./genetics.ts).
 */
export function addNewborn(
  world: World,
  sex: Sex,
  mother: Villager,
  genes: Genome,
  character: Character,
  profile: Profile,
): Villager {
  const villager: Villager = {
    id: world.villagers.nextId,
    ...profile,
    sex,
    pregnancy: null,
    carrier: mother.id,
    genes,
    character,
    brought: 0,
    skills: noSkills(),
    home: { ...mother.home },
    x: mother.x,
    y: mother.y,
    toX: mother.toX,
    toY: mother.toY,
    progress: mother.progress,
    prevX: mother.prevX,
    prevY: mother.prevY,
    facing: mother.facing,
    walked: 0,
    action: { kind: 'carried' },
    needs: fullNeeds(),
    health: FULL,
    ranOut: perNeed(0),
    nowhere: perNeed(0),
    tooFar: perNeed(0),
    load: null,
    task: null,
    declined: {},
    gear: [],
    ...emptyMemory(world.map),
    plan: { activity: 'rest', utility: 0, since: world.tick, steps: [] },
    thought: world.tick,
    log: [],
    bearing: null,
    inside: mother.inside,
    safety: FULL,
    wound: null,
    wary: 0,
  };
  world.villagers.nextId += 1;
  world.villagers.list.push(villager);
  return villager;
}

/** A newcomer made beforehand (step 2.9: a wanderer) stands on `tile`; its home — `home`. */
export function addComer(world: World, sex: Sex, tile: Tile, home: Tile, made: Newcomer): Villager {
  return addVillager(world, sex, tile, home, made);
}

/** Is the villager an infant carried in a sling (step 2.3)? It neither walks nor takes up a tile. */
export function isCarried(villager: Villager): boolean {
  return villager.action.kind === 'carried';
}

/**
 * The first two people — a man and a woman — come to the camp (`world.camp`: the camp site — dry,
 * by water and forest, GDD §3.1, item 9, simplified; on a test's map without one — the free tile
 * nearest to its middle) and stand on either side of it. Each arrival is an event caused by `cause`.
 */
export function settleFirstPair(world: World, cause: Cause): void {
  const home = { x: world.camp.x, y: world.camp.y };
  for (const [sex, side] of [
    ['male', -1],
    ['female', 1],
  ] as const) {
    const tile = freeTileNear(world, home.x + side, home.y);
    if (!tile) throw new Error('Жителю негде встать');
    const villager = addVillager(world, sex, tile, home);
    emit(
      world,
      {
        type: 'villager_arrived',
        villager: villager.id,
        name: villager.name,
        sex,
        x: tile.x,
        y: tile.y,
      },
      cause,
    );
  }
}

/** Put a villager on tile (x, y), standing and resting (tests, later — newcomers). */
export function placeVillager(world: World, villager: Villager, x: number, y: number): void {
  villager.x = x;
  villager.y = y;
  villager.toX = x;
  villager.toY = y;
  villager.progress = 0;
  villager.prevX = x;
  villager.prevY = y;
  villager.inside = null;
  villager.action = { kind: 'idle', until: world.tick };
  villager.plan = restPlan(world);
  look(world, villager);
}

/** The default plan: rest — stand a while, stroll near home, and again. */
function restPlan(world: World): Plan {
  return {
    activity: 'rest',
    utility: DATA.balance.ai.restUtility,
    since: world.tick,
    steps: ['stroll'],
  };
}

/**
 * Is a way of `cost` from `from` to `goal` a detour rather than a way (step 2.11): longer than the
 * straight way × `movement.detourFactor` + `movement.detourSlack`? A crowd at the camp (all up at
 * dawn) once sent one fetching wood 60 tiles round the lake while the fire went out.
 */
function isDetour(cost: number, from: Tile, goal: Tile): boolean {
  const { detourFactor, detourSlack } = DATA.balance.movement;
  return cost > straightWay(from, goal) * detourFactor + detourSlack;
}

/**
 * A path for `villager` from where it stands to `goal` past the people standing, sitting or lying
 * there, straight through the walkers (they will clear the way: it waits for them, ./`stepOn`).
 */
function pathPastStanders(world: World, villager: Villager, goal: Tile): PathResult {
  const taken = occupancyFor(world, villager).taken;
  const walking = new Set<number>();
  const { width } = world.map;
  for (const other of world.villagers.list) {
    if (other === villager || other.action.kind !== 'walk') continue;
    walking.add(other.y * width + other.x);
    walking.add(other.toY * width + other.toX);
  }
  // A tile both a walker's and a stander's (one steps onto it) stays taken.
  const standing = (x: number, y: number) => {
    if (!taken(x, y)) return false;
    if (!walking.has(y * width + x)) return true;
    return world.villagers.list.some(
      (other) =>
        other !== villager &&
        other.action.kind !== 'walk' &&
        other.action.kind !== 'carried' &&
        ((other.x === x && other.y === y) || (other.toX === x && other.toY === y)),
    );
  };
  return findPath(world.map, world.objects, villager, goal, { avoid: standing });
}

/**
 * The way to take for a walk of `path` and `cost` to `goal` (step 2.11): itself — or, if it is a
 * detour round the people, the way past the standers (through the walkers) if that is no detour;
 * else the way as if nobody were there, if shorter: the crowd at a narrow place (the pile, the
 * water's edge) will move on, one waits for it (`stepOn`) rather than go round a lake.
 */
function straighten(
  world: World,
  villager: Villager,
  goal: Tile,
  path: Tile[],
  cost: number,
): Tile[] {
  if (!isDetour(cost, villager, goal)) return path;
  const past = pathPastStanders(world, villager, goal);
  if (past.ok && past.path.length > 0 && !isDetour(past.cost, villager, goal)) return past.path;
  const free = findPath(world.map, world.objects, villager, goal);
  if (free.ok && free.path.length > 0 && free.cost < cost) return free.path;
  return past.ok && past.path.length > 0 && past.cost < cost ? past.path : path;
}

/** A path for `villager` from tile `from` to `goal` around the other villagers. */
function planPath(
  world: World,
  villager: Villager,
  from: Tile,
  goal: Tile,
  limit?: number,
): PathResult {
  const { map, objects } = world;
  const avoid = occupancyFor(world, villager).taken;
  // Shut in by people or trees (step 3.2): told at once, not by searching the land about.
  if (tileSpeed(map, objects, goal.x, goal.y) > 0 && isShutIn(map, objects, goal, from, avoid)) {
    return { ok: false, reason: 'unreachable', explored: 0 };
  }
  return findPath(map, objects, from, goal, {
    ...(limit === undefined ? {} : { limit }),
    avoid,
  });
}

/**
 * The observer sends `villager` to tile `goal` (the debug click). The path starts where the
 * villager will stand next (the end of its current step). An unreachable goal changes nothing:
 * the result says why.
 */
export function orderWalk(world: World, villager: Villager, goal: Tile): PathResult {
  stepOut(world, villager);
  const result = planPath(world, villager, { x: villager.toX, y: villager.toY }, goal);
  if (result.ok) {
    // The villager's own copy: walking uses it up, the caller keeps the whole path.
    const path = [...result.path];
    adopt(
      world,
      villager,
      { activity: 'order', utility: 0, since: world.tick, steps: [] },
      'order',
    );
    villager.action = {
      kind: 'walk',
      purpose: 'order',
      goal: { ...goal },
      path,
      waited: 0,
      source: null,
    };
  }
  return result;
}

/**
 * A wanderer (step 2.9, ./wanderers.ts) sets off to the camp: a free tile near its middle no one
 * else walks to. Returns false if there is no way (it stays and lives on, the camp its home).
 */
export function comeToCamp(world: World, villager: Villager): boolean {
  const near = freeTileNear(world, world.camp.x, world.camp.y, villager);
  let goal = near;
  // The tiles next to it, ring by ring, till one no other walks to.
  for (let r = 1; goal && isGoalOfAnother(world, goal, villager) && r < 6; r++) {
    goal = freeTileNear(world, world.camp.x + r, world.camp.y + (r % 2), villager);
  }
  if (!goal) return false;
  // A long way: not around the people — those at the camp will have moved by the time it comes
  // (on the way it gives way and finds a way round, as every walker does).
  const result = findPath(world.map, world.objects, { x: villager.toX, y: villager.toY }, goal);
  if (!result.ok) return false;
  adopt(world, villager, { activity: 'come', utility: 0, since: world.tick, steps: [] }, 'came');
  villager.action = {
    kind: 'walk',
    purpose: 'come',
    goal: { ...goal },
    path: [...result.path],
    waited: 0,
    source: null,
  };
  return true;
}

/** A tile by the fire for one far from it who found no free way to a seat; null — it is there already. */
function wayBarred(world: World, villager: Villager): Tile | null {
  const { camp } = world;
  const far = Math.max(Math.abs(villager.x - camp.x), Math.abs(villager.y - camp.y));
  return far > DATA.balance.fire.crowdTiles ? freeTileNear(world, camp.x, camp.y, villager) : null;
}

/**
 * A beast is near (step 3.9, ./alarm.ts): `villager` drops what it was about and runs — to a place by
 * the fire, to tile `to`, or stands where it is (`here`). `anew` — a decision of its own; else it goes on
 * with the one it took. No way there — it stays.
 */
export function takeAlarm(
  world: World,
  villager: Villager,
  activity: 'hide' | 'defend' | 'shield',
  to: 'fire' | 'here' | Tile,
  anew = true,
): void {
  stepOut(world, villager);
  const steps: PlanStep[] = [activity === 'defend' ? 'guard' : 'cower'];
  const plan: Plan = { activity, utility: 0, since: world.tick, steps };
  if (anew) {
    // Work is dropped at once: the task of the board is free again, the load lies where it was.
    adopt(world, villager, plan, 'alarm');
    if (villager.load) dropLoad(world, villager);
  } else villager.plan.steps = steps;
  if (to === 'fire') {
    const found = searchSeat(world, villager);
    if (found) {
      walkFor(world, villager, activity, found);
      return;
    }
  }
  const goal = to === 'fire' ? wayBarred(world, villager) : to === 'here' ? null : to;
  // To the fire people alone bar the way: it runs up to them, and they let it pass (`askWay`).
  const way =
    goal &&
    (to === 'fire'
      ? findPath(world.map, world.objects, villager, goal)
      : planPath(world, villager, villager, goal));
  if (!goal || !way?.ok || way.path.length === 0) {
    nextStep(world, villager);
    return;
  }
  villager.action = {
    kind: 'walk',
    purpose: activity,
    goal: { ...goal },
    path: [...way.path],
    waited: 0,
    source: null,
  };
}

/** The danger is over (step 3.9): the one who still ran stops and thinks again. */
export function calmDown(world: World, villager: Villager): void {
  settle(world, villager, 'done', DATA.balance.villagers.giveWayTicks);
}

/** Beasts attack in the dark (step 3.9): `villager` goes to light the fire. False — it cannot. */
export function kindleNow(world: World, villager: Villager): boolean {
  const found = searchWood(world, villager);
  if (!found) return false;
  startPlan(
    world,
    villager,
    { kind: 'kindle', utility: DATA.balance.fire.kindleUtility, ...found },
    [],
    null,
  );
  return true;
}

/** Rest: stand for a while (or `ticks`) before the next step. */
function rest(world: World, villager: Villager, ticks = restTicks(world)): void {
  villager.action = { kind: 'idle', until: world.tick + ticks };
}

/**
 * The stroll of the rest plan: pick a free tile near home and set off; none found — stand a
 * little and try again later.
 */
function wander(world: World, villager: Villager): void {
  const radius = DATA.balance.villagers.wanderRadius;
  const rng = world.rng.villagers;
  const { home } = villager;
  // Far from home (back from a far bush) — the stroll is the way home: a search of any length,
  // but few tries. Near home, a goal near home is near by path too: a long way round (across a
  // river) is not a stroll, so the search is short.
  const away = Math.max(Math.abs(villager.x - home.x), Math.abs(villager.y - home.y)) > radius;
  const side = 2 * radius + 1;
  const all = DATA.balance.movement.pathSearchTiles;
  const limit = away ? all : Math.min(all, side * side * 4);
  const tries = away ? HOMEWARD_TRIES : WANDER_TRIES;
  for (let attempt = 0; attempt < tries; attempt++) {
    const dx = intRange(rng, -radius, radius);
    const dy = intRange(rng, -radius, radius);
    if (dx * dx + dy * dy > radius * radius) continue;
    const goal = { x: villager.home.x + dx, y: villager.home.y + dy };
    if (goal.x === villager.x && goal.y === villager.y) continue;
    if (!inside(world.map, goal.x, goal.y) || !canStandOn(world, goal.x, goal.y, villager))
      continue;
    if (isGoalOfAnother(world, goal, villager)) continue;
    const result = planPath(world, villager, villager, goal, limit);
    if (!result.ok) continue;
    villager.action = {
      kind: 'walk',
      purpose: 'wander',
      goal,
      path: result.path,
      waited: 0,
      source: null,
    };
    return;
  }
  fail(world, villager, DATA.balance.villagers.giveWayTicks);
}

/** Is `goal` the tile another villager than `self` is walking to? */
export function isGoalOfAnother(world: World, goal: Tile, self: Villager): boolean {
  return world.villagers.list.some(
    (other) =>
      other !== self &&
      other.action.kind === 'walk' &&
      other.action.goal.x === goal.x &&
      other.action.goal.y === goal.y,
  );
}

/** Is the villager so hungry it trudges, a hand on the belly (step 1.12, GDD pillar 2)? */
export function isTrudging(villager: Villager): boolean {
  return villager.needs.food < DATA.balance.movement.hungryPoints;
}

/**
 * Ticks a tile of grass takes this villager at its pace now: the hungry trudge slower (step 1.12).
 * The mind reckons its trips by it (./minds.ts) — a starving one knows the way back takes longer.
 */
export function paceOf(villager: Villager): number {
  const { walkTicksPerTile, hungrySpeed } = DATA.balance.movement;
  return isTrudging(villager) ? walkTicksPerTile / hungrySpeed : walkTicksPerTile;
}

/**
 * Ticks a step onto (toX, toY) takes: its length over the speed of the ground entered; the hungry
 * trudge slower (`movement.hungrySpeed`, step 1.12); at the work of its skill (step 2.7) the skilled
 * go about it nimbler, the novice slower (./skills.ts `skillSpeed`: only the plan's own walks).
 */
function stepTicks(world: World, villager: Villager): number {
  const { walkTicksPerTile, hungrySpeed } = DATA.balance.movement;
  const diagonal = villager.toX !== villager.x && villager.toY !== villager.y;
  // Step 3.6: a trail is faster than grass, a road in the rain is mud.
  const ground =
    (tileSpeed(world.map, world.objects, villager.toX, villager.toY) || 1) *
    mudFactor(world, villager.toX, villager.toY);
  // Step 2.8: an elder slows down year by year (./aging.ts).
  const elderMul = elderPace(villager, world.tick);
  const working = villager.action.kind === 'walk' && WORK_WALKS.has(villager.action.purpose);
  const skillMul = working ? skillSpeed(villager) : 1;
  // Step 3.9: from a beast one runs; the wounded limp.
  const running = villager.action.kind === 'walk' && RUNS.has(villager.action.purpose);
  const runMul = (running ? DATA.balance.danger.runFactor : 1) * woundPace(villager);
  const speed =
    (isTrudging(villager) ? ground * hungrySpeed : ground) * elderMul * skillMul * runMul;
  return (walkTicksPerTile * (diagonal ? DIAGONAL : 1)) / speed;
}

/**
 * Go on with the current step for `time` ticks. Returns the time left after reaching the next
 * tile (then the villager stands on it), or 0 if the step is still under way.
 */
function advance(world: World, villager: Villager, time: number): number {
  const ticks = stepTicks(world, villager);
  const length = villager.toX !== villager.x && villager.toY !== villager.y ? DIAGONAL : 1;
  const left = (1 - villager.progress) * ticks;
  if (time < left - EPSILON) {
    villager.progress += time / ticks;
    villager.walked += (time / ticks) * length;
    return 0;
  }
  villager.walked += (1 - villager.progress) * length;
  villager.x = villager.toX;
  villager.y = villager.toY;
  villager.progress = 0;
  // Step 3.6: every step wears the ground down a little.
  tread(world, villager.x, villager.y);
  return Math.max(0, time - left);
}

/**
 * Is it time to think? Every `ai.thinkTicks`, each villager at its own moment (shifted by its id).
 * One who walks decides only between steps, which seldom fall on its moment (a step takes 4 ticks,
 * a diagonal or sand — 5–7), so it thinks at the first step after the moment: a moment came since
 * it last thought (`thought`).
 */
function thinkingDue(world: World, villager: Villager): boolean {
  const every = DATA.balance.ai.thinkTicks;
  return (
    Math.floor((world.tick + villager.id) / every) !==
    Math.floor((villager.thought + villager.id) / every)
  );
}

// ── Plans (step 1.8) ─────────────────────────────────────────────────────────────────────────

/** Take up `plan` and write the decision to the journal. */
function adopt(
  world: World,
  villager: Villager,
  plan: Plan,
  why: Why,
  options: Considered[] = [],
  bar: number | null = null,
  ahead: Option | null = null,
): void {
  const from = villager.plan.activity;
  // Step 3.2: the task lasts as long as the plan (`startPlan` books the new one).
  releaseTask(world, villager, why === 'done' || why === 'failed' ? why : 'dropped');
  // Wood was taken for the fire: the board counts the pile again.
  if (from === 'kindle' || from === 'stoke') stir(world);
  villager.plan = plan;
  remember(villager, {
    tick: world.tick,
    why,
    from,
    bar,
    plan: plan.activity,
    utility: plan.utility,
    ahead,
    options,
  });
}

/**
 * A plan the mind chose: taken up and its first step begun — rest stands, sleep lies down where it
 * stands, a trip or work walks to its source (or starts at once if there).
 */
function startPlan(
  world: World,
  villager: Villager,
  choice: Choice,
  options: Considered[],
  bar: number | null,
): void {
  const steps = [...ACTIVITY[choice.kind].steps];
  steps.shift();
  adopt(
    world,
    villager,
    {
      activity: choice.kind,
      utility: choice.utility,
      since: world.tick,
      steps,
    },
    'chose',
    options,
    bar,
    'ahead' in choice ? (choice.ahead ?? null) : null,
  );
  if ('task' in choice && choice.task) bookTask(world, villager, choice.task);
  if ('purpose' in choice) {
    // Work from the board (step 3.2): hands free of anything else, to the place it is done at.
    if (villager.load && villager.load.resource !== choice.task.resource) dropLoad(world, villager);
    // Step 3.3: poles or boughs let go by someone are picked up, not cut.
    if (choice.kind === 'timber' && choice.source.kind === 'item') {
      villager.plan.steps = ['pick_up', 'to_site', 'unload'];
    }
    walkFor(world, villager, choice.purpose, choice);
    return;
  }
  switch (choice.kind) {
    case 'rest':
      rest(world, villager);
      return;
    case 'sleep':
      bed(world, villager);
      return;
    case 'kindle':
    case 'stoke':
      if (villager.load && villager.load.resource !== WOOD) dropLoad(world, villager);
      if (villager.load?.resource === WOOD) {
        // Wood in the hands already (it was carrying branches to the pile): straight to the fire.
        villager.plan.steps = [choice.kind];
        toFire(world, villager);
      } else {
        walkFor(world, villager, 'wood', choice);
      }
      return;
    case 'sit':
    case 'warm':
      walkFor(world, villager, 'sit', choice);
      return;
    case 'talk':
      invite(world, villager, choice.partner, choice.seated, choice.utility);
      if (choice.seated) startTalk(world, villager, findVillager(world, choice.partner)!, true);
      else walkFor(world, villager, 'talk', choice);
      return;
    case 'roam':
      walkFor(world, villager, 'roam', choice);
      return;
    case 'play':
      walkFor(world, villager, 'play', choice);
      return;
    case 'follow':
      walkFor(world, villager, 'follow', choice);
      return;
    case 'feed':
      if (villager.load && !isFood(villager.load.resource)) dropLoad(world, villager);
      if (villager.load && isFood(villager.load.resource)) {
        villager.plan.steps = ['feed'];
        walkFor(world, villager, 'feed', choice);
      } else if (choice.source.kind === 'bush') {
        villager.plan.steps = ['pick', 'to_child', 'feed'];
        walkFor(world, villager, 'fetch_food', choice);
      } else {
        walkFor(world, villager, 'fetch_food', choice);
      }
      return;
    case 'bury':
      if (villager.load) dropLoad(world, villager);
      walkFor(world, villager, 'body', choice);
      return;
    case 'mourn':
    case 'visit':
      walkFor(world, villager, 'mourn', choice);
      return;
    default:
      walkFor(world, villager, choice.kind, choice);
  }
}

/**
 * The step `bed` of the plan of sleep (step 1.9): walk to a place by the fire if the hearth is
 * within `fire.sleepWalkTiles`; there already, or none near — lie down here. A free bed under a roof
 * as near (step 3.3, ./building.ts) is better.
 */
function bed(world: World, villager: Villager): void {
  const roof = searchBed(world, villager);
  if (roof) {
    walkFor(world, villager, 'bed', roof);
    return;
  }
  const found = hearthOf(world) ? searchSeat(world, villager, bedReach(world)) : null;
  if (found && found.path.length > 0) walkFor(world, villager, 'bed', found);
  else nextStep(world, villager);
}

/** Walk to a found source; standing there already — the next step of the plan at once. */
function walkFor(world: World, villager: Villager, purpose: WalkPurpose, found: Found): void {
  if (found.path.length === 0) {
    nextStep(world, villager, found.source);
    return;
  }
  villager.action = {
    kind: 'walk',
    purpose,
    goal: found.goal,
    path: straighten(world, villager, found.goal, found.path, found.cost),
    waited: 0,
    source: found.source,
  };
}

/**
 * The step under way is done: begin the next one of the plan (at `source` — what the last walk
 * led to). No steps left — the plan is carried out.
 */
function nextStep(world: World, villager: Villager, source: Source | null = null): void {
  const step = villager.plan.steps.shift();
  switch (step) {
    case undefined:
      // From common work (step 3.2) one looks at once what else there is to do; else a rest.
      settle(world, villager, 'done', villager.task === null ? undefined : 0);
      return;
    case 'stand':
      rest(world, villager);
      return;
    case 'stroll':
      wander(world, villager);
      return;
    case 'sleep':
      // At the door of a shelter (step 3.3): in, if a bed is still free there.
      if (source?.kind === 'door') enterShelter(world, villager, source.building);
      villager.action = { kind: 'sleep', fainted: false };
      return;
    case 'bed':
      bed(world, villager);
      return;
    case 'eat':
    case 'drink':
    case 'pick_up':
    case 'put_down':
    case 'take':
    case 'sit':
    case 'pick':
      if (source) begin(world, villager, source);
      else fail(world, villager, 0);
      return;
    case 'kindle':
    case 'stoke':
      if (source) tend(world, villager, source);
      else fail(world, villager, 0);
      return;
    case 'to_fire':
      toFire(world, villager);
      return;
    case 'to_child':
      toChild(world, villager);
      return;
    case 'feed':
      if (source) beginFeed(world, villager, source);
      else fail(world, villager, 0);
      return;
    case 'lift':
      if (source?.kind === 'body') beginLift(world, villager, source.dead);
      else fail(world, villager, 0);
      return;
    case 'to_grave':
      toGrave(world, villager);
      return;
    case 'bury':
      if (source?.kind === 'grave') beginBurial(world, villager, source);
      else fail(world, villager, 0);
      return;
    case 'mourn':
      if (source?.kind === 'grave') beginMourning(world, villager, source);
      else fail(world, villager, 0);
      return;
    case 'talk':
      if (source?.kind === 'villager') comeToTalk(world, villager, source.villager);
      else fail(world, villager, 0);
      return;
    case 'gaze': {
      const { min, max } = DATA.balance.leisure.gazeTicks;
      villager.action = { kind: 'gaze', until: world.tick + intRange(world.rng.social, min, max) };
      return;
    }
    case 'play': {
      const { min, max } = DATA.balance.family.childPlayTicks;
      villager.action = { kind: 'play', until: world.tick + intRange(world.rng.social, min, max) };
      return;
    }
    case 'gather':
      gather(world, villager);
      return;
    case 'carry':
      carry(world, villager);
      return;
    case 'collect':
    case 'craft':
    case 'equip': {
      const work =
        source &&
        (villager.plan.activity === 'timber'
          ? (beginBuildwork(world, villager, source) ?? beginCraftwork(world, villager, source))
          : beginCraftwork(world, villager, source));
      if (work) villager.action = work;
      else fail(world, villager, 0);
      return;
    }
    case 'to_site': {
      const site = villager.load ? openSite(world) : null;
      const found = site && searchSite(world, villager, site);
      if (found) walkFor(world, villager, 'site', found);
      else fail(world, villager);
      return;
    }
    case 'unload':
    case 'build': {
      const work = source && beginBuildwork(world, villager, source);
      if (work) villager.action = work;
      else fail(world, villager, 0);
      return;
    }
    case 'cower':
      villager.action = { kind: 'cower', until: world.tick + DATA.balance.danger.hideTicks };
      return;
    case 'guard':
      villager.action = { kind: 'guard', until: world.tick + DATA.balance.danger.standTicks };
      return;
    case 'go':
    case 'fetch':
    case 'fetch_wood':
    case 'fetch_food':
      // A walk is begun with its source (`startPlan`, `gather`); met here — the plan is broken.
      fail(world, villager, 0);
      return;
  }
}

/**
 * The plan is over (`done`, or `failed` — it could not go on): rest follows, standing `ticks`
 * (0 — think again at once). Rest itself never ends: it stands and strolls again.
 */
function settle(world: World, villager: Villager, why: 'done' | 'failed', ticks?: number): void {
  if (villager.plan.activity !== 'rest') adopt(world, villager, restPlan(world), why);
  else villager.plan.steps = ['stroll'];
  rest(world, villager, ticks);
}

/** The plan cannot go on: rest, standing `ticks` (0 — think again at once). */
function fail(world: World, villager: Villager, ticks?: number): void {
  settle(world, villager, 'failed', ticks);
}

/**
 * A moment of thought: is anything better than the plan under way (./minds.ts `reconsider`, over
 * the plan's hold)? Then that becomes the plan. Returns true if the plan changed.
 */
function think(world: World, villager: Villager): boolean {
  villager.thought = world.tick;
  const { hold } = ACTIVITY[villager.plan.activity];
  if (hold === 'fixed') return false;
  const bar = holdOf(world, villager, villager.plan);
  const options: Considered[] = [];
  // One asleep under a roof (step 3.3) reckons from the door; nothing better — it sleeps on.
  const backIn = villager.inside === null ? null : stepOut(world, villager);
  if (villager.inside !== null) return false;
  const choice = reconsider(world, villager, villager.plan.activity, bar, options);
  if (!choice) {
    backIn?.();
    return false;
  }
  startPlan(world, villager, choice, options, bar > 0 ? bar : null);
  return true;
}

/**
 * At the end of the way: face the source and start eating or drinking (beside it), or start
 * picking up or putting down (on the tile). The bush emptied, the item is gone or the spot is
 * not right after all — the plan fails, think again on the next tick.
 */
function begin(world: World, villager: Villager, source: Source): void {
  if (!canUse(world, source, villager.x, villager.y)) {
    // A bush found bare (another picked it): remembered so (step 1.11b).
    if (source.kind === 'bush') seeBush(world, villager, source.object);
    fail(world, villager, 0);
    return;
  }
  // Step 2.3: with an infant in the sling work takes longer (./family.ts).
  const pickUpTicks = workTicks(world, villager, DATA.balance.items.pickUpTicks);
  const putDownTicks = workTicks(world, villager, DATA.balance.items.putDownTicks);
  if (source.kind === 'item') {
    villager.action = {
      kind: 'pick_up',
      item: source.item,
      resource: source.resource,
      until: world.tick + pickUpTicks,
    };
    return;
  }
  if (source.kind === 'pile') {
    villager.action = {
      kind: 'put_down',
      resource: source.resource,
      until: world.tick + putDownTicks,
    };
    return;
  }
  if (source.kind === 'store' && villager.plan.activity === 'eat') {
    // The store at the camp (step 1.11b): eat from the stack one stands on.
    foundFood(world, villager, source, 0, source.resource);
    villager.action = {
      kind: 'eat_stored',
      item: source.item,
      food: source.resource,
      next: world.tick + DATA.balance.eating.biteTicks,
    };
    return;
  }
  if (source.kind === 'store') {
    villager.action = {
      kind: 'take',
      item: source.item,
      resource: source.resource,
      until: world.tick + pickUpTicks,
    };
    return;
  }
  if (source.kind === 'spot') {
    const { camp } = world;
    villager.facing = facingOf(camp.x - villager.x, camp.y - villager.y);
    villager.action = { kind: 'sit' };
    // By the fire they tell each other what they saw (step 1.11b).
    for (const other of world.villagers.list) {
      if (other !== villager && other.action.kind === 'sit') share(villager, other);
    }
    return;
  }
  if (source.kind === 'fire') {
    fail(world, villager, 0);
    return;
  }
  villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
  const { biteTicks, sipTicks } = DATA.balance.eating;
  if (
    source.kind === 'bush' &&
    (villager.plan.activity === 'store' || villager.plan.activity === 'feed')
  ) {
    // Picking food into the hands to store it (step 1.11b) or bring to a hungry child.
    villager.action = {
      kind: 'pick',
      bush: source.object,
      food: foodOf(world, source.object),
      next: world.tick + workTicks(world, villager, DATA.balance.stores.pickTicks),
    };
    return;
  }
  if (source.kind === 'bush') {
    foundFood(world, villager, source, source.object, foodOf(world, source.object));
  }
  villager.action =
    source.kind === 'bush'
      ? {
          kind: 'eat',
          bush: source.object,
          food: foodOf(world, source.object),
          next: world.tick + biteTicks,
        }
      : {
          kind: 'drink',
          water: { x: source.x, y: source.y },
          next: world.tick + sipTicks,
        };
}

/**
 * A villager came to food and begins to eat (step 1.11): an event with how far from the camp the
 * source is (straight, tiles, to a tenth) — the runs' «how far one goes for food» by seasons; from
 * the store (step 1.11b) — `object` 0. The cause is its decision to eat (its plan — the activity
 * `eat`).
 */
function foundFood(world: World, villager: Villager, at: Tile, object: number, food: string) {
  const dx = at.x - world.camp.x;
  const dy = at.y - world.camp.y;
  emit(
    world,
    {
      type: 'food_found',
      villager: villager.id,
      object,
      food,
      x: at.x,
      y: at.y,
      distance: Math.round(Math.sqrt(dx * dx + dy * dy) * 10) / 10,
      stored: object === 0,
    },
    {
      kind: 'decision',
      villager: villager.id,
      activity: villager.plan.activity,
    },
  );
}

/** The villager sees food object `id` as it is now (step 1.11b, ./memory.ts). */
function seeBush(world: World, villager: Villager, id: number): void {
  const object = findObject(world.objects, id);
  if (object) noteFood(world, villager, object);
}

/** What the object `id` gives to eat (its harvest's resource; berries if it has none). */
function foodOf(world: World, id: number): string {
  const object = findObject(world.objects, id);
  return (object && DATA.objects.get(object.def).harvest?.food) ?? 'berries';
}

/** Tiles another villager than `self` stands on or walks to. */
function busyFor(world: World, self: Villager): (x: number, y: number) => boolean {
  return occupancyFor(world, self).busy;
}

/**
 * Picking up (step 1.7): when done, the item (if still there) goes into the hands as far as they
 * hold, and the plan goes on (`gather`). Nothing in the hands — the plan fails.
 */
function pickUp(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'pick_up' }>,
) {
  if (world.tick < action.until) return;
  const item = findItem(world, action.item);
  if (item && item.place === 'ground' && item.x === villager.x && item.y === villager.y) {
    if (takeItem(world, villager, item, item.count) > 0) wearGear(world, villager, 'work');
  }
  if (!villager.load) fail(world, villager, 0);
  else nextStep(world, villager);
}

/**
 * How much farther the villager may go for one more thing to its armful and still be home before the
 * night falls (step 3.2; there and back over the straight way): caught by the night far from the pile,
 * one either throws the load down or loses the sleep.
 */
function daylightReach(world: World, villager: Villager): number {
  const left = PHASE_START.night - calendarAt(world.tick).tickOfDay;
  return Math.max(0, (left / paceOf(villager) - straightWay(villager, world.camp)) / 2);
}

/**
 * Gathering an armful: while the hands are not full and more of it lies near (`items.gatherTiles`
 * of the way, farther for the skilled — step 2.7, ./skills.ts `gatherReach`; in the cold — step
 * 1.10 — no farther than `coldReach`; in the evening — not at all; step 3.2 — while it can be home by
 * the night, `daylightReach`), go for that too — fetch and
 * pick up again; otherwise on to the pile.
 */
function gather(world: World, villager: Villager): void {
  const load = villager.load;
  if (!load) {
    fail(world, villager, 0);
    return;
  }
  if (isFood(load.resource)) {
    gatherFood(world, villager, load);
    return;
  }
  // In the evening (step 1.10) one takes what one holds home, to the fire, gathering no more.
  if (load.count < handsOf(world, villager, load.resource) && !isEveningOrNight(world.tick)) {
    // In the cold (step 1.10) no farther than one's warmth lasts on the way home.
    const more = searchLoose(world, villager, {
      resource: load.resource,
      maxCost: Math.min(
        gatherReach(villager),
        coldReach(world, villager),
        daylightReach(world, villager),
      ),
    });
    if (more) {
      villager.plan.steps.unshift('pick_up', 'gather');
      walkFor(world, villager, 'fetch', more);
      return;
    }
  }
  nextStep(world, villager);
}

/**
 * Gathering food to store (step 1.11b): while the hands are not full and the villager knows of
 * more of it within `items.gatherTiles` (in the cold — `coldReach`; not in the evening), go and pick
 * there too; otherwise on to the store.
 */
function gatherFood(world: World, villager: Villager, load: Stack): void {
  if (load.count < handsOf(world, villager, load.resource) && !isEveningOrNight(world.tick)) {
    const more = searchPick(
      world,
      villager,
      Math.min(gatherReach(villager), coldReach(world, villager), daylightReach(world, villager)),
    );
    if (
      more?.source.kind === 'bush' &&
      foodOf(world, more.source.object) === load.resource &&
      more.path.length > 0
    ) {
      villager.plan.steps.unshift('pick', 'gather');
      walkFor(world, villager, 'pick', more);
      return;
    }
  }
  nextStep(world, villager);
}

/**
 * Picking food into the hands (step 1.11b): a handful (`eating.biteRations`) every
 * `stores.pickTicks` while the hands hold more and the bush has a whole handful; a crumb left on it
 * (less than a handful) the villager eats there. Then the plan goes on (`gather`); nothing in the
 * hands — it fails.
 */
function pick(world: World, villager: Villager, action: Extract<VillagerAction, { kind: 'pick' }>) {
  if (world.tick < action.next) return;
  const unit = DATA.balance.eating.biteRations;
  const bush = findObject(world.objects, action.bush);
  const ripe = bush !== undefined && hasFood(bush, calendarAt(world.tick).season);
  const load = villager.load;
  const room = load === null || load.resource === action.food;
  const hands =
    villager.plan.activity === 'feed'
      ? feedPortions(world, villager, action.food)
      : handsOf(world, villager, action.food);
  const full = load !== null && load.count >= hands;
  if (bush && ripe && room && !full) {
    const taken = takeFood(bush, unit);
    if (taken >= unit - 1e-9) {
      world.items.picked += 1;
      wearGear(world, villager, 'work');
      if (load) {
        load.count += 1;
      } else {
        villager.load = {
          id: world.items.nextId++,
          resource: action.food,
          count: 1,
          spoils: spoilsAt(action.food, world.tick),
        };
      }
    } else {
      // A crumb, less than a handful: eaten on the spot.
      gain(villager, 'food', taken * satietyPerRation());
    }
    const more = bush.stock > 0 && villager.load !== null && villager.load.count < hands;
    if (more) {
      action.next = world.tick + workTicks(world, villager, DATA.balance.stores.pickTicks);
      return;
    }
  }
  if (bush) noteFood(world, villager, bush);
  if (!villager.load) fail(world, villager, 0);
  else nextStep(world, villager);
}

/**
 * Take the load to the pile: walk to the tile of the pile where it fits (./items.ts `pileSpot`),
 * or put it down at once if standing there. No room in the pile or no way there — let it go
 * where it stands and rest.
 */
function carry(world: World, villager: Villager): void {
  const load = villager.load;
  const spot = load ? pileSpot(world, load.resource, busyFor(world, villager)) : null;
  const result = spot ? planPath(world, villager, villager, spot) : null;
  if (!load || !spot || !result?.ok) {
    dropLoad(world, villager);
    fail(world, villager);
    return;
  }
  const source: Source = {
    kind: 'pile',
    resource: load.resource,
    x: spot.x,
    y: spot.y,
  };
  walkFor(world, villager, 'carry', {
    source,
    goal: spot,
    path: result.path,
    cost: 0,
  });
}

/**
 * Putting down (step 1.7): when done, the load goes onto the stack of the pile on this tile as
 * far as it has room; what is left is carried on to another tile of the pile.
 */
function putDown(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'put_down' }>,
) {
  if (world.tick < action.until) return;
  const load = villager.load;
  if (load && isPileTile(world, villager.x, villager.y)) {
    const laid = lay(
      world,
      load.resource,
      load.count,
      villager.x,
      villager.y,
      load.id,
      load.spoils,
    );
    load.count -= laid;
    // Step 3.1: an armful in a basket is two stacks: what is carried on is a stack of its own.
    if (load.count > 0 && findItem(world, load.id)) load.id = world.items.nextId++;
    // Step 3.1: raw materials laid at the workshop — it is in use; they are not of the household.
    if (!isWorkshopTile(world, villager.x, villager.y)) villager.brought += laid;
    else if (laid > 0) openWorkshop(world);
    // (With the rest still in it, the basket holds to the end of the way.)
    if (laid > 0) wearGear(world, villager, 'carry', laid, load.count > 0);
    if (laid > 0 && isFood(load.resource)) {
      emit(
        world,
        {
          type: 'food_stored',
          villager: villager.id,
          food: load.resource,
          count: laid,
          x: villager.x,
          y: villager.y,
        },
        workCause(villager),
      );
    }
    if (load.count === 0) villager.load = null;
  }
  if (villager.load) villager.plan.steps.unshift('carry', 'put_down');
  nextStep(world, villager);
}

/**
 * Taking wood from the pile (step 1.9): when done, as much as the fire takes (at least one armful,
 * as far as the stack and the hands allow) goes into the hands, and the plan goes on (`to_fire`).
 * Nothing in the hands — the plan fails.
 */
function take(world: World, villager: Villager, action: Extract<VillagerAction, { kind: 'take' }>) {
  if (world.tick < action.until) return;
  const item = findItem(world, action.item);
  if (item && item.place === 'pile' && item.x === villager.x && item.y === villager.y) {
    const want =
      villager.plan.activity === 'feed'
        ? feedPortions(world, villager, item.resource)
        : Math.max(1, Math.floor(fireRoom(world)));
    takeItem(world, villager, item, want);
  }
  if (!villager.load) fail(world, villager, 0);
  else nextStep(world, villager);
}

/** How many food units (handfuls) to carry to satisfy the hungriest child (at least 1). */
function feedPortions(world: World, villager: Villager, resource: string): number {
  const child = hungryChildFor(world, villager, true);
  const need = child ? FULL - child.needs.food : DATA.balance.family.childFeedPortion;
  const perUnit = DATA.balance.eating.biteRations * satietyPerRation();
  const wanted = Math.max(1, Math.ceil(need / perUnit));
  return Math.min(wanted, handsOf(world, villager, resource));
}

/** Carry food in the hands to the hungry child; if no longer needed, return leftovers to the store. */
function toChild(world: World, villager: Villager): void {
  const load = villager.load;
  if (!load || !isFood(load.resource)) {
    fail(world, villager, 0);
    return;
  }
  const child = hungryChildFor(world, villager, true);
  const found = child ? searchBeside(world, villager, child) : null;
  if (!found) {
    if (pileHasRoom(world, load.resource)) {
      villager.plan.steps = ['put_down'];
      carry(world, villager);
    } else {
      fail(world, villager, 0);
    }
    return;
  }
  walkFor(world, villager, 'feed', found);
}

/** Beside the hungry child with food: face each other and start feeding bite by bite. */
function beginFeed(world: World, villager: Villager, source: Source): void {
  const load = villager.load;
  if (source.kind !== 'villager' || !load || !isFood(load.resource)) {
    fail(world, villager, 0);
    return;
  }
  const child = findVillager(world, source.villager);
  if (!child || isCarried(child) || isSated(child.needs.food, 'food')) {
    if (pileHasRoom(world, load.resource)) {
      villager.plan.steps = ['put_down'];
      carry(world, villager);
    } else {
      fail(world, villager, 0);
    }
    return;
  }
  const dist = Math.max(Math.abs(child.x - villager.x), Math.abs(child.y - villager.y));
  if (dist > 2) {
    villager.plan.steps.unshift('feed');
    const found = searchBeside(world, villager, child);
    if (found) walkFor(world, villager, 'feed', found);
    else fail(world, villager, 0);
    return;
  }
  const dx = child.x - villager.x;
  const dy = child.y - villager.y;
  if (dx !== 0 || dy !== 0) villager.facing = facingOf(dx, dy);
  const { biteTicks } = DATA.balance.eating;
  if (!isStepping(child)) {
    if (dx !== 0 || dy !== 0) child.facing = facingOf(-dx, -dy);
    if (
      child.action.kind === 'idle' ||
      child.action.kind === 'play' ||
      child.action.kind === 'gaze'
    ) {
      child.action.until = Math.max(child.action.until, world.tick + biteTicks + 1);
    }
  }
  villager.action = {
    kind: 'feed',
    child: child.id,
    next: world.tick + biteTicks,
  };
}

/**
 * Feeding a child in person: one handful from the adult's carried food every `eating.biteTicks`,
 * conserved in `world.items.eaten`, until the child is sated or the adult's hands are empty.
 * Leftovers are returned to the camp store if it has room.
 */
function feedChild(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'feed' }>,
): void {
  if (world.tick < action.next) return;
  const load = villager.load;
  const child = findVillager(world, action.child);
  if (!load || !isFood(load.resource) || !child || isCarried(child)) {
    fail(world, villager, 0);
    return;
  }
  const dist = Math.max(Math.abs(child.x - villager.x), Math.abs(child.y - villager.y));
  if (dist > 2) {
    villager.plan.steps.unshift('feed');
    const found = searchBeside(world, villager, child);
    if (found) walkFor(world, villager, 'feed', found);
    else fail(world, villager, 0);
    return;
  }
  const { biteRations, biteTicks } = DATA.balance.eating;
  load.count -= 1;
  world.items.eaten += 1;
  if (load.count === 0) villager.load = null;
  gain(child, 'food', biteRations * satietyPerRation());
  const dx = child.x - villager.x;
  const dy = child.y - villager.y;
  if (dx !== 0 || dy !== 0) villager.facing = facingOf(dx, dy);
  if (isSated(child.needs.food, 'food') || !villager.load) {
    if (villager.load && pileHasRoom(world, villager.load.resource)) {
      villager.plan.steps.unshift('carry', 'put_down');
    }
    nextStep(world, villager);
    return;
  }
  if (
    !isStepping(child) &&
    (child.action.kind === 'idle' || child.action.kind === 'play' || child.action.kind === 'gaze')
  ) {
    child.action.until = Math.max(child.action.until, world.tick + biteTicks + 1);
  }
  action.next = world.tick + biteTicks;
}

/** Carry the wood to the fire: walk to a free side of it. No way there — the plan fails. */
function toFire(world: World, villager: Villager): void {
  const found = villager.load ? searchFireSide(world, villager) : null;
  if (!found) {
    fail(world, villager);
    return;
  }
  walkFor(world, villager, 'fire', found);
}

/** Beside the fire with wood: face it and light it, or put the wood in (step 1.9). */
function tend(world: World, villager: Villager, source: Source): void {
  if (!canUse(world, source, villager.x, villager.y) || !villager.load) {
    fail(world, villager, 0);
    return;
  }
  villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
  // Whatever the plan said: a fire that went out meanwhile is lit again, one lit meanwhile is fed.
  const kindleTicks = workTicks(world, villager, DATA.balance.fire.kindleTicks);
  const stokeTicks = workTicks(world, villager, DATA.balance.fire.stokeTicks);
  villager.action = !isBurning(world)
    ? { kind: 'kindle', until: world.tick + kindleTicks }
    : { kind: 'stoke', until: world.tick + stokeTicks };
}

/**
 * Lighting or feeding the fire, when done: the wood goes in (./fire.ts) and the plan is carried
 * out. Lighting has to wait while someone stands on the place of the hearth to be built.
 */
function fireWork(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'kindle' | 'stoke' }>,
) {
  if (world.tick < action.until) return;
  if (action.kind === 'kindle' || !isBurning(world)) {
    if (!lightFire(world, villager)) {
      action.until = world.tick + DATA.balance.villagers.giveWayTicks;
      return;
    }
  } else {
    feedFire(world, villager);
  }
  nextStep(world, villager);
}

/**
 * Eating at a bush: a bite every `eating.biteTicks` until full (the plan is done) or the bush is
 * bare (it fails: think again at once).
 */
function eat(world: World, villager: Villager, action: Extract<VillagerAction, { kind: 'eat' }>) {
  if (world.tick < action.next) return;
  const { biteRations, biteTicks } = DATA.balance.eating;
  const bush = findObject(world.objects, action.bush);
  // Out of season now (step 1.10: autumn turned to winter mid-meal) — nothing more to pick.
  const ripe = bush !== undefined && hasFood(bush, calendarAt(world.tick).season);
  const taken = bush && ripe ? takeFood(bush, biteRations) : 0;
  gain(villager, 'food', taken * satietyPerRation());
  if (isSated(villager.needs.food, 'food')) {
    nextStep(world, villager);
    return;
  }
  if (taken === 0 || !bush || bush.stock <= 0) {
    // Picked bare (step 1.11b): remembered so.
    if (bush) noteFood(world, villager, bush);
    fail(world, villager, 0);
    return;
  }
  action.next = world.tick + biteTicks;
}

/**
 * Eating from the store (step 1.11b): a handful (a unit of the stack, `eating.biteRations`) every
 * `eating.biteTicks` until full (the plan is done) or the stack is gone (it fails: think again).
 */
function eatStored(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'eat_stored' }>,
) {
  if (world.tick < action.next) return;
  const { biteRations, biteTicks } = DATA.balance.eating;
  const item = findItem(world, action.item);
  const there = item?.place === 'pile' && item.x === villager.x && item.y === villager.y;
  if (!item || !there) {
    fail(world, villager, 0);
    return;
  }
  item.count -= 1;
  world.items.eaten += 1;
  if (item.count === 0) world.items.list.splice(world.items.list.indexOf(item), 1);
  gain(villager, 'food', biteRations * satietyPerRation());
  if (isSated(villager.needs.food, 'food')) {
    nextStep(world, villager);
    return;
  }
  if (item.count === 0) {
    fail(world, villager, 0);
    return;
  }
  action.next = world.tick + biteTicks;
}

/**
 * Sleep ran out: the villager falls where it stands (a faint, GDD §4.2) — an event caused by its
 * sleep running out. It lies until `sleeping.faintWakePoints`, deaf to everything.
 */
function faint(world: World, villager: Villager): void {
  adopt(world, villager, { activity: 'sleep', utility: 0, since: world.tick, steps: [] }, 'faint');
  villager.action = { kind: 'sleep', fainted: true };
  emit(
    world,
    {
      type: 'villager_fainted',
      villager: villager.id,
      sex: villager.sex,
      x: villager.x,
      y: villager.y,
    },
    { kind: 'event', event: villager.ranOut.sleep },
  );
}

/** Drinking at the water: a sip every `eating.sipTicks` until thirst is quenched. */
function drink(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'drink' }>,
) {
  if (world.tick < action.next) return;
  const { sipPoints, sipTicks } = DATA.balance.eating;
  gain(villager, 'water', sipPoints);
  if (isSated(villager.needs.water, 'water')) {
    nextStep(world, villager);
    return;
  }
  action.next = world.tick + sipTicks;
}

/** A need is met by `amount` points (never above full). */
function gain(villager: Villager, need: Meal, amount: number): void {
  villager.needs[need] = Math.min(FULL, villager.needs[need] + amount);
}

/**
 * A standing villager goes on with its plan: thinks it over at its moment (standing — on its tick
 * of thought, or at once when its rest is over; walking — at the first step after it), then
 * carries on with the step under way — eats, drinks, sleeps, picks up, puts down, rests, takes the
 * next step of its path or waits for the way to clear. Returns true if a new step started.
 */
function decide(world: World, villager: Villager): boolean {
  if (villager.needs.sleep <= 0 && villager.action.kind !== 'sleep') faint(world, villager);
  // A load is held only while carrying: anything else (sleep, a meal…) lets it go here.
  if (villager.load && !carries(villager.plan)) dropLoad(world, villager);
  const action = villager.action;
  if (action.kind === 'sleep' && action.fainted) {
    if (villager.needs.sleep >= DATA.balance.sleeping.faintWakePoints) {
      settle(world, villager, 'done', 0);
    }
    return false;
  }
  const thinking =
    thinkingDue(world, villager) || (action.kind === 'idle' && world.tick >= action.until);
  if (thinking && think(world, villager)) {
    if (villager.load && !carries(villager.plan)) dropLoad(world, villager);
    return stepOn(world, villager);
  }
  switch (action.kind) {
    case 'sleep':
    case 'sit':
      return false;
    case 'eat':
      eat(world, villager, action);
      return false;
    case 'eat_stored':
      eatStored(world, villager, action);
      return false;
    case 'pick':
      pick(world, villager, action);
      break;
    case 'drink':
      drink(world, villager, action);
      return false;
    case 'pick_up':
      pickUp(world, villager, action);
      break;
    case 'put_down':
      putDown(world, villager, action);
      break;
    case 'take':
      take(world, villager, action);
      break;
    case 'kindle':
    case 'stoke':
      fireWork(world, villager, action);
      break;
    case 'idle':
      if (world.tick >= action.until) nextStep(world, villager);
      break;
    case 'talk':
      talking(world, villager, action);
      return false;
    case 'await':
      awaiting(world, villager, action);
      break;
    case 'gaze':
      if (world.tick >= action.until) nextStep(world, villager);
      break;
    case 'play':
      if (world.tick >= action.until) nextStep(world, villager);
      break;
    case 'feed':
      feedChild(world, villager, action);
      break;
    case 'lift':
      lift(world, villager, action);
      break;
    case 'bury':
      bury(world, villager, action);
      break;
    case 'mourn':
      mourning(world, villager, action);
      break;
    case 'collect':
    case 'craft':
    case 'equip': {
      const how = doCraftwork(world, villager, action);
      if (how === 'done') nextStep(world, villager);
      else if (how === 'failed') fail(world, villager, 0);
      break;
    }
    case 'fell':
    case 'unload':
    case 'build': {
      const how = doBuildwork(world, villager, action);
      if (how === 'done') nextStep(world, villager);
      else if (how === 'failed') fail(world, villager, 0);
      break;
    }
    case 'cower':
    case 'guard':
      if (world.tick >= action.until) nextStep(world, villager);
      break;
    case 'strike':
      if (world.tick < action.until) break;
      strike(world, villager, action);
      // A blow over, it stands on, the spear levelled.
      villager.plan.steps = ['guard'];
      nextStep(world, villager);
      break;
    case 'walk':
    case 'carried':
      break;
  }
  return stepOn(world, villager);
}

// ── The dead (step 2.8, ./burial.ts) ──────────────────────────────────────────────────────────

/** On the tile of the body: squat to take it up, unless it is gone (another took it). */
function beginLift(world: World, villager: Villager, id: number): void {
  const dead = findDeceased(world, id);
  if (dead?.rest.kind !== 'lying' || dead.rest.x !== villager.x || dead.rest.y !== villager.y) {
    fail(world, villager, 0);
    return;
  }
  villager.action = {
    kind: 'lift',
    dead: id,
    until: world.tick + workTicks(world, villager, DATA.balance.burial.liftTicks),
  };
}

/** Taking up the body: done — it is in the arms, on to the burial ground. */
function lift(world: World, villager: Villager, action: Extract<VillagerAction, { kind: 'lift' }>) {
  if (world.tick < action.until) return;
  const dead = findDeceased(world, action.dead);
  if (dead?.rest.kind !== 'lying') {
    fail(world, villager, 0);
    return;
  }
  takeUp(villager, dead);
  nextStep(world, villager);
}

/**
 * Carrying the body to the burial ground: to a tile beside the nearest free plot. No plot, no way —
 * the body is laid down here and the plan fails.
 */
function toGrave(world: World, villager: Villager): void {
  const dead = bodyOf(world, villager);
  const way = dead ? plotFor(world, villager, dead) : null;
  if (!dead || !way) {
    layDown(world, villager);
    fail(world, villager, DATA.balance.villagers.giveWayTicks);
    return;
  }
  const { plot, ...spot } = way;
  dead.rest = { kind: 'carried', by: villager.id, x: plot.x, y: plot.y };
  walkFor(world, villager, 'bear', {
    source: { kind: 'grave', dead: dead.id, x: plot.x, y: plot.y },
    ...spot,
  });
}

/**
 * Beside the plot: lay the body in the earth (squatting, facing it); someone came to stand on the
 * plot or it is not free any more — carry it to another.
 */
function beginBurial(
  world: World,
  villager: Villager,
  source: Extract<Source, { kind: 'grave' }>,
): void {
  const dead = bodyOf(world, villager);
  if (!dead) {
    fail(world, villager, 0);
    return;
  }
  if (!isPlot(world, source.x, source.y, dead)) {
    villager.plan.steps.unshift('bury');
    toGrave(world, villager);
    return;
  }
  villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
  dead.rest = { kind: 'burying', by: villager.id, x: source.x, y: source.y };
  villager.action = {
    kind: 'bury',
    dead: dead.id,
    x: source.x,
    y: source.y,
    until: world.tick + workTicks(world, villager, DATA.balance.burial.buryTicks),
  };
}

/** Laying the body in the earth: done — a grave stands on the plot, the burial is in the journal. */
function bury(world: World, villager: Villager, action: Extract<VillagerAction, { kind: 'bury' }>) {
  if (world.tick < action.until) return;
  const dead = bodyOf(world, villager);
  if (!dead) {
    fail(world, villager, 0);
    return;
  }
  // Someone stepped onto the plot: wait till it is clear.
  if (isTaken(world, action.x, action.y, villager)) {
    action.until = world.tick + DATA.balance.villagers.giveWayTicks;
    return;
  }
  villager.bearing = null;
  makeGrave(world, dead, action.x, action.y);
  const mourners = world.villagers.list
    .filter((other) => other.action.kind === 'mourn' && other.action.dead === dead.id)
    .map((other) => other.id);
  emit(
    world,
    {
      type: 'villager_buried',
      villager: dead.id,
      name: dead.name,
      sex: dead.sex,
      x: action.x,
      y: action.y,
      by: villager.id,
      mourners,
      waited: Math.round(((world.tick - dead.died) / DATA.balance.time.ticksPerDay) * 10) / 10,
    },
    { kind: 'event', event: dead.event },
  );
  nextStep(world, villager);
}

/**
 * Beside the plot or the grave: stand facing it, head bowed. At a grave already there it is a visit
 * (an event of the journal); at a funeral one waits for the burial.
 */
function beginMourning(
  world: World,
  villager: Villager,
  source: Extract<Source, { kind: 'grave' }>,
): void {
  const dead = findDeceased(world, source.dead);
  if (!dead || dead.rest.x !== source.x || dead.rest.y !== source.y) {
    fail(world, villager, 0);
    return;
  }
  villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
  const funeral = villager.plan.activity === 'mourn';
  const { mournWaitTicks, visitTicks } = DATA.balance.burial;
  const until = funeral
    ? world.tick + mournWaitTicks
    : world.tick + intRange(world.rng.social, visitTicks.min, visitTicks.max);
  villager.action = { kind: 'mourn', dead: dead.id, x: source.x, y: source.y, until, funeral };
  if (!funeral && dead.rest.kind === 'buried') {
    emit(
      world,
      { type: 'grave_visited', villager: villager.id, dead: dead.id, x: source.x, y: source.y },
      { kind: 'decision', villager: villager.id, activity: 'visit' },
    );
  }
}

/** Is the funeral of `dead` over for one who stands by (buried a while ago, or the body taken away)? */
function funeralOver(world: World, dead: Deceased | undefined, at: Tile): boolean {
  if (!dead) return true;
  const { rest } = dead;
  if (rest.kind === 'buried') return world.tick - rest.tick >= DATA.balance.burial.lingerTicks;
  if (rest.kind === 'lying') return true;
  return rest.x !== at.x || rest.y !== at.y;
}

/** Standing at the plot or the grave: till the funeral is over, or the time of the visit, or one is cold. */
function mourning(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'mourn' }>,
): void {
  // Cold (shivering) — one goes to warm up: the grave is not worth one's life.
  const over =
    world.tick >= action.until ||
    isShivering(villager.needs.warmth) ||
    (action.funeral && funeralOver(world, findDeceased(world, action.dead), action));
  if (over) nextStep(world, villager);
}

// ── Talks (step 2.2) ─────────────────────────────────────────────────────────────────────────

/**
 * `villager` chose to talk with `partnerId`: the partner takes up the talk too (its journal says
 * it was invited) and, unless both sit at the fire, stands and waits facing the one who comes.
 */
function invite(
  world: World,
  villager: Villager,
  partnerId: number,
  seated: boolean,
  utility: number,
): void {
  const partner = findVillager(world, partnerId);
  if (!partner) return;
  adopt(world, partner, { activity: 'talk', utility, since: world.tick, steps: [] }, 'invited');
  // What it was carrying stays where it stands (it is not carrying any more).
  if (partner.load) dropLoad(world, partner);
  if (seated) return;
  const { awaitTicks } = DATA.balance.social;
  // A step under way is finished first (stepOn does nothing while waiting).
  partner.action = { kind: 'await', with: villager.id, until: world.tick + awaitTicks };
}

/**
 * The two begin to talk (step 2.2): they face each other (sitting — each still faces the fire),
 * tell each other what they saw (food, the land — ./memory.ts), and the talk changes their relation
 * (./social.ts); an event of the journal. It lasts `social.talkTicks`.
 */
function startTalk(world: World, villager: Villager, partner: Villager, seated: boolean): void {
  const { min, max } = DATA.balance.social.talkTicks;
  const until = world.tick + Math.min(intRange(world.rng.social, min, max), talkRoom(world.tick));
  if (!seated) {
    villager.facing = facingOf(partner.x - villager.x, partner.y - villager.y);
    partner.facing = facingOf(villager.x - partner.x, villager.y - partner.y);
  }
  const relation = meet(world, villager.id, partner.id);
  // Step 2.6: two whose traits clash may quarrel instead (a draw of the stream `character`) — not
  // with a little child (3–7): one does not quarrel with a toddler.
  const clash = chance(world.rng.character, quarrelChance(villager, partner));
  const quarrel = clash && !isChild(world, villager) && !isChild(world, partner);
  const talk = { kind: 'talk', since: world.tick, until, seated, quarrel } as const;
  villager.action = { ...talk, with: partner.id, lead: true };
  partner.action = { ...talk, with: villager.id, lead: false };
  // They tell each other what they saw — even quarrelling.
  share(villager, partner);
  changeRelation(world, villager.id, partner.id, talkDelta(relation, villager, partner, quarrel));
  const talked = emit(
    world,
    {
      type: 'villagers_talked',
      villager: villager.id,
      other: partner.id,
      x: villager.x,
      y: villager.y,
      seated,
      relation: Math.round(relation.value * 10) / 10,
      quarrel,
    },
    { kind: 'decision', villager: villager.id, activity: 'talk' },
  );
  // Close enough (step 2.3): they begin to live together — not in the middle of a quarrel.
  if (!quarrel) tryUnite(world, villager, partner, talked.id);
}

/** Come to the partner's side: it still waits for this one, a tile away — the talk begins. */
function comeToTalk(world: World, villager: Villager, partnerId: number): void {
  const partner = findVillager(world, partnerId);
  const waits =
    partner?.action.kind === 'await' &&
    partner.action.with === villager.id &&
    !isStepping(partner) &&
    Math.abs(partner.x - villager.x) + Math.abs(partner.y - villager.y) === 1;
  if (!partner || !waits) {
    fail(world, villager, 0);
    return;
  }
  startTalk(world, villager, partner, false);
}

/**
 * A talk goes on till its end, or till the other one breaks it off. Then: one sitting at the fire
 * sits on; one standing rests (and thinks again at once).
 */
function talking(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'talk' }>,
): void {
  const partner = findVillager(world, action.with);
  const on = partner?.action.kind === 'talk' && partner.action.with === villager.id;
  if (on && world.tick < action.until) return;
  if (action.seated) {
    adopt(
      world,
      villager,
      { activity: 'sit', utility: sitWorth(world, villager), since: world.tick, steps: [] },
      'done',
    );
    villager.action = { kind: 'sit' };
    return;
  }
  settle(world, villager, 'done', 0);
}

/** Waiting for the one who comes to talk: it gave up the talk, or took too long — rest. */
function awaiting(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'await' }>,
): void {
  const comer = findVillager(world, action.with);
  if (comer?.plan.activity !== 'talk' || world.tick >= action.until) {
    fail(world, villager, 0);
    return;
  }
  if (!isStepping(villager)) {
    const dx = comer.x - villager.x;
    const dy = comer.y - villager.y;
    if (dx !== 0 || dy !== 0) villager.facing = facingOf(dx, dy);
  }
}

/** A walker takes the next step of its path (or arrives, or waits). Returns true if it stepped. */
function stepOn(world: World, villager: Villager): boolean {
  const walk = villager.action;
  if (walk.kind !== 'walk') return false;
  const next = walk.path[0];
  if (!next) {
    arrive(world, villager, walk);
    return false;
  }
  const dx = next.x - villager.x;
  const dy = next.y - villager.y;
  const adjacent = Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx !== 0 || dy !== 0);
  if (!adjacent || !canStep(world.map, world.objects, villager.x, villager.y, dx, dy)) {
    // The world changed under the path: look for another one.
    return replan(world, villager, walk);
  }
  if (isTaken(world, next.x, next.y, villager)) {
    walk.waited += 1;
    if (walk.waited > patience(world, villager, next)) replan(world, villager, walk);
    return false;
  }
  walk.path.shift();
  walk.waited = 0;
  villager.toX = next.x;
  villager.toY = next.y;
  villager.progress = 0;
  villager.facing = facingOf(dx, dy);
  return true;
}

/**
 * How long a villager waits for tile `next` to clear before looking for a way around. One who
 * stands there (resting, eating) is gone round after `villagers.giveWayTicks`. One who walks will
 * clear the way, so it is waited for longer — except when the two meet head-on (each wants the
 * other's tile — in a passage one tile wide): then the one with the larger id gives way after
 * `giveWayTicks` and the other waits. Both turning back at the same moment would meet again and
 * again (step 1.3 had that).
 */
function patience(world: World, villager: Villager, next: Tile): number {
  const giveWay = DATA.balance.villagers.giveWayTicks;
  const other = blockerOf(world, villager, next);
  if (other?.action.kind !== 'walk') return giveWay;
  return isHeadOn(world, villager, next) ? giveWay : WALKER_PATIENCE * giveWay;
}

/** Who stands on tile `next` of `villager`'s way or steps onto it. */
function blockerOf(world: World, villager: Villager, next: Tile): Villager | undefined {
  return world.villagers.list.find(
    (v) =>
      v !== villager &&
      v.action.kind !== 'carried' &&
      ((v.x === next.x && v.y === next.y) || (v.toX === next.x && v.toY === next.y)),
  );
}

/**
 * Does `villager` meet a walker head-on at tile `next` (each wants the other's tile) and is it the
 * one to give way (the larger id)?
 */
function isHeadOn(world: World, villager: Villager, next: Tile): boolean {
  const other = blockerOf(world, villager, next);
  if (other?.action.kind !== 'walk') return false;
  const wants = [{ x: other.toX, y: other.toY }, ...other.action.path.slice(0, 1)];
  const headOn = wants.some((tile) => tile.x === villager.x && tile.y === villager.y);
  return headOn && villager.id > other.id;
}

/** At the end of a walk: the next step of the plan, at what the walk led to. */
function arrive(world: World, villager: Villager, walk: Extract<VillagerAction, { kind: 'walk' }>) {
  nextStep(world, villager, walk.source);
}

/**
 * One who has nothing to do stands on `path` of `villager` where there is no good way round — in a
 * passage one tile wide (step 3.2): it steps aside, to the nearest tile off that way, and `villager`
 * waits for it. A whole funeral party froze behind such a one, a lake away from the fire. If others
 * stand about it, it sets off through them and asks them in its turn. Asleep — woken only if there
 * is no way at all (`noWay`). False — nobody to ask, or nowhere to step aside to.
 */
function askWay(world: World, villager: Villager, path: readonly Tile[], noWay: boolean): boolean {
  const other = path[0] && blockerOf(world, villager, path[0]);
  if (!other || isStepping(other)) return false;
  const asleep = other.action.kind === 'sleep';
  if (asleep ? !noWay : other.action.kind !== 'idle' || other.plan.activity !== 'rest')
    return false;
  const { map, objects } = world;
  const { taken, busy } = occupancyFor(world, other);
  const onWay = (x: number, y: number) => path.some((tile) => tile.x === x && tile.y === y);
  const free = (x: number, y: number) => !onWay(x, y) && !busy(x, y) && !taken(x, y);
  const maxCost = DATA.balance.ai.sightTiles;
  let aside = findNearest(map, objects, other, free, { avoid: taken, maxCost });
  if (!aside.ok) {
    const avoid = (x: number, y: number) =>
      (x === villager.x && y === villager.y) || (x === villager.toX && y === villager.toY);
    aside = findNearest(map, objects, other, free, { avoid, maxCost });
  }
  if (!aside.ok || aside.path.length === 0) return false;
  if (asleep) fail(world, other);
  other.action = {
    kind: 'walk',
    purpose: 'wander',
    goal: aside.tile,
    path: aside.path,
    waited: 0,
    source: null,
  };
  return true;
}

/** A new path to the same goal around the others; none — give up: the plan fails. */
function replan(
  world: World,
  villager: Villager,
  walk: Extract<VillagerAction, { kind: 'walk' }>,
): boolean {
  const result = planPath(world, villager, villager, walk.goal);
  // Met head-on in a passage: the one who gives way goes round, however long (step 1.3).
  const next = walk.path[0];
  const giving = next !== undefined && isHeadOn(world, villager, next);
  if (result.ok && result.path.length > 0) {
    const path = giving
      ? result.path
      : straighten(world, villager, walk.goal, result.path, result.cost);
    villager.action = { ...walk, path, waited: 0 };
    // The way round is long, so it waits on — for one who may stand there for good.
    askWay(world, villager, path, false);
  } else if (result.ok) {
    arrive(world, villager, walk);
  } else if (askWay(world, villager, walk.path, true)) {
    walk.waited = 0;
  } else {
    fail(world, villager, DATA.balance.villagers.giveWayTicks);
  }
  return false;
}

/** One tick of one villager: finish or go on with its step, decide and step further. */
function act(world: World, villager: Villager): void {
  let time = 1;
  // A tick holds at most a couple of steps (a step takes ≥ 1 tick on the fastest ground); the
  // bound only guards against a mistake in the data.
  for (let steps = 0; steps < 4; steps++) {
    if (isStepping(villager)) {
      time = advance(world, villager, time);
      if (isStepping(villager)) return; // the step is still under way
      lookAround(world, villager);
    }
    if (!decide(world, villager)) return;
  }
}

/**
 * On a new tile the villager looks around (step 1.11b, ./memory.ts `look`). Scouting, it stops as
 * soon as it sees food (the plan is carried out: it thinks again at once); walking to a bush it now
 * sees bare (another picked it), it gives up the way and thinks again.
 */
function lookAround(world: World, villager: Villager): void {
  const found = look(world, villager);
  const { action, plan } = villager;
  if (plan.activity === 'scout' && found.length > 0) {
    settle(world, villager, 'done', 0);
    return;
  }
  if (action.kind !== 'walk' || action.source?.kind !== 'bush') return;
  const bush = findObject(world.objects, action.source.object);
  if (bush && !hasFood(bush, calendarAt(world.tick).season)) {
    const { sightTiles } = DATA.balance.ai;
    const dx = bush.x - villager.x;
    const dy = bush.y - villager.y;
    if (dx * dx + dy * dy <= sightTiles * sightTiles) fail(world, villager, 0);
  }
}

export const villagersSystem: System = {
  id: 'villagers',
  step(world) {
    for (const villager of world.villagers.list) {
      // Infants (step 2.3) are carried: ./family.ts keeps them where their carrier is.
      if (villager.action.kind === 'carried') continue;
      const at = positionOf(villager);
      villager.prevX = at.x;
      villager.prevY = at.y;
      act(world, villager);
      // Stopped carrying (lay down to sleep on the way, gave up a blocked path…): the load stays here.
      if (villager.load && !carries(villager.plan)) dropLoad(world, villager);
      // Step 2.8: so does a body one stopped carrying to its grave.
      if (villager.bearing !== null && villager.plan.activity !== 'bury') layDown(world, villager);
    }
  },
};
