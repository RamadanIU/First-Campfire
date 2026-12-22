/**
 * Hunger and thirst (step 1.4) — the criteria of the step as scenarios:
 *   - on seeds 1…20 the two live 7 days and their needs never fall to zero;
 *   - without bushes a villager dies of hunger, the journal says «hunger»; without water — «thirst»;
 *   - a villager does not die while food and water are in reach (a mistake of the mind otherwise).
 * And the behaviour behind them: eating at a bush, drinking at the water, the choice between the
 * two, precaution before a long trip, two meeting head-on in a passage, one seed — one history.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { calendarAt } from '../src/sim/calendar.ts';
import type { WorldEvent } from '../src/sim/events.ts';
import { findEvent } from '../src/sim/events.ts';
import { hashState } from '../src/sim/hash.ts';
import { type Considered, choose, findSource } from '../src/sim/minds.ts';
import { FULL, fallPerTick, portionOf, satietyPerRation } from '../src/sim/needs.ts';
import { objectAt } from '../src/sim/objects.ts';
import { loadWorld, saveWorld } from '../src/sim/save.ts';
import { isStepping, orderWalk, type Villager } from '../src/sim/villagers.ts';
import { createWorld, SYSTEMS, stepWorld, type World } from '../src/sim/world.ts';
import { knowAll, plenty, stepWarm, worldOn } from './scenario.ts';

const DAY = DATA.balance.time.ticksPerDay;

function events<T extends WorldEvent['type']>(world: World, type: T) {
  return world.events.list.filter((e): e is Extract<WorldEvent, { type: T }> => e.type === type);
}

/** Is one of the first pair (ids 1, 2) alive? */
function pairAlive(world: World): boolean {
  return world.villagers.list.some((v) => v.id <= 2);
}

/**
 * Run until the first pair is dead (step 2.9: wanderers who came later live on) or `ticks` pass;
 * returns the ticks run. `warm` — in a mild climate (`stepWarm`: maps without trees have no fire,
 * and winter would kill first — step 1.10); `each` — after every tick.
 */
function runUntilAllDead(world: World, ticks: number, warm = false, each?: () => void): number {
  let run = 0;
  while (pairAlive(world) && run < ticks) {
    if (warm) stepWarm(world);
    else stepWorld(world);
    each?.();
    run++;
  }
  return run;
}

describe('критерий: на зёрнах 1…20 двое живут 7 суток, нужды не падают до нуля', () => {
  // Since the owner's feedback (ADR-024) needs last ten times longer: a drink comes about every
  // week, a meal every ten days — so the worlds run 30 days, not 7, to see both eat and drink.
  it('30 суток (критерий — 7): ни одного нуля сытости и жажды, никто не умер, оба ели и пили', () => {
    const lowest: string[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const world = createWorld(seed);
      let food = FULL;
      let water = FULL;
      const ate = new Set<number>();
      const drank = new Set<number>();
      for (let tick = 0; tick < 30 * DAY; tick++) {
        stepWorld(world);
        for (const v of world.villagers.list) {
          food = Math.min(food, v.needs.food);
          water = Math.min(water, v.needs.water);
          // From a bush, or from the store at the camp (step 1.11b).
          if (v.action.kind === 'eat' || v.action.kind === 'eat_stored') ate.add(v.id);
          if (v.action.kind === 'drink') drank.add(v.id);
        }
      }
      // The first pair lives (step 2.3: children may be born by now; a mother may die in childbirth —
      // no need's death — nor is an infant's: step 2.8 «childhood», by chance).
      const pair = world.villagers.list.filter((v) => v.id <= 2);
      const inChildbirth = events(world, 'villager_died').filter((e) => e.reason === 'childbirth');
      expect(pair.length + inChildbirth.length, `зерно ${seed}: живы оба`).toBe(2);
      const byChance = events(world, 'villager_died').filter((e) => e.reason === 'childhood');
      expect(events(world, 'villager_died').length, `зерно ${seed}: смерти`).toBe(
        inChildbirth.length + byChance.length,
      );
      // Hunger and thirst (company and leisure — step 2.2 — are needs of their own).
      const meals = events(world, 'need_ran_out').filter(
        (e) => e.need === 'food' || e.need === 'water',
      );
      expect(meals, `зерно ${seed}`).toEqual([]);
      expect(food, `зерно ${seed}: сытость`).toBeGreaterThan(0);
      expect(water, `зерно ${seed}: жажда`).toBeGreaterThan(0);
      expect([...ate].sort(), `зерно ${seed}: ели оба`).toEqual([1, 2]);
      expect([...drank].sort(), `зерно ${seed}: пили оба`).toEqual([1, 2]);
      lowest.push(`${seed}: ${food.toFixed(0)}/${water.toFixed(0)}`);
    }
    // A margin, not a coincidence: the lowest scales stay well above zero.
    const worst = Math.min(
      ...lowest.map((line) => Math.min(...line.split(': ')[1]!.split('/').map(Number))),
    );
    expect(worst, lowest.join(', ')).toBeGreaterThan(5);
  }, 60_000);
});

