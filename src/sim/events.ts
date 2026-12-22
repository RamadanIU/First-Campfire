/**
 * The world's event journal: everything notable the simulation did, each with its cause.
 *
 * The chronicle, sounds, speech bubbles and statistics of later steps read from here; the
 * simulation never talks to the screen directly. Every event says *why* it happened
 * (docs/ARCHITECTURE.md, rule 4): either a rule of the world (the calendar, the world's birth)
 * or another event in the journal, which makes chains of "why?" possible.
 *
 * New event types are added to `EventBody` below; `type` is a snake_case id.
 */

import { DATA } from '../data/index.ts';
import { type DayPhase, type Season, TICKS_PER_YEAR } from './calendar.ts';
import type { Talent } from './genetics.ts';
import type { Activity } from './minds.ts';
import type { Deadly, Need } from './needs.ts';
import type { SkillLevel } from './skills.ts';
import type { TraitOrigin, TraitSource } from './traits.ts';
import type { Sex } from './villagers.ts';
import type { WeatherKind } from './weather.ts';
import type { System, World } from './world.ts';

/** Why an event happened. Later steps add decisions… */
export type Cause =
  /**
   * A law of the world itself: `genesis` (the world's creation), `calendar` (time passing), `fuel`
   * (step 1.9: the wood of a fire burnt out), `weather` (step 1.10: the weather changed by itself),
   * `rain` (step 1.10: the rain soaked the fire out), `age` (step 2.8: one died of old age),
   * `wanderers` (step 2.9: strangers came by the camp seen from afar, GDD §2.5), `wilds` (step 3.7: the
   * life of wild animals), `hunger` (step 3.9: a hungry winter brings a wolf pack to the camp).
   */
  | {
      kind: 'rule';
      rule:
        | 'genesis'
        | 'calendar'
        | 'fuel'
        | 'weather'
        | 'rain'
        | 'age'
        | 'wanderers'
        | 'wilds'
        | 'hunger';
    }
  /** Another event of the journal, by id. */
  | { kind: 'event'; event: number }
  /** A need of a villager (step 1.4): its scale fell to zero. */
  | { kind: 'need'; villager: number; need: Need }
  /**
   * A decision of a villager (step 1.9): what its mind set itself to do — its journal of decisions
   * (./minds.ts `Decision`) says why; `need` (step 3.2) — the need of the settlement the work was
   * for (data/board.json, ./board.ts).
   */
  | { kind: 'decision'; villager: number; activity: Activity; need?: string };

/**
 * What a villager died of — the one list of causes of death (GDD §4.3): hunger, thirst (step 1.4),
 * cold (1.10), childbirth (2.3), the illness of early childhood (2.4), old age (2.8), a wolf, a bear
 * (3.9). Later: illness, accidents, war…
 */
export const DEATH_REASONS = [
  'old_age',
  'hunger',
  'thirst',
  'cold',
  'childbirth',
  'childhood',
  'wolf',
  'bear',
] as const;
export type DeathReason = (typeof DEATH_REASONS)[number];

