/**
 * Building (step 3.3) — the criteria of the step as scenarios:
 *   - with materials about, a shelter goes through all the stages and people live in it;
 *   - materials are really carried to the plot: nothing appears or is lost;
 *   - under a roof sleep is worth twice as much, and on a winter night without a fire no one freezes;
 *   - building together makes friends; a plot never shuts a passage; a beast does not come in.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import {
  BUILD_STAGES,
  type Building,
  bedsOf,
  bedTiles,
  choosePlot,
  enterShelter,
  feltBy,
  findBuilding,
  kindOf,
  PLOT,
  plotTiles,
  ringTiles,
  stepOut,
} from '../src/sim/building.ts';
import { takeUp } from '../src/sim/burial.ts';
import { TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import { quarriesOf } from '../src/sim/craft.ts';
import { killVillager } from '../src/sim/life.ts';
import { sleepPerTick } from '../src/sim/needs.ts';
import { objectAt, placeObject, removeObject } from '../src/sim/objects.ts';
import { reachableFrom, tileSpeed } from '../src/sim/path.ts';
import { changeRelation, relationOf } from '../src/sim/social.ts';
import { placeVillager, takeAlarm, type Villager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules, fillStore, meadow, plenty, worldOn } from './scenario.ts';

const DAY = TIME.ticksPerDay;

/** A finished shelter `def` with its door at (x, y), as if the people had built it. */
function put(world: World, def: string, x: number, y: number): Building {
  const kind = DATA.buildings.get(def);
  for (const tile of plotTiles(kind, x, y)) {
    const plant = objectAt(world.map, world.objects, tile.x, tile.y);
    if (plant) removeObject(world.map, world.objects, plant.id);
    placeObject(world.map, world.objects, PLOT, tile.x, tile.y);
  }
  const building: Building = {
    ...{ id: world.buildings.nextId++, def, x, y, stage: 'done', work: 0, stock: {}, laid: {} },
    ...{ planned: 0, finished: 0, builders: [], event: 0 },
  };
  world.buildings.list.push(building);
  return building;
}

/** `ticks` ticks in which nobody changes its mind (the one outside would go in under the roof). */
function sleepOn(world: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    for (const villager of world.villagers.list) villager.thought = world.tick + 1;
    stepWorld(world);
  }
}

/** Everyone is well and wants nothing: scenarios about building alone. */
function content(world: World): void {
  plenty(world);
  for (const villager of world.villagers.list) {
    villager.needs = { ...villager.needs, food: 100, water: 100, warmth: 100 };
  }
}

