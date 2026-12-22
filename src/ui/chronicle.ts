/**
 * The chronicle (step 2.10, GDD §11.4, §11.5): the history of the kin told from the journal of
 * events, entry by entry, each with its level of importance — everyday life, notable, epochal —
 * and the place it happened (a click flies the camera there). Firsts — the first fire, the first
 * child, the first death, the first wanderers, the third generation — are milestones, marked in gold.
 *
 * Which event makes which kind of entry is decided here; the level and the words of each kind are
 * data (data/chronicle.json): a template with `{name}`, `{other}`… and `{м|ж}` by the sex of
 * `{name}`. Words that need the language (ages, causes, lists) come from ./texts.ts.
 *
 * Alongside it counts the people by year (the population chart): +1 for the first two and for
 * every one born or come out of the forest, −1 for every death.
 *
 * Only the events of life make the chronicle, and the journal keeps them for ever (ADR-044): a
 * world of a hundred years is read whole. Like the feed (./feed.ts), it reads each event once.
 */

import { DATA } from '../data/index.ts';
import type { ChronicleLevel } from '../data/tables.ts';
import { calendarAt } from '../sim/calendar.ts';
import { indexOfEvent, type WorldEvent } from '../sim/events.ts';
import type { Sex } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';
import {
  BEAST_TEXT,
  BUILT,
  CHRONICLE_WORDS,
  capitalize,
  type FeedWho,
  namesList,
} from './texts.ts';

export interface ChronicleEntry {
  /** Id of the event in the journal. */
  id: number;
  tick: number;
  /** The kind of entry: an id of data/chronicle.json. */
  kind: string;
  level: ChronicleLevel;
  /** A milestone of the kin (GDD §11.5): shown in gold. */
  milestone: boolean;
  text: string;
  /** Who it is about: the first is the main one (0 — none). */
  villager: number;
  /** Where it happened (tile); null — no place of its own. */
  place: { x: number; y: number } | null;
}

/** The people of a year (the population chart). */
export interface YearCount {
  year: number;
  /** Living at the end of the year. */
  people: number;
  born: number;
  died: number;
  /** Came from outside: the first two, wanderers. */
  came: number;
}

export interface Chronicle {
  /** All entries, oldest first. */
  readonly entries: readonly ChronicleEntry[];
  /** The people by year, from year 1 to the last year with an event. */
  readonly years: readonly YearCount[];
  /** Read the events added to the journal since the last call; true if anything was added. */
  update(world: World): boolean;
}

/** The order of levels: a filter shows its level and the ones above. */
export const LEVEL_ORDER: Readonly<Record<ChronicleLevel, number>> = {
  daily: 0,
  notable: 1,
  epochal: 2,
};

/** Entries at the level `least` or above. */
export function entriesFrom(
  entries: readonly ChronicleEntry[],
  least: ChronicleLevel,
): ChronicleEntry[] {
  return entries.filter((entry) => LEVEL_ORDER[entry.level] >= LEVEL_ORDER[least]);
}

/** Every 10 people more than ever before — an entry (GDD §11.5: «сотый житель» later). */
const POPULATION_STEP = 10;

type Words = Partial<Record<string, string>>;

/**
 * Fill a template of data/chronicle.json: `{word}` from `words` (unknown — empty), `{м|ж}` by
 * `sex`. The first letter is made capital.
 */
export function fillTemplate(template: string, sex: Sex | undefined, words: Words): string {
  const text = template.replace(/\{([^{}]*)\}/g, (_, inner: string) => {
    const forms = inner.split('|');
    if (forms.length === 2) return sex === 'female' ? forms[1]! : forms[0]!;
    return words[inner] ?? '';
  });
  return capitalize(text);
}

interface Known extends FeedWho {
  generation: number;
}

