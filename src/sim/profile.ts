/**
 * A villager's profile (step 2.1, GDD §4.1): its name, age, birth, kin and the memory of the
 * significant events of its life — what its card shows and, later, its biography (GDD §11.4).
 *
 * - The name — ./names.ts, from the stream `profiles`; not repeated among the living.
 * - The age goes with the calendar: whole years since the tick of birth. The first pair is born
 *   before the world (a negative tick): young adults of `life.firstPairAge`, each with its own
 *   birthday somewhere in the year.
 * - Kin by ids: mother, father, spouse, children. The first pair has no known parents (it came at
 *   the creation of the world); unions and children come with step 2.3.
 * - Memory: the last `life.memorySize` significant events (GDD §4.1: 5–10). Significant are the
 *   rare events that change a life or are remembered for ever (`MEMORABLE` below): coming to the
 *   world, lighting the first fire of the camp, fainting from want of sleep, nearly dying of
 *   hunger, thirst or cold (health below `life.nearDeathHealth`), the death of a relative or of an
 *   acquaintance (step 2.2: of someone one knew — ./social.ts); step 2.3 — beginning to live with
 *   someone, the birth of one's child, one's own birth.
 *   The everyday — eating (even for the first time), drinking, sleeping, work, the weather, a need
 *   at zero — is not remembered.
 *
 * Memories come from the journal of events: the system `memories` reads the events of the tick
 * after every other system (src/sim/world.ts, SYSTEMS) and gives each memorable one to whom it
 * concerns. A memory keeps what its card needs (the name of the dead…), so that it outlives the
 * journal (step 2.10 decides what the journal keeps), and the id of its event — the cause.
 */
import { DATA } from '../data/index.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import type { DeathReason, WorldEvent } from './events.ts';
import { pickName } from './names.ts';
import type { Deadly } from './needs.ts';
import type { Tile } from './path.ts';
import { intRange } from './rng.ts';
import { forget, knows } from './social.ts';
import type { Sex, Villager } from './villagers.ts';
import type { System, World } from './world.ts';

/** A memory of a villager: an event of its life, when, and the journal event it came from. */
export type Memory = {
  tick: number;
  event: number;
} /** It came to the world (the first pair: at its creation). */ & (
  | { kind: 'arrived' }
  /** It lit the first fire of the camp. */
  | { kind: 'first_fire' }
  /** It fell from want of sleep. */
  | { kind: 'fainted' }
  /** It nearly died: health fell below `life.nearDeathHealth` while `need` was at zero. */
  | { kind: 'near_death'; need: Deadly }
  /** Another villager died: who (its name and sex — it is gone from the world) and of what. */
  | { kind: 'loss'; villager: number; name: string; sex: Sex; reason: DeathReason }
  /** It began to live with `villager` (step 2.3): the spouse's name and sex. */
  | { kind: 'union'; villager: number; name: string; sex: Sex }
  /** Its child was born (step 2.3): who, with its name and sex. */
  | { kind: 'child'; villager: number; name: string; sex: Sex }
  /** It was born (step 2.3) — the first memory of one born in the world. */
  | { kind: 'born' }
  /** A beast wounded it (step 3.9). */
  | { kind: 'mauled'; species: string }
  /** It killed a beast or drove it off (step 3.9). */
  | { kind: 'slayer'; species: string; killed: boolean }
);

export type MemoryKind = Memory['kind'];

/** The profile of a newcomer: everything of it but the body, the needs and the mind. */
export interface Profile {
  name: string;
  born: number;
  birthplace: Tile;
  mother: number | null;
  father: number | null;
  spouse: number | null;
  children: number[];
  memories: Memory[];
  /** Its generation (step 2.9, ./kinship.ts): one who came from outside — 1, a child — the elder parent's + 1. */
  generation: number;
  /** The tick it came to the world from outside (the first pair — 0, a wanderer — step 2.9); null — born in it. */
  came: number | null;
}

/**
 * The profile of one who comes to the world from outside on `tile`: a name not worn by `living`, a
 * young adult's age (`ages`, years), no known parents, the first generation. The first pair (at the
 * creation) draws from the stream `profiles`, a wanderer (step 2.9) — from `rng`.
 */
export function firstComer(
  world: World,
  sex: Sex,
  tile: Tile,
  living: readonly Villager[],
  rng = world.rng.profiles,
  ages: { min: number; max: number } = DATA.balance.life.firstPairAge,
): Profile {
  const name = pickName(rng, sex, new Set(living.map((villager) => villager.name)));
  const { min, max } = ages;
  const years = intRange(rng, min, max);
  // Its birthday — any tick of the year: at the creation it is `years` old exactly.
  const sinceBirthday = intRange(rng, 0, TICKS_PER_YEAR - 1);
  return {
    name,
    born: world.tick - years * TICKS_PER_YEAR - sinceBirthday,
    birthplace: { ...tile },
    mother: null,
    father: null,
    spouse: null,
    children: [],
    memories: [],
    generation: 1,
    came: world.tick,
  };
}

