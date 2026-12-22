/**
 * Skills (step 2.7, GDD §4.6): the table, levels, talents as ceiling and speed, practice, teachers,
 * fading and the effect on work.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { MIND_ACTIVITIES } from '../data/tables.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import { workTicks } from './family.ts';
import { genomeOf } from './genetics.ts';
import { createRng } from './rng.ts';
import {
  activeSkills,
  ceilingOf,
  firstSkills,
  gainOf,
  gatherReach,
  learn,
  levelOf,
  noSkills,
  rateOf,
  skillFor,
  skillSpeed,
  skillsSystem,
  speedAt,
  teacherOf,
  teachFactor,
} from './skills.ts';
import type { Villager } from './villagers.ts';
import { createWorld, type World } from './world.ts';

const { skills: S } = DATA.balance;

/** Average genes but for agility (the leading talent of foraging). */
function talented(agility: number) {
  const genes = genomeOf();
  return { ...genes, talents: { ...genes.talents, agility } };
}
const foraging = DATA.skills.get('foraging');

/** World 1 at its start, its two set to haul (busy) side by side, of average talents. */
function pair(): { world: World; man: Villager; woman: Villager } {
  const world = createWorld(1);
  const [man, woman] = world.villagers.list as [Villager, Villager];
  for (const villager of [man, woman]) {
    villager.genes = genomeOf();
    villager.character = { traits: [], forming: 0 };
    villager.plan = { activity: 'haul', utility: 1, since: 0, steps: [] };
    villager.action = { kind: 'gaze', until: 1e9 };
  }
  woman.x = man.x + 2;
  woman.y = man.y;
  return { world, man, woman };
}

describe('таблица навыков (data/skills.json, GDD §4.6)', () => {
  it('все навыки GDD; собирательство упражняют ветки, запас, кормление и сырьё (шаг 3.1), ремесло — мастерская, стройка — жерди, ветви и работа на участке (шаг 3.3); остальные ждут систем', () => {
    expect(DATA.skills.records).toHaveLength(14);
    expect(activeSkills().map((r) => r.id)).toEqual(['foraging', 'building', 'crafting']);
    expect(foraging.activities).toEqual(['haul', 'store', 'feed', 'supply']);
    for (const record of DATA.skills.records) {
      for (const on of record.activities) expect(MIND_ACTIVITIES).toContain(on);
      expect(record.activities.length > 0 || record.waits !== null, record.id).toBe(true);
    }
    expect(skillFor('haul')?.id).toBe('foraging');
    expect(skillFor('craft')?.id).toBe('crafting');
    expect(skillFor('timber')?.id).toBe('building');
    expect(skillFor('build')?.id).toBe('building');
    expect(skillFor('kindle')).toBeNull();
    expect(skillFor('talk')).toBeNull();
  });

  it('уровни мастерства: новичок 0–20, подмастерье 20–50, умелец 50–80, мастер 80–95, легенда 95+', () => {
    expect([0, 19.9, 20, 49, 50, 79, 80, 94, 95, 100].map(levelOf)).toEqual([
      'novice',
      'novice',
      'apprentice',
      'apprentice',
      'adept',
      'adept',
      'master',
      'master',
      'legend',
      'legend',
    ]);
  });
});

describe('задатки — потолок и скорость (GDD §4.4)', () => {
  it('ведущий задаток 1 и 10 — крайние потолок и скорость, середина — между', () => {
    const low = talented(1);
    const high = talented(10);
    expect(ceilingOf(low, 'foraging')).toBe(S.talent.ceilingMin);
    expect(ceilingOf(high, 'foraging')).toBe(S.talent.ceilingMax);
    expect(rateOf(low, 'foraging')).toBe(S.talent.rateMin);
    expect(rateOf(high, 'foraging')).toBe(S.talent.rateMax);
    const mid = talented(5);
    expect(ceilingOf(mid, 'foraging')).toBeGreaterThan(S.talent.ceilingMin);
    expect(ceilingOf(mid, 'foraging')).toBeLessThan(S.talent.ceilingMax);
    // Another talent does not matter to foraging.
    expect(ceilingOf({ talents: { ...talented(5).talents, mind: 10 } }, 'foraging')).toBe(
      ceilingOf(mid, 'foraging'),
    );
  });

  it('пришедшие умеют немного (в пределах start, не выше потолка), новорождённые — ничего', () => {
    const rng = createRng(7);
    for (let i = 0; i < 200; i++) {
      const genes = talented(1 + (i % 10));
      const value = firstSkills(rng, genes).foraging!.value;
      expect(value).toBeGreaterThanOrEqual(Math.min(S.start.min, ceilingOf(genes, 'foraging')));
      expect(value).toBeLessThanOrEqual(Math.min(S.start.max, ceilingOf(genes, 'foraging')));
    }
    const none = noSkills();
    expect(Object.keys(none)).toEqual(DATA.skills.records.map((r) => r.id));
    expect(Object.values(none).every((s) => s.value === 0 && s.last === -1)).toBe(true);
  });
});

