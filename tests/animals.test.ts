/**
 * Wild animals (step 3.7, GDD §3.2): the populations grow to what the land feeds and fall when
 * animals are taken all the time; a herd keeps together, flees from people, keeps off the camp and
 * drinks at dawn; a hundred of them cost next to nothing.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import {
  type Animal,
  addAnimal,
  addGroup,
  animalAt,
  animalLimit,
  animalsSystem,
  campZone,
  countAnimals,
  createAnimals,
  crowdAnimals,
  frighten,
  groupOf,
  habitatOf,
  isGrown,
  membersOf,
  nearestAnimal,
  speciesOf,
  startle,
  takeAnimal,
} from '../src/sim/animals.ts';
import { PHASE_START, TICKS_PER_SEASON, TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import type { Cause } from '../src/sim/events.ts';
import { isWater } from '../src/sim/map.ts';
import { loadWorld, saveWorld } from '../src/sim/save.ts';
import { placeVillager, type Villager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, type World } from '../src/sim/world.ts';
import { worldOn } from './scenario.ts';

const HUNTER: Cause = { kind: 'decision', villager: 1, activity: 'haul' };
const DEER = DATA.animals.get('deer');

/** Time goes on for the animals alone: people stand still. Years of a population take a moment. */
function runWild(world: World, ticks: number, each?: () => void): void {
  for (let i = 0; i < ticks; i++) {
    world.tick += 1;
    animalsSystem.step(world);
    each?.();
  }
}

const of = (world: World, species: string) =>
  world.animals.list.filter((animal) => animal.species === species);
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

/** A meadow with a river along its left side; people far away in the lower right corner. */
function meadow(size = 48): World {
  const rows = Array.from({ length: size }, () => `~~~${'.'.repeat(size - 3)}`);
  const world = worldOn(rows);
  world.animals = createAnimals();
  for (const person of world.villagers.list) placeVillager(world, person, size - 2, size - 2);
  return world;
}

/** A herd of grown deer about a tile: a stag and does. */
function herd(world: World, x: number, y: number, count = 5): Animal[] {
  const group = addGroup(world, 'deer', x, y);
  return Array.from({ length: count }, (_, i) => {
    const deer = addAnimal(world, group, x + (i % 3), y + Math.floor(i / 3), -5 * TICKS_PER_YEAR);
    deer.sex = i === 0 ? 'male' : 'female';
    deer.dies = 100 * TICKS_PER_YEAR;
    return deer;
  });
}

describe('численность (GDD §3.2: рождаемость и предел)', () => {
  it('без охоты растёт до предела, который кормит земля, и не выше', () => {
    for (const seed of [1, 2, 5]) {
      const world = createWorld(seed);
      for (const { id } of DATA.animals.records) {
        const limit = animalLimit(world, id);
        const start = countAnimals(world, id);
        expect(limit, id).toBeGreaterThan(0);
        expect(start, id).toBeGreaterThan(0);
        expect(start, id).toBeLessThan(limit);
      }
      const most: Record<string, number> = {};
      for (let year = 0; year < 8; year++) {
        runWild(world, TICKS_PER_YEAR);
        for (const { id } of DATA.animals.records) {
          most[id] = Math.max(most[id] ?? 0, countAnimals(world, id));
        }
      }
      for (const { id } of DATA.animals.records) {
        expect(most[id], `${id}, мир ${seed}`).toBe(animalLimit(world, id));
      }
      // Deer live long: the herd stands near the limit, not only touches it.
      expect(countAnimals(world, 'deer')).toBeGreaterThanOrEqual(0.7 * animalLimit(world, 'deer'));
    }
  });

  it('при постоянном изъятии падает до нуля; событие названо причиной охотника', () => {
    const world = createWorld(1);
    const counts = [countAnimals(world, 'deer')];
    for (let year = 0; year < 5; year++) {
      for (let season = 0; season < 4; season++) {
        runWild(world, TICKS_PER_SEASON);
        for (let i = 0; i < 2; i++) {
          const deer = nearestAnimal(world, world.camp, 100, 'deer');
          if (deer) takeAnimal(world, deer.id, HUNTER);
        }
      }
      counts.push(countAnimals(world, 'deer'));
    }
    expect(counts[1]!).toBeLessThan(counts[0]!);
    expect(counts[2]!).toBeLessThan(counts[1]!);
    expect(Math.min(...counts)).toBe(0);
    const gone = world.events.list.find((event) => event.type === 'animals_gone')!;
    expect(gone).toMatchObject({ species: 'deer', cause: HUNTER });
    // Hares and fish nobody took are all right.
    expect(countAnimals(world, 'fish')).toBeGreaterThan(0);
  });

  it('умеренное изъятие земля восполняет', () => {
    const world = createWorld(1);
    for (let year = 0; year < 8; year++) {
      runWild(world, TICKS_PER_YEAR);
      const deer = of(world, 'deer').find((one) => one.sex === 'male');
      if (deer) takeAnimal(world, deer.id, HUNTER);
    }
    expect(countAnimals(world, 'deer')).toBeGreaterThanOrEqual(0.6 * animalLimit(world, 'deer'));
  });

  it('без охоты не вымирает и малый пруд: пять рыб живут полвека', () => {
    const shore = '.'.repeat(16);
    const rows = [shore, ...Array.from({ length: 5 }, () => `.${'~'.repeat(9)}......`)];
    while (rows.length < 16) rows.push(shore);
    for (const seed of [1, 2, 3]) {
      const world = worldOn(rows, [], seed);
      expect(animalLimit(world, 'fish')).toBe(5);
      let least = 100;
      runWild(world, 50 * TICKS_PER_YEAR, () => {
        least = Math.min(least, countAnimals(world, 'fish'));
      });
      expect(least).toBeGreaterThan(0);
    }
  });

  it('когда вида не осталось, пришлые приходят с края земли и расходятся снова', () => {
    const world = createWorld(1);
    for (const deer of of(world, 'deer')) takeAnimal(world, deer.id, HUNTER);
    expect(countAnimals(world, 'deer')).toBe(0);
    runWild(world, 20 * TICKS_PER_YEAR);
    const came = world.events.list.find(
      (event) => event.type === 'animals_came' && event.species === 'deer',
    )!;
    expect(came).toMatchObject({ species: 'deer', cause: { kind: 'rule', rule: 'wilds' } });
    expect(countAnimals(world, 'deer')).toBeGreaterThan(DEER.group.min);
  });

  it('детёныши рождаются в свой сезон у взрослых самок, живут в стаде матери', () => {
    const world = createWorld(1);
    const before = new Set(world.animals.list.map((animal) => animal.id));
    runWild(world, TICKS_PER_YEAR);
    const fawns = of(world, 'deer').filter((deer) => !before.has(deer.id));
    expect(fawns.length).toBeGreaterThan(0);
    for (const fawn of fawns) {
      expect(fawn.born).toBe(TICKS_PER_YEAR);
      expect(isGrown(fawn, world.tick)).toBe(false);
      expect(membersOf(world, fawn.group).length).toBeGreaterThan(1);
    }
  });
});