describe('критерий: смерть от голода и от жажды — с причиной в журнале', () => {
  /** A meadow with a pond and no bushes at all. */
  const NO_BUSHES = [
    '............',
    '............',
    '....~~~.....',
    '....~~~.....',
    '............',
    '............',
  ];
  /** A meadow with bushes and not a drop of water. */
  const NO_WATER = [
    '............',
    '..B......B..',
    '............',
    '............',
    '.....B......',
    '............',
  ];

  it('без кустов: сытость кончается через 25 суток, смерть от голода ещё через 40', () => {
    const world = worldOn(NO_BUSHES, [
      { x: 1, y: 1 },
      { x: 10, y: 4 },
    ]);
    runUntilAllDead(world, 80 * DAY, true);
    expect(pairAlive(world)).toBe(false);
    // Step 2.9: of the first pair — a wanderer may have come to the barren meadow later.
    const ranOut = events(world, 'need_ran_out').filter((e) => e.villager <= 2);
    expect(ranOut.map((e) => e.need)).toEqual(['food', 'food']);
    for (const e of ranOut) {
      expect(e.tick).toBeGreaterThanOrEqual(25 * DAY - 2);
      expect(e.tick).toBeLessThanOrEqual(25 * DAY + 2);
      expect(e.cause).toEqual({ kind: 'need', villager: e.villager, need: 'food' });
    }
    const deaths = events(world, 'villager_died').filter((e) => e.villager <= 2);
    expect(deaths).toHaveLength(2);
    for (const death of deaths) {
      expect(death).toMatchObject({ reason: 'hunger', foodReachable: false, waterReachable: true });
      // The chain «why?»: death ← hunger began ← the need itself.
      expect(death.cause.kind).toBe('event');
      const cause = death.cause.kind === 'event' ? findEvent(world, death.cause.event) : undefined;
      expect(cause).toMatchObject({ type: 'need_ran_out', villager: death.villager, need: 'food' });
      expect(death.tick - cause!.tick).toBeGreaterThanOrEqual(40 * DAY - 2);
      expect(death.tick - cause!.tick).toBeLessThanOrEqual(40 * DAY + 2);
    }
    // Thirst never ran out: the pond was there all along.
    expect(ranOut.some((e) => e.need === 'water')).toBe(false);
  });

  it('без воды: жажда кончается через 15 суток, смерть от жажды ещё через 20', () => {
    const world = worldOn(NO_WATER, [
      { x: 1, y: 2 },
      { x: 10, y: 3 },
    ]);
    // Berries without end (step 1.11: a bush bears a handful a year) — hunger must not hasten death.
    runUntilAllDead(world, 50 * DAY, true, () => plenty(world));
    expect(pairAlive(world)).toBe(false);
    const deaths = events(world, 'villager_died').filter((e) => e.villager <= 2);
    expect(deaths).toHaveLength(2);
    for (const death of deaths) {
      // Berries are in reach — unless it is winter (step 1.10: no berries in winter).
      const ripe = calendarAt(death.tick).season !== 'winter';
      expect(death).toMatchObject({ reason: 'thirst', foodReachable: ripe, waterReachable: false });
      const cause = death.cause.kind === 'event' ? findEvent(world, death.cause.event) : undefined;
      expect(cause).toMatchObject({ type: 'need_ran_out', need: 'water' });
      expect(cause!.tick).toBeGreaterThanOrEqual(15 * DAY - 2);
      expect(cause!.tick).toBeLessThanOrEqual(15 * DAY + 2);
      expect(death.tick - cause!.tick).toBeGreaterThanOrEqual(20 * DAY - 2);
      expect(death.tick - cause!.tick).toBeLessThanOrEqual(20 * DAY + 2);
    }
    // They ate meanwhile: hunger never ran out.
    expect(
      events(world, 'need_ran_out')
        .filter((e) => e.villager <= 2)
        .every((e) => e.need === 'water'),
    ).toBe(true);
  });
});

