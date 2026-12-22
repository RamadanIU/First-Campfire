import { describe, expect, it } from 'vitest';
import { emit } from '../sim/events.ts';
import { createWorld, runTicks, stepWorld } from '../sim/world.ts';
import { createFeed, FEED_SIZE } from './feed.ts';

describe('лента событий', () => {
  it('в новом мире — приход двоих, у каждой строки место; новые сверху', () => {
    const world = createWorld(1);
    const feed = createFeed();
    expect(feed.update(world)).toBe(true);
    const [man, woman] = world.villagers.list;
    expect(feed.entries.map((entry) => entry.text)).toEqual([
      `Пришла ${woman!.name}`,
      `Пришёл ${man!.name}`,
    ]);
    for (const entry of feed.entries) {
      const villager = world.villagers.list.find((v) => v.id === entry.villager)!;
      expect(entry.place).toEqual({ x: villager.x, y: villager.y });
    }
  });

  it('ход времени (сутки, сезоны, светлячки) — не новость; каждое событие читается один раз', () => {
    // World 7: there the first things are not made in these days (step 3.2: in world 1 four kinds
    // are, and with the fire they push the arrivals out of the five lines of the feed).
    const world = createWorld(7);
    const feed = createFeed();
    feed.update(world);
    const before = feed.entries;
    runTicks(world, 2000);
    expect(world.events.list.length).toBeGreaterThan(20);
    // The only news of these days: the fire lit on the first day (step 1.9), the first things made
    // in the kin (step 3.1).
    feed.update(world);
    const news = ['fire_lit', 'item_crafted'];
    expect(feed.entries.filter((e) => !news.includes(e.type))).toEqual(before);
    expect(feed.entries.filter((e) => e.type === 'fire_lit')).toHaveLength(1);
    expect(feed.update(world)).toBe(false);
  });

  it('постройка (шаг 3.3): кто разметил место, кто строил готовый шалаш — с местом на карте', () => {
    const world = createWorld(1);
    const feed = createFeed();
    feed.update(world);
    const [man, woman] = world.villagers.list;
    const at = { building: 1, def: 'hut', x: 10, y: 12 };
    const cause = { kind: 'rule', rule: 'building' } as const;
    emit(world, { type: 'building_begun', villager: man!.id, ...at }, cause);
    feed.update(world);
    expect(feed.entries[0]!.text).toBe(`${man!.name} разметил место под шалаш`);
    emit(
      world,
      {
        type: 'building_finished',
        ...at,
        builders: [man!.id, woman!.id],
        days: 7,
        first: true,
      },
      cause,
    );
    feed.update(world);
    expect(feed.entries[0]!.text).toBe(`Шалаш готов — строили ${man!.name} и ${woman!.name}`);
    expect(feed.entries[0]!.place).toEqual({ x: 10, y: 12 });
  });

  it('костёр (шаг 1.9): «<имя> развёл первый костёр», «Костёр погас — прогорели дрова» — с местом', () => {
    const world = createWorld(1);
    const [man, woman] = world.villagers.list;
    const feed = createFeed();
    const { camp } = world;
    emit(
      world,
      { type: 'fire_lit', villager: 1, sex: 'male', x: camp.x, y: camp.y, first: true },
      { kind: 'decision', villager: 1, activity: 'kindle' },
    );
    emit(
      world,
      { type: 'fire_out', x: camp.x, y: camp.y, lit: 3, burned: 7 },
      { kind: 'rule', rule: 'fuel' },
    );
    emit(
      world,
      { type: 'fire_lit', villager: 2, sex: 'female', x: camp.x, y: camp.y, first: false },
      { kind: 'decision', villager: 2, activity: 'kindle' },
    );
    feed.update(world);
    expect(feed.entries.slice(0, 3).map((e) => [e.text, e.place])).toEqual([
      [`${woman!.name} развела костёр`, { x: camp.x, y: camp.y }],
      ['Костёр погас — прогорели дрова', { x: camp.x, y: camp.y }],
      [`${man!.name} развёл первый костёр`, { x: camp.x, y: camp.y }],
    ]);
  });

  it('звери (шаг 3.9): кто пришёл, кого ранили, кто отбился; повторный укус той же встречи — не новость', () => {
    const world = createWorld(1);
    const [man, woman] = world.villagers.list;
    const feed = createFeed();
    feed.update(world);
    const at = { x: 5, y: 6 };
    const wolves = { species: 'wolf', ...at };
    const came = emit(
      world,
      { type: 'beasts_came', count: 4, villager: 0, lit: false, ...wolves },
      { kind: 'rule', rule: 'wilds' },
    );
    const cause = { kind: 'event', event: came.id } as const;
    const bite = {
      type: 'villager_mauled',
      villager: woman!.id,
      sex: 'female',
      points: 9,
    } as const;
    emit(world, { ...bite, ...wolves, again: false }, cause);
    emit(world, { ...bite, ...wolves, again: true }, cause);
    emit(
      world,
      { type: 'beast_struck', villager: man!.id, sex: 'male', killed: false, ...wolves },
      { kind: 'decision', villager: man!.id, activity: 'defend' },
    );
    emit(
      world,
      { type: 'beasts_came', species: 'bear', count: 1, villager: man!.id, lit: false, ...at },
      { kind: 'rule', rule: 'wilds' },
    );
    feed.update(world);
    expect(feed.entries.slice(0, 4).map((e) => e.text)).toEqual([
      `${man!.name} встретил в лесу медведя`,
      `${man!.name} отогнал волков`,
      `${woman!.name} ранена — напал волк`,
      'К стоянке вышла голодная волчья стая, а костёр не горит',
    ]);
    for (const entry of feed.entries.slice(0, 4)) expect(entry.place).toEqual(at);
  });

  it('голод, обморок и смерть — с причиной и местом; пол и имя берутся из прихода', () => {
    const world = createWorld(1);
    const feed = createFeed();
    feed.update(world);
    const [man, woman] = world.villagers.list;
    const ran = emit(
      world,
      { type: 'need_ran_out', villager: woman!.id, need: 'food' },
      { kind: 'need', villager: woman!.id, need: 'food' },
    );
    emit(
      world,
      { type: 'villager_fainted', villager: man!.id, sex: 'male', x: 3, y: 4 },
      { kind: 'rule', rule: 'calendar' },
    );
    emit(
      world,
      {
        type: 'villager_died',
        villager: woman!.id,
        name: woman!.name,
        sex: 'female',
        x: 10,
        y: 12,
        reason: 'hunger',
        age: 30,
        foodReachable: false,
        waterReachable: true,
        warmReachable: true,
      },
      { kind: 'event', event: ran.id },
    );
    expect(feed.update(world)).toBe(true);
    // By name (step 2.1): the feed knows them from their arrival.
    expect(feed.entries.slice(0, 3)).toMatchObject([
      {
        text: `Умерла ${woman!.name}, 30 лет — голод`,
        place: { x: 10, y: 12 },
        type: 'villager_died',
      },
      { text: `${man!.name} упал без сил — не спал`, place: { x: 3, y: 4 } },
      { text: `${woman!.name} голодает`, place: null, villager: woman!.id },
    ]);
  });

  it(`помнит не больше ${FEED_SIZE} последних строк`, () => {
    const world = createWorld(1);
    const feed = createFeed();
    for (let i = 0; i < 8; i++) {
      emit(
        world,
        { type: 'villager_fainted', villager: 1, sex: 'male', x: i, y: 0 },
        { kind: 'rule', rule: 'calendar' },
      );
      if (i % 3 === 0) feed.update(world);
    }
    feed.update(world);
    expect(feed.entries).toHaveLength(FEED_SIZE);
    expect(feed.entries.map((entry) => entry.place?.x)).toEqual([7, 6, 5, 4, 3]);
  });

  it('мир, где оба умерли (зерно 92): последние строки — смерти от голода', () => {
    // A barren world (step 1.11: bushes bear every year — here every crop is taken as it ripens):
    // both starve by day 70 (tick 28 000).
    const world = createWorld(92);
    for (let tick = 0; tick < 28_000; tick++) {
      for (const object of world.objects.list) object.stock = 0;
      stepWorld(world);
    }
    // Step 2.3: a son was born to them — left alone, his cries come after: a longer feed. Step 2.9:
    // a wanderer came to the barren land too, and her lines come after theirs.
    const feed = createFeed(40);
    feed.update(world);
    const deaths = feed.entries.filter(
      (entry) => entry.type === 'villager_died' && entry.villager <= 2,
    );
    expect(deaths).toHaveLength(2);
    expect(deaths.every((entry) => entry.text.endsWith('голод'))).toBe(true);
  });
});