describe('стадо', () => {
  it('на приближение человека сначала настораживается, потом убегает всё сразу', () => {
    const world = meadow();
    const deer = herd(world, 22, 22);
    runWild(world, 100);
    const [person] = world.villagers.list;
    // A little beyond the distance of flight: heads up, looking at the person.
    const near = () => Math.min(...deer.map((one) => apart(animalAt(one, world.tick), person!)));
    const { notice, flee } = DEER.shy;
    const middle = deer[0]!;
    placeVillager(world, person!, middle.toX + flee + 2, middle.toY);
    for (let i = 1; near() <= flee; i++)
      placeVillager(world, person!, middle.toX + flee + 2 + i, 22);
    expect(near()).toBeLessThan(notice + 3);
    let alert = 0;
    runWild(world, 30, () => {
      alert = Math.max(alert, deer.filter((one) => one.action === 'alert').length);
    });
    expect(alert).toBeGreaterThanOrEqual(2);

    // Close by: the whole herd runs and gets away.
    placeVillager(world, person!, deer[0]!.toX + 3, deer[0]!.toY);
    const from = near();
    let running = 0;
    runWild(world, 40, () => {
      running = Math.max(running, deer.filter((one) => one.action === 'run').length);
    });
    expect(running).toBe(deer.length);
    expect(near()).toBeGreaterThan(from + 5);
    expect(near()).toBeGreaterThan(flee);
  });

  it('держится вместе и не заходит на стоянку', () => {
    const world = createWorld(4);
    let samples = 0;
    let scattered = 0;
    let atCamp = 0;
    runWild(world, 6 * TIME.ticksPerDay, () => {
      if (world.tick % 20 !== 0) return;
      const zone = campZone(world, DEER);
      for (const deer of of(world, 'deer')) {
        const mates = membersOf(world, deer.group);
        const nearest = Math.min(
          ...mates.filter((mate) => mate !== deer).map((mate) => apart(mate, deer)),
        );
        samples++;
        if (nearest > 2 * DEER.spread) scattered++;
        if (apart(deer, world.camp) < zone - 1) atCamp++;
      }
    });
    expect(samples).toBeGreaterThan(500);
    expect(scattered / samples).toBeLessThan(0.05);
    expect(atCamp / samples).toBeLessThan(0.02);
  });

  it('чем больше людей на стоянке, тем дальше уходит (GDD §3.2: стада уходят от шума)', () => {
    const world = createWorld(1);
    const small = campZone(world, DEER);
    const [first] = world.villagers.list;
    world.villagers.list.push(
      ...Array.from({ length: 40 }, (_, i) => ({ ...first!, id: 100 + i })),
    );
    expect(campZone(world, DEER)).toBeGreaterThanOrEqual(small + 4);
  });

  it('на рассвете пьёт у воды, ночью лежит, днём пасётся', () => {
    const world = meadow();
    const deer = herd(world, 14, 14, 4);
    let drank = 0;
    let grazed = 0;
    let slept = 0;
    runWild(world, 4 * TIME.ticksPerDay, () => {
      const time = world.tick % TIME.ticksPerDay;
      for (const one of deer) {
        if (one.action === 'drink') {
          drank++;
          const side = one.facing === 'e' ? 1 : -1;
          expect(isWater(world.map, one.x + side, one.y)).toBe(true);
          expect(time < PHASE_START.day + 160 || time > TIME.ticksPerDay - 60).toBe(true);
        }
        if (one.action === 'graze' && time > PHASE_START.day) grazed++;
        if (one.action === 'lie' && time > PHASE_START.night + 40 && time < 340) slept++;
      }
    });
    expect(drank).toBeGreaterThan(400);
    expect(grazed).toBeGreaterThan(400);
    // Twenty ticks looked at, four nights, four deer — 320: nearly all of them lie.
    expect(slept).toBeGreaterThan(240);
  });

  it('взятое животное исчезает, стадо срывается с места; крик вспугивает всех рядом', () => {
    const world = meadow();
    const deer = herd(world, 24, 24);
    expect(takeAnimal(world, deer[1]!.id, HUNTER)).toBe(deer[1]);
    expect(takeAnimal(world, deer[1]!.id, HUNTER)).toBeNull();
    expect(world.animals.tally.deer!.taken).toBe(1);
    expect(countAnimals(world, 'deer')).toBe(4);
    expect(groupOf(world, deer[0]!.group).plan).toBe('flee');

    const other = herd(world, 30, 10);
    startle(world, 33, 10, 4);
    expect(groupOf(world, other[0]!.group).plan).toBe('flee');
    const calm = herd(world, 12, 40);
    startle(world, 33, 10, 4);
    expect(groupOf(world, calm[0]!.group).plan).toBe('graze');
  });

  it('вспугнутый на полушаге не прыгает с места на место', () => {
    const world = meadow();
    const deer = herd(world, 24, 24);
    let walker: Animal | undefined;
    for (let i = 0; i < 2000 && !walker; i++) {
      runWild(world, 1);
      walker = deer.find((one) => one.action === 'walk' && world.tick - one.since === 3);
    }
    const before = animalAt(walker!, world.tick);
    frighten(world, groupOf(world, walker!.group), { x: 40, y: 40 });
    const after = animalAt(walker!, world.tick);
    expect(walker!.action).toBe('run');
    expect(apart(before, after)).toBeLessThan(1e-9);
  });

  it('любителя животных подпускают ближе (черта, GDD §4.5)', () => {
    const fled = (traits: string[]) => {
      const world = meadow();
      const deer = herd(world, 24, 24, 3);
      const [person] = world.villagers.list;
      person!.character.traits = traits.map((id) => ({ id })) as Villager['character']['traits'];
      const far = DEER.shy.flee - 1;
      placeVillager(world, person!, 26 + far, 24);
      runWild(world, 5);
      return groupOf(world, deer[0]!.group).plan === 'flee';
    };
    expect(fled([])).toBe(true);
    expect(fled(['animal_lover'])).toBe(false);
  });
});

