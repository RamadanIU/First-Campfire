import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { TICKS_PER_YEAR } from '../sim/calendar.ts';
import { createWorld, runTicks, type World } from '../sim/world.ts';
import { CHRONICLE_KINDS, createChronicle, entriesFrom, fillTemplate } from './chronicle.ts';

describe('летопись (шаг 2.10)', () => {
  it('шаблон: слова и окончания по полу', () => {
    expect(fillTemplate('{name} {развёл|развела} костёр', 'female', { name: 'Весана' })).toBe(
      'Весана развела костёр',
    );
    expect(fillTemplate('{name} {развёл|развела} костёр', 'male', { name: 'Зоран' })).toBe(
      'Зоран развёл костёр',
    );
    expect(fillTemplate('умер{|ла} {name}', 'female', { name: 'Добра' })).toBe('Умерла Добра');
    expect(fillTemplate('{name}{note}', 'male', { name: 'Ладко' })).toBe('Ладко');
  });

  it('каждый вид записи есть в data/chronicle.json, и каждая запись таблицы в деле', () => {
    expect(DATA.chronicle.records.map((record) => record.id).sort()).toEqual(
      [...CHRONICLE_KINDS].sort(),
    );
    // Milestones are epochal.
    for (const record of DATA.chronicle.records) {
      if (record.milestone) expect(record.level, record.id).toBe('epochal');
    }
  });

  // One world for the checks below: 14 years of world 2 (children, wanderers, deaths).
  let world: World | undefined;
  const world2 = () => {
    if (!world) {
      world = createWorld(2);
      runTicks(world, 14 * TICKS_PER_YEAR);
    }
    return world;
  };

  it('мир на 14 лет: начало рода, первый костёр, первый ребёнок и странники — вехи; запись — с местом', () => {
    const w = world2();
    const chronicle = createChronicle();
    expect(chronicle.update(w)).toBe(true);
    const { entries } = chronicle;
    const first = entries[0]!;
    expect(first.kind).toBe('founders');
    expect(first.milestone).toBe(true);
    // Both first comers by name in one entry.
    const founders = w.events.list.filter((e) => e.type === 'villager_arrived' && e.tick === 0);
    for (const event of founders) {
      if (event.type === 'villager_arrived') expect(first.text).toContain(event.name);
    }
    const kinds = entries.map((entry) => entry.kind);
    for (const kind of ['first_fire', 'first_child', 'first_wanderers', 'union', 'born']) {
      expect(kinds, kind).toContain(kind);
    }
    expect(kinds.filter((kind) => kind === 'first_child')).toHaveLength(1);
    // In order of the journal; every text filled (no braces), with a capital letter.
    expect(entries.map((e) => e.id)).toEqual([...entries.map((e) => e.id)].sort((a, b) => a - b));
    for (const entry of entries) {
      expect(entry.text, entry.kind).not.toMatch(/[{}]/);
      expect(entry.text[0], entry.text).toBe(entry.text[0]!.toUpperCase());
    }
    const child = entries.find((entry) => entry.kind === 'first_child')!;
    expect(child.text).toMatch(/первое дитя рода: мать — .+, отец — .+/);
    expect(child.place).not.toBeNull();
    // The filter: epochal ⊂ notable ⊂ all.
    const epochal = entriesFrom(entries, 'epochal');
    const notable = entriesFrom(entries, 'notable');
    expect(epochal.every((entry) => entry.milestone)).toBe(true);
    expect(epochal.length).toBeLessThan(notable.length);
    expect(notable.length).toBeLessThan(entries.length);
  }, 30_000);

  it('население по годам сходится с миром; прочитанное по кусочкам — то же, что разом', () => {
    const w = world2();
    const whole = createChronicle();
    whole.update(w);
    expect(whole.years).toHaveLength(15);
    expect(whole.years.at(-1)!.people).toBe(w.villagers.list.length);
    const born = w.events.list.filter((e) => e.type === 'villager_born').length;
    const died = w.events.list.filter((e) => e.type === 'villager_died').length;
    expect(whole.years.reduce((n, y) => n + y.born, 0)).toBe(born);
    expect(whole.years.reduce((n, y) => n + y.died, 0)).toBe(died);

    const again = createWorld(2);
    const piecewise = createChronicle();
    for (let year = 0; year < 14; year++) {
      runTicks(again, TICKS_PER_YEAR);
      piecewise.update(again);
    }
    expect(piecewise.entries).toEqual(whole.entries);
    expect(piecewise.years).toEqual(whole.years);
  }, 60_000);
});