/** What happened. One member per event type. */
export type EventBody =
  | { type: 'world_created'; seed: number }
  | { type: 'year_started'; year: number }
  | { type: 'season_started'; season: Season; year: number }
  | { type: 'phase_started'; phase: DayPhase; day: number }
  | { type: 'fireflies_rose'; count: number }
  | { type: 'fireflies_gone'; count: number }
  /** The weather changed (step 1.10): its spell was over; the cause is the rule `weather`. */
  | { type: 'weather_changed'; from: WeatherKind; to: WeatherKind }
  /**
   * A villager came to the world: the first two at its creation (step 1.3); a wanderer (step 2.9)
   * — when it came up to the camp and was taken in (the cause — the event of its group seen).
   */
  | { type: 'villager_arrived'; villager: number; name: string; sex: Sex; x: number; y: number }
  /**
   * Wanderers came out at the edge of the land and go to the camp (step 2.9, GDD §2.5): who (ids,
   * names and sexes, in order), where they came out. The cause is the rule `wanderers`.
   */
  | {
      type: 'wanderers_seen';
      villagers: number[];
      names: string[];
      sexes: Sex[];
      x: number;
      y: number;
    }
  /**
   * A need of a villager fell to zero (step 1.4): hunger or thirst begins to harm health. The
   * cause is the need itself; the death it may lead to points here.
   */
  | { type: 'need_ran_out'; villager: number; need: Need }
  /**
   * A villager nearly died (step 2.1): its health fell below `life.nearDeathHealth` while `need`
   * (hunger, thirst, cold) was at zero — it remembers it (./profile.ts). The cause is the event of
   * that need running out.
   */
  | { type: 'villager_nearly_died'; villager: number; sex: Sex; x: number; y: number; need: Deadly }
  /**
   * A villager fainted from want of sleep (step 1.5): it falls where it stands and lies until
   * `sleeping.faintWakePoints`. The cause is the event of its sleep running out.
   */
  | { type: 'villager_fainted'; villager: number; sex: Sex; x: number; y: number }
  /**
   * A villager lit the campfire (step 1.9): the cause is its decision to kindle it. `first` — the
   * hearth was built just now (the first fire of the camp).
   */
  | {
      type: 'fire_lit';
      villager: number;
      sex: Sex;
      x: number;
      y: number;
      first: boolean;
    }
  /**
   * The campfire went out (step 1.9): its wood burnt out (the cause — the rule `fuel`; step 1.10 — `rain`
   * if it rained: the rain soaked it out). `lit` — the
   * event of its lighting; `burned` — armfuls of wood it burnt since then.
   */
  | { type: 'fire_out'; x: number; y: number; lit: number; burned: number }
  /**
   * A villager came to food and begins to eat it (step 1.11): `object` — the bush (hazel, roots),
   * `food` — its resource, `distance` — from the middle of the camp, straight, tiles to a tenth.
   * `stored` (step 1.11b) — it eats from the store at the camp (`object` — 0, x, y — the stack).
   * The cause is its decision to eat.
   */
  | {
      type: 'food_found';
      villager: number;
      object: number;
      food: string;
      x: number;
      y: number;
      distance: number;
      stored: boolean;
    }
  /**
   * A villager put food into the store at the camp (step 1.11b): `count` units (handfuls, each
   * `eating.biteRations` rations) of `food`, on tile (x, y). The cause is its decision to store.
   */
  | { type: 'food_stored'; villager: number; food: string; count: number; x: number; y: number }
  /**
   * Two villagers began a talk (step 2.2): `villager` came to talk to `other` (standing face to
   * face, or sitting at the fire — `seated`); `relation` — their relation after it. The cause is
   * the decision of `villager` to talk.
   */
  | {
      type: 'villagers_talked';
      villager: number;
      other: number;
      x: number;
      y: number;
      seated: boolean;
      relation: number;
      /**
       * The talk turned into a quarrel (step 2.6, ./social.ts `quarrelChance`): they get on badly —
       * their traits clash, one of them is hot-tempered, no chemistry.
       */
      quarrel: boolean;
    }
  /**
   * A trait of a villager's character formed (step 2.6, ./traits.ts): by an event of its childhood
   * (`hunger`, `orphan` — the cause is that event: its satiety running out, the parent's death) or,
   * at coming of age, taken from those who raised it (`nurture`; at random if none — `birth`; the
   * cause is the rule `calendar`). `from` — whom it took it from, or whom it lost.
   */
  | {
      type: 'trait_formed';
      villager: number;
      sex: Sex;
      trait: string;
      origin: TraitOrigin;
      from: TraitSource | null;
      x: number;
      y: number;
    }
  /**
   * A villager's skill reached a new level of mastery (step 2.7, GDD §4.6): by practice — the cause
   * is its activity; `teacher` — the one it learned from last (null — alone), `kin` — whether that
   * one is its mother or father.
   */
  | {
      type: 'skill_level';
      villager: number;
      sex: Sex;
      skill: string;
      level: SkillLevel;
      teacher: number | null;
      kin: 'mother' | 'father' | null;
      x: number;
      y: number;
    }
  /**
   * Two villagers began to live together (step 2.3, GDD §4.7: in epoch 0 — simply so): free
   * adults whose relation and chemistry passed `family.unionRelation`, during a talk — the cause is
   * the event of that talk. `relation` — their relation then.
   */
  | {
      type: 'villagers_united';
      villager: number;
      other: number;
      x: number;
      y: number;
      relation: number;
      /** Step 2.9: their coefficient of kinship (./kinship.ts; 0 — not kin) and the elder generation of the two. */
      kinship: number;
      generation: number;
    }
  /**
   * A woman conceived (step 2.3, GDD §4.8): the season's chance (`chance`, 0…1, with every factor)
   * came true. The cause is the event of the union with the father.
   */
  | {
      type: 'villager_conceived';
      villager: number;
      father: number;
      x: number;
      y: number;
      chance: number;
    }
  /**
   * A child was born (step 2.3): `villager` — the child (its name and sex), `mother`, `father`;
   * `twin` — one of twins; `gifted` (step 2.5) — talents a mutation raised above both parents (a
   * born strongman or genius — for the chronicle, GDD §4.4). The cause is the event of the conception.
   */
  | {
      type: 'villager_born';
      villager: number;
      name: string;
      sex: Sex;
      mother: number;
      father: number;
      x: number;
      y: number;
      twin: boolean;
      gifted: Talent[];
      /**
       * Step 2.9: the kinship of the parents (./kinship.ts; 0 — not kin); `frail` — as a child of
       * kin it was born frail (`kinship.frailFeature`, GDD §4.4).
       */
      kinship: number;
      frail: boolean;
    }
  /**
   * A villager died (step 1.4). `reason` — of what; the cause is the event of the need that ran
   * out first (step 2.3: of childbirth — the event of the birth). Could food, water and warmth be reached from where it died (`foodReachable`,
   * `waterReachable`, `warmReachable`)? Death of a need that could be met is a mistake of the mind
   * (GDD §15.2).
   */
  | {
      type: 'villager_died';
      villager: number;
      /** Its name (step 2.1): the villager is gone from the world, its name stays in the journal. */
      name: string;
      sex: Sex;
      x: number;
      y: number;
      reason: DeathReason;
      /** Whole years it lived (step 2.8). */
      age: number;
      foodReachable: boolean;
      waterReachable: boolean;
      /**
       * Could it have warmed itself (step 1.10): a place by a burning fire in reach, or one that
       * could be lit (wood in the pile, no rain)? Death of cold with warmth in reach is a mistake too.
       */
      warmReachable: boolean;
    }
  /**
   * One who died was buried (step 2.8): `by` laid it in the earth of the grave on (x, y);
   * `mourners` — its close ones who stood by; `waited` — how long after its death. The cause is the
   * event of its death.
   */
  | {
      type: 'villager_buried';
      villager: number;
      name: string;
      sex: Sex;
      x: number;
      y: number;
      by: number;
      mourners: number[];
      /** Days since its death, to a tenth. */
      waited: number;
    }
  /**
   * A villager came to the grave of one close to it (step 2.8): `dead` — who lies there. The cause is
   * its decision to visit.
   */
  | { type: 'grave_visited'; villager: number; dead: number; x: number; y: number }
  /**
   * A villager made a thing (step 3.1, ./craft.ts): `item` — its resource, by `recipe`; for itself
   * (`own`) or for others; `first` — the first of its kind the people ever made. The cause is its
   * decision to craft.
   */
  | {
      type: 'item_crafted';
      villager: number;
      sex: Sex;
      recipe: string;
      item: string;
      own: boolean;
      first: boolean;
      x: number;
      y: number;
    }
  /** A thing of a villager's own wore out (step 3.1, ./gear.ts): the cause — the work it served. */
  | { type: 'gear_worn'; villager: number; item: string; x: number; y: number }
  /**
   * The people marked a plot and began to build (step 3.3, ./building.ts): `def` — of
   * data/buildings.json, its door on (x, y). The cause — the task of the board of the one who drove in
   * the last peg.
   */
  | {
      type: 'building_begun';
      building: number;
      def: string;
      villager: number;
      x: number;
      y: number;
    }
  /**
   * A building is finished (step 3.3): `builders` — all who put work into it, `days` — since it was
   * planned; `first` — the first of its kind. The cause — its beginning.
   */
  | {
      type: 'building_finished';
      building: number;
      def: string;
      builders: number[];
      days: number;
      first: boolean;
      x: number;
      y: number;
    }
  /**
   * Animals of a species that had (almost) died out came again from the edge of the land (step 3.7,
   * GDD §3.2); the cause is the rule `wilds`.
   */
  | { type: 'animals_came'; species: string; count: number; x: number; y: number }
  /**
   * The last animal of a species is gone from the land (step 3.7): the cause — what took it (a
   * hunter's decision, or the rule `wilds`: old age).
   */
  | { type: 'animals_gone'; species: string; x: number; y: number }
  /**
   * Beasts threaten people (step 3.9, ./predators.ts): `count` of `species` came to the light of the
   * camp (`villager` 0, `lit` — the fire burns), or met `villager` far from it. The cause — the rule
   * `hunger` (a starving pack) or `wilds` (a chance meeting).
   */
  | {
      type: 'beasts_came';
      species: string;
      count: number;
      villager: number;
      lit: boolean;
      x: number;
      y: number;
    }
  /** A beast wounded a villager (step 3.9): `points` of health; the cause — the event it came by. */
  | {
      type: 'villager_mauled';
      villager: number;
      sex: Sex;
      species: string;
      points: number;
      /** Not the first blow it took in this meeting. */
      again: boolean;
      x: number;
      y: number;
    }
  /** A villager struck a beast (step 3.9): `killed` it or drove it off; the cause — its decision. */
  | {
      type: 'beast_struck';
      villager: number;
      sex: Sex;
      species: string;
      killed: boolean;
      x: number;
      y: number;
    };