describe('рост от практики (GDD §4.6, §4.3)', () => {
  it('за сутки практики — perDay при среднем задатке, ровном настроении и без учителя; у потолка — медленнее', () => {
    const { world, man } = pair();
    man.skills.foraging!.value = 0;
    // An even mood: the factor of the mood is 1 at `mood.neutral`.
    for (const need of Object.keys(man.needs) as (keyof Villager['needs'])[]) {
      man.needs[need] = DATA.balance.mood.neutral;
    }
    const day = DATA.balance.time.ticksPerDay;
    const gain = gainOf(world, man, foraging, day, null);
    expect(gain).toBeCloseTo(S.perDay * rateOf(man.genes, 'foraging'), 6);
    man.skills.foraging!.value = ceilingOf(man.genes, 'foraging') / 2;
    expect(gainOf(world, man, foraging, day, null)).toBeCloseTo(gain / 2, 6);
    man.skills.foraging!.value = ceilingOf(man.genes, 'foraging');
    expect(gainOf(world, man, foraging, day, null)).toBe(0);
  });

  it('подросток растит навык вдвое быстрее взрослого; любопытный — быстрее косного', () => {
    const { world, man, woman } = pair();
    man.skills.foraging!.value = 10;
    woman.skills.foraging!.value = 10;
    woman.needs = { ...man.needs };
    const adult = gainOf(world, woman, foraging, 100, null);
    woman.born = world.tick - 10 * TICKS_PER_YEAR;
    expect(gainOf(world, woman, foraging, 100, null)).toBeCloseTo(S.teen * adult, 9);
    man.character = { traits: [{ id: 'curious', origin: 'birth', from: null }], forming: 0 };
    const curious = gainOf(world, man, foraging, 100, null);
    man.character = { traits: [{ id: 'conservative', origin: 'birth', from: null }], forming: 0 };
    expect(curious).toBeGreaterThan(gainOf(world, man, foraging, 100, null));
  });

  it('учитель ×1,5–2: рядом, занят тем же, умеет больше хотя бы на gap', () => {
    expect(teachFactor(10 + S.teach.gap - 1, 10)).toBe(1);
    expect(teachFactor(10 + S.teach.gap, 10)).toBeGreaterThanOrEqual(S.teach.min);
    expect(teachFactor(10 + S.teach.fullGap, 10)).toBe(S.teach.max);
    expect(teachFactor(100, 0)).toBe(S.teach.max);
    const { world, man, woman } = pair();
    man.skills.foraging!.value = 10;
    woman.skills.foraging!.value = 90;
    expect(teacherOf(world, man, foraging)).toBe(woman);
    expect(gainOf(world, man, foraging, 100, 90)).toBeCloseTo(
      S.teach.max * gainOf(world, man, foraging, 100, null),
      9,
    );
    // Not busy with foraging — no lesson.
    woman.plan = { activity: 'talk', utility: 1, since: 0, steps: [] };
    expect(teacherOf(world, man, foraging)).toBeNull();
    woman.plan = { activity: 'store', utility: 1, since: 0, steps: [] };
    expect(teacherOf(world, man, foraging)).toBe(woman);
    // Too far.
    woman.x = man.x + S.teach.radius + 1;
    expect(teacherOf(world, man, foraging)).toBeNull();
  });

  it('новый уровень — событие с причиной-занятием и учителем; ниже потолка навык не опускается', () => {
    const { world, man, woman } = pair();
    man.mother = woman.id;
    man.skills.foraging!.value = 19.9;
    learn(world, man, foraging, 0.5, woman);
    const event = world.events.list.at(-1)!;
    expect(event).toMatchObject({
      type: 'skill_level',
      villager: man.id,
      skill: 'foraging',
      level: 'apprentice',
      teacher: woman.id,
      kin: 'mother',
      cause: { kind: 'decision', villager: man.id, activity: 'haul' },
    });
    expect(man.skills.foraging).toMatchObject({ last: world.tick, teacher: woman.id });
    man.skills.foraging!.value = 99;
    learn(world, man, foraging, 1, null);
    expect(man.skills.foraging!.value).toBe(99);
  });

  it('система: работающий учится, ребёнок рядом с работающим мастером учится глядя', () => {
    const { world, man, woman } = pair();
    man.skills.foraging!.value = 30;
    woman.skills.foraging!.value = 90;
    const before = man.skills.foraging!.value;
    world.tick = S.everyTicks * 100;
    skillsSystem.step(world);
    expect(man.skills.foraging!.value).toBeGreaterThan(before);
    expect(man.skills.foraging!.teacher).toBe(woman.id);
    // A child at play beside her learns too (`skills.watch`); an adult at play does not.
    man.born = world.tick - 5 * TICKS_PER_YEAR;
    man.plan = { activity: 'play', utility: 1, since: 0, steps: [] };
    const child = man.skills.foraging!.value;
    world.tick += S.everyTicks;
    skillsSystem.step(world);
    expect(man.skills.foraging!.value).toBeGreaterThan(child);
    man.born = world.tick - 30 * TICKS_PER_YEAR;
    const adult = man.skills.foraging!.value;
    world.tick += S.everyTicks;
    skillsSystem.step(world);
    expect(man.skills.foraging!.value).toBe(adult);
  });
});

