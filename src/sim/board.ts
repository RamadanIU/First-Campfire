/**
 * The board of needs (step 3.2, GDD §2.3, level 3 of the mind): the settlement knows what it lacks,
 * and people take to it.
 *
 *   - A need (data/board.json; how it is counted — ./boardNeeds.ts): how much there is and how much
 *     is wanted, how much is on its way (`coming` — the tasks taken), why nothing can be done about it
 *     now (`blocked`: nuts are not ripe yet).
 *   - Its priority is elemental, as there is no leader yet: the sum of the complaints of the
 *     villagers (`voice` of the need — the cold ask for wood louder). The louder it is, the more its
 *     work is worth to the mind, between `worth.least` and `worth.most` of the need.
 *   - Counted at dawn and after every change that matters (`stir`: a task taken, done or given up,
 *     wood taken for the fire) — not by everyone at every moment of thought.
 *   - A task: a villager with nothing better to do asks the board (`askBoard`, called by ./minds.ts as
 *     one more option of the choice, so its own needs win over it as over any work). The board hands
 *     out the work of the loudest need that suits the villager — by its skill, character and the
 *     way there; the search of the map is made once, now. A free neighbour the work suits better is
 *     let ahead (`outbid`).
 *   - The booking lives in the villager itself (`villager.task`) and only as long as its plan: a
 *     plan broken off, done or failed, a death — and the task is free again, there is nothing to
 *     clean up. What is booked is counted as `coming`, so two do not go for the same.
 *   - Every task remembers the need it is for and how things stood: the answer to «why?» — for the
 *     window «Нужды поселения», the card of the villager and the causes of events (`workCause`).
 *
 * How to add a need: docs/ARCHITECTURE.md, «Доска нужд». Plain data, no randomness of its own.
 */
import { DATA } from '../data/index.ts';
import type { WorkActivity } from '../data/tables.ts';
import { NEED_WORK } from './boardNeeds.ts';
import type { Craftwork } from './craft.ts';
import type { Cause } from './events.ts';
import { workFactor } from './family.ts';
import {
  availability,
  type Considered,
  character,
  type Found,
  reachFor,
  type Scout,
  woodShort,
} from './minds.ts';
import { straightWay } from './path.ts';
import { ageOf } from './profile.ts';
import { skillFor, skillOf } from './skills.ts';
import type { Villager, WalkPurpose } from './villagers.ts';
import type { System, World } from './world.ts';

/** Why nothing can be done about a need now: out of season, no dry wood lies about, wood goes first, no fire, no place to build. */
export const BLOCKED = ['season', 'no_wood', 'wood_first', 'no_fire', 'no_place'] as const;
export type Blocked = (typeof BLOCKED)[number];

/** How a need stands (in the units of the need: branches, handfuls, things). */
export interface Tally {
  have: number;
  want: number;
  /** On its way: the tasks taken. */
  coming: number;
  blocked: Blocked | null;
}

/** A need on the board, as last counted. */
export interface NeedState extends Tally {
  /** Id of data/board.json. */
  id: string;
  /** The tick it began to be short; −1 — there is enough. */
  since: number;
  /** The sum of the complaints. */
  priority: number;
  /** How many complain. */
  voices: number;
}

export interface Board {
  /** The tick of the last count; −1 — not yet. */
  counted: number;
  /** Something has changed since: count again. */
  stale: boolean;
  /** Every need of data/board.json, in the order of the file. */
  needs: NeedState[];
  /** How many tasks of each need were carried out and given up, since the creation. */
  done: Record<string, number>;
  dropped: Record<string, number>;
}

/** A task taken from the board by a villager (`villager.task`): what for and how much. */
export interface Task {
  /** The need it is for, id of data/board.json. */
  need: string;
  since: number;
  /** How much it will bring, in the units of the need. */
  count: number;
  /** What it brings or makes (data/resources.json); null — not known yet (scouting). */
  resource: string | null;
  /** Is it for the villager's own use (a tool it lacks)? */
  own: boolean;
  /** How the need stood when the task was taken: the reason of it. */
  have: number;
  want: number;
  voices: number;
}

/** What a villager could do about a need, before the map is searched. */
export interface Job {
  activity: WorkActivity;
  count: number;
  resource: string | null;
  own: boolean;
  /** For the need of tools (./craft.ts). */
  craft: Craftwork | null;
}

