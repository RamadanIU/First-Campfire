/**
 * The family (step 2.3, GDD §4.3, §4.7, §4.8): a union, a pregnancy, a birth, an infant in a sling.
 *
 *   - A union: two free adults of the two sexes (not parent and child) whose relation plus
 *     `family.unionChemistry` × their chemistry is above `family.unionRelation` begin to live
 *     together — in epoch 0 simply so (GDD §4.7), during a talk (./villagers.ts `startTalk` calls
 *     `tryUnite`). Each becomes the other's `spouse`; an event of the journal caused by the talk. A
 *     widow (the spouse is dead) is free again.
 *   - A conception: at the start of every season each wife of fertile age (`life.fertileAge`), not
 *     with child, whose husband lives and whose youngest child is `life.minYearsBetweenChildren`
 *     old, conceives with the chance `family.conception` × the factors of GDD §4.8 (`chanceOf`):
 *     food per person (ripe on the land and in the store — what gatherers have), hunger, room in the
 *     home (always, till houses come at stage 3), her age, many children, a child lost lately. Mood,
 *     inherited fertility and laws do not exist yet — 1. Draws come from the stream `family`.
 *   - A pregnancy lasts `life.pregnancySeasons`; its silhouette shows after `family.showSeasons`
 *     (src/render/villagers.ts); the last `family.restSeasons` she does no heavy work (`workFactor`).
 *   - A birth: one child, or twins (`family.twins`); each — a new villager with a name of the
 *     stream `family`, not worn by the living; mother and father know it as their child. The mother
 *     may die of it (`family.birthDeath`, GDD §4.8 epoch 0, halved by the charm of the first
 *     generations, GDD §2.5 — `birthDeathChance`): death of `childbirth`, caused by the birth.
 *   - An infant (`family.infantYears`) is carried in a sling (action `carried`): by its mother; a
 *     newborn takes the mother's arms, the older infants go to the father till she carries at most
 *     one more than he; one
 *     whose carrier died goes to the mother, the father, else any adult. It is where its carrier
 *     is, does not think or walk, takes no tile; ./life.ts nurses it (its needs stay met while
 *     carried; the carrier eats for two — `family.nursingRations`). A carrier works at half
 *     (`family.carrierWork`, GDD §4.3): its hands hold half as much (`handsOf`: one arm is for the
 *     child), work takes twice as long (`workTicks`). At `family.infantYears` it is put down and
 *     lives on its own like anyone (`standUp`); the sizes and ways of children — step 2.4.
 */
import { DATA } from '../data/index.ts';
import { elderWork } from './aging.ts';
import { calendarAt, DAYS_PER_YEAR, TICKS_PER_SEASON, TICKS_PER_YEAR } from './calendar.ts';
import { type Cause, emit } from './events.ts';
import { carryFactor, toolSpeed } from './gear.ts';
import { type Genome, hasHeredity, heredityFactor, inheritGenome } from './genetics.ts';
import { inStore } from './items.ts';
import { childGeneration, forbidden, frailChance, kinshipOf } from './kinship.ts';
import { killVillager } from './life.ts';
import type { Option } from './minds.ts';
import { moodWork } from './mood.ts';
import { pickName } from './names.ts';
import { FULL, isSated } from './needs.ts';
import { defOf, hasFood, type MapObject } from './objects.ts';
import { besideRegion, reachableFrom } from './path.ts';
import { ageOf, isKin, type Profile } from './profile.ts';
import { chance } from './rng.ts';
import { skillSpeed } from './skills.ts';
import { relationOf } from './social.ts';
import { inheritCharacter, traitIds } from './traits.ts';
import {
  addNewborn,
  findVillager,
  freeTileNear,
  isCarried,
  isTrudging,
  placeVillager,
  type Sex,
  type Villager,
} from './villagers.ts';
import type { System, World } from './world.ts';

/** Life stages by GDD §4.3 (step 2.4): infant 0–2, child 3–7, teen 8–14, adult 15–49, elder 50+. */
export const LIFE_STAGES = ['infant', 'child', 'teen', 'adult', 'elder'] as const;
export type LifeStage = (typeof LIFE_STAGES)[number];

/** Which life stage `villager` is in at `tick` (GDD §4.3). */
export function stageOf(villager: Pick<Villager, 'born'>, tick: number): LifeStage {
  const years = ageOf(villager, tick);
  if (!Number.isFinite(years)) return 'adult';
  const { childAge, teenAge, adultAge, elderAge } = DATA.balance.life;
  if (years < childAge) return 'infant';
  if (years < teenAge) return 'child';
  if (years < adultAge) return 'teen';
  if (years < elderAge) return 'adult';
  return 'elder';
}