describe('угасание без практики (GDD §4.6)', () => {
  it('после graceDays навык убывает на perYear за год; у старика физический — в elder раз быстрее', () => {
    const { world, man, woman } = pair();
    const day = DATA.balance.time.ticksPerDay;
    man.skills.foraging = { value: 50, last: 0, teacher: 0 };
    woman.skills.foraging = { value: 50, last: 0, teacher: 0 };
    woman.born = -60 * TICKS_PER_YEAR;
    man.plan = { activity: 'rest', utility: 1, since: 0, steps: [] };
    woman.plan = { activity: 'rest', utility: 1, since: 0, steps: [] };
    world.tick = S.decay.graceDays * day;
    skillsSystem.step(world);
    expect(man.skills.foraging!.value).toBe(50);
    const days = 12;
    for (let i = 1; i <= days; i++) {
      world.tick = (S.decay.graceDays + i) * day;
      skillsSystem.step(world);
    }
    const year = 12;
    expect(50 - man.skills.foraging!.value).toBeCloseTo((S.decay.perYear * days) / year, 6);
    expect(50 - woman.skills.foraging!.value).toBeCloseTo(
      (S.decay.elder * S.decay.perYear * days) / year,
      6,
    );
  });
});

describe('навык влияет на работу', () => {
  it('умелый делает дело быстрее и добирает охапку дальше; навык ни при чём вне его занятий', () => {
    expect(speedAt(0)).toBe(S.speed.min);
    expect(speedAt(100)).toBe(S.speed.max);
    const { world, man } = pair();
    man.skills.foraging!.value = 0;
    const slow = workTicks(world, man, 15);
    const near = gatherReach(man);
    man.skills.foraging!.value = 100;
    expect(workTicks(world, man, 15)).toBeLessThan(slow);
    expect(gatherReach(man)).toBeGreaterThan(near);
    expect(gatherReach(man)).toBe(Math.round(DATA.balance.items.gatherTiles * (1 + S.reach / 100)));
    man.plan = { activity: 'kindle', utility: 1, since: 0, steps: [] };
    expect(skillSpeed(man)).toBe(1);
    expect(gatherReach(man)).toBe(DATA.balance.items.gatherTiles);
  });
});
