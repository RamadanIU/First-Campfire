/**
 * Skills (step 2.7, GDD §4.6): what a villager can do and how well, 0…100 — grown by practice,
 * passed from the skilled to those who work beside them.
 *
 *   - The table — data/skills.json: every skill of GDD §4.6, its leading talent (`talent`: the
 *     ceiling and speed of its growth, GDD §4.4), whether it is physical (fades fast in old age) and
 *     the activities of the mind that practise it (`activities`); those no activity practises yet
 *     wait for their systems (`waits`) and stay at 0.
 *   - Practice: every `skills.everyTicks` a villager whose plan is an activity of a skill (and who
 *     is about it — not idle) gains `skills.perDay` per day of it × the speed of its talent
 *     (`skills.talent.rateMin…rateMax`) × its mood (./mood.ts) × its traits' `learning` × a teen's
 *     `skills.teen` (GDD §4.3: ×2) × a teacher's factor × (1 − skill / ceiling): it slows near the
 *     ceiling of its talent (`skills.talent.ceilingMin…ceilingMax`).
 *   - A teacher (GDD §4.6: ×1.5–2): the most skilled one within `skills.teach.radius` tiles busy
 *     with the same skill, if better by `skills.teach.gap` at least. A child or a teen who does not
 *     work itself but watches such a one learns at `skills.watch` of that.
 *   - Fading: after `skills.decay.graceDays` without practice a skill loses `skills.decay.perYear`
 *     a year; an elder's physical skills — `skills.decay.elder` times faster.
 *   - Effect: work of the skill goes faster (`speed`, ./family.ts `workTicks`), and the skilled fill
 *     their hands from farther around (`reach`, `gatherReach`: they know where to look).
 *   - A new level (novice → apprentice → adept → master → legend, `skills.levels`) is an event of
 *     the journal (`skill_level`): its cause — the villager's activity that taught it.
 *
 * The first comers (18–22 years) already know a little: `skills.start`, of the stream `skills`
 * (the last of RNG_STREAMS: no other system's history moves). The newborn know nothing.
 */
import { DATA } from '../data/index.ts';
import type { MindActivity, SkillDef } from '../data/tables.ts';
import { DAYS_PER_YEAR } from './calendar.ts';
import { emit } from './events.ts';
import { stageOf } from './family.ts';
import type { Genome } from './genetics.ts';
import { moodFactor, moodOf } from './mood.ts';
import { ageOf } from './profile.ts';
import { intRange, type Rng } from './rng.ts';
import { traitFactor } from './traits.ts';
import type { Villager } from './villagers.ts';
import type { System, World } from './world.ts';

/** A skill of a villager. */
export interface Skill {
  /** How well, 0…100. */
  value: number;
  /** The tick it was last practised (or watched); −1 — never. */
  last: number;
  /** Who taught it last (by id), 0 — it learned alone. */
  teacher: number;
}

/** The skills of a villager by the ids of data/skills.json, in the order of the file. */
export type Skills = Record<string, Skill>;

/** Levels of mastery (GDD §4.6), in order. */
export const SKILL_LEVELS = ['novice', 'apprentice', 'adept', 'master', 'legend'] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

/** Skills nobody has learned yet: all at 0. */
export function noSkills(): Skills {
  const skills: Skills = {};
  for (const record of DATA.skills.records) skills[record.id] = { value: 0, last: -1, teacher: 0 };
  return skills;
}

const ACTIVE = DATA.skills.records.filter((record) => record.activities.length > 0);

/** Skills some activity practises now (the others wait for their systems). */
export function activeSkills(): readonly SkillDef[] {
  return ACTIVE;
}

/** Where the talent of a skill stands between its least and its most, 0…1. */
function talentShare(genes: Pick<Genome, 'talents'>, skill: SkillDef): number {
  const { min, max } = DATA.balance.genetics.talents;
  const talent = genes.talents[skill.talent];
  return Math.max(0, Math.min(1, (talent - min) / Math.max(1, max - min)));
}

/** The ceiling of a skill for these genes (GDD §4.4: talents are the ceiling of learning). */
export function ceilingOf(genes: Pick<Genome, 'talents'>, id: string): number {
  const { ceilingMin, ceilingMax } = DATA.balance.skills.talent;
  return ceilingMin + (ceilingMax - ceilingMin) * talentShare(genes, DATA.skills.get(id));
}

/** The speed of learning a skill for these genes (GDD §4.4: …and its speed). */
export function rateOf(genes: Pick<Genome, 'talents'>, id: string): number {
  const { rateMin, rateMax } = DATA.balance.skills.talent;
  return rateMin + (rateMax - rateMin) * talentShare(genes, DATA.skills.get(id));
}

