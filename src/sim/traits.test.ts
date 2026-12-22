/**
 * Traits of character (step 2.6, GDD §4.5, §4.7): the table, how traits come (the first comers,
 * inheritance 40 / 30 / 30 — statistics over thousands of births), how a childhood forms them,
 * what they weigh in the mind and in a talk.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { MIND_ACTIVITIES, TRAIT_TARGETS } from '../data/tables.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import { emit } from './events.ts';
import { lay, pileSpot, stackOf } from './items.ts';
import { killVillager } from './life.ts';
import { ACTIVITY, character, woodShort } from './minds.ts';
import { createRng } from './rng.ts';
import { quarrelChance } from './social.ts';
import {
  type Character,
  childhoodEvent,
  comeOfAge,
  firstCharacter,
  fits,
  harmonyOf,
  hasTrait,
  inheritCharacter,
  temperOf,
  traitFactor,
  traitIds,
  traitsSystem,
} from './traits.ts';
import type { Villager } from './villagers.ts';
import { createWorld, stepWorld, type World } from './world.ts';

const BIRTHS = 6000;

/** A character of these traits (born so). */
function of(...ids: string[]): Character {
  return { traits: ids.map((id) => ({ id, origin: 'birth', from: null })), forming: 0 };
}

const holder = (...ids: string[]) => ({ character: of(...ids) });

describe('таблица черт (data/traits.json, GDD §4.5)', () => {
  it('пары-антагонисты взаимны; нет черты, противоположной самой себе', () => {
    for (const record of DATA.traits.records) {
      if (record.opposite === null) continue;
      expect(record.opposite, record.id).not.toBe(record.id);
      expect(DATA.traits.get(record.opposite).opposite, record.id).toBe(record.id);
    }
  });

  it('все группы GDD §4.5 есть; действуют не меньше дюжины черт, остальные ждут своих систем', () => {
    const groups = new Set(DATA.traits.records.map((record) => record.group));
    expect([...groups].sort()).toEqual(
      ['ambition', 'courage', 'mind', 'social', 'special', 'values', 'work'].sort(),
    );
    const acting = DATA.traits.records.filter((record) => record.waits === null);
    expect(acting.length).toBeGreaterThanOrEqual(12);
    for (const id of ['hardworking', 'lazy', 'sociable', 'reserved', 'glutton', 'wanderer']) {
      expect(DATA.traits.get(id).waits, id).toBeNull();
    }
  });

  it('влиять можно на любое занятие разума — список занятий в таблице тот же, что в разуме', () => {
    // Given, not chosen: the observer's order, a wanderer's way to the camp (step 2.9), what one does
    // when a beast is near (step 3.9).
    const given = ['order', 'come', 'hide', 'defend', 'shield'];
    const options = Object.keys(ACTIVITY).filter((id) => !given.includes(id));
    expect([...MIND_ACTIVITIES].sort()).toEqual(options.sort());
    expect(TRAIT_TARGETS.filter((target) => !MIND_ACTIVITIES.includes(target as never))).toEqual([
      'roam_reach',
      'mood',
      'learning',
      'courage',
    ]);
  });

  it('у каждого события детства есть черты, которые оно складывает', () => {
    expect(
      DATA.traits.records.filter((r) => r.formedBy.includes('hunger')).map((r) => r.id),
    ).toEqual(['greedy', 'thrifty']);
    expect(
      DATA.traits.records.filter((r) => r.formedBy.includes('orphan')).map((r) => r.id),
    ).toEqual(['independent']);
  });

  it('пьяница не выпадает случайно — только приобретается', () => {
    const rng = createRng(1, 'test');
    for (let i = 0; i < 2000; i++) {
      expect(traitIds(firstCharacter(rng))).not.toContain('drunkard');
    }
  });
});