describe('критерий: при наличии материалов шалаш проходит все стадии и в нём живут', () => {
  it('мир 5: навес, потом шалаш — стадии по порядку, материалы приносят руками, счёт сходится, в шалаше спят', () => {
    const world = createWorld(5);
    const seen = new Map<number, string[]>();
    const slept = new Set<number>();
    for (let tick = 0; tick < 60 * DAY; tick++) {
      const before = world.items.built;
      const loads = new Map(world.villagers.list.map((v) => [v.id, v.load?.count ?? 0]));
      stepWorld(world);
      const broken = brokenRules(world);
      if (broken.length > 0) expect(broken).toEqual([]);
      if (world.items.built !== before) {
        // What came to the plot has just been put down by someone standing by it.
        const gave = world.villagers.list.filter((v) => (loads.get(v.id) ?? 0) > 0 && !v.load);
        const site = world.buildings.list.at(-1)!;
        const near = gave.filter((v) => ringTiles(site).some(({ x, y }) => x === v.x && y === v.y));
        const put = near.reduce((sum, v) => sum + loads.get(v.id)!, 0);
        expect(put).toBeGreaterThanOrEqual(world.items.built - before);
      }
      for (const building of world.buildings.list) {
        const stages = seen.get(building.id) ?? [];
        if (stages.at(-1) !== building.stage) stages.push(building.stage);
        seen.set(building.id, stages);
      }
      for (const v of world.villagers.list) {
        if (v.inside !== null && v.action.kind === 'sleep') slept.add(v.inside);
      }
    }
    const [shed, hut] = world.buildings.list as [Building, Building];
    expect([shed.def, hut.def]).toEqual(['lean_to', 'hut']);
    expect(seen.get(shed.id)).toEqual([...BUILD_STAGES]);
    expect(seen.get(hut.id)).toEqual([...BUILD_STAGES]);
    // Twelve poles and twenty armfuls of boughs (GDD §6.4) are in its walls.
    expect(hut.laid.poles).toBeGreaterThanOrEqual(12);
    expect(hut.laid.boughs).toBeGreaterThanOrEqual(20);
    expect(hut.builders.length).toBeGreaterThanOrEqual(2);
    expect(slept).toEqual(new Set([shed.id, hut.id]));
    // The young trees that went into it are stumps now.
    const poles = shed.laid.poles! + hut.laid.poles!;
    const grown = quarriesOf(createWorld(5), 'poles').length;
    expect(grown - quarriesOf(world, 'poles').length).toBeGreaterThanOrEqual(poles / 3);
    const finished = world.events.list.filter((e) => e.type === 'building_finished');
    expect(finished.map((e) => [e.def, e.first])).toEqual([
      ['lean_to', true],
      ['hut', true],
    ]);
  }, 60_000);

  it('20 миров × 3 года: в каждом есть крыша, на всех крышах хватило мест хотя бы двоим', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const world = createWorld(seed);
      runTicks(world, 3 * TICKS_PER_YEAR);
      expect(bedsOf(world), `мир ${seed}`).toBeGreaterThanOrEqual(2);
      expect(brokenRules(world), `мир ${seed}`).toEqual([]);
    }
  }, 60_000);
});

describe('материалы', () => {
  it('срубленное молодое дерево: пень на его месте, три жерди в руках; сырья в мире меньше на дерево', () => {
    const rows = meadow(24, 16);
    rows[8] = '...Y....................';
    const world = worldOn(rows, [
      { x: 6, y: 8 },
      { x: 20, y: 4 },
    ]);
    const [man] = world.villagers.list as [Villager];
    const tree = quarriesOf(world, 'poles')[0]!;
    expect(tree).toMatchObject({ x: 3, y: 8 });
    placeVillager(world, man, 4, 8);
    man.plan = { activity: 'timber', utility: 1, since: 0, steps: [] };
    man.action = { kind: 'fell', object: tree.id, resource: 'poles', until: world.tick + 30 };
    for (let i = 0; i < 29; i++) stepWorld(world);
    expect(objectAt(world.map, world.objects, 3, 8)?.def).toBe('oak_young');
    stepWorld(world);
    expect(objectAt(world.map, world.objects, 3, 8)?.def).toBe('stump');
    expect(world.items.gathered).toBe(3);
    // Nothing falls from it or is taken off it any more: the lists of trees are up to date.
    expect(quarriesOf(world, 'poles')).toEqual([]);
    expect(brokenRules(world)).toEqual([]);
  });

  it('зверь спугнул носильщика: жерди лежат на земле, дело снова свободно, потом их донесли', () => {
    const world = createWorld(5);
    const carrier = () =>
      world.villagers.list.find((v) => v.load?.resource === 'poles' && v.action.kind === 'walk');
    for (let tick = 0; tick < 20 * DAY && !carrier(); tick++) stepWorld(world);
    const villager = carrier()!;
    const { count } = villager.load!;
    takeAlarm(world, villager, 'hide', 'fire');
    expect(villager.load).toBeNull();
    expect(villager.task).toBeNull();
    const lying = () => world.items.list.filter((item) => item.resource === 'poles');
    expect(lying().reduce((sum, item) => sum + item.count, 0)).toBe(count);
    expect(brokenRules(world)).toEqual([]);
    for (let tick = 0; tick < 8 * DAY && lying().length > 0; tick++) stepWorld(world);
    expect(lying()).toEqual([]);
    expect(brokenRules(world)).toEqual([]);
  }, 60_000);
});