export function createChronicle(): Chronicle {
  const entries: ChronicleEntry[] = [];
  const years: YearCount[] = [];
  let next = 1;
  /** Who is who: name, sex, generation (from the events that bring people in). */
  const people = new Map<number, Known>();
  let living = 0;
  let most = 0;
  const firsts = new Set<string>();

  const yearOf = (tick: number): YearCount => {
    const year = calendarAt(tick).year;
    while (years.length < year) {
      years.push({ year: years.length + 1, people: living, born: 0, died: 0, came: 0 });
    }
    return years[year - 1]!;
  };
  const nameOf = (id: number, sex?: Sex) =>
    people.get(id)?.name ?? CHRONICLE_WORDS.someone(sex ?? people.get(id)?.sex);
  /** The first time `key` happens: true once. */
  const first = (key: string) => {
    if (firsts.has(key)) return false;
    firsts.add(key);
    return true;
  };
  const add = (
    event: WorldEvent,
    kind: string,
    villager: number,
    words: Words,
    place: { x: number; y: number } | null = 'x' in event ? { x: event.x, y: event.y } : null,
  ) => {
    const record = DATA.chronicle.get(kind);
    const sex = people.get(villager)?.sex ?? ('sex' in event ? event.sex : undefined);
    entries.push({
      id: event.id,
      tick: event.tick,
      kind,
      level: record.level,
      milestone: record.milestone,
      text: fillTemplate(record.text, sex, { name: nameOf(villager, sex), ...words }),
      villager,
      place,
    });
  };
  const count = (event: WorldEvent, change: number, field: 'born' | 'died' | 'came') => {
    const year = yearOf(event.tick);
    living += change;
    year[field] += 1;
    year.people = living;
    if (living > most) {
      const reached = Math.floor(living / POPULATION_STEP) * POPULATION_STEP;
      if (reached > Math.floor(most / POPULATION_STEP) * POPULATION_STEP && reached > 0) {
        add(event, 'population', 0, { count: CHRONICLE_WORDS.count(reached) });
      }
      most = living;
    }
  };

  const read = (event: WorldEvent) => {
    switch (event.type) {
      case 'villager_arrived': {
        if (event.tick > 0) {
          add(event, 'welcomed', event.villager, {});
          return;
        }
        // The first two: one entry for both.
        people.set(event.villager, { name: event.name, sex: event.sex, generation: 1 });
        const founders = entries.find((entry) => entry.kind === 'founders');
        const names = [...people.values()].map((who) => who.name);
        if (founders) {
          founders.text = fillTemplate(DATA.chronicle.get('founders').text, undefined, {
            names: namesList(names),
          });
        } else {
          add(event, 'founders', event.villager, { names: namesList(names) });
        }
        count(event, 1, 'came');
        return;
      }
      case 'wanderers_seen': {
        event.villagers.forEach((id, i) => {
          people.set(id, {
            name: event.names[i] ?? '',
            sex: event.sexes[i] ?? 'male',
            generation: 1,
          });
        });
        const id = event.villagers[0] ?? 0;
        const names = namesList(event.names);
        if (first('wanderers')) add(event, 'first_wanderers', id, { names });
        else add(event, event.villagers.length === 1 ? 'wanderer' : 'wanderers', id, { names });
        for (const _ of event.villagers) count(event, 1, 'came');
        return;
      }
      case 'item_crafted':
        if (event.first) {
          add(event, 'first_item', event.villager, { item: DATA.recipes.get(event.recipe).first });
        }
        return;
      // Step 3.3: a new roof, the first of its kind — more solemnly.
      case 'building_finished':
        add(event, event.first ? 'first_building' : 'building', event.builders[0] ?? 0, {
          building: BUILT[event.def]?.what ?? event.def,
          builders: namesList(
            event.builders.flatMap((id) => people.get(id)?.name ?? []).slice(0, 4),
          ),
        });
        return;
      case 'fire_lit':
        add(event, event.first ? 'first_fire' : 'fire_lit', event.villager, {});
        return;
      case 'fire_out':
        add(
          event,
          event.cause.kind === 'rule' && event.cause.rule === 'rain' ? 'fire_rain' : 'fire_out',
          0,
          {},
        );
        return;
      case 'need_ran_out':
        if (event.need === 'food' || event.need === 'water' || event.need === 'warmth') {
          add(event, 'need', event.villager, { need: CHRONICLE_WORDS.need(event.need) }, null);
        }
        return;
      case 'villager_fainted':
        add(event, 'fainted', event.villager, {});
        return;
      case 'villager_nearly_died':
        add(event, 'nearly_died', event.villager, {
          need: CHRONICLE_WORDS.nearDeath(event.need),
        });
        return;
      case 'villagers_talked':
        if (event.quarrel) add(event, 'quarrel', event.villager, { other: nameOf(event.other) });
        return;
      case 'villagers_united':
        add(event, 'union', event.villager, { other: nameOf(event.other) });
        return;
      case 'villager_conceived':
        add(event, 'conceived', event.villager, {});
        return;
      case 'villager_born': {
        const generation =
          Math.max(
            people.get(event.mother)?.generation ?? 1,
            people.get(event.father)?.generation ?? 1,
          ) + 1;
        people.set(event.villager, { name: event.name, sex: event.sex, generation });
        const words = {
          parents: CHRONICLE_WORDS.parents(
            people.has(event.mother) ? nameOf(event.mother) : null,
            people.has(event.father) ? nameOf(event.father) : null,
          ),
          note: CHRONICLE_WORDS.note(event.sex, event.twin, event.gifted, event.frail),
        };
        const kind = first('child')
          ? 'first_child'
          : generation === 3 && first('third')
            ? 'first_third'
            : 'born';
        add(event, kind, event.villager, words);
        count(event, 1, 'born');
        return;
      }
      case 'villager_died': {
        if (!people.has(event.villager)) {
          people.set(event.villager, { name: event.name, sex: event.sex, generation: 1 });
        }
        const beast = event.reason === 'wolf' || event.reason === 'bear';
        const kind = first('death') ? 'first_death' : beast ? 'beast_death' : 'died';
        add(event, kind, event.villager, {
          age: CHRONICLE_WORDS.age(event.age),
          reason: CHRONICLE_WORDS.reason(event.reason),
        });
        count(event, -1, 'died');
        return;
      }
      // Step 3.9: beasts.
      case 'beasts_came':
        if (event.villager !== 0) {
          add(event, 'beast_met', event.villager, { animals: BEAST_TEXT.met(event.species) });
        } else {
          const kind = first('beasts') ? 'first_beasts' : 'beasts_came';
          add(event, kind, 0, { animals: BEAST_TEXT.came(event.lit) });
        }
        return;
      case 'villager_mauled':
        if (!event.again) {
          add(event, 'mauled', event.villager, { animals: BEAST_TEXT.attacked(event.species) });
        }
        return;
      case 'beast_struck':
        add(event, event.killed ? 'beast_killed' : 'beast_driven', event.villager, {
          animals: BEAST_TEXT.struck(event.species, event.killed),
        });
        return;
      case 'villager_buried':
        add(event, 'buried', event.villager, {
          mourners: CHRONICLE_WORDS.mourners(
            event.mourners.map((id) => ({
              name: nameOf(id),
              sex: people.get(id)?.sex ?? 'male',
            })),
          ),
        });
        return;
      case 'skill_level':
        if (event.level === 'novice' || event.level === 'apprentice') return;
        add(event, event.level === 'adept' ? 'skill' : 'skill_master', event.villager, {
          level: CHRONICLE_WORDS.level(event.level, event.sex),
          skill: DATA.skills.get(event.skill).nameIn,
        });
        return;
      case 'animals_came':
        add(event, 'animals_came', 0, { animals: DATA.animals.get(event.species).came });
        return;
      case 'animals_gone':
        add(event, 'animals_gone', 0, { animals: DATA.animals.get(event.species).gone });
        return;
      default:
        return;
    }
  };

  return {
    entries,
    years,
    update(world) {
      const list = world.events.list;
      const before = entries.length;
      if (list.length > 0 && list[list.length - 1]!.id >= next) {
        for (let i = indexOfEvent(list, next); i < list.length; i++) read(list[i]!);
        next = list[list.length - 1]!.id + 1;
      }
      // Years without events: the count goes on (the chart reaches today).
      if (world.tick > 0) yearOf(world.tick);
      return entries.length > before;
    },
  };
}

/** Every kind of entry this module makes (tests check them against data/chronicle.json). */
export const CHRONICLE_KINDS = [
  'founders',
  'first_fire',
  'fire_lit',
  'fire_out',
  'fire_rain',
  'need',
  'fainted',
  'nearly_died',
  'quarrel',
  'union',
  'conceived',
  'born',
  'first_child',
  'first_third',
  'died',
  'first_death',
  'buried',
  'wanderer',
  'wanderers',
  'first_wanderers',
  'welcomed',
  'skill',
  'skill_master',
  'population',
  'first_item',
  'building',
  'first_building',
  'animals_came',
  'animals_gone',
  'first_beasts',
  'beasts_came',
  'beast_met',
  'mauled',
  'beast_death',
  'beast_killed',
  'beast_driven',
] as const;
