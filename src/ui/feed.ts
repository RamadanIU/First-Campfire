/**
 * The observer's event feed (step 1.6, GDD §11.4 «Летопись» in its first form): the latest
 * significant events of the world's journal, told for a viewer, each with the place it happened —
 * a click on a line flies the camera there.
 *
 * Significant for now: people came (the creation of the world), a villager starves or thirsts,
 * faints from want of sleep, nearly dies (step 2.1), dies — with the reason; two begin to live
 * together, a woman is with child, a child is born (step 2.3); two quarrel, a trait of a child's
 * character forms (step 2.6); one who died is buried (step 2.8); villagers are named
 * by their names (step 2.1); the campfire is lit or goes out (step 1.9). The rest of the journal (the turn of days and
 * seasons, fireflies) is the rhythm of the world, not news.
 *
 * The journal only grows, so the feed reads each event once: `update` goes on from the last event
 * it saw (a loaded world of 200 years is read once, then a few events a day).
 */

import { DATA } from '../data/index.ts';
import { indexOfEvent, type WorldEvent } from '../sim/events.ts';
import type { World } from '../sim/world.ts';
import {
  buildingBegunText,
  buildingFinishedText,
  burialText,
  type FeedWho,
  feedText,
  firstItemText,
  quarrelText,
  skillLevelText,
  traitFormedText,
  unionText,
  wanderersText,
} from './texts.ts';

/** How many lines the feed keeps (the newest first). */
export const FEED_SIZE = 5;

export interface FeedEntry {
  /** Id of the event in the journal. */
  id: number;
  tick: number;
  type: WorldEvent['type'];
  /** The villager it is about (0 — none: the fire went out by itself). */
  villager: number;
  /** The line for the viewer: «Умерла женщина — голод». */
  text: string;
  /**
   * Where it happened (tile); null — the event has no place of its own (a need ran out): the
   * camera flies to the villager, if it is still alive.
   */
  place: { x: number; y: number } | null;
}

export interface Feed {
  /** The latest significant events, the newest first. */
  readonly entries: readonly FeedEntry[];
  /** Read the events added to the journal since the last call; true if the feed changed. */
  update(world: World): boolean;
}

export function createFeed(size = FEED_SIZE): Feed {
  let entries: FeedEntry[] = [];
  /** Id of the next event to read. */
  let next = 1;
  /**
   * Who is who: the sex and name of every villager seen arriving (step 2.1: by name; events of
   * needs and of the fire do not carry them).
   */
  const people = new Map<number, FeedWho>();

  return {
    get entries() {
      return entries;
    },
    update(world) {
      const list = world.events.list;
      if (list.length === 0 || list[list.length - 1]!.id < next) return false;
      // Ids grow along the journal (old routine events are folded away — step 2.10).
      const added: FeedEntry[] = [];
      for (let i = indexOfEvent(list, next); i < list.length; i++) {
        const event = list[i]!;
        const entry = toEntry(event, people);
        if (entry) added.push(entry);
      }
      next = list[list.length - 1]!.id + 1;
      if (added.length === 0) return false;
      entries = [...added.reverse(), ...entries].slice(0, size);
      return true;
    },
  };
}

/** A line of the feed for an event, or null if the event is not for the feed. */
function toEntry(event: WorldEvent, people: Map<number, FeedWho>): FeedEntry | null {
  switch (event.type) {
    case 'villager_arrived':
    case 'villager_died':
    case 'villager_born':
      people.set(event.villager, { sex: event.sex, name: event.name });
      return placed(event, event.villager, feedText(event, people.get(event.villager)));
    case 'villager_conceived':
      return placed(event, event.villager, feedText(event, people.get(event.villager)));
    // Step 2.9: wanderers came out at the edge of the land (the camera goes there).
    case 'wanderers_seen':
      event.villagers.forEach((id, i) => {
        people.set(id, { sex: event.sexes[i] ?? 'male', name: event.names[i] ?? '' });
      });
      return placed(event, event.villagers[0] ?? 0, wanderersText(event.names, event.sexes));
    case 'villagers_united':
      return placed(
        event,
        event.villager,
        unionText(people.get(event.villager), people.get(event.other)),
      );
    // Step 2.6: a talk that turned into a quarrel; a trait formed by a childhood or upbringing.
    case 'villagers_talked':
      return event.quarrel
        ? placed(
            event,
            event.villager,
            quarrelText(people.get(event.villager), people.get(event.other)),
          )
        : null;
    case 'trait_formed':
      return placed(
        event,
        event.villager,
        traitFormedText(
          people.get(event.villager),
          event.sex,
          event.origin,
          event.from,
          DATA.traits.get(event.trait),
        ),
      );
    // Step 2.7: a skill grew to a new level — from «умелец» on (the first levels come to all).
    case 'skill_level':
      return event.level === 'novice' || event.level === 'apprentice'
        ? null
        : placed(
            event,
            event.villager,
            skillLevelText(
              people.get(event.villager),
              event.sex,
              event.level,
              DATA.skills.get(event.skill).nameIn,
              event.kin ?? (event.teacher === null ? null : 'other'),
            ),
          );
    // Step 2.8: a burial — who was buried and who saw it off.
    case 'villager_buried':
      return placed(
        event,
        event.villager,
        burialText(
          people.get(event.villager),
          event.sex,
          event.mourners.map((id) => people.get(id)),
        ),
      );
    // Step 3.1: the first thing of its kind — the rest are everyday work.
    case 'item_crafted':
      return event.first
        ? placed(
            event,
            event.villager,
            firstItemText(
              people.get(event.villager),
              event.sex,
              DATA.recipes.get(event.recipe).first,
            ),
          )
        : null;
    // Step 3.3: a building is begun and finished.
    case 'building_begun': {
      const who = people.get(event.villager);
      const sex = who?.sex ?? 'male';
      return placed(event, event.villager, buildingBegunText(who, sex, event.def));
    }
    case 'building_finished':
      return placed(
        event,
        0,
        buildingFinishedText(
          event.def,
          event.builders.map((id) => people.get(id)),
        ),
      );
    // Step 3.7: the last animal of a species is gone, or strays came again.
    case 'animals_came':
      return placed(event, 0, DATA.animals.get(event.species).came);
    case 'animals_gone':
      return placed(event, 0, DATA.animals.get(event.species).gone);
    // Step 3.9: beasts at the camp or met in the forest, a wound, a beast struck.
    case 'villager_mauled':
      return event.again
        ? null
        : placed(event, event.villager, feedText(event, people.get(event.villager)));
    case 'beasts_came':
    case 'beast_struck':
    case 'villager_fainted':
    case 'villager_nearly_died':
    case 'fire_lit':
      return placed(event, event.villager, feedText(event, people.get(event.villager)));
    case 'fire_out':
      return placed(event, 0, feedText(event, undefined));
    case 'need_ran_out': {
      const text = feedText(event, people.get(event.villager));
      return text === null
        ? null
        : {
            id: event.id,
            tick: event.tick,
            type: event.type,
            villager: event.villager,
            text,
            place: null,
          };
    }
    default:
      return null;
  }
}

/** A line of the feed with the place of its event; null if the event says nothing to the viewer. */
function placed(
  event: WorldEvent & { x: number; y: number },
  villager: number,
  text: string | null,
): FeedEntry | null {
  return text === null
    ? null
    : {
        id: event.id,
        tick: event.tick,
        type: event.type,
        villager,
        text,
        place: { x: event.x, y: event.y },
      };
}