/** Where the work is, found on the map; `activity` — another than the job's (scouting for food to pick). */
export interface Spot {
  found: Found;
  /** What one walks there for (./villagers.ts). */
  purpose: WalkPurpose;
  /** The context: 1; less — it would last into the evening; 0 — not now. */
  context: number;
  activity?: WorkActivity;
}

/** What the code of a need knows about it (./boardNeeds.ts, by the id of data/board.json). */
export interface NeedWork {
  count(world: World): Tally;
  /** How loudly `villager` complains, 0 — not at all; `lack` — the share that is short, 0…1. */
  voice(world: World, villager: Villager, lack: number): number;
  /** What `villager` could do about it now; null — nothing. No search of the map. */
  offer(world: World, villager: Villager, need: NeedState): Job | null;
  /** The nearest place of that work within `maxCost`, one search of the map; null — none. */
  place(world: World, villager: Villager, job: Job, maxCost: number): Spot | null;
  /** Not asked again after an answer in vain for so many ticks; default — `ai.workRetryTicks`. */
  retry?: number;
}

/** A choice of work from the board, for ./minds.ts. */
export type Work = {
  kind: Exclude<WorkActivity, 'scout'>;
  utility: number;
  task: Task;
  purpose: WalkPurpose;
} & Found;

export function createBoard(): Board {
  const { records } = DATA.board;
  const none = () => Object.fromEntries(records.map(({ id }) => [id, 0]));
  return {
    counted: -1,
    stale: true,
    needs: records.map(({ id }) => ({
      id,
      since: -1,
      have: 0,
      want: 0,
      coming: 0,
      blocked: null,
      priority: 0,
      voices: 0,
    })),
    done: none(),
    dropped: none(),
  };
}

/** Something the board counts has changed: it is counted again before the next tick of the villagers. */
export function stir(world: World): void {
  world.board.stale = true;
}

/** How much is still to be done about a need: short and not on its way. */
export function leftOf(need: Tally): number {
  return Math.max(0, need.want - need.have - need.coming);
}

/** Is there work to take on this need now? */
export function isOpen(need: Tally): boolean {
  return need.blocked === null && leftOf(need) > 0;
}

/** The need of the board by its id. */
export function needOf(world: World, id: string): NeedState {
  return world.board.needs.find((need) => need.id === id)!;
}

/** How much the tasks taken for need `id` will bring: what is in the hands on the way home, else what was booked. */
export function booked(world: World, id: string): number {
  let sum = 0;
  for (const { task, load, plan } of world.villagers.list) {
    if (task === null || task.need !== id) continue;
    sum +=
      load && load.resource === task.resource && !plan.steps.includes('gather')
        ? load.count
        : task.count;
  }
  return sum;
}

/** Those who have a voice: everyone but infants in arms. */
function speakers(world: World): Villager[] {
  return world.villagers.list.filter((villager) => villager.action.kind !== 'carried');
}

/** Count every need and the complaints about it. */
export function countNeeds(world: World): void {
  const { board } = world;
  const people = speakers(world);
  for (const need of board.needs) {
    const work = NEED_WORK[need.id]!;
    Object.assign(need, work.count(world));
    const short = Math.max(0, need.want - need.have);
    if (short === 0) need.since = -1;
    else if (need.since < 0) need.since = world.tick;
    need.priority = 0;
    need.voices = 0;
    if (short === 0) continue;
    for (const villager of people) {
      const voice = work.voice(world, villager, short / need.want);
      need.priority += voice;
      if (voice > 0) need.voices += 1;
    }
  }
  board.counted = world.tick;
  board.stale = false;
}

/** How loud a need is, 0…1: the complaints for every one who could complain. */
export function loudness(world: World, need: NeedState): number {
  return Math.min(1, need.priority / Math.max(1, world.villagers.list.length));
}

/** A child or a teen: it takes to any work it can, and nobody sends it away. */
function isLearner(world: World, villager: Villager): boolean {
  return ageOf(villager, world.tick) < DATA.balance.life.adultAge;
}

