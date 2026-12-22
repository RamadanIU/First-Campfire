/**
 * People and danger (step 3.9, ADR-055, GDD §9.2, §4.2, §2.5): what they do when a beast threatens them
 * (./predators.ts), what it does to them, and how safe they feel.
 *
 * Reactions (`reactionOf`) go by character, not by a common order:
 *   - the brave (`courage` of the trait) — and one with a spear who is no coward — goes to the edge of
 *     the light towards the beast and stands there, the spear levelled (`defend`); a beast within reach
 *     gets a blow. The brave go bare-handed too;
 *   - one with a small child near goes for it and stays by it at the fire (`shield`);
 *   - the others run to the fire and huddle there (`hide`); the coward sees the danger from farther off
 *     and is the first to run.
 * Children, the old, women with child or with an infant in arms, the badly hurt never face a beast.
 * The plans are given, not chosen (`fixed`, as a wanderer's way to the camp): begun at once whatever one
 * was about, over when the beasts leave or one has stood enough. In the dark one of those at the fire
 * lights it again — that ends the raid.
 *
 * A blow of a beast (`hurt`) takes health and leaves a wound: till it closes health does not come back
 * above it and one walks slower. The first generations are guarded (GDD §2.5: fewer than `wardPeople`):
 * a deadly blow may leave one alive.
 *
 * Safety (`villager.safety`, 0…100) is a feeling, not a scale that empties by the clock: it follows what
 * is about — the fire and people calm, so does a roof over one asleep (step 3.3); the dark, beasts and a wound frighten. Fear spoils the mood
 * (./mood.ts).
 */
import { DATA } from '../data/index.ts';
import type { AnimalSpecies } from '../data/tables.ts';
import { type Animal, kill, speciesOf } from './animals.ts';
import { calendarAt, TIME } from './calendar.ts';
import { type Cause, emit } from './events.ts';
import { isCarrying, stageOf } from './family.ts';
import { isBurning, WOOD } from './fire.ts';
import { hasGear, useGear } from './gear.ts';
import { inPile } from './items.ts';
import { killVillager } from './life.ts';
import { FULL } from './needs.ts';
import type { Tile } from './path.ts';
import { isLit, layRemains, lightDistance, type Pack, threats, withdraw } from './predators.ts';
import { chance } from './rng.ts';
import { learn, skillOf } from './skills.ts';
import { traitFactor } from './traits.ts';
import {
  calmDown,
  facingOf,
  findVillager,
  freeTileNear,
  isCarried,
  isStepping,
  kindleNow,
  takeAlarm,
  type Villager,
  type VillagerAction,
} from './villagers.ts';
import { isRaining } from './weather.ts';
import type { System, World } from './world.ts';

/** What one does about a beast: runs to the fire, faces it, sees to a child. */
export const REACTIONS = ['hide', 'defend', 'shield'] as const;
export type Reaction = (typeof REACTIONS)[number];

/** A wound left by a beast: how many points of health it still holds, from whom and when. */
export interface Wound {
  points: number;
  species: string;
  tick: number;
  /** The event of the blow; of the meeting with the beasts. */
  event: number;
  seen: number;
}

const NUMBERS = DATA.balance.danger;
const DAY = TIME.ticksPerDay;
const SPEAR = 'stake_spear';
/** People look round for beasts every so many ticks. */
const LOOK = 4;
/** One facing a beast reaches it within so many tiles. */
const REACH = 1.6;
/** … at a pack that only circles the light — after this share of its stay. */
const LUNGES = 0.6;
const PROWL = DATA.balance.predators.prowlTicks;

export function isReacting(villager: Villager): boolean {
  return (REACTIONS as readonly string[]).includes(villager.plan.activity);
}

function apart(a: Tile, b: Tile): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** The tile a beast (or a person) stands on or steps onto. */
function tileOf(one: { toX: number; toY: number }): Tile {
  return { x: one.toX, y: one.toY };
}

// ── Who does what ──────────────────────────────────────────────────────────────────────────

/** Is it bold enough to face a beast: by the trait of courage, bolder with a spear. */
function dares(world: World, villager: Villager): boolean {
  if (stageOf(villager, world.tick) !== 'adult' || villager.pregnancy) return false;
  if (isCarrying(world, villager) || villager.health < 50) return false;
  const courage =
    traitFactor(villager, 'courage') * (hasGear(villager, SPEAR) ? NUMBERS.spearCourage : 1);
  return courage >= NUMBERS.stand;
}