/** The skills of one who came from outside (the first pair): a little of every active one. */
export function firstSkills(rng: Rng, genes: Pick<Genome, 'talents'>): Skills {
  const skills = noSkills();
  const { min, max } = DATA.balance.skills.start;
  for (const record of activeSkills()) {
    const value = Math.min(intRange(rng, min, max), Math.floor(ceilingOf(genes, record.id)));
    skills[record.id] = { value, last: 0, teacher: 0 };
  }
  return skills;
}

/** The level of mastery of a skill's value (GDD §4.6). */
export function levelOf(value: number): SkillLevel {
  const { apprentice, adept, master, legend } = DATA.balance.skills.levels;
  if (value >= legend) return 'legend';
  if (value >= master) return 'master';
  if (value >= adept) return 'adept';
  if (value >= apprentice) return 'apprentice';
  return 'novice';
}

let bySkill: ReadonlyMap<string, SkillDef> | null = null;

/** The skill an activity practises; null — none. */
export function skillFor(activity: string): SkillDef | null {
  if (bySkill === null) {
    const map = new Map<string, SkillDef>();
    for (const record of DATA.skills.records) {
      for (const on of record.activities) if (!map.has(on)) map.set(on, record);
    }
    bySkill = map;
  }
  return bySkill.get(activity) ?? null;
}

/** The value of the villager's skill `id`. */
export function skillOf(villager: Pick<Villager, 'skills'>, id: string): number {
  return villager.skills[id]?.value ?? 0;
}

/** The skill the villager's plan practises, and how good it is at it; null — none. */
function planSkill(villager: Villager): { skill: SkillDef; value: number } | null {
  const skill = skillFor(villager.plan.activity);
  return skill === null ? null : { skill, value: skillOf(villager, skill.id) };
}

/** How fast the work of a skill goes at this value (`skills.speed`, by a straight line). */
export function speedAt(value: number): number {
  const { min, max } = DATA.balance.skills.speed;
  return min + ((max - min) * value) / 100;
}

/** The factor of the villager's skill on the work of its plan now (1 — the plan is no skill's). */
export function skillSpeed(villager: Villager): number {
  const practised = planSkill(villager);
  return practised === null ? 1 : speedAt(practised.value);
}

/** How much farther one this skilled gathers an armful than `tiles` (`skills.reach`, rounded). */
export function reachAt(value: number, tiles: number): number {
  return Math.round((tiles * DATA.balance.skills.reach * value) / 10000);
}

/**
 * How far from where it stands the villager goes on to fill its hands at the work of its plan
 * (step 2.7: `items.gatherTiles`, farther for the skilled — they know where to look).
 */
export function gatherReach(villager: Villager): number {
  const tiles = DATA.balance.items.gatherTiles;
  const practised = planSkill(villager);
  return tiles + (practised === null ? 0 : reachAt(practised.value, tiles));
}

/** Is it about its plan now — not idle, asleep or in arms? */
function busy(villager: Villager): boolean {
  const kind = villager.action.kind;
  return kind !== 'idle' && kind !== 'sleep' && kind !== 'carried';
}

/** The teacher's factor for a learner at `value` (`skills.teach`); 1 — it is no teacher to it. */
export function teachFactor(teacher: number, value: number): number {
  const { gap, min, max, fullGap } = DATA.balance.skills.teach;
  const diff = teacher - value;
  if (diff < gap) return 1;
  return min + (max - min) * Math.min(1, diff / fullGap);
}

/**
 * The best teacher of `skill` for the villager: the most skilled other one within
 * `skills.teach.radius` tiles who is busy with an activity of that skill and better by
 * `skills.teach.gap` at least; null — none.
 */
export function teacherOf(world: World, villager: Villager, skill: SkillDef): Villager | null {
  const { radius, gap } = DATA.balance.skills.teach;
  const own = skillOf(villager, skill.id);
  let best: Villager | null = null;
  let bestValue = own + gap;
  for (const other of world.villagers.list) {
    if (other === villager || !busy(other)) continue;
    if (Math.max(Math.abs(other.x - villager.x), Math.abs(other.y - villager.y)) > radius) continue;
    if (!skill.activities.includes(other.plan.activity as MindActivity)) continue;
    const value = skillOf(other, skill.id);
    if (value >= bestValue) {
      best = other;
      bestValue = value;
    }
  }
  return best;
}

/**
 * How much the villager learns of `skill` in `ticks` of practice (or of watching: `share`) with
 * `teacher` (its skill; null — none): `skills.perDay` a day × talent × mood × traits × a teen's
 * factor × the teacher's × (1 − skill / ceiling).
 */
