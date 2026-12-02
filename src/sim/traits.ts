/**
 * Traits of character (step 2.6, GDD §4.5): who is a hard worker and who is lazy, who seeks
 * company and who shuns it — and how that shows in what one does.
 *
 *   - The table — data/traits.json: pairs of opposites (one never has both), groups, what each
 *     weighs (`effects`: a factor of the utility of an activity — the factor «character» of GDD
 *     §2.3, read by ./minds.ts `character`; `roam_reach` — how far one strolls) and what it adds to
 *     the compatibility of a talk (`harmony`). Traits that wait for their systems (`waits`) are
 *     given all the same: they are a part of the person, the card shows them.
 *   - Each one has `character.count` traits (3–4). The first comers — all at random (by `weight`).
 *     A child, for each trait: with `character.inherit` % one of a parent's (the father's as they
 *     were at the conception — he may die before the birth); with `character.nurture` % the trait is
 *     left to be formed by its childhood (`forming`); else at random.
 *   - The childhood forms them (GDD §4.5): a child whose satiety fell to zero (hunger) or who lost
 *     its mother or father (orphan) gets, with `character.events` %, one of the traits that event
 *     forms (`formedBy`: hunger — greedy or thrifty; orphan — independent). Whatever is still
 *     unformed at coming of age (`life.adultAge`) is taken from those who raised it — one of the
 *     traits of the living mother or father (else of its guardian; else at random). Every trait so
 *     formed is an event of the journal (`trait_formed`) with its cause.
 *   - Compatibility of two (GDD §4.7): the traits of both add their `harmony`, every trait of
 *     values and company they share adds `character.same`, every pair of opposites between them
 *     takes `character.clash`; the sum is held within ± `character.harmonyMax` (./social.ts adds it
 *     to the chemistry of the pair). A talk of two who get on badly may turn into a quarrel
 *     (./social.ts `quarrelChance`).
 *
 * All draws are of the stream `character`: no other system's stream moves (docs/STATUS.md).
 */
import { DATA } from '../data/index.ts';
import type { ChildhoodEvent, TraitTarget } from '../data/tables.ts';
import { emit } from './events.ts';
import { ageOf } from './profile.ts';
import { chance, intRange, nextFloat, type Rng, weightedIndex } from './rng.ts';
import type { Villager } from './villagers.ts';
import type { System, World } from './world.ts';

/**
 * Where a trait came from: `birth` — at random (one is born so); `parent` — from the mother or the
 * father (`from`); `nurture` — taken from those who raised it (`from`: `mother`, `father`, or
 * `elder` — another grown-up); `hunger`, `orphan` — formed by an event of its childhood (orphan:
 * `from` — the parent it lost).
 */
export type TraitOrigin = 'birth' | 'parent' | 'nurture' | ChildhoodEvent;

/** Whom a trait came from (or whom the orphan lost). */
export type TraitSource = 'mother' | 'father' | 'elder';

export interface Trait {
  /** Id of data/traits.json. */
  id: string;
  origin: TraitOrigin;
  from: TraitSource | null;
}

export interface Character {
  /** Its traits, in the order they came. */
  traits: Trait[];
  /** Traits its childhood has yet to form (they are formed by coming of age at the latest). */
  forming: number;
}

/** Ids of the traits. */
export function traitIds(character: Character): string[] {
  return character.traits.map((trait) => trait.id);
}

/** Has it the trait `id`? */
export function hasTrait(villager: Pick<Villager, 'character'>, id: string): boolean {
  return villager.character.traits.some((trait) => trait.id === id);
}

/** Can a trait `id` join `ids`: it is not there yet, nor its opposite. */
export function fits(ids: readonly string[], id: string): boolean {
  const opposite = DATA.traits.get(id).opposite;
  return !ids.includes(id) && (opposite === null || !ids.includes(opposite));
}

/** A trait at random by the weights, one that fits `ids`; null — none fits. */
function randomTrait(rng: Rng, ids: readonly string[]): string | null {
  const candidates = DATA.traits.records.filter(
    (record) => record.weight > 0 && fits(ids, record.id),
  );
  if (candidates.length === 0) return null;
  return candidates[
    weightedIndex(
      rng,
      candidates.map((record) => record.weight),
    )
  ]!.id;
}

function countOf(rng: Rng): number {
  const { min, max } = DATA.balance.character.count;
  return intRange(rng, min, max);
}

/**
 * The character of a stranger (step 2.9: a wanderer, GDD §8.7): every trait at random, as it comes —
 * a wanderer may well be quarrelsome.
 */
export function strangerCharacter(rng: Rng): Character {
  const traits: Trait[] = [];
  const count = countOf(rng);
  for (let i = 0; i < count; i++) {
    const id = randomTrait(rng, traitIds({ traits, forming: 0 }));
    if (id !== null) traits.push({ id, origin: 'birth', from: null });
  }
  return { traits, forming: 0 };
}

/** Tries to draw a first comer who gets on with the others; one is all but always enough. */
const FIRST_TRIES = 20;