/** Is the villager grown up (`life.adultAge`) at the world's tick? */
export function isAdult(world: World, villager: Villager): boolean {
  return ageOf(villager, world.tick) >= DATA.balance.life.adultAge;
}

/** Is the villager a child (3–7 years, GDD §4.3)? */
export function isChild(world: World, villager: Villager): boolean {
  return stageOf(villager, world.tick) === 'child';
}

/** Is the villager a teenager (8–14 years, GDD §4.3)? */
export function isTeen(world: World, villager: Villager): boolean {
  return stageOf(villager, world.tick) === 'teen';
}

/** Is the villager an elder (50+ years, GDD §4.3)? */
export function isElder(world: World, villager: Villager): boolean {
  return stageOf(villager, world.tick) === 'elder';
}

/** Can a child take on small errands (GDD §4.3: from 5 years — brushwood and berries near camp)? */
export function canDoErrands(world: World, villager: Villager): boolean {
  return isChild(world, villager) && ageOf(villager, world.tick) >= DATA.balance.family.errandAge;
}

/**
 * Ration share of `villager` at `tick` relative to an adult (GDD §13.2, step 2.4):
 * infant — `family.nursingRations` (0.5), child — 0.5, teen & elder — 0.75, adult — 1.
 */
export function rationOf(villager: Pick<Villager, 'born'>, tick: number): number {
  const stage = stageOf(villager, tick);
  if (stage === 'infant') return DATA.balance.family.nursingRations;
  return DATA.balance.life.rations[stage];
}

/** Is it free to unite: no spouse, or the spouse is dead (a widow, a widower)? */
export function isFree(world: World, villager: Villager): boolean {
  return villager.spouse === null || findVillager(world, villager.spouse) === undefined;
}

/** Is one the parent of the other? */
function parentAndChild(a: Villager, b: Villager): boolean {
  return a.mother === b.id || a.father === b.id || b.mother === a.id || b.father === a.id;
}

/**
 * How strongly the pair is drawn to each other (GDD §4.7: «relation > 30 and chemistry»): the
 * relation plus `family.unionChemistry` × chemistry (−1…+1). Null — they do not know each other.
 */
export function attractionOf(world: World, a: Villager, b: Villager): number | null {
  const relation = relationOf(world, a.id, b.id);
  if (!relation) return null;
  return relation.value + DATA.balance.family.unionChemistry * relation.chemistry;
}

/**
 * Could the two unite now (see the comment at the top)? Step 2.9: not kin closer than second
 * cousins from the third generation (./kinship.ts `forbidden`, GDD §2.5, §4.4).
 */
export function canUnite(world: World, a: Villager, b: Villager): boolean {
  if (a.sex === b.sex || isCarried(a) || isCarried(b)) return false;
  if (!isAdult(world, a) || !isAdult(world, b)) return false;
  if (!isFree(world, a) || !isFree(world, b) || parentAndChild(a, b)) return false;
  const attraction = attractionOf(world, a, b);
  if (attraction === null || attraction <= DATA.balance.family.unionRelation) return false;
  return !forbidden(world, a, b);
}

/**
 * If the two could unite, they do: each the other's spouse; an event caused by `cause` (the event
 * of their talk). Returns true if they united.
 */
export function tryUnite(world: World, a: Villager, b: Villager, cause: number): boolean {
  if (!canUnite(world, a, b)) return false;
  a.spouse = b.id;
  b.spouse = a.id;
  const relation = relationOf(world, a.id, b.id)!;
  emit(
    world,
    {
      type: 'villagers_united',
      villager: a.id,
      other: b.id,
      x: a.x,
      y: a.y,
      relation: Math.round(relation.value * 10) / 10,
      kinship: kinshipOf(world, a.id, b.id),
      generation: Math.max(a.generation, b.generation),
    },
    { kind: 'event', event: cause },
  );
  return true;
}

/** Rations an adult eats in `days` (ADR-024: satiety falls 100 → 0 in `needs.food.emptyDays`). */
function rationsFor(days: number): number {
  const { needs, eating } = DATA.balance;
  return (days * FULL) / (needs.food.emptyDays * eating.rationPoints);
}

/**
 * Food the people have, rations per mouth (an infant — `family.nursingRations` of one): ripe on
 * the bushes of the land now (step 2.12: those that can be reached from the camp) and in the store
 * at the camp. Gatherers keep little: the land is
 * their store (ADR-038).
 */