/** Its small child near it that is not in arms: the nearest; the mother's care, the father's if she is not there. */
function childOf(world: World, villager: Villager): Villager | null {
  let best: Villager | null = null;
  let least = 14;
  for (const child of world.villagers.list) {
    if (child.mother !== villager.id && child.father !== villager.id) continue;
    if (isCarried(child) || stageOf(child, world.tick) !== 'child') continue;
    if (child.father === villager.id && child.mother !== null) {
      const mother = findVillager(world, child.mother);
      if (mother && apart(mother, child) < 14) continue;
    }
    const far = apart(villager, child);
    if (far >= least) continue;
    best = child;
    least = far;
  }
  return best;
}

/** What `villager` does when it sees a beast that threatens people. */
export function reactionOf(world: World, villager: Villager): Reaction {
  const grown = stageOf(villager, world.tick);
  if (grown === 'child' || grown === 'teen' || grown === 'infant') return 'hide';
  if (isCarrying(world, villager) || childOf(world, villager)) return 'shield';
  return dares(world, villager) ? 'defend' : 'hide';
}

/** From how far it sees the danger: the coward — from farther off. */
function noticeOf(villager: Villager): number {
  const coward = traitFactor(villager, 'courage') < 1;
  return NUMBERS.noticeTiles * (coward ? 1.4 : 1);
}

/** Where one stands facing a beast: at the edge of the light; without the fire — before the beast. */
function postFor(world: World, villager: Villager, pack: Pack, beast: Animal): Tile | null {
  const at = tileOf(beast);
  if (pack.mode === 'rear' || (pack.prey !== 0 && pack.prey === villager.id)) return null;
  const { camp } = world;
  if (isBurning(world) && pack.prey === 0) {
    const far = lightDistance(world, at.x, at.y);
    const share = Math.max(0, DATA.balance.predators.lightTiles - 1.6) / Math.max(1, far);
    return freeTileNear(
      world,
      Math.round(camp.x + (at.x - camp.x) * share),
      Math.round(camp.y + (at.y - camp.y) * share),
      villager,
    );
  }
  return freeTileNear(world, at.x, at.y, villager);
}

function react(world: World, villager: Villager, pack: Pack, beast: Animal): void {
  villager.wary = pack.seen;
  const reaction = reactionOf(world, villager);
  if (reaction === 'defend') {
    takeAlarm(world, villager, 'defend', postFor(world, villager, pack, beast) ?? 'here');
  } else if (reaction === 'shield') {
    const child = childOf(world, villager);
    const goal = child && (child.action.kind === 'walk' ? child.action.goal : tileOf(child));
    const beside = goal && freeTileNear(world, goal.x, goal.y, villager);
    takeAlarm(world, villager, 'shield', beside ?? 'fire');
  } else takeAlarm(world, villager, 'hide', 'fire');
  villager.facing = isStepping(villager) ? villager.facing : facingTo(villager, tileOf(beast));
}

function facingTo(villager: Villager, at: Tile) {
  return facingOf(at.x - villager.x, at.y - villager.y);
}

/** One who faces the beasts: turns to the nearest, strikes the one in reach, goes for one that attacks. */
function hold(world: World, villager: Villager, pack: Pack, beast: Animal, far: number): void {
  const { action } = villager;
  if (action.kind === 'strike' || isStepping(villager)) return;
  // A pack circling the light is held at the point of the spear; long enough — and one lunges at it.
  const lunges = pack.mode !== 'prowl' || world.tick - pack.since > LUNGES * PROWL;
  if (far <= REACH && lunges) {
    villager.facing = facingTo(villager, tileOf(beast));
    villager.action = { kind: 'strike', beast: beast.id, until: world.tick + NUMBERS.strikeTicks };
    return;
  }
  if (action.kind !== 'guard') return;
  villager.facing = facingTo(villager, tileOf(beast));
  action.until = Math.max(action.until, world.tick + 3 * LOOK);
  if (pack.mode !== 'raid') return;
  // It does not leave the light for a beast that keeps out of it.
  if (far < 9 && pack.prey !== villager.id) {
    const goal = freeTileNear(world, beast.toX, beast.toY, villager);
    if (goal && apart(goal, villager) > 0.5) takeAlarm(world, villager, 'defend', goal, false);
  }
}