/** Whole years of life at `tick`. */
export function ageOf(villager: Pick<Villager, 'born'>, tick: number): number {
  return Math.floor((tick - villager.born) / TICKS_PER_YEAR);
}

/** Did it come to the world from nowhere (the first pair, later — wanderers) rather than be born in it? */
export function cameFromOutside(villager: Pick<Villager, 'mother' | 'father'>): boolean {
  return villager.mother === null && villager.father === null;
}

/** Add a memory to the villager's; it keeps the last `life.memorySize`. */
export function addMemory(villager: Villager, memory: Memory): void {
  villager.memories.push(memory);
  const extra = villager.memories.length - DATA.balance.life.memorySize;
  if (extra > 0) villager.memories.splice(0, extra);
}

/**
 * Whom an event is memorable for — a villager by id; `null` — everyone alive; `close` — the kin and
 * the acquaintances of that villager (step 2.2: a death) — and what they remember.
 */
type Remembered = { who: number | null; close?: number; memory: Memory };

/** A villager's name and sex for a memory of it; a stranger to the world — by the id. */
function whoIs(world: World, id: number): { name: string; sex: Sex } {
  const villager = world.villagers.list.find((v) => v.id === id);
  return villager ? { name: villager.name, sex: villager.sex } : { name: `#${id}`, sex: 'male' };
}

/** Is `id` kin of the villager: mother, father, spouse, child? */
export function isKin(villager: Villager, id: number): boolean {
  return (
    villager.mother === id ||
    villager.father === id ||
    villager.spouse === id ||
    villager.children.includes(id)
  );
}

/**
 * The rule of memory: which events of the journal are significant and for whom (see the comment
 * at the top; step 2.3 — a union for both, a birth for the parents and the child). Everything else
 * returns nothing. `world` gives the names of the living an event names by id.
 */
export function memorable(event: WorldEvent, world: World): Remembered[] {
  const at = { tick: event.tick, event: event.id };
  switch (event.type) {
    case 'villager_arrived':
      return [{ who: event.villager, memory: { ...at, kind: 'arrived' } }];
    case 'fire_lit':
      return event.first ? [{ who: event.villager, memory: { ...at, kind: 'first_fire' } }] : [];
    case 'villager_fainted':
      return [{ who: event.villager, memory: { ...at, kind: 'fainted' } }];
    case 'villager_nearly_died':
      return [{ who: event.villager, memory: { ...at, kind: 'near_death', need: event.need } }];
    case 'villagers_united':
      return [
        [event.villager, event.other],
        [event.other, event.villager],
      ].map(([who, whom]) => ({
        who: who!,
        memory: { ...at, kind: 'union', villager: whom!, ...whoIs(world, whom!) },
      }));
    case 'villager_born': {
      const child = { villager: event.villager, name: event.name, sex: event.sex };
      return [
        { who: event.villager, memory: { ...at, kind: 'born' } },
        { who: event.mother, memory: { ...at, kind: 'child', ...child } },
        { who: event.father, memory: { ...at, kind: 'child', ...child } },
      ];
    }
    case 'villager_mauled':
      if (event.again) return [];
      return [{ who: event.villager, memory: { ...at, kind: 'mauled', species: event.species } }];
    case 'beast_struck': {
      const { species, killed } = event;
      return [{ who: event.villager, memory: { ...at, kind: 'slayer', species, killed } }];
    }
    case 'villager_died':
      return [
        {
          who: null,
          close: event.villager,
          memory: {
            ...at,
            kind: 'loss',
            villager: event.villager,
            name: event.name,
            sex: event.sex,
            reason: event.reason,
          },
        },
      ];
    default:
      return [];
  }
}

/** Give the memorable events of the current tick to those they concern. */
export function recallTick(world: World): void {
  const list = world.events.list;
  let first = list.length;
  while (first > 0 && list[first - 1]!.tick === world.tick) first--;
  for (let i = first; i < list.length; i++) {
    for (const remembered of memorable(list[i]!, world)) {
      const { who, close } = remembered;
      for (const villager of world.villagers.list) {
        if (who !== null && villager.id !== who) continue;
        // Step 2.2: a death is remembered by the kin and the acquaintances only.
        if (close !== undefined && !isKin(villager, close) && !knows(world, villager.id, close)) {
          continue;
        }
        // The dead are gone from the list; one does not mourn oneself.
        addMemory(villager, { ...remembered.memory });
      }
    }
  }
  // Once mourned, the relations of the dead are forgotten (./social.ts).
  for (let i = first; i < list.length; i++) {
    const event = list[i]!;
    if (event.type === 'villager_died') forget(world, event.villager);
  }
}

export const memoriesSystem: System = {
  id: 'memories',
  step: recallTick,
};