/**
 * The character of one who came from outside (the first pair): every trait at random — but, like
 * their genes (step 2.5), the first two are made for each other (the «Adam and Eve» convention of
 * GDD §2.5: there is no one else to choose yet): drawn again while it is quarrelsome itself (its
 * traits' `harmony` add up below zero) or its traits would set it against one of `others`
 * (`harmonyOf` below zero).
 */
export function firstCharacter(rng: Rng, others: readonly Character[] = []): Character {
  const draw = () => strangerCharacter(rng);
  const clashes = (character: Character) =>
    temperOf(character) < 0 ||
    others.some((other) => harmonyOf({ character }, { character: other }) < 0);
  let character = draw();
  for (let i = 0; i < FIRST_TRIES && clashes(character); i++) character = draw();
  return character;
}

/**
 * A newborn's character from its parents' traits (ids; the father's — at the conception): for each
 * of its traits, with `character.inherit` % one of theirs (if any fits), with `character.nurture` %
 * one left for its childhood to form, else one at random.
 */
export function inheritCharacter(
  rng: Rng,
  mother: readonly string[],
  father: readonly string[],
): Character {
  const { inherit, nurture } = DATA.balance.character;
  const traits: Trait[] = [];
  let forming = 0;
  const count = countOf(rng);
  for (let i = 0; i < count; i++) {
    const ids = traitIds({ traits, forming });
    const roll = nextFloat(rng) * 100;
    if (roll < inherit) {
      const offered = [
        ...mother.map((id) => ({ id, from: 'mother' as const })),
        ...father.map((id) => ({ id, from: 'father' as const })),
      ].filter((offer) => fits(ids, offer.id));
      if (offered.length > 0) {
        const pick = offered[intRange(rng, 0, offered.length - 1)]!;
        traits.push({ id: pick.id, origin: 'parent', from: pick.from });
        continue;
      }
    } else if (roll < inherit + nurture) {
      forming += 1;
      continue;
    }
    const id = randomTrait(rng, ids);
    if (id !== null) traits.push({ id, origin: 'birth', from: null });
  }
  return { traits, forming };
}

/**
 * The character factor of `target` for the villager (GDD §2.3): the product of the factors its
 * traits put on it; 1 — none of them weighs it.
 */
export function traitFactor(villager: Pick<Villager, 'character'>, target: TraitTarget): number {
  const traits = villager.character.traits;
  // Asked for every option of every thought (step 2.11): remembered per list of traits — traits
  // are only ever added, so a longer list is a new one.
  let memo = factors.get(traits);
  if (memo === undefined || memo.count !== traits.length) {
    memo = { count: traits.length, of: new Map() };
    factors.set(traits, memo);
  }
  const known = memo.of.get(target);
  if (known !== undefined) return known;
  let factor = 1;
  for (const trait of traits) {
    for (const effect of DATA.traits.get(trait.id).effects) {
      if (effect.on === target) factor *= effect.factor;
    }
  }
  memo.of.set(target, factor);
  return factor;
}

/** `traitFactor` remembered by the list of traits (not part of the world). */
const factors = new WeakMap<readonly Trait[], { count: number; of: Map<TraitTarget, number> }>();

/** What the villager's own traits add to the compatibility of its every talk: its temper. */
export function temperOf(character: Character): number {
  let sum = 0;
  for (const trait of character.traits) sum += DATA.traits.get(trait.id).harmony;
  return sum;
}

const COMPATIBLE_GROUPS: ReadonlySet<string> = new Set(['values', 'social']);

/**
 * What the traits of two add to their compatibility (GDD §4.7): the `harmony` of each trait of
 * both, + `character.same` for each trait of values and company they share, − `character.clash`
 * for each pair of opposites between them; held within ± `character.harmonyMax`.
 */
export function harmonyOf(a: Pick<Villager, 'character'>, b: Pick<Villager, 'character'>): number {
  // Asked for every pair together at every tick (step 2.11): remembered per pair of trait lists —
  // traits are only ever added, so longer lists are new ones.
  const ta = a.character.traits;
  const tb = b.character.traits;
  let row = harmonies.get(ta);
  if (row === undefined) {
    row = new WeakMap();
    harmonies.set(ta, row);
  }
  const known = row.get(tb);
  if (known !== undefined && known.a === ta.length && known.b === tb.length) return known.value;
  const value = harmonyNow(a, b);
  row.set(tb, { a: ta.length, b: tb.length, value });
  return value;
}

/** `harmonyOf` remembered by the pair of trait lists (not part of the world). */
const harmonies = new WeakMap<
  readonly Trait[],
  WeakMap<readonly Trait[], { a: number; b: number; value: number }>
>();

function harmonyNow(a: Pick<Villager, 'character'>, b: Pick<Villager, 'character'>): number {
  const { same, clash, harmonyMax } = DATA.balance.character;
  let sum = temperOf(a.character) + temperOf(b.character);
  for (const trait of a.character.traits) {
    const record = DATA.traits.get(trait.id);
    if (!COMPATIBLE_GROUPS.has(record.group)) continue;
    if (hasTrait(b, record.id)) sum += same;
    if (record.opposite !== null && hasTrait(b, record.opposite)) sum -= clash;
  }
  return Math.max(-harmonyMax, Math.min(harmonyMax, sum));
}