export function foodPerMouth(world: World): number {
  const { season } = calendarAt(world.tick);
  let food = inStore(world) * DATA.balance.eating.biteRations;
  const region = campRegion(world);
  for (const object of world.objects.list) {
    if (object.stock > 0 && hasFood(object, season) && withinReach(world, region, object)) {
      food += object.stock;
    }
  }
  const mouths = mouthsOf(world);
  return mouths > 0 ? food / mouths : 0;
}

/** The tiles one can walk to from the middle of the camp (./path.ts `reachableFrom`). */
function campRegion(world: World): Uint8Array {
  return reachableFrom(world.map, world.objects, world.camp);
}

/** Can the object be gathered from a tile of `region` (step 2.12: not beyond the river)? */
function withinReach(world: World, region: Uint8Array, object: MapObject): boolean {
  return besideRegion(world.map, region, object.x, object.y);
}

/**
 * Years of food the land gives a mouth (step 2.11, GDD §4.9 «истощение округи»): the yearly crop
 * of every bush, hazel and patch of roots on the map (`harvest.rations`) over the mouths × an
 * adult's rations of a year. Unlike `foodPerMouth` (what is ripe now — it swings with the seasons)
 * it says whether the land can feed so many at all. Step 2.12: only what can be reached from the camp
 * (`withinReach`) — crops beyond a river feed nobody.
 */
export function landYearsPerMouth(world: World): number {
  let crop = 0;
  const region = campRegion(world);
  for (const object of world.objects.list) {
    const rations = defOf(object).harvest?.rations ?? 0;
    if (rations > 0 && withinReach(world, region, object)) crop += rations;
  }
  const mouths = mouthsOf(world);
  return mouths > 0 ? crop / (mouths * rationsFor(DAYS_PER_YEAR)) : Number.POSITIVE_INFINITY;
}

/**
 * The brake of a land picked bare (step 2.11, GDD §4.9): `family.landTight` when the land's yearly
 * crop feeds a mouth less than `family.landTightYears`, `family.landFamine` below
 * `family.landFamineYears`; else 1.
 */
export function landFactor(world: World): number {
  const { landTightYears, landTight, landFamineYears, landFamine } = DATA.balance.family;
  const years = landYearsPerMouth(world);
  if (years < landFamineYears) return landFamine;
  if (years < landTightYears) return landTight;
  return 1;
}

/** Mouths to feed by age rations (GDD §13.2, step 2.4). */
export function mouthsOf(world: World): number {
  let mouths = 0;
  for (const villager of world.villagers.list) {
    mouths += rationOf(villager, world.tick);
  }
  return mouths;
}

/** The factor of her age (GDD §4.8); 0 outside the fertile years (`life.fertileAge`). */
function ageFactor(years: number): number {
  const { fertileAge } = DATA.balance.life;
  const { age } = DATA.balance.family;
  if (years < fertileAge.from || years > fertileAge.to) return 0;
  if (years <= age.primeTo) return age.prime;
  if (years <= age.matureTo) return age.mature;
  return age.late;
}

/** Did a child of hers die within `family.childLostYears` (she remembers the loss)? */
function lostChildLately(world: World, woman: Villager): boolean {
  const since = world.tick - DATA.balance.family.childLostYears * TICKS_PER_YEAR;
  return woman.memories.some(
    (memory) =>
      memory.kind === 'loss' && memory.tick >= since && woman.children.includes(memory.villager),
  );
}

/** The season's chance of a conception for the wife `woman` (0…1), all the factors of GDD §4.8. */
export function chanceOf(world: World, woman: Villager): number {
  const family = DATA.balance.family;
  let factor = family.room * ageFactor(ageOf(woman, world.tick));
  const food = foodPerMouth(world);
  if (food > rationsFor(family.plentyYears * DAYS_PER_YEAR)) factor *= family.plenty;
  else if (food < rationsFor(family.scarceSeasons * DATA.balance.time.daysPerSeason)) {
    factor *= family.scarce;
  }
  // Step 2.11: the land itself — how many mouths its yearly crop can feed (GDD §4.9).
  factor *= landFactor(world);
  if (isTrudging(woman)) factor *= family.hunger;
  const living = woman.children.filter((id) => findVillager(world, id) !== undefined).length;
  if (living >= family.manyChildren) factor *= family.manyChildrenFactor;
  if (lostChildLately(world, woman)) factor *= family.childLostFactor;
  // Step 2.5: inherited fertility (data/heredity.json, `affects: conception`).
  factor *= heredityFactor(woman.genes, 'conception');
  return Math.min(1, (family.conception / 100) * factor);
}