export function gainOf(
  world: World,
  villager: Villager,
  skill: SkillDef,
  ticks: number,
  teacher: number | null,
  share = 1,
): number {
  const { perDay, teen } = DATA.balance.skills;
  const value = skillOf(villager, skill.id);
  const ceiling = ceilingOf(villager.genes, skill.id);
  if (value >= ceiling) return 0;
  const stage = stageOf(villager, world.tick);
  return (
    ((perDay * ticks) / DATA.balance.time.ticksPerDay) *
    share *
    rateOf(villager.genes, skill.id) *
    moodFactor(moodOf(villager, world.tick).value) *
    traitFactor(villager, 'learning') *
    (stage === 'teen' ? teen : 1) *
    (teacher === null ? 1 : teachFactor(teacher, value)) *
    (1 - value / ceiling)
  );
}

/**
 * Add `gain` to the villager's skill (not above its ceiling); a new level of mastery is an event
 * of the journal, caused by the villager's activity.
 */
export function learn(
  world: World,
  villager: Villager,
  skill: SkillDef,
  gain: number,
  teacher: Villager | null,
): void {
  const state = villager.skills[skill.id]!;
  const before = levelOf(state.value);
  // Never above the ceiling by practice — nor down to it, if one is set higher (tests, later gifts).
  state.value = Math.max(
    state.value,
    Math.min(ceilingOf(villager.genes, skill.id), state.value + gain),
  );
  state.last = world.tick;
  state.teacher = teacher === null ? 0 : teacher.id;
  const after = levelOf(state.value);
  if (after === before) return;
  emit(
    world,
    {
      type: 'skill_level',
      villager: villager.id,
      sex: villager.sex,
      skill: skill.id,
      level: after,
      teacher: teacher === null ? null : teacher.id,
      kin:
        teacher === null
          ? null
          : teacher.id === villager.mother
            ? 'mother'
            : teacher.id === villager.father
              ? 'father'
              : null,
      x: villager.x,
      y: villager.y,
    },
    { kind: 'decision', villager: villager.id, activity: villager.plan.activity },
  );
}

/** Practice and watching of the last `ticks` (`skills.everyTicks`). */
function practise(world: World, ticks: number): void {
  const { adultAge } = DATA.balance.life;
  for (const villager of world.villagers.list) {
    const stage = stageOf(villager, world.tick);
    if (stage === 'infant' || villager.action.kind === 'sleep') continue;
    const practised = busy(villager) ? planSkill(villager) : null;
    if (practised !== null) {
      const teacher = teacherOf(world, villager, practised.skill);
      const gain = gainOf(
        world,
        villager,
        practised.skill,
        ticks,
        teacher === null ? null : skillOf(teacher, practised.skill.id),
      );
      learn(world, villager, practised.skill, gain, teacher);
      continue;
    }
    // A child or a teen not at work watches the skilled at theirs (GDD §4.3: it tags behind them).
    if (ageOf(villager, world.tick) >= adultAge) continue;
    let best: { skill: SkillDef; teacher: Villager; value: number } | null = null;
    for (const skill of activeSkills()) {
      const teacher = teacherOf(world, villager, skill);
      if (teacher === null) continue;
      const value = skillOf(teacher, skill.id);
      if (best === null || value > best.value) best = { skill, teacher, value };
    }
    if (best === null) continue;
    const gain = gainOf(world, villager, best.skill, ticks, best.value, DATA.balance.skills.watch);
    learn(world, villager, best.skill, gain, best.teacher);
  }
}

/** Once a day: skills long unpractised fade; an elder's physical ones faster (GDD §4.6). */
function fade(world: World): void {
  const { graceDays, perYear, elder } = DATA.balance.skills.decay;
  const { ticksPerDay } = DATA.balance.time;
  const perDay = perYear / DAYS_PER_YEAR;
  for (const villager of world.villagers.list) {
    const old = stageOf(villager, world.tick) === 'elder';
    for (const record of DATA.skills.records) {
      const state = villager.skills[record.id]!;
      if (state.value <= 0) continue;
      if (world.tick - Math.max(0, state.last) <= graceDays * ticksPerDay) continue;
      const loss = perDay * (old && record.physical ? elder : 1);
      state.value = Math.max(0, state.value - loss);
    }
  }
}

/**
 * The system: every `skills.everyTicks` — practice, teachers and watching; once a day — fading.
 * Runs after the villagers (what they are about this tick) and before the memories.
 */
export const skillsSystem: System = {
  id: 'skills',
  step(world) {
    const { everyTicks } = DATA.balance.skills;
    if (world.tick % everyTicks === 0) practise(world, everyTicks);
    if (world.tick % DATA.balance.time.ticksPerDay === 0) fade(world);
  },
};
