/**
 * What the window «Нужды поселения» shows (step 3.2), read from the board (src/sim/board.ts): the
 * needs that are not met — the most urgent first, with who works on them and why nothing can be done
 * now — those that are met, and what everyone is busy with. No page here: ./needs.ts draws it.
 */
import { DATA } from '../data/index.ts';
import { type Blocked, loudness, type NeedState, needOf } from '../sim/board.ts';
import type { Villager } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';

/**
 * How urgent a need is: `urgent`, `needed`, `later` — by the complaints; `waits` — nothing can be done
 * about it yet; `met` — there is enough; `idle` — nobody needs it now (wood for the winter in spring).
 */
export type Urgency = 'urgent' | 'needed' | 'later' | 'waits' | 'met' | 'idle';

export interface NeedView {
  id: string;
  urgency: Urgency;
  have: number;
  want: number;
  /** On its way, no more than is short. */
  coming: number;
  blocked: Blocked | null;
  /** How many complain and of how many. */
  voices: number;
  people: number;
  /** Since when it is short, −1 — it is not. */
  since: number;
  /** Ids of those at work on it. */
  workers: number[];
}

/** Loudness from which a need is urgent and needed. */
const URGENT = 0.6;
const NEEDED = 0.3;
/** So many things lying about are a need, fewer can wait. */
const MANY_LEFT = 4;

const ORDER: readonly Urgency[] = ['urgent', 'needed', 'later', 'waits', 'met', 'idle'];

function urgencyOf(world: World, need: NeedState): Urgency {
  if (need.want === 0) return 'idle';
  if (need.have >= need.want) return 'met';
  // No dry wood about does not make the need any less pressing.
  if (need.blocked !== null && need.blocked !== 'no_wood') return 'waits';
  // A thing or two lying about is no trouble, however many mention it.
  if (DATA.board.get(need.id).shows === 'left') return need.want >= MANY_LEFT ? 'needed' : 'later';
  const loud = loudness(world, need);
  return loud >= URGENT ? 'urgent' : loud >= NEEDED ? 'needed' : 'later';
}

/** The needs of the board, the most urgent first; the same — the louder, then as in the data. */
export function needsView(world: World): NeedView[] {
  const { list } = world.villagers;
  const people = list.filter(({ action }) => action.kind !== 'carried').length;
  return DATA.board.records
    .map(({ id }) => {
      const need = needOf(world, id);
      const { have, want, blocked, voices, since } = need;
      return {
        view: {
          id,
          urgency: urgencyOf(world, need),
          have: Math.min(have, want),
          want,
          coming: Math.min(need.coming, Math.max(0, want - have)),
          blocked,
          voices,
          people,
          since,
          workers: list.filter(({ task }) => task?.need === id).map((villager) => villager.id),
        },
        loud: loudness(world, need),
      };
    })
    .sort(
      (a, b) =>
        ORDER.indexOf(a.view.urgency) - ORDER.indexOf(b.view.urgency) || b.loud - a.loud || 0,
    )
    .map(({ view }) => view);
}

/** Who is up and about first: at work for the settlement, then the rest, in the order they came. */
export function busyList(world: World): Villager[] {
  const { list } = world.villagers;
  return [...list.filter(({ task }) => task), ...list.filter(({ task }) => !task)].filter(
    ({ action }) => action.kind !== 'carried',
  );
}