describe('ночлег под крышей', () => {
  it('сон под крышей ×1, на земле ×0,5 (GDD §4.2)', () => {
    const hut = DATA.buildings.get('hut');
    expect(hut.bed).toBe(1);
    expect(sleepPerTick(hut.bed)).toBeCloseTo(2 * sleepPerTick());
    const world = worldOn(meadow(30, 20), [
      { x: 10, y: 10 },
      { x: 20, y: 4 },
    ]);
    const [man, woman] = world.villagers.list as [Villager, Villager];
    world.tick = DAY - 100;
    const home = put(world, 'hut', 10, 9);
    expect(enterShelter(world, man, home.id)).toBe(true);
    for (const v of [man, woman]) {
      v.needs.sleep = 40;
      v.action = { kind: 'sleep', fainted: false };
    }
    sleepOn(world, 40);
    expect(man.needs.sleep - 40).toBeCloseTo(2 * (woman.needs.sleep - 40), 5);
  });

  it('зимняя ночь без костра: под крышей теряют вдвое меньше тепла, чем под небом', () => {
    const world = worldOn(meadow(30, 20), [
      { x: 10, y: 10 },
      { x: 20, y: 4 },
    ]);
    world.tick = 10 * DAY + 300;
    world.weather = { ...world.weather, kind: 'clear', until: 1e9 };
    const [man, woman] = world.villagers.list as [Villager, Villager];
    enterShelter(world, man, put(world, 'hut', 10, 9).id);
    for (const v of [man, woman]) {
      v.action = { kind: 'sleep', fainted: false };
      v.needs.warmth = 70;
    }
    expect(feltBy(world, man) - feltBy(world, woman)).toBe(DATA.buildings.get('hut').warm);
    sleepOn(world, 100);
    expect(woman.needs.warmth).toBeLessThan(60);
    expect(70 - man.needs.warmth).toBeLessThan((70 - woman.needs.warmth) / 2);
  });

  it('мест не больше, чем в данных; каждый на своём; просыпаясь, выходят к двери', () => {
    const world = createWorld(5);
    runTicks(world, 12 * TICKS_PER_YEAR);
    const home = world.buildings.list.find((b) => b.def === 'hut' && b.stage === 'done')!;
    for (const v of world.villagers.list) stepOut(world, v);
    const grown = world.villagers.list.filter((v) => v.action.kind !== 'carried');
    const entered = grown.filter((v) => enterShelter(world, v, home.id));
    expect(entered).toHaveLength(kindOf(home).beds);
    const beds = bedTiles(home).map(({ x, y }) => `${x},${y}`);
    expect(entered.map((v) => `${v.x},${v.y}`).sort()).toEqual([...beds].sort());
    const [one] = entered as [Villager];
    expect(stepOut(world, one)).not.toBeNull();
    expect(one.inside).toBeNull();
    expect(tileSpeed(world.map, world.objects, one.x, one.y)).toBeGreaterThan(0);
    expect(ringTiles(home).some(({ x, y }) => x === one.x && y === one.y)).toBe(true);
  }, 60_000);

  it('несущий умершего оставляет тело снаружи: под крышу его не вносят', () => {
    const world = createWorld(2);
    const home = put(world, 'hut', world.camp.x, world.camp.y - 5);
    const [man, woman] = world.villagers.list as [Villager, Villager];
    killVillager(world, woman, 'old_age', { kind: 'rule', rule: 'age' });
    const body = world.dead.list[0]!;
    takeUp(man, body);
    const from = { x: man.x, y: man.y };
    expect(enterShelter(world, man, home.id)).toBe(true);
    expect(man.bearing).toBeNull();
    expect(body.rest).toEqual({ kind: 'lying', ...from });
  });

  it('умерший под крышей лежит у двери — его можно похоронить', () => {
    const world = createWorld(2);
    const home = put(world, 'hut', world.camp.x, world.camp.y - 5);
    const [man] = world.villagers.list as [Villager];
    enterShelter(world, man, home.id);
    killVillager(world, man, 'old_age', { kind: 'rule', rule: 'age' });
    const { rest } = world.dead.list[0]!;
    expect(rest).toMatchObject({ kind: 'lying' });
    expect(tileSpeed(world.map, world.objects, rest.x, rest.y)).toBeGreaterThan(0);
  });
});

