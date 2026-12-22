/**
 * Social life (step 2.2, GDD §4.2, §4.7): relations between acquaintances, the hidden «chemistry»
 * of a pair, and the two needs of the soul — company (`social`) and leisure (`leisure`).
 *
 *   - Two villagers become acquainted when they first see each other (within `ai.sightTiles`,
 *     checked every `ai.thinkTicks`) or first talk. Only acquaintances have a relation: a number
 *     −100…+100 (starting at 0) and the pair's chemistry — a constant −1…+1 drawn once from the
 *     stream `social`, never shown (GDD §4.7: «so that love can be unexpected»).
 *   - A talk (./villagers.ts: two stand facing each other, or talk sitting at the fire) changes the
 *     relation by `social.talkPoints`, time spent together — both sitting at the fire, both working
 *     within `social.togetherTiles` — by `social.togetherPerDay` a day; each × the pair's
 *     compatibility, 1 + `social.chemistryWeight` × chemistry + their traits (step 2.6, GDD §4.7);
 *     a pair that gets on badly sometimes quarrels instead of talking (`quarrelChance`). Nearer to ±100 a change counts less: a relation approaches
 *     the edge and never jumps past it. Isolated people's relations do not change.
 *   - Company comes back while talking (`social.talkFillDays` from 0 to 100), leisure while sitting
 *     at the fire (`leisure.fireFillDays`) and on a stroll (`leisure.roamFillDays`). Both fall by
 *     the clock (./needs.ts, ./life.ts) and at zero do not harm health.
 *
 * The relations are a list in the world, sorted by the pair (a < b); looked up by halving.
 * Relations of the dead are forgotten once the living have remembered the death (./profile.ts).
 */
import { DATA } from '../data/index.ts';
import type { Activity } from './minds.ts';
import { FULL } from './needs.ts';
import { floatRange } from './rng.ts';
import { harmonyOf } from './traits.ts';
import type { Villager } from './villagers.ts';
import type { System, World } from './world.ts';

/** A relation of two acquaintances `a` < `b` (ids). */
export interface Relation {
  a: number;
  b: number;
  /** −100…+100: hostility … closeness (GDD §4.7). */
  value: number;
  /** The pair's hidden chemistry, −1…+1, constant. */
  chemistry: number;
  /** The tick they met. */
  since: number;
}

/** The edge of a relation. */
export const RELATION_MAX = 100;