/** The youngest child's tick of birth, or null — none. */
function lastBirth(world: World, woman: Villager): number | null {
  let last: number | null = null;
  for (const id of woman.children) {
    const child = findVillager(world, id);
    // The dead are gone from the list: their birth is in the journal — the event of it.
    const born = child?.born ?? bornTick(world, id);
    if (born !== null && (last === null || born > last)) last = born;
  }
  return last;
}

/** The tick a villager was born, from the journal (it is dead); null — not born in the world. */
function bornTick(world: World, id: number): number | null {
  const event = world.events.list.findLast((e) => e.type === 'villager_born' && e.villager === id);
  return event ? event.tick : null;
}

/** Her husband, if she can conceive now: fertile, not with child, the husband alive, the pause kept. */
function husbandIfFertile(world: World, woman: Villager): Villager | null {
  if (woman.sex !== 'female' || isCarried(woman) || woman.pregnancy) return null;
  if (woman.spouse === null) return null;
  const husband = findVillager(world, woman.spouse);
  if (!husband || isCarried(husband)) return null;
  const { fertileAge, minYearsBetweenChildren } = DATA.balance.life;
  const years = ageOf(woman, world.tick);
  if (years < fertileAge.from || years > fertileAge.to) return null;
  const last = lastBirth(world, woman);
  if (last !== null && world.tick - last < minYearsBetweenChildren * TICKS_PER_YEAR) return null;
  return husband;
}

/** The event of the union of the two (the cause of a conception); null — not in the journal. */
function unionEvent(world: World, a: number, b: number): number | null {
  const event = world.events.list.findLast(
    (e) =>
      e.type === 'villagers_united' &&
      ((e.villager === a && e.other === b) || (e.villager === b && e.other === a)),
  );
  return event ? event.id : null;
}

/** The start of a season: every wife who can conceive tries her chance. */
function conceptions(world: World): void {
  const rng = world.rng.family;
  for (const woman of world.villagers.list) {
    const husband = husbandIfFertile(world, woman);
    if (!husband) continue;
    const p = chanceOf(world, woman);
    // One draw per wife who can conceive, whatever the chance.
    if (!chance(rng, p)) continue;
    const union = unionEvent(world, woman.id, husband.id);
    const cause: Cause =
      union === null ? { kind: 'rule', rule: 'calendar' } : { kind: 'event', event: union };
    const event = emit(
      world,
      {
        type: 'villager_conceived',
        villager: woman.id,
        father: husband.id,
        x: woman.x,
        y: woman.y,
        chance: Math.round(p * 1000) / 1000,
      },
      cause,
    );
    woman.pregnancy = {
      since: world.tick,
      father: husband.id,
      event: event.id,
      fatherGenes: structuredClone(husband.genes),
      fatherTraits: traitIds(husband.character),
    };
  }
}

/** Ticks a pregnancy lasts. */
export function pregnancyTicks(): number {
  return DATA.balance.life.pregnancySeasons * TICKS_PER_SEASON;
}

/** Does her pregnancy show (`family.showSeasons` have passed)? */
export function showsPregnancy(villager: Villager, tick: number): boolean {
  const pregnancy = villager.pregnancy;
  return (
    pregnancy !== null &&
    tick - pregnancy.since >= DATA.balance.family.showSeasons * TICKS_PER_SEASON
  );
}

/** Is she in the last `family.restSeasons` of her pregnancy (no heavy work)? */
export function isNearTerm(villager: Villager, tick: number): boolean {
  const pregnancy = villager.pregnancy;
  if (!pregnancy) return false;
  const rest = DATA.balance.family.restSeasons * TICKS_PER_SEASON;
  return tick - pregnancy.since >= pregnancyTicks() - rest;
}

/** The infants `villager` carries, the oldest first. */
export function carriedBy(world: World, villager: Villager): Villager[] {
  return world.villagers.list.filter(
    (other) => other.carrier === villager.id && other.action.kind === 'carried',
  );
}

/** Does `villager` carry an infant? */
export function isCarrying(world: World, villager: Villager): boolean {
  return world.villagers.list.some(
    (other) => other.carrier === villager.id && other.action.kind === 'carried',
  );
}