/** Is it still a child whose character forms (younger than `life.adultAge`)? */
function growing(villager: Villager, tick: number): boolean {
  return ageOf(villager, tick) < DATA.balance.life.adultAge;
}

/** Add a formed trait and tell the journal; the cause — the event that formed it. */
function form(world: World, villager: Villager, trait: Trait, cause: number | null): void {
  villager.character.traits.push(trait);
  villager.character.forming -= 1;
  emit(
    world,
    {
      type: 'trait_formed',
      villager: villager.id,
      sex: villager.sex,
      trait: trait.id,
      origin: trait.origin,
      from: trait.from,
      x: villager.x,
      y: villager.y,
    },
    cause === null ? { kind: 'rule', rule: 'calendar' } : { kind: 'event', event: cause },
  );
}

/**
 * An event of a child's life that may form a trait (GDD §4.5): with `character.events` % one of
 * the traits it forms that fits. `from` — the parent it lost (orphan).
 */
export function childhoodEvent(
  world: World,
  villager: Villager,
  event: ChildhoodEvent,
  cause: number,
  from: TraitSource | null = null,
): void {
  if (villager.character.forming <= 0 || !growing(villager, world.tick)) return;
  const rng = world.rng.character;
  if (!chance(rng, DATA.balance.character.events[event] / 100)) return;
  const ids = traitIds(villager.character);
  const candidates = DATA.traits.records.filter(
    (record) => record.formedBy.includes(event) && fits(ids, record.id),
  );
  if (candidates.length === 0) return;
  const id = candidates[intRange(rng, 0, candidates.length - 1)]!.id;
  form(world, villager, { id, origin: event, from }, cause);
}

/**
 * Those who raised the villager, whose traits it may take on: its living mother and father, else
 * its grown-up brothers and sisters, else none.
 */
function teachersOf(world: World, villager: Villager): { who: Villager; from: TraitSource }[] {
  const out: { who: Villager; from: TraitSource }[] = [];
  for (const other of world.villagers.list) {
    if (other.id === villager.mother) out.push({ who: other, from: 'mother' });
    else if (other.id === villager.father) out.push({ who: other, from: 'father' });
  }
  if (out.length > 0) return out;
  for (const other of world.villagers.list) {
    if (other.id === villager.id || growing(other, world.tick)) continue;
    const sibling =
      (villager.mother !== null && other.mother === villager.mother) ||
      (villager.father !== null && other.father === villager.father);
    if (sibling) out.push({ who: other, from: 'elder' });
  }
  return out;
}

/**
 * Coming of age (`life.adultAge`): what its childhood did not form is taken from those who raised
 * it — a trait of theirs that fits; none — one at random.
 */
export function comeOfAge(world: World, villager: Villager): void {
  const rng = world.rng.character;
  const teachers = teachersOf(world, villager);
  while (villager.character.forming > 0) {
    const ids = traitIds(villager.character);
    const offered = teachers.flatMap(({ who, from }) =>
      who.character.traits
        .filter((trait) => fits(ids, trait.id))
        .map((trait) => ({ id: trait.id, from })),
    );
    if (offered.length > 0) {
      const pick = offered[intRange(rng, 0, offered.length - 1)]!;
      form(world, villager, { id: pick.id, origin: 'nurture', from: pick.from }, null);
      continue;
    }
    const id = randomTrait(rng, ids);
    if (id === null) {
      villager.character.forming = 0;
      break;
    }
    form(world, villager, { id, origin: 'birth', from: null }, null);
  }
}

/**
 * The system: the events of the tick form the traits of the children they concern — hunger (its
 * satiety fell to zero), the death of a parent; once a day the grown-up take on the rest from those
 * who raised them. Runs after the family (births, deaths of the tick) and before the memories.
 */
export const traitsSystem: System = {
  id: 'traits',
  step(world) {
    const list = world.events.list;
    const end = list.length;
    let first = end;
    while (first > 0 && list[first - 1]!.tick === world.tick) first--;
    for (let i = first; i < end; i++) {
      const event = list[i]!;
      if (event.type === 'need_ran_out' && event.need === 'food') {
        const child = world.villagers.list.find((v) => v.id === event.villager);
        if (child) childhoodEvent(world, child, 'hunger', event.id);
      } else if (event.type === 'villager_died') {
        for (const child of world.villagers.list) {
          const from =
            child.mother === event.villager
              ? 'mother'
              : child.father === event.villager
                ? 'father'
                : null;
          if (from !== null) childhoodEvent(world, child, 'orphan', event.id, from);
        }
      }
    }
    if (world.tick % DATA.balance.time.ticksPerDay !== 0) return;
    for (const villager of world.villagers.list) {
      if (villager.character.forming > 0 && !growing(villager, world.tick)) {
        comeOfAge(world, villager);
      }
    }
  },
};