describe('критерий: житель не умирает при доступной еде и воде', () => {
  it('зёрна 1…20, ягод мало: всякая смерть — только когда еды или воды в досягаемости нет', () => {
    // Barren years: every bush, hazel and patch of roots bears a single handful once and never
    // again (step 1.11 — here the yearly crop is taken away as it ripens), so the two eat their
    // reach bare within weeks and die of hunger — lawfully. None may die with food and water in reach.
    const deaths: string[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const world = createWorld(seed);
      const bore = new Set<number>();
      const before = new Map<number, number>();
      const barren = () => {
        for (const object of world.objects.list) {
          const harvest = DATA.objects.get(object.def).harvest;
          if (harvest === null) continue;
          const was = before.get(object.id) ?? 0;
          if (object.stock > was) {
            // It ripened: the first time — a handful, ever after — nothing.
            object.stock = bore.has(object.id)
              ? was
              : Math.min(object.stock, DATA.balance.eating.biteRations);
            bore.add(object.id);
            object.state =
              object.stock > 0 ? DATA.objects.get(object.def).states[0]! : harvest.empty;
          }
          before.set(object.id, object.stock);
        }
      };
      barren();
      // The barren rule acts as the crops ripen (right after the system `harvest`), not after the
      // whole tick: a death at the start of a day must not see a share that is never to be.
      // Step 2.9: till the first pair is dead (wanderers come to the barren land and live on).
      for (let run = 0; pairAlive(world) && run < 150 * DAY; run++) {
        world.tick += 1;
        for (const system of SYSTEMS) {
          system.step(world);
          if (system.id === 'harvest') barren();
        }
      }
      for (const death of events(world, 'villager_died')) {
        // Step 2.3: death in childbirth is no need's — and an infant left alone reaches nothing.
        // Step 3.9: nor is death of a beast (the starving go far into the dark for food).
        if (death.reason === 'childbirth' || death.reason === 'wolf') continue;
        if (death.villager > 2) continue;
        deaths.push(`${seed}: ${death.reason}`);
        expect(
          death.foodReachable && death.waterReachable,
          `зерно ${seed}: ${JSON.stringify(death)}`,
        ).toBe(false);
      }
    }
    // The check is not empty: there were deaths, all of hunger with the berries gone.
    expect(deaths.length).toBeGreaterThan(4);
    expect(
      deaths.every((line) => line.endsWith('hunger')),
      deaths.join(' | '),
    ).toBe(true);
  }, 120_000);

  it('еды вдоволь и вода рядом: 150 суток без единого нуля', () => {
    const rows = [
      '..B....................B..',
      '..........................',
      '.......~~~~~~.............',
      '.......~~~~~~.......B.....',
      '..........................',
      '.B..............B.........',
      '..........................',
      '...........B..........B...',
    ];
    const world = worldOn(rows, [
      { x: 4, y: 4 },
      { x: 14, y: 4 },
    ]);
    // Plenty of berries on every bush (every tick — step 1.11: winter takes them, spring brings a
    // handful): the scales go round many times — a meal every ten days.
    for (let tick = 0; tick < 150 * DAY; tick++) {
      stepWarm(world);
      plenty(world);
    }
    // The two live (step 2.3: and so do the children born to them, in arms).
    expect(world.villagers.list.filter((v) => v.id <= 2)).toHaveLength(2);
    // Step 2.11: with twice the berries a wanderer's family comes to stay, and a birth may take a
    // mother (GDD §4.8, a chance of the rules) — not a need run out.
    expect(events(world, 'villager_died').filter((e) => e.reason !== 'childbirth')).toEqual([]);
    expect(events(world, 'need_ran_out')).toEqual([]);
    for (const v of world.villagers.list) expect(v.health).toBe(FULL);
  });
});