/** Heavy work: carrying branches to the pile, food to the store, raw materials to the workshop. */
const HEAVY: ReadonlySet<Option> = new Set(['haul', 'store', 'supply', 'timber', 'build']);
/** Adult camp tasks children 3–7 never take on (fire, scouting, feeding others). */
const ADULT_WORK: ReadonlySet<Option> = new Set(['kindle', 'stoke', 'scout', 'feed']);

/**
 * Work efficiency of `villager` (0…1, step 2.4, GDD §4.3):
 * - infant or child < errandAge: 0;
 * - child 5–7: `family.childWork`;
 * - teen 8–14: linearly from `teenWork.min` (30 %) to `teenWork.max` (60 %);
 * - adult: 1; elder: falls year by year (step 2.8, ./aging.ts `elderWork`);
 * - carrying an infant multiplies by `family.carrierWork` (50 %).
 */
export function workEfficiency(world: World, villager: Villager): number {
  const stage = stageOf(villager, world.tick);
  const { family, life } = DATA.balance;
  let eff = 1;
  if (stage === 'infant') return 0;
  if (stage === 'child') {
    eff = ageOf(villager, world.tick) >= family.errandAge ? family.childWork : 0;
  } else if (stage === 'teen') {
    const span = Math.max(1, life.adultAge - 1 - life.teenAge);
    const t = Math.min(1, Math.max(0, (ageOf(villager, world.tick) - life.teenAge) / span));
    eff = family.teenWork.min + t * (family.teenWork.max - family.teenWork.min);
  } else if (stage === 'elder') {
    eff = elderWork(villager, world.tick);
  }
  if (isCarrying(world, villager)) eff *= family.carrierWork;
  return eff;
}

/**
 * The family's and age's factor of an activity's utility (./minds.ts):
 * - near term: no heavy work;
 * - child 3–7: no adult camp tasks (`kindle`, `stoke`, `scout`, `feed`), no solo `roam`, and
 *   errands (`haul` brushwood, `store` berries) only from `errandAge` (5 years) onwards;
 * - `play` and `follow` are for children 3–7 only (their utility is already 0 for others).
 */
export function workFactor(world: World, villager: Villager, activity: Option): number {
  if (HEAVY.has(activity) && isNearTerm(villager, world.tick)) return 0;
  if (isChild(world, villager)) {
    if (ADULT_WORK.has(activity) || activity === 'roam') return 0;
    if ((activity === 'haul' || activity === 'store') && !canDoErrands(world, villager)) return 0;
  }
  return 1;
}

/**
 * How much of `resource` the villager's hands hold (steps 2.3–2.4): scaled by `workEfficiency`
 * (at least 1 when allowed to work); with a basket on its back (step 3.1, ./gear.ts) — twice as much.
 */
export function handsOf(world: World, villager: Villager, resource: string): number {
  const stack = DATA.resources.get(resource).stack;
  const eff = workEfficiency(world, villager);
  const basket = carryFactor(villager);
  if (eff >= 1) return stack * basket;
  return Math.max(1, Math.floor(stack * Math.max(eff, 0.1)) * basket);
}

/**
 * How long work that takes `ticks` takes the villager (steps 2.3–2.4): divided by `workEfficiency`
 * (GDD §4.3: carrier 50 %, teen 30–60 %, child slower), by the factor of its mood (step 2.7, GDD
 * §4.2: ±25 %) and of its skill at the work of its plan (./skills.ts `skillSpeed`), and of its tools
 * (step 3.1, ./gear.ts `toolSpeed`); at least a tick.
 */
export function workTicks(world: World, villager: Villager, ticks: number): number {
  const eff = Math.max(workEfficiency(world, villager), 0.1);
  const speed = eff * moodWork(villager, world.tick) * skillSpeed(villager);
  const tools = toolSpeed(villager, villager.plan.activity);
  return Math.max(1, Math.round(ticks / (speed * tools)));
}

/** Names worn by the living. */
function takenNames(world: World): Set<string> {
  return new Set(world.villagers.list.map((villager) => villager.name));
}

/** The profile of a child born now to `mother` by `father`: a name, the birth, the kin. */
function newbornProfile(world: World, sex: Sex, mother: Villager, father: number): Profile {
  return {
    name: pickName(world.rng.family, sex, takenNames(world)),
    born: world.tick,
    birthplace: { x: mother.x, y: mother.y },
    mother: mother.id,
    father,
    spouse: null,
    children: [],
    memories: [],
    generation: childGeneration(world, mother.id, father),
    came: null,
  };
}

/** Who can carry an infant: an awake-or-asleep living adult, not itself carried. */
function canCarry(world: World, villager: Villager | undefined): villager is Villager {
  return villager !== undefined && !isCarried(villager) && isAdult(world, villager);
}