describe('в мире', () => {
  it('рыба не выходит из воды, звери не заходят в воду и в деревья', () => {
    const world = createWorld(3);
    runWild(world, 3 * TIME.ticksPerDay, () => {
      if (world.tick % 7 !== 0) return;
      for (const animal of world.animals.list) {
        const habitat = habitatOf(world, speciesOf(animal).habitat);
        expect(habitat.piece[animal.toY * world.map.width + animal.toX]).toBeGreaterThan(0);
      }
    });
    expect(world.animals.list.some((animal) => animal.species === 'fish')).toBe(true);
  });

  it('загруженный мир идёт дальше так же, как не прерванный', () => {
    const world = createWorld(6);
    runTicks(world, 1730);
    const loaded = loadWorld(saveWorld(world));
    if (!loaded.ok) throw new Error('сохранение не загрузилось');
    const copy = loaded.world;
    runTicks(world, 700);
    runTicks(copy, 700);
    expect(copy.animals).toEqual(world.animals);
  });

  it('две сотни животных почти ничего не стоят такту', () => {
    const world = createWorld(1);
    crowdAnimals(world, 'deer', 100);
    crowdAnimals(world, 'hare', 60);
    crowdAnimals(world, 'fish', 60);
    expect(world.animals.list.length).toBeGreaterThanOrEqual(220);
    runWild(world, 400);
    const start = performance.now();
    runWild(world, 4000);
    const perTick = (performance.now() - start) / 4000;
    // Measured 0.03–0.05 ms (docs/journal/3.7.md); a tick at ×20 has 5 ms. The bound is loose: a busy
    // machine must not fail it, a search per animal per tick would.
    expect(perTick).toBeLessThan(0.5);
  });
});