describe('толока: строившие вместе сближаются', () => {
  it('двое за одной стройкой ближе, чем двое поодаль', () => {
    const world = worldOn(meadow(40, 30));
    const [man, woman] = world.villagers.list as [Villager, Villager];
    fillStore(world);
    changeRelation(world, man.id, woman.id, 0);
    const site = put(world, 'hut', 12, 12);
    site.stage = 'frame';
    site.stock = { poles: 12, boughs: 20 };
    world.items.made += 32;
    world.items.built += 32;
    [
      { v: man, x: 10, y: 11 },
      { v: woman, x: 12, y: 13 },
    ].forEach(({ v, x, y }) => {
      placeVillager(world, v, x, y);
      v.plan = { activity: 'build', utility: 1, since: world.tick, steps: [] };
      v.action = {
        ...{ kind: 'build', building: site.id, def: 'hut', stage: 'frame' },
        until: world.tick + 41,
      };
    });
    const before = relationOf(world, man.id, woman.id)?.value ?? 0;
    for (let i = 0; i < 40; i++) {
      stepWorld(world);
      content(world);
    }
    const after = relationOf(world, man.id, woman.id)!.value;
    // A shift together: a tenth of a day of `helpPerDay` and of time side by side.
    expect(after - before).toBeGreaterThan(DATA.balance.building.helpPerDay * 0.09);
    // Two at once — twice the work of one, and the poles go from the heap into the frame.
    expect(site.work).toBeGreaterThan(60);
    expect(site.laid.poles! + site.stock.poles!).toBe(12);
    expect(site.laid.poles).toBeGreaterThan(3);
    expect(brokenRules(world)).toEqual([]);
  });
});

describe('место для постройки', () => {
  it('40 миров: у костра, свободное, кругом проход — постройка никого не запирает', () => {
    const { plotFrom, plotReach } = DATA.balance.building;
    let found = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const world = createWorld(seed);
      const { map, objects, camp } = world;
      const def = DATA.buildings.get('hut');
      for (let n = 0; n < 3; n++) {
        const place = choosePlot(world, def);
        if (!place) break;
        found += 1;
        const tiles = plotTiles(def, place.x, place.y);
        const before = reachableFrom(map, objects, camp);
        put(world, 'hut', place.x, place.y);
        const after = reachableFrom(map, objects, camp);
        const taken = new Set(tiles.map(({ x, y }) => y * map.width + x));
        const lost = before.filter((open, at) => open === 1 && after[at] !== 1 && !taken.has(at));
        expect(lost.length, `мир ${seed}`).toBe(0);
        for (const { x, y } of tiles) {
          const far = Math.hypot(x - camp.x, y - camp.y);
          expect(far).toBeGreaterThanOrEqual(plotFrom);
          expect(far).toBeLessThanOrEqual(plotReach + 3);
        }
      }
    }
    // Three huts fit in nearly every world.
    expect(found).toBeGreaterThanOrEqual(40 * 3 * 0.9);
  }, 60_000);

  it('кругом лес: места нет — на доске сказано почему', () => {
    const world = worldOn([
      'TTTTTTTTTTTTTT',
      'TTTT......TTTT',
      'TTTT......TTTT',
      'TTTT......TTTT',
      'TTTTTTTTTTTTTT',
    ]);
    runTicks(world, DAY + 1);
    expect(world.buildings.list).toEqual([]);
    const need = world.board.needs.find(({ id }) => id === 'shelter')!;
    expect(need).toMatchObject({ blocked: 'no_place', want: 2 });
  });
});

describe('зверь под крышу не суётся', () => {
  it('спящий под крышей не вздрагивает от зверя и спокоен', () => {
    const world = createWorld(2);
    const home = put(world, 'lean_to', world.camp.x, world.camp.y - 6);
    const [man] = world.villagers.list as [Villager];
    enterShelter(world, man, home.id);
    man.action = { kind: 'sleep', fainted: false };
    world.tick = 350;
    sleepOn(world, 30);
    expect(man.inside).toBe(home.id);
    expect(findBuilding(world, home.id)).toBe(home);
    expect(man.safety).toBeGreaterThanOrEqual(DATA.balance.danger.safety.calm);
  });
});