describe('первая пара (GDD §4.5, §2.5)', () => {
  it('3–4 черты, без повторов и без двух черт одной пары', () => {
    const rng = createRng(2, 'test');
    for (let i = 0; i < 2000; i++) {
      const ids = traitIds(firstCharacter(rng));
      expect(ids.length).toBeGreaterThanOrEqual(3);
      expect(ids.length).toBeLessThanOrEqual(4);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) {
        const opposite = DATA.traits.get(id).opposite;
        if (opposite !== null) expect(ids).not.toContain(opposite);
      }
    }
  });

  it('миры 1…100: двое первых не задиры и ладят друг с другом (условность «Адама и Евы»)', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 100; seed++) {
      const world = createWorld(seed);
      const [man, woman] = world.villagers.list as [Villager, Villager];
      expect(temperOf(man.character), `мир ${seed}`).toBeGreaterThanOrEqual(0);
      expect(temperOf(woman.character), `мир ${seed}`).toBeGreaterThanOrEqual(0);
      expect(harmonyOf(man, woman), `мир ${seed}`).toBeGreaterThanOrEqual(0);
      expect(quarrelChance(man, woman), `мир ${seed}`).toBe(0);
      for (const id of [...traitIds(man.character), ...traitIds(woman.character)]) seen.add(id);
    }
    // Still random: at 100 worlds nearly every trait that may come at random has come.
    const random = DATA.traits.records.filter((record) => record.weight > 0);
    expect(seen.size).toBeGreaterThan(random.length * 0.8);
  });
});

describe('критерий: черты наследуются с ожидаемой частотой (GDD §4.5: 40 / 30 / 30)', () => {
  const mother = ['hardworking', 'sociable', 'glutton'];
  const father = ['kind', 'wanderer', 'curious', 'calm'];
  const children = (() => {
    const rng = createRng(3, 'test');
    return Array.from({ length: BIRTHS }, () => inheritCharacter(rng, mother, father));
  })();

  it('доли черт: от родителей ≈ 40 %, складываются в детстве ≈ 30 %, случайных ≈ 30 %', () => {
    let parent = 0;
    let forming = 0;
    let birth = 0;
    for (const child of children) {
      forming += child.forming;
      for (const trait of child.traits) {
        if (trait.origin === 'parent') parent += 1;
        else birth += 1;
      }
    }
    const all = parent + forming + birth;
    expect(parent / all).toBeGreaterThan(0.37);
    expect(parent / all).toBeLessThan(0.43);
    expect(forming / all).toBeGreaterThan(0.27);
    expect(forming / all).toBeLessThan(0.33);
    expect(birth / all).toBeGreaterThan(0.27);
    expect(birth / all).toBeLessThan(0.33);
  });

  it('унаследованная черта — правда от того родителя, от кого записана; поровну от обоих', () => {
    let fromMother = 0;
    let fromFather = 0;
    for (const child of children) {
      for (const trait of child.traits.filter((t) => t.origin === 'parent')) {
        if (trait.from === 'mother') {
          fromMother += 1;
          expect(mother).toContain(trait.id);
        } else {
          fromFather += 1;
          expect(father).toContain(trait.id);
        }
      }
    }
    // Each trait of the seven is as likely: the father has four of them.
    expect(fromFather / (fromMother + fromFather)).toBeCloseTo(4 / 7, 1);
  });

  it('черта родителя у ребёнка в разы чаще, чем у детей родителей без неё', () => {
    const share = (list: Character[], id: string) =>
      list.filter((child) => traitIds(child).includes(id)).length / list.length;
    const rng = createRng(4, 'test');
    const strangers = Array.from({ length: BIRTHS }, () =>
      inheritCharacter(rng, ['neat', 'brave', 'pious'], ['modest', 'honest', 'calm']),
    );
    // Hard-working parents: their child is hard-working in ≈ 1 case of 6; others' — rarely.
    expect(share(children, 'hardworking')).toBeGreaterThan(0.12);
    expect(share(children, 'hardworking')).toBeGreaterThan(4 * share(strangers, 'hardworking'));
    // A trait the parents have not is never inherited, only drawn — and never with its opposite.
    for (const child of children) {
      const ids = traitIds(child);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.includes('hardworking') && ids.includes('lazy')).toBe(false);
    }
  });
});

/** A world with a child of `years` of the first pair (born in the world, character still forming). */
function withChild(years: number, forming = 2): { world: World; child: Villager } {
  const world = createWorld(1);
  const [father, mother] = world.villagers.list as [Villager, Villager];
  father.character = of('hardworking', 'calm', 'curious');
  mother.character = of('sociable', 'kind', 'glutton');
  const child = structuredClone(father);
  child.id = 9;
  child.name = 'Зорен';
  child.born = world.tick - years * TICKS_PER_YEAR;
  child.mother = mother.id;
  child.father = father.id;
  child.character = { traits: [{ id: 'dreamer', origin: 'birth', from: null }], forming };
  world.villagers.list.push(child);
  return { world, child };
}