export type EventType = EventBody['type'];

export type WorldEvent = EventBody & {
  /** Sequential id from 1; also the event's place in the journal. */
  id: number;
  /** Tick at which it happened. */
  tick: number;
  cause: Cause;
};

/**
 * Routine events (step 2.10, ADR-044): the rhythm of the world and of everyday life — the time of
 * day, seasons, fireflies, the weather, meals, stores, talks without a quarrel, visits to graves,
 * longing for company and leisure and want of sleep (a faint stays: it is an event of its own).
 * They are kept whole for `journal.keepYears` full years (the feed, the debug scenes, the systems of
 * the tick read them fresh), then only their number per year stays — in `digest`. Everything else
 * — the events of life (arrivals, unions, births, deaths, burials, quarrels, needs that ran out…) —
 * is kept for ever: the chronicle, the family tree and the biographies are made of them.
 */
export const ROUTINE_EVENTS = [
  'phase_started',
  'season_started',
  'fireflies_rose',
  'fireflies_gone',
  'weather_changed',
  'food_found',
  'food_stored',
  'villagers_talked',
  'grave_visited',
  'need_ran_out',
  'item_crafted',
  'gear_worn',
] as const satisfies readonly EventType[];
export type RoutineEvent = (typeof ROUTINE_EVENTS)[number];