/** Index of the relation of the pair (a, b) in the sorted list, or where it would go (−1 − index). */
function indexOf(list: readonly Relation[], a: number, b: number): number {
  const [first, second] = a < b ? [a, b] : [b, a];
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = list[mid]!;
    const order = r.a - first || r.b - second;
    if (order === 0) return mid;
    if (order < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1 - lo;
}

/** The relation of two villagers (by ids), if they know each other. */
export function relationOf(world: World, a: number, b: number): Relation | undefined {
  const index = indexOf(world.relations, a, b);
  return index >= 0 ? world.relations[index] : undefined;
}

/** Do they know each other? */
export function knows(world: World, a: number, b: number): boolean {
  return a !== b && indexOf(world.relations, a, b) >= 0;
}

/** They meet (if they have not yet): a relation of 0 and the pair's chemistry. */
export function meet(world: World, a: number, b: number): Relation {
  const index = indexOf(world.relations, a, b);
  if (index >= 0) return world.relations[index]!;
  const relation: Relation = {
    a: Math.min(a, b),
    b: Math.max(a, b),
    value: 0,
    chemistry: floatRange(world.rng.social, -1, 1),
    since: world.tick,
  };
  world.relations.splice(-1 - index, 0, relation);
  return relation;
}

/**
 * Change the relation of the pair by `delta` (they meet first, if they had not): the nearer the
 * relation to the edge it moves towards, the less it changes.
 */
export function changeRelation(world: World, a: number, b: number, delta: number): void {
  const relation = meet(world, a, b);
  const toward = delta > 0 ? Math.max(0, relation.value) : Math.max(0, -relation.value);
  const next = relation.value + delta * (1 - toward / RELATION_MAX);
  relation.value = Math.min(RELATION_MAX, Math.max(-RELATION_MAX, next));
}

/**
 * How well the pair gets on (GDD §4.7): 1 + `social.chemistryWeight` × chemistry + what their traits
 * add (step 2.6, ./traits.ts `harmonyOf`: their good or bad temper, values shared or clashing).
 * Everything they do together brings them closer by this much (at least
 * `character.leastCompatibility`).
 */
export function compatibility(
  relation: Relation,
  a: Pick<Villager, 'character'>,
  b: Pick<Villager, 'character'>,
): number {
  return 1 + DATA.balance.social.chemistryWeight * relation.chemistry + harmonyOf(a, b);
}

/** How much time together or a talk without a quarrel brings the pair closer: a share of its points. */
function closeness(compatible: number): number {
  return Math.max(DATA.balance.character.leastCompatibility, compatible);
}

/**
 * The chance (0…1) that a talk of a pair turns into a quarrel (step 2.6, GDD §4.7: a talk goes «±
 * by the compatibility of traits»): − (what their traits add to the compatibility,
 * ./traits.ts `harmonyOf`) × `character.quarrel.factor`, at most `character.quarrel.max` %; none
 * when their traits do not set them against each other. Chemistry does not quarrel: it only makes
 * them grow closer faster or slower.
 */
export function quarrelChance(
  a: Pick<Villager, 'character'>,
  b: Pick<Villager, 'character'>,
): number {
  const { factor, max } = DATA.balance.character.quarrel;
  return Math.min(max / 100, Math.max(0, -harmonyOf(a, b) * factor));
}

/**
 * What a talk does to the relation of the pair: `social.talkPoints` × their compatibility; a
 * quarrel (step 2.6) takes `character.quarrel.points`.
 */
export function talkDelta(
  relation: Relation,
  a: Pick<Villager, 'character'>,
  b: Pick<Villager, 'character'>,
  quarrel = false,
): number {
  if (quarrel) return -DATA.balance.character.quarrel.points;
  return DATA.balance.social.talkPoints * closeness(compatibility(relation, a, b));
}

/** The acquaintances of villager `id`: who and the relation, the closest first (then by id). */
export function acquaintancesOf(world: World, id: number): { id: number; value: number }[] {
  const out: { id: number; value: number }[] = [];
  for (const relation of world.relations) {
    if (relation.a === id) out.push({ id: relation.b, value: relation.value });
    else if (relation.b === id) out.push({ id: relation.a, value: relation.value });
  }
  return out.sort((x, y) => y.value - x.value || x.id - y.id);
}

/** Forget every relation of villager `id` (it died). */
export function forget(world: World, id: number): void {
  world.relations = world.relations.filter((relation) => relation.a !== id && relation.b !== id);
}

/** Work done side by side brings people together: carrying wood, the fire, the store. */
const WORK: ReadonlySet<Activity> = new Set([
  'haul',
  'kindle',
  'stoke',
  'store',
  'supply',
  'craft',
  'timber',
  'build',
]);

/** Is the villager sitting at the fire (also talking seated)? */
export function isSeated(villager: Villager): boolean {
  const action = villager.action;
  return action.kind === 'sit' || (action.kind === 'talk' && action.seated);
}

/**
 * Is it the villager's turn to speak at `tick` (step 2.2)? Talkers speak in turns of
 * `social.turnTicks`, the one who came to talk first. Seen as gestures and a speech bubble.
 */
export function isSpeaking(villager: Villager, tick: number): boolean {
  const action = villager.action;
  if (action.kind !== 'talk') return false;
  const turn = Math.floor(Math.max(0, tick - action.since) / DATA.balance.social.turnTicks);
  return turn % 2 === (action.lead ? 0 : 1);
}

/** Are the two spending time together now (not talking: a talk counts by itself)? */
function together(a: Villager, b: Villager): boolean {
  const near = DATA.balance.social.togetherTiles;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (dx > near || dx < -near || dy > near || dy < -near) return false;
  if (a.action.kind === 'talk' && b.action.kind === 'talk') return false;
  if (isSeated(a) && isSeated(b)) return true;
  if (a.action.kind === 'play' && b.action.kind === 'play') return true;
  if (a.plan.activity === 'follow' || b.plan.activity === 'follow') return true;
  return WORK.has(a.plan.activity) && WORK.has(b.plan.activity);
}

/** Is one about something `together` can hold for: at the fire, at play, at work? */
function isShared(villager: Villager): boolean {
  return isSeated(villager) || villager.action.kind === 'play' || WORK.has(villager.plan.activity);
}

/** Points a need of the soul gains in a tick of something that fills it in `days`. */
function fillPerTick(days: number): number {
  return FULL / (days * DATA.balance.time.ticksPerDay);
}

/**
 * One tick of a villager's needs of the soul: company while talking, leisure at the fire, on a stroll
 * (and, step 2.8, on a visit to a grave).
 */
function soulTick(villager: Villager): void {
  const { needs } = villager;
  if (villager.action.kind === 'talk') {
    needs.social = Math.min(FULL, needs.social + fillPerTick(DATA.balance.social.talkFillDays));
  }
  const { fireFillDays, roamFillDays } = DATA.balance.leisure;
  const leisure = isSeated(villager)
    ? fillPerTick(fireFillDays)
    : villager.action.kind === 'play'
      ? fillPerTick(DATA.balance.family.childPlayFillDays)
      : // Step 2.8: a visit to a grave is a leisure like a stroll (the way and the standing there).
        villager.plan.activity === 'roam' || villager.plan.activity === 'visit'
        ? fillPerTick(roamFillDays)
        : 0;
  needs.leisure = Math.min(FULL, needs.leisure + leisure);
  if (villager.action.kind === 'play' || villager.plan.activity === 'follow') {
    needs.social = Math.min(
      FULL,
      needs.social + fillPerTick(DATA.balance.social.talkFillDays) * 0.5,
    );
  }
}

/**
 * The system: the needs of the soul come back by what each one does; acquaintances are made by
 * sight; time spent together brings people together. Runs after the villagers act.
 */
export const socialSystem: System = {
  id: 'social',
  step(world) {
    const list = world.villagers.list;
    // Infants in arms (step 2.3) are nursed (./life.ts) and make no acquaintances yet.
    for (const villager of list) if (villager.action.kind !== 'carried') soulTick(villager);
    const { sightTiles, thinkTicks } = DATA.balance.ai;
    const looking = world.tick % thinkTicks === 0;
    const perTick = DATA.balance.social.togetherPerDay / DATA.balance.time.ticksPerDay;
    // Between the looks only those busy with something shared can be together (step 3.2) — unless a
    // child follows someone: whoever it is near.
    const all = looking || list.some((villager) => villager.plan.activity === 'follow');
    const people = list.filter(
      (villager) => villager.action.kind !== 'carried' && (all || isShared(villager)),
    );
    for (let i = 0; i < people.length; i++) {
      const a = people[i]!;
      for (let j = i + 1; j < people.length; j++) {
        const b = people[j]!;
        if (looking) {
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const awake = a.action.kind !== 'sleep' || b.action.kind !== 'sleep';
          if (awake && dx * dx + dy * dy <= sightTiles * sightTiles) meet(world, a.id, b.id);
        }
        if (perTick > 0 && together(a, b)) {
          const relation = meet(world, a.id, b.id);
          changeRelation(world, a.id, b.id, perTick * closeness(compatibility(relation, a, b)));
        }
      }
    }
  },
};