describe('формирование событиями детства (GDD §4.5)', () => {
  it('голод: ребёнок может стать запасливым или жадным — с событием в журнале и причиной', () => {
    let formed = 0;
    for (let i = 0; i < 40; i++) {
      const { world, child } = withChild(6);
      world.rng.character = createRng(i, 'character');
      const hunger = emit(
        world,
        { type: 'need_ran_out', villager: child.id, need: 'food' },
        { kind: 'need', villager: child.id, need: 'food' },
      );
      childhoodEvent(world, child, 'hunger', hunger.id);
      const event = world.events.list.find((e) => e.type === 'trait_formed');
      if (event?.type !== 'trait_formed') {
        expect(child.character.forming).toBe(2);
        continue;
      }
      formed += 1;
      expect(['greedy', 'thrifty']).toContain(event.trait);
      expect(event.origin).toBe('hunger');
      expect(event.cause).toEqual({ kind: 'event', event: hunger.id });
      expect(child.character.forming).toBe(1);
      expect(child.character.traits.at(-1)).toEqual({
        id: event.trait,
        origin: 'hunger',
        from: null,
      });
    }
    // `character.events.hunger` = 50 %.
    expect(formed).toBeGreaterThan(10);
    expect(formed).toBeLessThan(30);
  });

  it('взрослого голод не меняет, сложившегося ребёнка — тоже', () => {
    const adult = withChild(20);
    const hunger = emit(
      adult.world,
      { type: 'need_ran_out', villager: adult.child.id, need: 'food' },
      { kind: 'need', villager: adult.child.id, need: 'food' },
    );
    for (let i = 0; i < 20; i++) childhoodEvent(adult.world, adult.child, 'hunger', hunger.id);
    expect(adult.child.character.forming).toBe(2);
    const formed = withChild(6, 0);
    for (let i = 0; i < 20; i++) childhoodEvent(formed.world, formed.child, 'hunger', hunger.id);
    expect(traitIds(formed.child.character)).toEqual(['dreamer']);
  });

  it('смерть отца: система черт находит сироту, «рано без отца» — самостоятельный', () => {
    let formed = 0;
    for (let i = 0; i < 30; i++) {
      const { world, child } = withChild(10, 1);
      world.rng.character = createRng(i, 'character');
      const father = world.villagers.list.find((v) => v.id === child.father)!;
      // The death happens within a tick (./life.ts); the system of traits runs later in that tick.
      killVillager(world, father, 'hunger', { kind: 'rule', rule: 'calendar' });
      traitsSystem.step(world);
      const event = world.events.list.find((e) => e.type === 'trait_formed');
      if (event?.type !== 'trait_formed') continue;
      formed += 1;
      expect(event).toMatchObject({ trait: 'independent', origin: 'orphan', from: 'father' });
      expect(hasTrait(child, 'independent')).toBe(true);
    }
    // `character.events.orphan` = 60 %.
    expect(formed).toBeGreaterThan(10);
    expect(formed).toBeLessThan(28);
  });

  it('к 15 годам несложившееся перенимается у растивших: от отца или матери, событие в журнале', () => {
    const { world, child } = withChild(15, 2);
    comeOfAge(world, child);
    expect(child.character.forming).toBe(0);
    const taken = child.character.traits.filter((t) => t.origin === 'nurture');
    expect(taken).toHaveLength(2);
    const parents = ['hardworking', 'calm', 'curious', 'sociable', 'kind', 'glutton'];
    for (const trait of taken) {
      expect(parents).toContain(trait.id);
      expect(trait.from).toBe(
        ['hardworking', 'calm', 'curious'].includes(trait.id) ? 'father' : 'mother',
      );
    }
    const events = world.events.list.filter((e) => e.type === 'trait_formed');
    expect(events).toHaveLength(2);
    expect(events[0]!.cause).toEqual({ kind: 'rule', rule: 'calendar' });
  });

  it('система раз в сутки: ребёнку исполнилось 15 — черты сложились', () => {
    const { world, child } = withChild(14);
    // Fifteen at tick 600: the check at the end of day 1 (tick 400) is too early, of day 2 — not.
    child.born = world.tick - 15 * TICKS_PER_YEAR + 600;
    for (let i = 0; i < DATA.balance.time.ticksPerDay; i++) stepWorld(world);
    expect(child.character.forming).toBe(2);
    for (let i = 0; i < DATA.balance.time.ticksPerDay; i++) stepWorld(world);
    expect(child.character.forming).toBe(0);
    expect(child.character.traits).toHaveLength(3);
  });
});