describe('у куста и у воды', () => {
  it('голодный идёт к кусту, встаёт рядом лицом к нему и ест, пока не наестся', () => {
    const world = worldOn(
      ['..........', '.......B..', '..........', '..........'],
      [
        { x: 1, y: 1 },
        { x: 1, y: 3 },
      ],
    );
    const [man, woman] = world.villagers.list as [Villager, Villager];
    woman.action = { kind: 'idle', until: Number.MAX_SAFE_INTEGER };
    man.needs.food = 30;
    const bush = objectAt(world.map, world.objects, 7, 1)!;
    bush.stock = 4; // a bush loaded with berries (step 1.11: a year's crop is a handful)
    let ate = false;
    let gained = 0;
    for (let tick = 0; tick < 400 && !(ate && man.action.kind !== 'eat'); tick++) {
      const before = man.needs.food;
      stepWorld(world);
      // A bite: the tick's fall and the satiety of the berries.
      if (man.needs.food > before) gained += man.needs.food - before + fallPerTick('food');
      if (man.action.kind === 'eat') {
        ate = true;
        // Beside the bush, on one of its four sides, facing it.
        expect(Math.abs(man.x - 7) + Math.abs(man.y - 1)).toBe(1);
        expect(isStepping(man)).toBe(false);
        expect({ w: 'e', e: 'w', n: 's', s: 'n' }[man.facing]).toBeDefined();
        const toBush = { dx: 7 - man.x, dy: 1 - man.y };
        expect(man.facing).toBe(
          toBush.dx > 0 ? 'e' : toBush.dx < 0 ? 'w' : toBush.dy > 0 ? 's' : 'n',
        );
      }
    }
    expect(ate).toBe(true);
    expect(man.needs.food).toBeGreaterThan(FULL - portionOf('food'));
    // Berries came off the bush, no more and no fewer than were eaten — whole bites.
    const eaten = 4 - bush.stock;
    expect(gained).toBeCloseTo(eaten * satietyPerRation(), 9);
    // 30 → above 90: seven handfuls of 10 (satiety hardly falls on the way since ADR-024).
    expect(eaten / DATA.balance.eating.biteRations).toBe(7);
    expect(bush.state).toBe('ripe');
  });

  it('обобранный куст пустеет; голодный идёт к следующему', () => {
    const world = worldOn(
      ['.B..........B.', '..............', '..............'],
      [
        { x: 1, y: 1 },
        { x: 13, y: 2 },
      ],
    );
    const [man, woman] = world.villagers.list as [Villager, Villager];
    woman.action = { kind: 'idle', until: Number.MAX_SAFE_INTEGER };
    const near = objectAt(world.map, world.objects, 1, 0)!;
    const far = objectAt(world.map, world.objects, 12, 0)!;
    near.stock = 0.5;
    far.stock = 4; // step 1.11: a year's crop is a handful — load the far bush to see a meal through
    man.needs.food = 10;
    for (let tick = 0; tick < 600 && man.needs.food < 90; tick++) stepWorld(world);
    expect(near).toMatchObject({ stock: 0, state: 'empty' });
    expect(far.stock).toBeLessThan(4);
    expect(man.needs.food).toBeGreaterThan(90);
    // The satiety gained is the berries taken: a ration is a day's food.
    expect((4 - far.stock + 0.5) * satietyPerRation()).toBeGreaterThanOrEqual(80);
  });

  it('жаждущий идёт к кромке воды и пьёт, пока не напьётся', () => {
    const world = worldOn(
      ['..........', '..........', '.......~~~', '.......~~~'],
      [
        { x: 0, y: 0 },
        { x: 0, y: 3 },
      ],
    );
    const [man, woman] = world.villagers.list as [Villager, Villager];
    woman.action = { kind: 'idle', until: Number.MAX_SAFE_INTEGER };
    man.needs.water = 20;
    let drank = false;
    for (let tick = 0; tick < 300 && !(drank && man.action.kind !== 'drink'); tick++) {
      stepWorld(world);
      if (man.action.kind === 'drink') {
        drank = true;
        const { water } = man.action;
        expect(Math.abs(water.x - man.x) + Math.abs(water.y - man.y)).toBe(1);
        expect(world.map.ground[water.y * world.map.width + water.x]).not.toBe(
          world.map.groundTypes.indexOf('grass'),
        );
      }
    }
    expect(drank).toBe(true);
    expect(man.needs.water).toBeGreaterThan(FULL - portionOf('water'));
  });
});