/** In the dark the fire is what drives the beasts off: one of those huddling lights it again. */
function relight(world: World): void {
  if (isBurning(world) || isRaining(world)) return;
  if (inPile(world, WOOD) < DATA.balance.fire.kindleBranches) return;
  if (world.villagers.list.some((one) => one.plan.activity === 'kindle')) return;
  const able = world.villagers.list
    .filter((one) => {
      const stage = stageOf(one, world.tick);
      return (stage === 'adult' || stage === 'elder') && one.plan.activity === 'hide';
    })
    .sort((a, b) => apart(a, world.camp) - apart(b, world.camp) || a.id - b.id);
  for (const villager of able) if (kindleNow(world, villager)) return;
}

/** People look round: who sees a beast, does what is in its nature. */
export const alarmSystem: System = {
  id: 'alarm',
  step(world) {
    if (world.tick % LOOK === 0) {
      const beasts = threats(world).filter(({ pack }) => pack.seen !== 0);
      if (beasts.length > 0) sound(world, beasts);
      else
        for (const villager of world.villagers.list)
          if (isReacting(villager)) ease(world, villager);
    }
    if (world.tick % NUMBERS.safety.everyTicks === 0) feel(world);
  },
};

/** The danger is over: a moment more, and each goes about its own. */
function ease(world: World, villager: Villager): void {
  const { action } = villager;
  if (action.kind === 'cower' || action.kind === 'guard') {
    action.until = Math.min(action.until, world.tick + 3 * LOOK);
  } else if (action.kind === 'walk') calmDown(world, villager);
}

function sound(world: World, beasts: readonly { beast: Animal; pack: Pack }[]): void {
  // Children first: those who see to them go where they run.
  const people = [...world.villagers.list].sort((a, b) => b.born - a.born || a.id - b.id);
  for (const villager of people) {
    // Under a roof (step 3.3) one is safe and sleeps on.
    if (isCarried(villager) || villager.inside !== null) continue;
    let near = beasts[0]!;
    let far = Number.POSITIVE_INFINITY;
    for (const one of beasts) {
      const d = apart(villager, tileOf(one.beast));
      if (d >= far) continue;
      near = one;
      far = d;
    }
    const { beast, pack } = near;
    if (isReacting(villager)) {
      if (villager.plan.activity === 'defend') hold(world, villager, pack, beast, far);
      else if (villager.action.kind === 'cower' && pack.mode === 'raid') {
        villager.action.until = Math.max(villager.action.until, world.tick + 3 * LOOK);
      }
      continue;
    }
    const { activity } = villager.plan;
    if (activity === 'come' || activity === 'order' || activity === 'kindle') continue;
    if (activity === 'stoke') continue;
    if (villager.action.kind === 'sleep' && villager.action.fainted) continue;
    // One look at a pack circling the light is enough: then one goes back to bed; a raid is another matter.
    if (villager.wary === pack.seen && pack.mode !== 'raid') continue;
    if (far > noticeOf(villager)) continue;
    react(world, villager, pack, beast);
  }
  if (beasts.some(({ pack }) => pack.prey === 0)) relight(world);
}

// ── Blows ──────────────────────────────────────────────────────────────────────────────────

/** A beast's blow: health, a wound, an event; deadly — death of the beast (its cause — the blow). */
export function hurt(
  world: World,
  villager: Villager,
  points: number,
  species: AnimalSpecies,
  seen: number,
): void {
  const stage = stageOf(villager, world.tick);
  const weak = stage === 'child' || stage === 'elder';
  const blow = Math.round(points * (weak ? NUMBERS.weakFactor : 1));
  const event = emit(
    world,
    {
      type: 'villager_mauled',
      villager: villager.id,
      sex: villager.sex,
      species: species.id,
      points: blow,
      again: villager.wound !== null && villager.wound.seen === seen,
      x: villager.x,
      y: villager.y,
    },
    { kind: 'event', event: seen },
  );
  let left = villager.health - blow;
  const { wardPeople, wardPercent, wardHealth } = NUMBERS;
  if (left <= 0 && world.villagers.list.length < wardPeople) {
    if (chance(world.rng.predators, wardPercent / 100)) left = wardHealth;
  }
  const before = villager.wound?.points ?? 0;
  villager.wound = {
    points: Math.min(FULL - 1, before + blow),
    species: species.id,
    tick: world.tick,
    event: event.id,
    seen,
  };
  villager.safety = 0;
  villager.health = Math.max(0, left);
  if (left <= 0) {
    killVillager(world, villager, species.predator!.death, { kind: 'event', event: event.id });
  }
}