/** The best skill `id` among the grown-ups. */
function bestSkill(world: World, id: string): number {
  let best = 0;
  for (const villager of world.villagers.list) {
    if (!isLearner(world, villager)) best = Math.max(best, skillOf(villager, id));
  }
  return best;
}

/** How the work suits the villager: its character (GDD §4.5), its skill (`board.skillWeight`), its body. */
function fitOf(world: World, villager: Villager, activity: WorkActivity): number {
  const able = workFactor(world, villager, activity);
  if (able === 0) return 0;
  const skill = skillFor(activity);
  let skilled = 0;
  if (skill !== null) {
    const own = skillOf(villager, skill.id);
    // One who still learns is not the worse for it — and the more eager, the more there is to learn
    // from the best of the grown-ups (GDD §4.6).
    skilled = isLearner(world, villager)
      ? Math.max(0, bestSkill(world, skill.id) - own) / 100
      : (own - 50) / 100;
  }
  return (
    able *
    character(world, villager, activity) *
    Math.max(0, 1 + DATA.balance.board.skillWeight * skilled)
  );
}

/** What the work `activity` on `need` is worth to `villager`, before the way there. */
function worthOf(
  world: World,
  villager: Villager,
  need: NeedState,
  activity: WorkActivity,
  own: boolean,
) {
  const def = DATA.board.get(need.id);
  const { least, most } = def.worth;
  const factor = def.work.find((entry) => entry.activity === activity)?.factor ?? 0;
  const loud = own ? 1 : loudness(world, need);
  return (least + (most - least) * loud) * factor * fitOf(world, villager, activity);
}

/** Does `villager` turn to common work now: not one who longs for company or a rest of the soul. */
function isWilling(world: World, villager: Villager): boolean {
  const { social, leisure } = villager.needs;
  return Math.min(social, leisure) >= DATA.balance.board.spiritLeft || woodShort(world);
}

/** Did the villager get an answer in vain about need `id` not long ago? */
function isDeclined(world: World, villager: Villager, id: string): boolean {
  return (villager.declined[id] ?? 0) > world.tick;
}

/** Not asked about need `id` for `ticks` — or till the next dawn, when the board is counted anew. */
function decline(world: World, villager: Villager, id: string, ticks: number): void {
  const { ticksPerDay } = DATA.balance.time;
  const dawn = world.tick - (world.tick % ticksPerDay) + ticksPerDay;
  villager.declined[id] = Math.min(world.tick + ticks, dawn);
}

/** Is `other` free to take a task this very moment: up, at rest, willing and not in vain lately? */
function isFreeHand(world: World, other: Villager, id: string): boolean {
  return (
    other.plan.activity === 'rest' &&
    (other.action.kind === 'idle' || other.action.kind === 'walk') &&
    !isDeclined(world, other, id) &&
    isWilling(world, other)
  );
}

/** Are there enough free hands the job at `goal` suits better (`board.outbid`) to do all that is left? */
function outbid(
  world: World,
  villager: Villager,
  need: NeedState,
  job: Job,
  found: Found,
): boolean {
  if (job.own || isLearner(world, villager)) return false;
  const bid = (one: Villager) =>
    fitOf(world, one, job.activity) * availability(straightWay(one, found.goal));
  const mine = bid(villager) * DATA.balance.board.outbid;
  let hands = Math.ceil(leftOf(need) / Math.max(1, job.count));
  for (const other of world.villagers.list) {
    if (other === villager || !isFreeHand(world, other, need.id) || bid(other) <= mine) continue;
    if (NEED_WORK[need.id]!.offer(world, other, need) === null) continue;
    hands -= 1;
    if (hands <= 0) return true;
  }
  return false;
}

/**
 * The villager asks the board for work: the loudest need worth more than `bar`, the best the mind has
 * found so far or the hold of the plan under way (`firm` — the latter: then nothing is remembered as
 * in vain for long). `roll` — the jitter of the choice. Null — nothing for it now.
 */