describe('множитель «характер» (GDD §2.3)', () => {
  it('черты умножают полезность своих занятий; чужие занятия не трогают', () => {
    expect(traitFactor(holder('glutton'), 'eat')).toBe(1.2);
    expect(traitFactor(holder('glutton'), 'drink')).toBe(1);
    expect(traitFactor(holder('hardworking'), 'haul')).toBeGreaterThan(1);
    expect(traitFactor(holder('lazy'), 'haul')).toBeLessThan(1);
    expect(traitFactor(holder('sociable', 'cheerful'), 'talk')).toBeCloseTo(1.5 * 1.1, 9);
    expect(traitFactor(holder('wanderer'), 'roam_reach')).toBeGreaterThan(1);
    expect(traitFactor(holder('homebody'), 'roam_reach')).toBeLessThan(1);
    expect(traitFactor(holder('brave', 'pious'), 'haul')).toBe(1);
  });

  it('в нужде лень отступает: дров меньше, чем на розжиг и сутки огня, — ленивый носит и топит как все', () => {
    const world = createWorld(1);
    const villager = world.villagers.list[0]!;
    villager.character = of('lazy', 'glutton');
    // The world begins with an empty pile.
    expect(woodShort(world)).toBe(true);
    expect(character(world, villager, 'haul')).toBe(1);
    expect(character(world, villager, 'stoke')).toBe(1);
    expect(character(world, villager, 'eat')).toBe(1.2);
    // Wood enough: the lazy one is lazy again.
    while (woodShort(world)) {
      const spot = pileSpot(world, 'branches')!;
      lay(world, 'branches', stackOf('branches'), spot.x, spot.y);
      world.items.made += stackOf('branches');
    }
    expect(character(world, villager, 'haul')).toBeLessThan(1);
    expect(character(world, villager, 'store')).toBeLessThan(1);
    // A hard worker works more either way.
    villager.character = of('hardworking');
    expect(character(world, villager, 'haul')).toBeGreaterThan(1);
  });
});

describe('совместимость и ссоры (GDD §4.7)', () => {
  it('общие черты ценностей и общения сближают, противоположные — ссорят', () => {
    expect(harmonyOf(holder('generous'), holder('generous'))).toBeCloseTo(
      DATA.balance.character.same,
      9,
    );
    expect(harmonyOf(holder('generous'), holder('greedy'))).toBeCloseTo(
      -DATA.balance.character.clash,
      9,
    );
    // Courage and work are not values: a hard worker and a lazy one do not quarrel for it.
    expect(harmonyOf(holder('hardworking'), holder('lazy'))).toBe(0);
    expect(harmonyOf(holder('cheerful'), holder())).toBeCloseTo(0.15, 9);
  });

  it('вспыльчивые ссорятся; шанс ссоры ограничен; добродушные не ссорятся вовсе', () => {
    const hot = holder('hot_tempered');
    expect(quarrelChance(hot, holder())).toBeGreaterThan(0.1);
    expect(quarrelChance(hot, hot)).toBeGreaterThan(quarrelChance(hot, holder()));
    const worst = holder('hot_tempered', 'cruel', 'gloomy', 'greedy');
    const other = holder('hot_tempered', 'cruel', 'gloomy', 'generous');
    expect(harmonyOf(worst, other)).toBe(-DATA.balance.character.harmonyMax);
    expect(quarrelChance(worst, other)).toBe(DATA.balance.character.quarrel.max / 100);
    expect(quarrelChance(holder('cheerful', 'calm'), holder('kind'))).toBe(0);
  });

  it('черта не входит туда, где уже есть она сама или её противоположность', () => {
    expect(fits(['lazy'], 'hardworking')).toBe(false);
    expect(fits(['lazy'], 'lazy')).toBe(false);
    expect(fits(['lazy'], 'glutton')).toBe(true);
  });
});