const ROUTINE_INDEX: ReadonlyMap<EventType, number> = new Map(
  ROUTINE_EVENTS.map((type, index) => [type, index]),
);

/**
 * Is the event routine — folded into the digest after a while? A quarrel is not (GDD §8.7); a need
 * that ran out is, unless it can kill (hunger, thirst, cold).
 */
export function isRoutine(event: WorldEvent): boolean {
  if (event.type === 'villagers_talked') return !event.quarrel;
  // Hunger, thirst and cold that ran out may lead to death (its cause): kept.
  if (event.type === 'need_ran_out') {
    return event.need === 'social' || event.need === 'leisure' || event.need === 'sleep';
  }
  // Step 3.1: the first thing of its kind is kept for the chronicle.
  if (event.type === 'item_crafted') return !event.first;
  return ROUTINE_INDEX.has(event.type);
}

/** How many routine events of each type a year had (counts in the order of `ROUTINE_EVENTS`). */
export interface YearDigest {
  year: number;
  counts: number[];
}

export interface EventJournal {
  /** The events in order of occurrence: all of life, the routine ones of the last years. */
  list: WorldEvent[];
  nextId: number;
  /** Step 2.10: the routine events folded away, counted by year (oldest first). */
  digest: YearDigest[];
}

export function createJournal(): EventJournal {
  return { list: [], nextId: 1, digest: [] };
}