export function askBoard(
  world: World,
  villager: Villager,
  roll: number,
  bar: number,
  firm: boolean,
  note: (entry: Omit<Considered, 'current'>) => void,
): Work | Scout | null {
  const { thinkTicks, workRetryTicks } = DATA.balance.ai;
  if (!isWilling(world, villager)) return null;
  const open = world.board.needs
    .filter((need) => isOpen(need) && !isDeclined(world, villager, need.id))
    .map((need) => {
      const { work } = DATA.board.get(need.id);
      // The upper bound: its best activity, for its own use.
      const top = Math.max(
        ...work.map((entry) => worthOf(world, villager, need, entry.activity, true)),
      );
      return { need, top: top * roll, first: work[0]!.activity };
    })
    .sort((a, b) => b.top - a.top);
  let best: Work | Scout | null = null;
  for (const { need, top, first } of open) {
    const beat = Math.max(bar, best?.utility ?? 0);
    if (top <= beat) {
      if (top > 0) note({ kind: first, utility: top, searched: false, nowhere: false });
      continue;
    }
    const work = NEED_WORK[need.id]!;
    const patience = firm ? 3 * thinkTicks : (work.retry ?? workRetryTicks);
    const job = work.offer(world, villager, need);
    const worth = job ? worthOf(world, villager, need, job.activity, job.own) * roll : 0;
    if (!job || worth <= beat) {
      note({
        kind: job?.activity ?? first,
        utility: worth,
        searched: false,
        nowhere: job === null,
      });
      decline(world, villager, need.id, job === null ? patience : thinkTicks);
      continue;
    }
    const spot = work.place(world, villager, job, reachFor(worth, beat));
    const activity = spot?.activity ?? job.activity;
    const share =
      activity === job.activity
        ? 1
        : worthOf(world, villager, need, activity, job.own) /
          worthOf(world, villager, need, job.activity, job.own);
    const utility = spot ? worth * share * availability(spot.found.cost) * spot.context : 0;
    note({ kind: activity, utility, searched: true, nowhere: spot === null });
    if (!spot || utility <= beat) {
      decline(world, villager, need.id, patience);
      continue;
    }
    if (outbid(world, villager, need, job, spot.found)) {
      decline(world, villager, need.id, 2 * thinkTicks);
      continue;
    }
    const { have, want, voices } = need;
    const { purpose, found } = spot;
    const task: Task = {
      need: need.id,
      since: world.tick,
      count: job.count,
      resource: job.resource,
      own: job.own,
      have,
      want,
      voices,
    };
    best =
      activity === 'scout'
        ? { kind: activity, need: 'food', utility, task, ...found }
        : { kind: activity, utility, task, purpose, ...found };
  }
  return best;
}

/** Is there work on the board `villager` could take now — and has not just looked for in vain? */
export function hasWorkFor(world: World, villager: Villager): boolean {
  return (
    isWilling(world, villager) &&
    world.board.needs.some(
      (need) =>
        isOpen(need) &&
        !isDeclined(world, villager, need.id) &&
        NEED_WORK[need.id]!.offer(world, villager, need) !== null,
    )
  );
}

/** The villager takes `task`: it is booked at once — whoever asks next sees less left. */
export function bookTask(world: World, villager: Villager, task: Task): void {
  villager.task = task;
  needOf(world, task.need).coming += task.count;
  stir(world);
}

/**
 * The villager's plan is over: its task, if any, is done or free again. One it failed at (the bush was
 * bare, no way to the pile) it does not take again at once.
 */
export function releaseTask(
  world: World,
  villager: Villager,
  how: 'done' | 'failed' | 'dropped',
): void {
  const { task } = villager;
  if (task === null) return;
  const { board } = world;
  const counts = how === 'done' ? board.done : board.dropped;
  counts[task.need] = (counts[task.need] ?? 0) + 1;
  if (how === 'failed') decline(world, villager, task.need, DATA.balance.ai.workRetryTicks);
  villager.task = null;
  stir(world);
}

/** The cause of an event of the villager's work: its decision — and the need of the settlement behind it. */
export function workCause(villager: Villager): Cause {
  const { task, plan } = villager;
  const cause = { kind: 'decision', villager: villager.id, activity: plan.activity } as const;
  return task === null ? cause : { ...cause, need: task.need };
}

/** The system: before the villagers act, at dawn and after a change, the needs are counted. */
export const boardSystem: System = {
  id: 'board',
  step(world) {
    const dawn = world.tick % DATA.balance.time.ticksPerDay === 0;
    if (dawn || world.board.stale) countNeeds(world);
  },
};