/** Are `a` and `b` siblings (sharing a known mother or father)? */
function areSiblings(a: Villager, b: Villager): boolean {
  return (
    a.id !== b.id &&
    ((a.mother !== null && a.mother === b.mother) || (a.father !== null && a.father === b.father))
  );
}

/**
 * Who cares for `child` (step 2.4, GDD §4.7: parents, else kin — older sibling or relative — else
 * any living adult of the community). Undefined if no living adult exists.
 */
export function guardianOf(world: World, child: Villager): Villager | undefined {
  const mother = child.mother === null ? undefined : findVillager(world, child.mother);
  if (canCarry(world, mother)) return mother;
  const father = child.father === null ? undefined : findVillager(world, child.father);
  if (canCarry(world, father)) return father;
  const kin = world.villagers.list.find(
    (v) => canCarry(world, v) && (isKin(v, child.id) || areSiblings(v, child)),
  );
  if (kin) return kin;
  return world.villagers.list.find((v) => canCarry(world, v));
}

/**
 * Give an infant whose carrier is gone (or none) to its guardian (mother, father, adult kin, else
 * any adult of the community); none left — it lies alone (carrier null).
 */
function adopt(world: World, infant: Villager): void {
  infant.carrier = guardianOf(world, infant)?.id ?? null;
}

/**
 * The mother gives birth: one child or twins, events caused by the conception; the older infant
 * she carries goes to the father if his arms are free. Then she may die of it.
 */
function giveBirth(world: World, mother: Villager): void {
  const pregnancy = mother.pregnancy!;
  mother.pregnancy = null;
  const rng = world.rng.family;
  const count = chance(rng, twinChance(mother)) ? 2 : 1;
  const father = findVillager(world, pregnancy.father);
  const older = carriedBy(world, mother);
  // Step 2.9: a child of close kin may be born frail (./kinship.ts, GDD §4.4).
  const kinship = kinshipOf(world, mother.id, pregnancy.father);
  let first: number | null = null;
  for (let i = 0; i < count; i++) {
    const sex: Sex = chance(rng, 0.5) ? 'male' : 'female';
    const profile = newbornProfile(world, sex, mother, pregnancy.father);
    // Step 2.5: the genes of both parents (./genetics.ts), the father's as they were at conception.
    const { genome, gifted } = inheritGenome(
      world.rng.genetics,
      mother.genes,
      pregnancy.fatherGenes,
    );
    // Step 2.6: the traits of both, the father's as they were at the conception (./traits.ts).
    const character = inheritCharacter(
      world.rng.character,
      traitIds(mother.character),
      pregnancy.fatherTraits,
    );
    const frail = kinship > 0 && bornFrail(world, genome, kinship);
    const child = addNewborn(world, sex, mother, genome, character, profile);
    mother.children.push(child.id);
    father?.children.push(child.id);
    const event = emit(
      world,
      {
        type: 'villager_born',
        villager: child.id,
        name: child.name,
        sex,
        mother: mother.id,
        father: pregnancy.father,
        x: mother.x,
        y: mother.y,
        twin: count > 1,
        gifted,
        kinship,
        frail,
      },
      { kind: 'event', event: pregnancy.event },
    );
    first ??= event.id;
  }
  // The newborn takes the mother's arms; the older ones go to the father, the oldest first, while
  // she carries more than one more than he does.
  if (canCarry(world, father)) {
    let his = carriedBy(world, father).length;
    let hers = older.length + count;
    for (const infant of older) {
      if (hers <= his + 1) break;
      infant.carrier = father.id;
      hers -= 1;
      his += 1;
    }
  }
  if (chance(rng, birthDeathChance(world))) {
    killVillager(world, mother, 'childbirth', { kind: 'event', event: first! });
  }
}

/**
 * A child of kin (step 2.9, GDD §4.4): with the chance of `frailChance(kinship)` (a draw of the
 * stream `kinship` — only for a child of kin, so the births of the unrelated keep their course) it
 * gets the feature `kinship.frailFeature` it did not inherit. Returns whether it did.
 */
function bornFrail(world: World, genome: Genome, kinship: number): boolean {
  const feature = DATA.balance.kinship.frailFeature;
  if (hasHeredity(genome, feature) || !chance(world.rng.kinship, frailChance(kinship)))
    return false;
  // In the order of data/heredity.json, like every genome.
  const order = DATA.heredity.records.map((record) => record.id);
  genome.heredity = order.filter((id) => id === feature || genome.heredity.includes(id));
  return true;
}