describe('выбор: нужда² × доступность', () => {
  /** Water at the left edge, a bush far to the right. */
  const FAR = [
    '~...........................................B.',
    '~.............................................',
  ];

  function villagerAt(needs: { food: number; water: number; sleep?: number }) {
    const world = worldOn(FAR, [
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ]);
    const villager = world.villagers.list[0]!;
    villager.needs = { sleep: FULL, warmth: FULL, social: FULL, leisure: FULL, ...needs };
    // He has been to the bush (step 1.11b: one goes only to food one knows of).
    knowAll(world);
    return { world, villager };
  }

  it('сытый и напившийся отдыхает и даже не ищет', () => {
    const { world, villager } = villagerAt({ food: 95, water: 95 });
    const considered: Considered[] = [];
    expect(choose(world, villager, considered).kind).toBe('rest');
    expect(considered.every((option) => !option.searched)).toBe(true);
  });

  it('что сильнее — то и выбирает; при равной нужде — ближнее', () => {
    expect(
      choose(...(Object.values(villagerAt({ food: 90, water: 30 })) as [World, Villager])).kind,
    ).toBe('drink');
    // Equally hungry and thirsty: the water is beside him, the bush 43 tiles away.
    const both = villagerAt({ food: 30, water: 30 });
    expect(choose(both.world, both.villager).kind).toBe('drink');
  });

  it('предусмотрительность: перед дальним походом за ягодами сначала пьёт', () => {
    // Starving, rather thirsty: the berries win on their own…
    const hungry = villagerAt({ food: 0, water: 30 });
    const considered: Considered[] = [];
    const choice = choose(hungry.world, hungry.villager, considered);
    expect(considered.find((option) => option.kind === 'eat')!.utility).toBeGreaterThan(
      considered.find((option) => option.kind === 'drink')!.utility,
    );
    // …but there and back is ~85 tiles, and the meal: thirst would fall below the reserve (25) —
    // drink first.
    expect(choice.kind).toBe('drink');
    // Full of water already: there is nothing to top up, he goes for the berries.
    const sated = villagerAt({ food: 0, water: 95 });
    expect(choose(sated.world, sated.villager).kind).toBe('eat');
  });

  it('источник — ближайший по пути; занятое место не выбирает', () => {
    const world = worldOn(
      ['B.........B', '...........', '...........'],
      [
        { x: 3, y: 2 },
        { x: 1, y: 0 },
      ],
    );
    const [man] = world.villagers.list as [Villager, Villager];
    const found = findSource(world, man, 'food');
    // The left bush is nearer, but its only free side (1, 0) is taken by the woman.
    expect(found?.source).toMatchObject({ kind: 'bush', x: 0, y: 0 });
    expect(found?.goal).toEqual({ x: 0, y: 1 });
  });
});

describe('двое встречаются лоб в лоб', () => {
  it('в кольце из двух проходов: один уступает и обходит, оба доходят', () => {
    // Boulders, not trees: no branches fall, so nobody leaves the way to carry them (step 1.7).
    const RING = ['.............', '.ooooooooooo.', '.............'];
    const world = worldOn(RING, [
      { x: 3, y: 0 },
      { x: 10, y: 0 },
    ]);
    const [man, woman] = world.villagers.list as [Villager, Villager];
    // Each goes along the upper passage towards the other's place.
    expect(orderWalk(world, man, { x: 11, y: 0 }).ok).toBe(true);
    expect(orderWalk(world, woman, { x: 2, y: 0 }).ok).toBe(true);
    let ticks = 0;
    const arrived = (v: Villager, x: number) => v.x === x && v.y === 0 && !isStepping(v);
    let both = false;
    while (!both && ticks < 600) {
      stepWorld(world);
      ticks++;
      both = arrived(man, 11) && arrived(woman, 2);
    }
    expect(arrived(man, 11), `мужчина в (${man.x}, ${man.y})`).toBe(true);
    expect(arrived(woman, 2), `женщина в (${woman.x}, ${woman.y})`).toBe(true);
    // The way round the ring is ~30 tiles: well within 600 ticks, no going round in circles.
    expect(ticks).toBeLessThan(300);
  });
});

describe('детерминизм с нуждами', () => {
  it('одно зерно — одна история; сохранение посреди еды её не меняет', () => {
    const history = (saveAt: number | null) => {
      let world = createWorld(5);
      for (let tick = 0; tick < 4 * DAY; tick++) {
        if (tick === saveAt) {
          const loaded = loadWorld(saveWorld(world));
          if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
          world = loaded.world;
        }
        stepWorld(world);
      }
      return hashState(world);
    };
    const once = history(null);
    expect(history(null)).toBe(once);
    // Find a tick when someone is eating, and save there.
    const world = createWorld(5);
    while (!world.villagers.list.some((v) => v.action.kind === 'eat')) stepWorld(world);
    expect(history(world.tick)).toBe(once);
  });
});