/** A tick of a wound (./life.ts): it closes; health does not come back above it. */
export function mend(villager: Villager): void {
  const { wound } = villager;
  if (!wound) return;
  wound.points -= 10 / (NUMBERS.woundDays * DAY);
  if (wound.points <= 0) villager.wound = null;
  else villager.health = Math.min(villager.health, FULL - wound.points);
}

/** The factor of its pace: a wound of 50 points — `woundPace`, a lighter one — nearer to 1. */
export function woundPace(villager: Villager): number {
  if (!villager.wound) return 1;
  return 1 - (1 - NUMBERS.woundPace) * Math.min(1, villager.wound.points / 50);
}

/** The blow of one who faces a beast (its action is over): a hit kills it or drives the pack off. */
export function strike(
  world: World,
  villager: Villager,
  action: Extract<VillagerAction, { kind: 'strike' }>,
): void {
  const beast = world.animals.list.find((one) => one.id === action.beast);
  const pack = beast && world.predators.packs.find((one) => one.group === beast.group);
  if (!beast || !pack || apart(villager, tileOf(beast)) > REACH + 1) return;
  const rng = world.rng.predators;
  const armed = hasGear(villager, SPEAR);
  const skill = skillOf(villager, 'hunting');
  const hit = armed ? NUMBERS.spearHit + (NUMBERS.skillHit * skill) / 100 : NUMBERS.handHit;
  learn(world, villager, DATA.skills.get('hunting'), NUMBERS.strikeLearn, null);
  if (armed) useGear(world, villager, SPEAR);
  if (!chance(rng, hit / 100)) return;
  const species = speciesOf(beast);
  const killed = armed && chance(rng, species.predator!.falls / 100);
  const cause: Cause = { kind: 'decision', villager: villager.id, activity: 'defend' };
  emit(
    world,
    {
      type: 'beast_struck',
      villager: villager.id,
      sex: villager.sex,
      species: species.id,
      killed,
      x: beast.toX,
      y: beast.toY,
    },
    cause,
  );
  withdraw(world, pack);
  if (killed) {
    layRemains(world, beast);
    kill(world, beast, cause, 'taken');
  } else beast.until = Math.min(beast.until, world.tick + 1);
}

// ── Safety ─────────────────────────────────────────────────────────────────────────────────

/** How safe it is where the villager is now, 0…100. */
export function safetyAt(world: World, villager: Villager, beasts: readonly Animal[]): number {
  const { safety } = NUMBERS;
  let felt = safety.calm;
  const near = DATA.balance.fire.heatRadius;
  if (isBurning(world) && apart(villager, world.camp) <= near) felt += safety.fire;
  else if (villager.inside !== null) felt += safety.roof;
  else if (calendarAt(world.tick).phase === 'night' && !isLit(world, villager.x, villager.y)) {
    felt -= safety.dark;
  }
  const company = world.villagers.list.some(
    (other) =>
      other !== villager &&
      Math.abs(other.x - villager.x) <= safety.peopleTiles &&
      Math.abs(other.y - villager.y) <= safety.peopleTiles,
  );
  if (company) felt += safety.people;
  if (villager.wound) felt -= safety.wound;
  const notice = noticeOf(villager);
  let least = notice;
  if (villager.inside === null)
    for (const beast of beasts) least = Math.min(least, apart(villager, tileOf(beast)));
  if (least < notice) felt -= safety.beast * (1 - (0.5 * least) / notice);
  return Math.max(0, Math.min(FULL, felt));
}

/** The feeling follows what is about: fright comes at once, calm comes back slowly. */
function feel(world: World): void {
  const { rise, fall } = NUMBERS.safety;
  const beasts = threats(world).map(({ beast }) => beast);
  for (const villager of world.villagers.list) {
    const felt = safetyAt(world, villager, beasts);
    const asleep =
      villager.action.kind === 'sleep' && felt < villager.safety && beasts.length === 0;
    // Asleep one does not see the dark.
    if (asleep) continue;
    villager.safety =
      felt >= villager.safety
        ? Math.min(felt, villager.safety + rise)
        : Math.max(felt, villager.safety - fall);
  }
}