/**
 * Does the charm of the first generations work now (GDD §2.5): fewer than `family.charmPopulation`
 * live? It weakens the deadly chances (× `family.charm`): death in childbirth, the illness of early
 * childhood; later — beasts, accidents, illness. Hunger, thirst, cold and old age are not chances
 * (step 2.9, ADR-043): the charm does not touch them.
 */
export function isCharmed(world: World): boolean {
  return world.villagers.list.length < DATA.balance.family.charmPopulation;
}

/** The chance of twins (0…1): `family.twins`, × the mother's inherited twinning (step 2.5). */
export function twinChance(mother: Villager): number {
  return Math.min(1, (DATA.balance.family.twins / 100) * heredityFactor(mother.genes, 'twins'));
}

/**
 * The risk of the mother's death in childbirth (0…1): `family.birthDeath`, weakened by the charm of
 * the first generations (GDD §2.5: × `family.charm` while it works — `isCharmed`).
 */
export function birthDeathChance(world: World): number {
  const { birthDeath, charm } = DATA.balance.family;
  return (birthDeath / 100) * (isCharmed(world) ? charm : 1);
}

/** An infant is where its carrier is (between the same two ticks, facing the same way). */
function follow(infant: Villager, carrier: Villager): void {
  infant.x = carrier.x;
  infant.y = carrier.y;
  infant.toX = carrier.toX;
  infant.toY = carrier.toY;
  infant.progress = carrier.progress;
  infant.prevX = carrier.prevX;
  infant.prevY = carrier.prevY;
  infant.facing = carrier.facing;
  infant.inside = carrier.inside;
}

/**
 * An infant of `family.infantYears` is put down (step 2.3): it stands on a free tile by its carrier
 * (or where it lay) and lives on its own — walks, eats, thinks like anyone (its home — the
 * carrier's). Children's sizes, play and errands — step 2.4.
 */
function standUp(world: World, child: Villager, carrier: Villager | undefined): void {
  const at = carrier ?? child;
  const tile = freeTileNear(world, at.x, at.y, child) ?? { x: at.x, y: at.y };
  child.carrier = null;
  if (carrier) child.home = { ...carrier.home };
  placeVillager(world, child, tile.x, tile.y);
}

/** Infants stay with their carriers; one whose carrier is gone is given to another. */
function carry(world: World): void {
  const grown = DATA.balance.family.infantYears;
  for (const infant of world.villagers.list) {
    if (infant.action.kind !== 'carried') continue;
    if (ageOf(infant, world.tick) >= grown) {
      standUp(
        world,
        infant,
        infant.carrier === null ? undefined : findVillager(world, infant.carrier),
      );
      continue;
    }
    let carrier = infant.carrier === null ? undefined : findVillager(world, infant.carrier);
    if (!canCarry(world, carrier)) {
      adopt(world, infant);
      carrier = infant.carrier === null ? undefined : findVillager(world, infant.carrier);
    }
    if (carrier) follow(infant, carrier);
    else {
      infant.prevX = infant.x;
      infant.prevY = infant.y;
    }
  }
}

/**
 * Deterministic `x^n` for integer `n >= 0` using only multiplication (ADR-009: no `Math.pow`).
 */
function powInt(base: number, exp: number): number {
  let result = 1;
  let b = base;
  let e = exp;
  while (e > 0) {
    if ((e & 1) === 1) result *= b;
    b *= b;
    e >>= 1;
  }
  return result;
}

/**
 * Per-season childhood mortality probability (0…1) that yields cumulative mortality `childDeath` %
 * over `childDeathAge` years (`4 * childDeathAge` seasons), weakened by the charm of the first
 * generations (GDD §4.8: 30 % before age 5; GDD §2.5: ×0.5 while pop < 12).
 * Computed with Newton's method for `x^n = 1 - P` using exact arithmetic only (ADR-009).
 */
export function childDeathSeasonChance(world: World): number {
  const { childDeath, childDeathAge, charm } = DATA.balance.family;
  if (childDeath <= 0 || childDeathAge <= 0) return 0;
  const charmed = isCharmed(world);
  const cumulative = Math.min(0.99, (childDeath / 100) * (charmed ? charm : 1));
  const seasons = childDeathAge * 4;
  const target = 1 - cumulative;
  let x = 1 - cumulative / seasons;
  for (let i = 0; i < 6; i++) {
    const xn1 = powInt(x, seasons - 1);
    const xn = xn1 * x;
    x -= (xn - target) / (seasons * xn1);
  }
  return Math.max(0, Math.min(1, 1 - x));
}