/**
 * Fold the routine events of the years before `beforeYear` into the digest (step 2.10): they leave
 * the list, their number per year stays. The ids of the rest do not change. Returns how many left.
 */
export function foldRoutine(journal: EventJournal, beforeYear: number): number {
  const before = (beforeYear - 1) * TICKS_PER_YEAR;
  const kept: WorldEvent[] = [];
  let folded = 0;
  for (const event of journal.list) {
    if (event.tick >= before || !isRoutine(event)) {
      kept.push(event);
      continue;
    }
    const year = Math.floor(event.tick / TICKS_PER_YEAR) + 1;
    let digest = journal.digest.at(-1);
    if (digest === undefined || digest.year < year) {
      digest = { year, counts: ROUTINE_EVENTS.map(() => 0) };
      journal.digest.push(digest);
    } else if (digest.year > year) {
      digest = journal.digest.find((d) => d.year === year)!;
    }
    digest.counts[ROUTINE_INDEX.get(event.type)!]! += 1;
    folded++;
  }
  if (folded > 0) journal.list = kept;
  return folded;
}

/** How many routine events of `type` the journal had in all: folded and still listed. */
export function routineCount(journal: EventJournal, type: RoutineEvent): number {
  const index = ROUTINE_INDEX.get(type)!;
  let count = 0;
  for (const digest of journal.digest) count += digest.counts[index]!;
  for (const event of journal.list) if (event.type === type) count++;
  return count;
}

/**
 * The system (step 2.10): at the start of every year the routine events older than
 * `journal.keepYears` full years are folded into the digest — the save no longer grows with them.
 */
export const journalSystem: System = {
  id: 'journal',
  step(world) {
    if (world.tick % TICKS_PER_YEAR !== 0) return;
    const year = world.tick / TICKS_PER_YEAR + 1;
    foldRoutine(world.events, year - DATA.balance.journal.keepYears);
  },
};

/** Record an event at the current tick and return it. */
export function emit(world: World, body: EventBody, cause: Cause): WorldEvent {
  const event = { ...body, id: world.events.nextId, tick: world.tick, cause } as WorldEvent;
  world.events.nextId += 1;
  world.events.list.push(event);
  return event;
}

/**
 * The index in `list` of the first event whose id is `id` or greater (`list.length` — none). Ids
 * grow along the list, but the routine ones of old years are folded away (step 2.10): a search
 * by halves.
 */
export function indexOfEvent(list: readonly WorldEvent[], id: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (list[middle]!.id < id) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Event by id, or undefined (also if it was routine and folded into the digest). */
export function findEvent(world: World, id: number): WorldEvent | undefined {
  const list = world.events.list;
  const event = list[indexOfEvent(list, id)];
  return event?.id === id ? event : undefined;
}

/** Events recorded at the current tick of type `type`, in order. */
export function eventsThisTick<T extends EventType>(
  world: World,
  type: T,
): Extract<WorldEvent, { type: T }>[] {
  const found: Extract<WorldEvent, { type: T }>[] = [];
  const list = world.events.list;
  for (let i = list.length - 1; i >= 0; i--) {
    const event = list[i]!;
    if (event.tick !== world.tick) break;
    if (event.type === type) found.unshift(event as Extract<WorldEvent, { type: T }>);
  }
  return found;
}