/**
 * Start of a season: childhood mortality for children under `childDeathAge` born in the world
 * (GDD §4.8, §2.5, §15.1 — restrained cause `childhood`).
 */
function childhoodMortality(world: World): void {
  const rng = world.rng.growth;
  const maxAge = DATA.balance.family.childDeathAge;
  for (const child of [...world.villagers.list]) {
    if (child.born < 0) continue;
    const age = ageOf(child, world.tick);
    if (age >= maxAge) continue;
    // Skip newborns born on this exact tick (they already survived childbirth).
    if (child.born === world.tick) continue;
    // Step 2.5: hardy health or weak lungs (data/heredity.json, `affects: child_death`).
    const p = Math.min(
      1,
      childDeathSeasonChance(world) * heredityFactor(child.genes, 'child_death'),
    );
    if (!chance(rng, p)) continue;
    const birthEvent = world.events.list.findLast(
      (e) => e.type === 'villager_born' && e.villager === child.id,
    );
    const cause: Cause = birthEvent
      ? { kind: 'event', event: birthEvent.id }
      : { kind: 'rule', rule: 'calendar' };
    killVillager(world, child, 'childhood', cause);
  }
}

/**
 * Can `adult` bring food to `child` (mother, father, or community guardian)?
 */
export function canFeedChild(world: World, adult: Villager, child: Villager): boolean {
  if (!canCarry(world, adult)) return false;
  if (child.mother === adult.id || child.father === adult.id) return true;
  return guardianOf(world, child)?.id === adult.id;
}

/** Does `child` need an adult to bring it food right now? */
function childNeedsFood(child: Villager, carrying: boolean): boolean {
  if (child.action.kind === 'eat' || child.action.kind === 'eat_stored') return false;
  if (carrying) return !isSated(child.needs.food, 'food');
  if (child.needs.food >= DATA.balance.family.childFeedPoints) return false;
  // Let a sleeping child rest unless it is getting seriously hungry.
  if (child.action.kind === 'sleep' && child.needs.food >= DATA.balance.ai.reservePoints) {
    return false;
  }
  return true;
}

/** Is another villager already on a `feed` plan for `child`? */
export function fedByOther(world: World, self: Villager, child: Villager): boolean {
  let fetching = 0;
  for (const other of world.villagers.list) {
    if (other === self || other.plan.activity !== 'feed') continue;
    if (other.action.kind === 'feed') {
      if (other.action.child === child.id) return true;
      continue;
    }
    if (
      other.action.kind === 'walk' &&
      other.action.purpose === 'feed' &&
      other.action.source?.kind === 'villager'
    ) {
      if (other.action.source.villager === child.id) return true;
      continue;
    }
    if (canFeedChild(world, other, child)) fetching += 1;
  }
  if (fetching === 0) return false;
  const rank = world.villagers.list
    .filter((c) => isChild(world, c) && childNeedsFood(c, false) && canFeedChild(world, self, c))
    .sort((a, b) => a.needs.food - b.needs.food || a.id - b.id)
    .findIndex((c) => c.id === child.id);
  return rank >= 0 && rank < fetching;
}

/**
 * The hungriest child (3–7) that `adult` can feed right now (not already eating and not being fed
 * by another adult). With `carrying = true`, accepts any child not yet sated so an in-progress
 * delivery completes cleanly.
 */
export function hungryChildFor(
  world: World,
  adult: Villager,
  carrying = false,
): Villager | undefined {
  if (!canCarry(world, adult)) return undefined;
  return world.villagers.list
    .filter(
      (child) =>
        isChild(world, child) &&
        childNeedsFood(child, carrying) &&
        canFeedChild(world, adult, child) &&
        !fedByOther(world, adult, child),
    )
    .sort((a, b) => a.needs.food - b.needs.food || a.id - b.id)[0];
}

/**
 * The system: at the start of a season — childhood mortality and conceptions; births when a
 * pregnancy has lasted its time; infants kept with their carriers.
 * Runs after the villagers act and social life.
 */
export const familySystem: System = {
  id: 'family',
  step(world) {
    if (world.tick % TICKS_PER_SEASON === 0) {
      childhoodMortality(world);
      conceptions(world);
    }
    const due = pregnancyTicks();
    for (const woman of [...world.villagers.list]) {
      if (woman.pregnancy && world.tick - woman.pregnancy.since >= due) giveBirth(world, woman);
    }
    carry(world);
  },
};
