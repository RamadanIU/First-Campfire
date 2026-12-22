import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { loadErrorText } from '../ui/texts.ts';
import { hurt } from './alarm.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import { hashState } from './hash.ts';
import { layRemains } from './predators.ts';
import {
  dataFingerprint,
  type LoadResult,
  loadWorld,
  SAVE_FORMAT,
  SAVE_VERSION,
  type SaveProblem,
  saveWorld,
} from './save.ts';
import { createWorld, runTicks, type World } from './world.ts';

function worldAt(seed: number, ticks: number): World {
  const world = createWorld(seed);
  runTicks(world, ticks);
  return world;
}

function loaded(result: LoadResult): World {
  if (!result.ok) throw new Error(`не загрузилось: ${JSON.stringify(result.error)}`);
  return result.world;
}

function problemOf(result: LoadResult): SaveProblem {
  if (result.ok) throw new Error('ожидалась ошибка, а сохранение загрузилось');
  expect(loadErrorText(result.error).length).toBeGreaterThan(10);
  return result.error.code;
}

/** A save as parsed JSON, loosely typed: tests break it on purpose. */
interface SaveJson {
  version?: unknown;
  seed: number;
  tick: number;
  hash?: string;
  data?: string;
  world?: unknown;
}

/** The world inside a parsed save, for edits. */
const worldIn = (save: SaveJson) => save.world as World & Record<string, unknown>;

/** Save text with its parsed JSON changed by `edit` (the hash is NOT recomputed). */
function edited(text: string, edit: (save: SaveJson) => void): string {
  const save = JSON.parse(text);
  edit(save);
  return JSON.stringify(save);
}

describe('сохранение и загрузка', () => {
  it('мир → текст → мир: тот же хэш и те же данные', () => {
    const world = worldAt(42, 7_000);
    const copy = loaded(loadWorld(saveWorld(world)));
    expect(hashState(copy)).toBe(hashState(world));
    expect(copy).toEqual(world);
  });

  it('сохранение начинается с заголовка: формат, версия, зерно, тик, хэш, отпечаток таблиц', () => {
    const world = worldAt(7, 9_000);
    const text = saveWorld(world);
    expect(text.startsWith(`{"format":"${SAVE_FORMAT}","version":${SAVE_VERSION},`)).toBe(true);
    const { world: _, ...header } = JSON.parse(text);
    expect(header).toEqual({
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      seed: 7,
      tick: 9_000,
      hash: hashState(world),
      data: dataFingerprint(),
    });
    const result = loadWorld(text);
    expect(result.ok && result.header).toEqual(header);
    expect(result.ok && result.warnings).toEqual([]);
  });

  it('сохранение не меняет мир и одинаково при повторе', () => {
    const world = worldAt(3, 2_500);
    const before = hashState(world);
    const text = saveWorld(world);
    expect(hashState(world)).toBe(before);
    expect(saveWorld(world)).toBe(text);
  });

  it('открывает сохранение, которое переформатировали (отступы, переносы строк)', () => {
    const world = worldAt(5, 1_234);
    const pretty = JSON.stringify(JSON.parse(saveWorld(world)), null, 2);
    expect(hashState(loaded(loadWorld(pretty)))).toBe(hashState(world));
  });

  it('типизированные массивы сохраняются байт в байт', () => {
    const world = worldAt(1, 10) as World & Record<string, unknown>;
    const big = new Uint16Array(70_000).map((_, i) => (i * 7919) % 65_536);
    Object.assign(world, {
      grid: {
        ground: new Uint8Array([0, 1, 2, 255]),
        clamped: new Uint8ClampedArray([0, 128, 255]),
        height: new Int16Array([-32768, -1, 0, 32767]),
        ids: new Int32Array([-1, 2_000_000_000]),
        mask: new Uint32Array([0, 0xffffffff]),
        wet: new Float32Array([0.1, -2.5, Number.NaN, 1e-30]),
        exact: new Float64Array([Math.PI, -0, 1e300]),
        small: new Int8Array([-128, 127]),
        empty: new Float64Array(0),
        // A view into the middle of a bigger buffer: only its own bytes are saved.
        slice: new Uint16Array([9, 8, 7, 6, 5]).subarray(1, 4),
        big,
      },
    });
    const copy = loaded(loadWorld(saveWorld(world))) as World & {
      grid: Record<string, ArrayLike<number>>;
    };
    expect(hashState(copy)).toBe(hashState(world));
    const { height, slice, wet, empty } = copy.grid;
    expect(height).toBeInstanceOf(Int16Array);
    expect(Array.from(height!)).toEqual([-32768, -1, 0, 32767]);
    expect(Array.from(slice!)).toEqual([8, 7, 6]);
    expect(Number.isNaN(wet![2])).toBe(true);
    expect(copy.grid.big).toEqual(big);
    expect(empty).toBeInstanceOf(Float64Array);
  });

  it('число, которое не сохранить (NaN, бесконечность), — ошибка с именем поля', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const world = worldAt(1, 10) as World & Record<string, unknown>;
      world.hunger = { level: bad };
      expect(() => saveWorld(world)).toThrow(/поле «level»/);
    }
  });

  it('не простые данные в мире — ошибка с путём', () => {
    const world = worldAt(1, 10);
    Object.assign(world.villagers.list[0]!, { memory: new Map() });
    expect(() => saveWorld(world)).toThrow(/villagers\.list\.0\.memory/);
  });
});

describe('плохие сохранения не роняют игру', () => {
  const text = saveWorld(worldAt(9, 3_000));

  it('пустое', () => {
    expect(problemOf(loadWorld(''))).toBe('empty');
    expect(problemOf(loadWorld('  \n '))).toBe('empty');
  });

  it('чужие файлы и чужой JSON', () => {
    for (const alien of [
      'привет, мир',
      '\x89PNG\r\n\x1a\n\0\0\0\rIHDR',
      '{"name": "другая игра", "level": 3}',
      '[1, 2, 3]',
      '"строка"',
      'null',
      '42',
      '{"format": "some-other-game/world", "version": 1}',
    ]) {
      expect(problemOf(loadWorld(alien)), alien).toBe('not_save');
    }
  });

  it('обрезанное', () => {
    for (const length of [20, 100, Math.floor(text.length / 2), text.length - 1]) {
      expect(problemOf(loadWorld(text.slice(0, length))), `${length} знаков`).toBe('damaged');
    }
  });

  it('изменённое: мир не сходится с контрольной суммой', () => {
    const changes: ((save: SaveJson) => void)[] = [
      (save) => {
        worldIn(save).events.list[5]!.tick += 1;
      },
      (save) => {
        worldIn(save).rng.fireflies.a ^= 1;
      },
      (save) => {
        worldIn(save).events.list.pop();
      },
      (save) => {
        worldIn(save).extra = true;
      },
      (save) => {
        save.hash = '0000000000000000';
      },
    ];
    for (const change of changes) {
      expect(problemOf(loadWorld(edited(text, change)))).toBe('damaged');
    }
  });

  it('заголовок не совпадает с миром или неполный', () => {
    const changes: ((save: SaveJson) => void)[] = [
      (save) => {
        save.tick += 1;
      },
      (save) => {
        save.seed = 10;
      },
      (save) => {
        delete save.hash;
      },
      (save) => {
        delete save.data;
      },
      (save) => {
        delete save.world;
      },
      (save) => {
        save.world = [1, 2];
      },
      (save) => {
        save.version = '1';
      },
      (save) => {
        save.version = 0;
      },
      (save) => {
        delete save.version;
      },
    ];
    for (const change of changes) {
      expect(problemOf(loadWorld(edited(text, change)))).toBe('damaged');
    }
  });

  it('испорченный типизированный массив', () => {
    const world = worldAt(1, 1) as World & Record<string, unknown>;
    world.grid = new Uint16Array([1, 2, 3]);
    const good = saveWorld(world);
    const bad = [
      good.replace(/"base64":"[^"]*"/, '"base64":"не base64!"'),
      good.replace(/"base64":"[^"]*"/, '"base64":"AQID"'), // 3 bytes — not whole Uint16 values
      good.replace('"$typed":"Uint16Array"', '"$typed":"Map"'),
    ];
    for (const text of bad) expect(problemOf(loadWorld(text))).toBe('damaged');
  });

  it('из более новой версии игры', () => {
    const newer = edited(text, (save) => {
      save.version = SAVE_VERSION + 1;
    });
    expect(problemOf(loadWorld(newer))).toBe('too_new');
  });

  it('из старой версии без переноса — отказ, с переносом — открывается', () => {
    const world = worldAt(4, 500);
    const old = saveWorld(world);
    expect(problemOf(loadWorld(old, { version: SAVE_VERSION + 1, migrations: {} }))).toBe(
      'too_old',
    );
    const result = loadWorld(old, {
      version: SAVE_VERSION + 2,
      migrations: {
        [SAVE_VERSION]: (w) => ({ ...w, weather: 'ясно' }),
        [SAVE_VERSION + 1]: (w) => ({
          ...w,
          weather: { sky: w.weather, wind: 0 },
        }),
      },
    });
    const upgraded = loaded(result) as World & Record<string, unknown>;
    expect(upgraded.weather).toEqual({ sky: 'ясно', wind: 0 });
    expect(upgraded.tick).toBe(500);
    expect(result.ok && result.header.version).toBe(SAVE_VERSION);
  });

  it('таблицы данных изменились после сохранения — предупреждение, а не отказ', () => {
    const other = edited(text, (save) => {
      save.data = '0123456789abcdef';
    });
    const result = loadWorld(other);
    expect(result.ok).toBe(true);
    expect(result.ok && result.warnings.map((w) => w.code)).toEqual(['data_changed']);
  });
});

// --- The shape of the world and the save format version -----------------------------------

/**
 * Every place in the world state with the kind of value found there: `events.list[].tick: number`.
 * Values of the discriminating fields `type` and `kind` are part of the shape (an event type
 * renamed is a change of format too).
 */
function shapeOf(value: unknown, path: string, out: Set<string>): void {
  const at = path === '' ? '(мир)' : path;
  if (value === null) {
    out.add(`${at}: null`);
  } else if (Array.isArray(value)) {
    out.add(`${at}: array`);
    for (const item of value) shapeOf(item, `${path}[]`, out);
  } else if (ArrayBuffer.isView(value)) {
    out.add(`${at}: ${value.constructor.name}`);
  } else if (typeof value === 'object') {
    out.add(`${at}: object`);
    for (const [key, item] of Object.entries(value)) {
      shapeOf(item, path === '' ? key : `${path}.${key}`, out);
    }
  } else if (typeof value === 'string' && /(^|\.)(type|kind)$/.test(path)) {
    out.add(`${at} = "${value}"`);
  } else {
    out.add(`${at}: ${typeof value}`);
  }
}

/**
 * Shape of a world over its first two years: sampled every 10 ticks, by day and by night, all event
 * types included — often enough to catch short actions (a walk to the water, a drink) that need
 * them only every few days (step 1.4, ADR-024). Two years since step 1.9: with the fire the first
 * meal of world 1 came after its first year.
 */
function sampleShape(): string[] {
  const out = new Set<string>();
  const world = createWorld(1);
  // Three years (step 2.3): world 1 has a union, a pregnancy and its first child by then.
  for (let tick = 0; tick <= 3 * TICKS_PER_YEAR; tick += 10) {
    shapeOf(world, '', out);
    runTicks(world, 10);
  }
  // Step 3.9: a wound from a beast and what is left of its prey — rare in three years.
  hurt(world, world.villagers.list[0]!, 5, DATA.animals.get('wolf'), 0);
  layRemains(world, world.animals.list[0]!);
  shapeOf(world, '', out);
  return [...out].sort();
}

/**
 * The shape of the world in the current save format version (SAVE_VERSION).
 *
 * The world changed shape (a new system, a new field, a renamed event)? Then old saves no longer
 * fit it. Do this, in the same step:
 *   1. raise SAVE_VERSION in ./save.ts;
 *   2. replace this list with the new one (the failing test prints it; the PR diff shows what changed);
 *   3. add a line to SHAPE_HISTORY below with the fingerprint the failing test prints;
 *   4. from stage 5 — add a migration from the old version to MIGRATIONS (./save.ts) and a test.
 */
const CURRENT_SHAPE: string[] = [
  '(мир): object',
  'animals.groups: array',
  'animals.groups[].alarm: number',
  'animals.groups[].id: number',
  'animals.groups[].plan: string',
  'animals.groups[].species: string',
  'animals.groups[].until: number',
  'animals.groups[].x: number',
  'animals.groups[].y: number',
  'animals.groups[]: object',
  'animals.list: array',
  'animals.list[].action: string',
  'animals.list[].born: number',
  'animals.list[].dies: number',
  'animals.list[].facing: string',
  'animals.list[].group: number',
  'animals.list[].id: number',
  'animals.list[].sex: string',
  'animals.list[].since: number',
  'animals.list[].species: string',
  'animals.list[].toX: number',
  'animals.list[].toY: number',
  'animals.list[].until: number',
  'animals.list[].x: number',
  'animals.list[].y: number',
  'animals.list[]: object',
  'animals.nextGroup: number',
  'animals.nextId: number',
  'animals.tally.bear.born: number',
  'animals.tally.bear.came: number',
  'animals.tally.bear.died: number',
  'animals.tally.bear.eaten: number',
  'animals.tally.bear.taken: number',
  'animals.tally.bear: object',
  'animals.tally.deer.born: number',
  'animals.tally.deer.came: number',
  'animals.tally.deer.died: number',
  'animals.tally.deer.eaten: number',
  'animals.tally.deer.taken: number',
  'animals.tally.deer: object',
  'animals.tally.fish.born: number',
  'animals.tally.fish.came: number',
  'animals.tally.fish.died: number',
  'animals.tally.fish.eaten: number',
  'animals.tally.fish.taken: number',
  'animals.tally.fish: object',
  'animals.tally.hare.born: number',
  'animals.tally.hare.came: number',
  'animals.tally.hare.died: number',
  'animals.tally.hare.eaten: number',
  'animals.tally.hare.taken: number',
  'animals.tally.hare: object',
  'animals.tally.wolf.born: number',
  'animals.tally.wolf.came: number',
  'animals.tally.wolf.died: number',
  'animals.tally.wolf.eaten: number',
  'animals.tally.wolf.taken: number',
  'animals.tally.wolf: object',
  'animals.tally: object',
  'animals: object',
  'board.counted: number',
  'board.done.berries: number',
  'board.done.firewood: number',
  'board.done.food_store: number',
  'board.done.scattered: number',
  'board.done.shelter: number',
  'board.done.tools: number',
  'board.done.winter_wood: number',
  'board.done: object',
  'board.dropped.berries: number',
  'board.dropped.firewood: number',
  'board.dropped.food_store: number',
  'board.dropped.scattered: number',
  'board.dropped.shelter: number',
  'board.dropped.tools: number',
  'board.dropped.winter_wood: number',
  'board.dropped: object',
  'board.needs: array',
  'board.needs[].blocked: null',
  'board.needs[].blocked: string',
  'board.needs[].coming: number',
  'board.needs[].have: number',
  'board.needs[].id: string',
  'board.needs[].priority: number',
  'board.needs[].since: number',
  'board.needs[].voices: number',
  'board.needs[].want: number',
  'board.needs[]: object',
  'board.stale: boolean',
  'board: object',
  'buildings.list: array',
  'buildings.list[].builders: array',
  'buildings.list[].builders[]: number',
  'buildings.list[].def: string',
  'buildings.list[].event: number',
  'buildings.list[].finished: number',
  'buildings.list[].id: number',
  'buildings.list[].laid.boughs: number',
  'buildings.list[].laid.poles: number',
  'buildings.list[].laid: object',
  'buildings.list[].planned: number',
  'buildings.list[].stage: string',
  'buildings.list[].stock.boughs: number',
  'buildings.list[].stock.poles: number',
  'buildings.list[].stock: object',
  'buildings.list[].work: number',
  'buildings.list[].x: number',
  'buildings.list[].y: number',
  'buildings.list[]: object',
  'buildings.nextId: number',
  'buildings.noPlace: boolean',
  'buildings: object',
  'camp.pile.x: number',
  'camp.pile.y: number',
  'camp.pile: object',
  'camp.store.x: number',
  'camp.store.y: number',
  'camp.store: object',
  'camp.workshop.x: number',
  'camp.workshop.y: number',
  'camp.workshop: object',
  'camp.x: number',
  'camp.y: number',
  'camp: object',
  'crafts.abilities: array',
  'crafts.abilities[]: string',
  'crafts.made: array',
  'crafts.made[]: string',
  'crafts: object',
  'dead.ground: null',
  'dead.list: array',
  'dead: object',
  'events.digest: array',
  'events.digest[].counts: array',
  'events.digest[].counts[]: number',
  'events.digest[].year: number',
  'events.digest[]: object',
  'events.list: array',
  'events.list[].again: boolean',
  'events.list[].builders: array',
  'events.list[].builders[]: number',
  'events.list[].building: number',
  'events.list[].burned: number',
  'events.list[].cause.activity: string',
  'events.list[].cause.event: number',
  'events.list[].cause.kind = "decision"',
  'events.list[].cause.kind = "event"',
  'events.list[].cause.kind = "rule"',
  'events.list[].cause.need: string',
  'events.list[].cause.rule: string',
  'events.list[].cause.villager: number',
  'events.list[].cause: object',
  'events.list[].chance: number',
  'events.list[].count: number',
  'events.list[].day: number',
  'events.list[].days: number',
  'events.list[].def: string',
  'events.list[].distance: number',
  'events.list[].father: number',
  'events.list[].first: boolean',
  'events.list[].food: string',
  'events.list[].frail: boolean',
  'events.list[].from: string',
  'events.list[].generation: number',
  'events.list[].gifted: array',
  'events.list[].id: number',
  'events.list[].item: string',
  'events.list[].kin: null',
  'events.list[].kinship: number',
  'events.list[].level: string',
  'events.list[].lit: boolean',
  'events.list[].lit: number',
  'events.list[].mother: number',
  'events.list[].name: string',
  'events.list[].names: array',
  'events.list[].names[]: string',
  'events.list[].object: number',
  'events.list[].other: number',
  'events.list[].own: boolean',
  'events.list[].phase: string',
  'events.list[].points: number',
  'events.list[].quarrel: boolean',
  'events.list[].recipe: string',
  'events.list[].relation: number',
  'events.list[].season: string',
  'events.list[].seated: boolean',
  'events.list[].seed: number',
  'events.list[].sex: string',
  'events.list[].sexes: array',
  'events.list[].sexes[]: string',
  'events.list[].skill: string',
  'events.list[].species: string',
  'events.list[].stored: boolean',
  'events.list[].teacher: null',
  'events.list[].tick: number',
  'events.list[].to: string',
  'events.list[].twin: boolean',
  'events.list[].type = "animals_came"',
  'events.list[].type = "beasts_came"',
  'events.list[].type = "building_begun"',
  'events.list[].type = "building_finished"',
  'events.list[].type = "fire_lit"',
  'events.list[].type = "fire_out"',
  'events.list[].type = "fireflies_gone"',
  'events.list[].type = "fireflies_rose"',
  'events.list[].type = "food_found"',
  'events.list[].type = "gear_worn"',
  'events.list[].type = "item_crafted"',
  'events.list[].type = "phase_started"',
  'events.list[].type = "season_started"',
  'events.list[].type = "skill_level"',
  'events.list[].type = "villager_arrived"',
  'events.list[].type = "villager_born"',
  'events.list[].type = "villager_conceived"',
  'events.list[].type = "villager_mauled"',
  'events.list[].type = "villagers_talked"',
  'events.list[].type = "villagers_united"',
  'events.list[].type = "wanderers_seen"',
  'events.list[].type = "weather_changed"',
  'events.list[].type = "world_created"',
  'events.list[].type = "year_started"',
  'events.list[].villager: number',
  'events.list[].villagers: array',
  'events.list[].villagers[]: number',
  'events.list[].x: number',
  'events.list[].y: number',
  'events.list[].year: number',
  'events.list[]: object',
  'events.nextId: number',
  'events: object',
  'fire.fed: number',
  'fire.fuel: number',
  'fire.lit: number',
  'fire.object: number',
  'fire.wet: number',
  'fire: object',
  'fireflies.nextId: number',
  'fireflies.swarm: array',
  'fireflies.swarm[].id: number',
  'fireflies.swarm[].lit: boolean',
  'fireflies.swarm[].prevX: number',
  'fireflies.swarm[].prevY: number',
  'fireflies.swarm[].vx: number',
  'fireflies.swarm[].vy: number',
  'fireflies.swarm[].x: number',
  'fireflies.swarm[].y: number',
  'fireflies.swarm[]: object',
  'fireflies: object',
  'items.built: number',
  'items.burned: number',
  'items.crafted: number',
  'items.eaten: number',
  'items.gathered: number',
  'items.list: array',
  'items.list[].count: number',
  'items.list[].id: number',
  'items.list[].place: string',
  'items.list[].resource: string',
  'items.list[].spoils: number',
  'items.list[].x: number',
  'items.list[].y: number',
  'items.list[]: object',
  'items.made: number',
  'items.nextId: number',
  'items.picked: number',
  'items.rotted: number',
  'items.spoiled: number',
  'items.used: number',
  'items.worn: number',
  'items: object',
  'map.chunkSize: number',
  'map.cover: Uint8Array',
  'map.coverTypes: array',
  'map.coverTypes[]: string',
  'map.fields.wear: Uint16Array',
  'map.fields: object',
  'map.ground: Uint8Array',
  'map.groundTypes: array',
  'map.groundTypes[]: string',
  'map.height: number',
  'map.object: Uint32Array',
  'map.width: number',
  'map: object',
  'objects.list: array',
  'objects.list[].def: string',
  'objects.list[].id: number',
  'objects.list[].state: string',
  'objects.list[].stock: number',
  'objects.list[].x: number',
  'objects.list[].y: number',
  'objects.list[]: object',
  'objects.nextId: number',
  'objects: object',
  'predators.packs: array',
  'predators.packs[].bites: number',
  'predators.packs[].calm: number',
  'predators.packs[].dark: number',
  'predators.packs[].den.x: number',
  'predators.packs[].den.y: number',
  'predators.packs[].den: object',
  'predators.packs[].food: number',
  'predators.packs[].group: number',
  'predators.packs[].mode: string',
  'predators.packs[].prey: number',
  'predators.packs[].seen: number',
  'predators.packs[].side: number',
  'predators.packs[].since: number',
  'predators.packs[].until: number',
  'predators.packs[].x: number',
  'predators.packs[].y: number',
  'predators.packs[]: object',
  'predators.remains: array',
  'predators.remains[].facing: string',
  'predators.remains[].sex: string',
  'predators.remains[].species: string',
  'predators.remains[].tick: number',
  'predators.remains[].x: number',
  'predators.remains[].y: number',
  'predators.remains[].young: boolean',
  'predators.remains[]: object',
  'predators: object',
  'relations: array',
  'relations[].a: number',
  'relations[].b: number',
  'relations[].chemistry: number',
  'relations[].since: number',
  'relations[].value: number',
  'relations[]: object',
  'rng.aging.a: number',
  'rng.aging.b: number',
  'rng.aging.c: number',
  'rng.aging.d: number',
  'rng.aging: object',
  'rng.animals.a: number',
  'rng.animals.b: number',
  'rng.animals.c: number',
  'rng.animals.d: number',
  'rng.animals: object',
  'rng.character.a: number',
  'rng.character.b: number',
  'rng.character.c: number',
  'rng.character.d: number',
  'rng.character: object',
  'rng.family.a: number',
  'rng.family.b: number',
  'rng.family.c: number',
  'rng.family.d: number',
  'rng.family: object',
  'rng.fireflies.a: number',
  'rng.fireflies.b: number',
  'rng.fireflies.c: number',
  'rng.fireflies.d: number',
  'rng.fireflies: object',
  'rng.genetics.a: number',
  'rng.genetics.b: number',
  'rng.genetics.c: number',
  'rng.genetics.d: number',
  'rng.genetics: object',
  'rng.growth.a: number',
  'rng.growth.b: number',
  'rng.growth.c: number',
  'rng.growth.d: number',
  'rng.growth: object',
  'rng.items.a: number',
  'rng.items.b: number',
  'rng.items.c: number',
  'rng.items.d: number',
  'rng.items: object',
  'rng.kinship.a: number',
  'rng.kinship.b: number',
  'rng.kinship.c: number',
  'rng.kinship.d: number',
  'rng.kinship: object',
  'rng.map.a: number',
  'rng.map.b: number',
  'rng.map.c: number',
  'rng.map.d: number',
  'rng.map: object',
  'rng.minds.a: number',
  'rng.minds.b: number',
  'rng.minds.c: number',
  'rng.minds.d: number',
  'rng.minds: object',
  'rng.predators.a: number',
  'rng.predators.b: number',
  'rng.predators.c: number',
  'rng.predators.d: number',
  'rng.predators: object',
  'rng.profiles.a: number',
  'rng.profiles.b: number',
  'rng.profiles.c: number',
  'rng.profiles.d: number',
  'rng.profiles: object',
  'rng.skills.a: number',
  'rng.skills.b: number',
  'rng.skills.c: number',
  'rng.skills.d: number',
  'rng.skills: object',
  'rng.social.a: number',
  'rng.social.b: number',
  'rng.social.c: number',
  'rng.social.d: number',
  'rng.social: object',
  'rng.villagers.a: number',
  'rng.villagers.b: number',
  'rng.villagers.c: number',
  'rng.villagers.d: number',
  'rng.villagers: object',
  'rng.wanderers.a: number',
  'rng.wanderers.b: number',
  'rng.wanderers.c: number',
  'rng.wanderers.d: number',
  'rng.wanderers: object',
  'rng.weather.a: number',
  'rng.weather.b: number',
  'rng.weather.c: number',
  'rng.weather.d: number',
  'rng.weather: object',
  'rng: object',
  'seed: number',
  'tick: number',
  'villagers.list: array',
  'villagers.list[].action.building: number',
  'villagers.list[].action.bush: number',
  'villagers.list[].action.count: number',
  'villagers.list[].action.def: string',
  'villagers.list[].action.fainted: boolean',
  'villagers.list[].action.food: string',
  'villagers.list[].action.goal.x: number',
  'villagers.list[].action.goal.y: number',
  'villagers.list[].action.goal: object',
  'villagers.list[].action.item: number',
  'villagers.list[].action.kind = "await"',
  'villagers.list[].action.kind = "build"',
  'villagers.list[].action.kind = "carried"',
  'villagers.list[].action.kind = "collect"',
  'villagers.list[].action.kind = "craft"',
  'villagers.list[].action.kind = "drink"',
  'villagers.list[].action.kind = "eat"',
  'villagers.list[].action.kind = "equip"',
  'villagers.list[].action.kind = "fell"',
  'villagers.list[].action.kind = "gaze"',
  'villagers.list[].action.kind = "guard"',
  'villagers.list[].action.kind = "idle"',
  'villagers.list[].action.kind = "kindle"',
  'villagers.list[].action.kind = "pick_up"',
  'villagers.list[].action.kind = "put_down"',
  'villagers.list[].action.kind = "sit"',
  'villagers.list[].action.kind = "sleep"',
  'villagers.list[].action.kind = "stoke"',
  'villagers.list[].action.kind = "take"',
  'villagers.list[].action.kind = "talk"',
  'villagers.list[].action.kind = "unload"',
  'villagers.list[].action.kind = "walk"',
  'villagers.list[].action.lead: boolean',
  'villagers.list[].action.next: number',
  'villagers.list[].action.object: number',
  'villagers.list[].action.path: array',
  'villagers.list[].action.path[].x: number',
  'villagers.list[].action.path[].y: number',
  'villagers.list[].action.path[]: object',
  'villagers.list[].action.purpose: string',
  'villagers.list[].action.quarrel: boolean',
  'villagers.list[].action.recipe: string',
  'villagers.list[].action.resource: string',
  'villagers.list[].action.seated: boolean',
  'villagers.list[].action.since: number',
  'villagers.list[].action.source.building: number',
  'villagers.list[].action.source.count: number',
  'villagers.list[].action.source.item: number',
  'villagers.list[].action.source.kind = "bench"',
  'villagers.list[].action.source.kind = "bush"',
  'villagers.list[].action.source.kind = "door"',
  'villagers.list[].action.source.kind = "fire"',
  'villagers.list[].action.source.kind = "item"',
  'villagers.list[].action.source.kind = "pile"',
  'villagers.list[].action.source.kind = "quarry"',
  'villagers.list[].action.source.kind = "ready"',
  'villagers.list[].action.source.kind = "site"',
  'villagers.list[].action.source.kind = "spot"',
  'villagers.list[].action.source.kind = "store"',
  'villagers.list[].action.source.kind = "villager"',
  'villagers.list[].action.source.kind = "water"',
  'villagers.list[].action.source.object: number',
  'villagers.list[].action.source.recipe: string',
  'villagers.list[].action.source.resource: string',
  'villagers.list[].action.source.villager: number',
  'villagers.list[].action.source.x: number',
  'villagers.list[].action.source.y: number',
  'villagers.list[].action.source: null',
  'villagers.list[].action.source: object',
  'villagers.list[].action.stage: string',
  'villagers.list[].action.until: number',
  'villagers.list[].action.waited: number',
  'villagers.list[].action.water.x: number',
  'villagers.list[].action.water.y: number',
  'villagers.list[].action.water: object',
  'villagers.list[].action.with: number',
  'villagers.list[].action: object',
  'villagers.list[].bearing: null',
  'villagers.list[].birthplace.x: number',
  'villagers.list[].birthplace.y: number',
  'villagers.list[].birthplace: object',
  'villagers.list[].born: number',
  'villagers.list[].brought: number',
  'villagers.list[].came: null',
  'villagers.list[].came: number',
  'villagers.list[].carrier: null',
  'villagers.list[].carrier: number',
  'villagers.list[].character.forming: number',
  'villagers.list[].character.traits: array',
  'villagers.list[].character.traits[].from: null',
  'villagers.list[].character.traits[].from: string',
  'villagers.list[].character.traits[].id: string',
  'villagers.list[].character.traits[].origin: string',
  'villagers.list[].character.traits[]: object',
  'villagers.list[].character: object',
  'villagers.list[].children: array',
  'villagers.list[].children[]: number',
  'villagers.list[].declined.firewood: number',
  'villagers.list[].declined.food_store: number',
  'villagers.list[].declined.shelter: number',
  'villagers.list[].declined.tools: number',
  'villagers.list[].declined.winter_wood: number',
  'villagers.list[].declined: object',
  'villagers.list[].facing: string',
  'villagers.list[].father: null',
  'villagers.list[].father: number',
  'villagers.list[].foods: array',
  'villagers.list[].foods[].at: number',
  'villagers.list[].foods[].full: boolean',
  'villagers.list[].foods[].object: number',
  'villagers.list[].foods[]: object',
  'villagers.list[].gear: array',
  'villagers.list[].gear[].left: number',
  'villagers.list[].gear[].resource: string',
  'villagers.list[].gear[]: object',
  'villagers.list[].generation: number',
  'villagers.list[].genes.heredity: array',
  'villagers.list[].genes.looks.build: array',
  'villagers.list[].genes.looks.build[]: string',
  'villagers.list[].genes.looks.eyes: array',
  'villagers.list[].genes.looks.eyes[]: string',
  'villagers.list[].genes.looks.hair: array',
  'villagers.list[].genes.looks.hair[]: string',
  'villagers.list[].genes.looks.height: array',
  'villagers.list[].genes.looks.height[]: string',
  'villagers.list[].genes.looks.skin: array',
  'villagers.list[].genes.looks.skin[]: string',
  'villagers.list[].genes.looks: object',
  'villagers.list[].genes.talents.agility: number',
  'villagers.list[].genes.talents.charm: number',
  'villagers.list[].genes.talents.mind: number',
  'villagers.list[].genes.talents.stamina: number',
  'villagers.list[].genes.talents.strength: number',
  'villagers.list[].genes.talents: object',
  'villagers.list[].genes: object',
  'villagers.list[].health: number',
  'villagers.list[].home.x: number',
  'villagers.list[].home.y: number',
  'villagers.list[].home: object',
  'villagers.list[].id: number',
  'villagers.list[].inside: null',
  'villagers.list[].inside: number',
  'villagers.list[].load.count: number',
  'villagers.list[].load.id: number',
  'villagers.list[].load.resource: string',
  'villagers.list[].load.spoils: number',
  'villagers.list[].load: null',
  'villagers.list[].load: object',
  'villagers.list[].log: array',
  'villagers.list[].log[].ahead: null',
  'villagers.list[].log[].ahead: string',
  'villagers.list[].log[].bar: null',
  'villagers.list[].log[].bar: number',
  'villagers.list[].log[].from: string',
  'villagers.list[].log[].options: array',
  'villagers.list[].log[].options[].current: boolean',
  'villagers.list[].log[].options[].kind = "build"',
  'villagers.list[].log[].options[].kind = "craft"',
  'villagers.list[].log[].options[].kind = "drink"',
  'villagers.list[].log[].options[].kind = "eat"',
  'villagers.list[].log[].options[].kind = "equip"',
  'villagers.list[].log[].options[].kind = "haul"',
  'villagers.list[].log[].options[].kind = "kindle"',
  'villagers.list[].log[].options[].kind = "rest"',
  'villagers.list[].log[].options[].kind = "roam"',
  'villagers.list[].log[].options[].kind = "scout"',
  'villagers.list[].log[].options[].kind = "sit"',
  'villagers.list[].log[].options[].kind = "sleep"',
  'villagers.list[].log[].options[].kind = "stoke"',
  'villagers.list[].log[].options[].kind = "store"',
  'villagers.list[].log[].options[].kind = "supply"',
  'villagers.list[].log[].options[].kind = "talk"',
  'villagers.list[].log[].options[].kind = "timber"',
  'villagers.list[].log[].options[].kind = "warm"',
  'villagers.list[].log[].options[].nowhere: boolean',
  'villagers.list[].log[].options[].searched: boolean',
  'villagers.list[].log[].options[].utility: number',
  'villagers.list[].log[].options[]: object',
  'villagers.list[].log[].plan: string',
  'villagers.list[].log[].tick: number',
  'villagers.list[].log[].utility: number',
  'villagers.list[].log[].why: string',
  'villagers.list[].log[]: object',
  'villagers.list[].memories: array',
  'villagers.list[].memories[].event: number',
  'villagers.list[].memories[].kind = "arrived"',
  'villagers.list[].memories[].kind = "born"',
  'villagers.list[].memories[].kind = "child"',
  'villagers.list[].memories[].kind = "first_fire"',
  'villagers.list[].memories[].kind = "union"',
  'villagers.list[].memories[].name: string',
  'villagers.list[].memories[].sex: string',
  'villagers.list[].memories[].tick: number',
  'villagers.list[].memories[].villager: number',
  'villagers.list[].memories[]: object',
  'villagers.list[].mother: null',
  'villagers.list[].mother: number',
  'villagers.list[].name: string',
  'villagers.list[].needs.food: number',
  'villagers.list[].needs.leisure: number',
  'villagers.list[].needs.sleep: number',
  'villagers.list[].needs.social: number',
  'villagers.list[].needs.warmth: number',
  'villagers.list[].needs.water: number',
  'villagers.list[].needs: object',
  'villagers.list[].nowhere.food: number',
  'villagers.list[].nowhere.leisure: number',
  'villagers.list[].nowhere.sleep: number',
  'villagers.list[].nowhere.social: number',
  'villagers.list[].nowhere.warmth: number',
  'villagers.list[].nowhere.water: number',
  'villagers.list[].nowhere: object',
  'villagers.list[].plan.activity: string',
  'villagers.list[].plan.since: number',
  'villagers.list[].plan.steps: array',
  'villagers.list[].plan.steps[]: string',
  'villagers.list[].plan.utility: number',
  'villagers.list[].plan: object',
  'villagers.list[].pregnancy.event: number',
  'villagers.list[].pregnancy.father: number',
  'villagers.list[].pregnancy.fatherGenes.heredity: array',
  'villagers.list[].pregnancy.fatherGenes.looks.build: array',
  'villagers.list[].pregnancy.fatherGenes.looks.build[]: string',
  'villagers.list[].pregnancy.fatherGenes.looks.eyes: array',
  'villagers.list[].pregnancy.fatherGenes.looks.eyes[]: string',
  'villagers.list[].pregnancy.fatherGenes.looks.hair: array',
  'villagers.list[].pregnancy.fatherGenes.looks.hair[]: string',
  'villagers.list[].pregnancy.fatherGenes.looks.height: array',
  'villagers.list[].pregnancy.fatherGenes.looks.height[]: string',
  'villagers.list[].pregnancy.fatherGenes.looks.skin: array',
  'villagers.list[].pregnancy.fatherGenes.looks.skin[]: string',
  'villagers.list[].pregnancy.fatherGenes.looks: object',
  'villagers.list[].pregnancy.fatherGenes.talents.agility: number',
  'villagers.list[].pregnancy.fatherGenes.talents.charm: number',
  'villagers.list[].pregnancy.fatherGenes.talents.mind: number',
  'villagers.list[].pregnancy.fatherGenes.talents.stamina: number',
  'villagers.list[].pregnancy.fatherGenes.talents.strength: number',
  'villagers.list[].pregnancy.fatherGenes.talents: object',
  'villagers.list[].pregnancy.fatherGenes: object',
  'villagers.list[].pregnancy.fatherTraits: array',
  'villagers.list[].pregnancy.fatherTraits[]: string',
  'villagers.list[].pregnancy.since: number',
  'villagers.list[].pregnancy: null',
  'villagers.list[].pregnancy: object',
  'villagers.list[].prevX: number',
  'villagers.list[].prevY: number',
  'villagers.list[].progress: number',
  'villagers.list[].ranOut.food: number',
  'villagers.list[].ranOut.leisure: number',
  'villagers.list[].ranOut.sleep: number',
  'villagers.list[].ranOut.social: number',
  'villagers.list[].ranOut.warmth: number',
  'villagers.list[].ranOut.water: number',
  'villagers.list[].ranOut: object',
  'villagers.list[].safety: number',
  'villagers.list[].seen: array',
  'villagers.list[].seen[]: number',
  'villagers.list[].sex: string',
  'villagers.list[].skills.art.last: number',
  'villagers.list[].skills.art.teacher: number',
  'villagers.list[].skills.art.value: number',
  'villagers.list[].skills.art: object',
  'villagers.list[].skills.building.last: number',
  'villagers.list[].skills.building.teacher: number',
  'villagers.list[].skills.building.value: number',
  'villagers.list[].skills.building: object',
  'villagers.list[].skills.combat.last: number',
  'villagers.list[].skills.combat.teacher: number',
  'villagers.list[].skills.combat.value: number',
  'villagers.list[].skills.combat: object',
  'villagers.list[].skills.cooking.last: number',
  'villagers.list[].skills.cooking.teacher: number',
  'villagers.list[].skills.cooking.value: number',
  'villagers.list[].skills.cooking: object',
  'villagers.list[].skills.crafting.last: number',
  'villagers.list[].skills.crafting.teacher: number',
  'villagers.list[].skills.crafting.value: number',
  'villagers.list[].skills.crafting: object',
  'villagers.list[].skills.farming.last: number',
  'villagers.list[].skills.farming.teacher: number',
  'villagers.list[].skills.farming.value: number',
  'villagers.list[].skills.farming: object',
  'villagers.list[].skills.fishing.last: number',
  'villagers.list[].skills.fishing.teacher: number',
  'villagers.list[].skills.fishing.value: number',
  'villagers.list[].skills.fishing: object',
  'villagers.list[].skills.foraging.last: number',
  'villagers.list[].skills.foraging.teacher: number',
  'villagers.list[].skills.foraging.value: number',
  'villagers.list[].skills.foraging: object',
  'villagers.list[].skills.healing.last: number',
  'villagers.list[].skills.healing.teacher: number',
  'villagers.list[].skills.healing.value: number',
  'villagers.list[].skills.healing: object',
  'villagers.list[].skills.herding.last: number',
  'villagers.list[].skills.herding.teacher: number',
  'villagers.list[].skills.herding.value: number',
  'villagers.list[].skills.herding: object',
  'villagers.list[].skills.hunting.last: number',
  'villagers.list[].skills.hunting.teacher: number',
  'villagers.list[].skills.hunting.value: number',
  'villagers.list[].skills.hunting: object',
  'villagers.list[].skills.lore.last: number',
  'villagers.list[].skills.lore.teacher: number',
  'villagers.list[].skills.lore.value: number',
  'villagers.list[].skills.lore: object',
  'villagers.list[].skills.mining.last: number',
  'villagers.list[].skills.mining.teacher: number',
  'villagers.list[].skills.mining.value: number',
  'villagers.list[].skills.mining: object',
  'villagers.list[].skills.trade.last: number',
  'villagers.list[].skills.trade.teacher: number',
  'villagers.list[].skills.trade.value: number',
  'villagers.list[].skills.trade: object',
  'villagers.list[].skills: object',
  'villagers.list[].spouse: null',
  'villagers.list[].spouse: number',
  'villagers.list[].task.count: number',
  'villagers.list[].task.have: number',
  'villagers.list[].task.need: string',
  'villagers.list[].task.own: boolean',
  'villagers.list[].task.resource: null',
  'villagers.list[].task.resource: string',
  'villagers.list[].task.since: number',
  'villagers.list[].task.voices: number',
  'villagers.list[].task.want: number',
  'villagers.list[].task: null',
  'villagers.list[].task: object',
  'villagers.list[].thought: number',
  'villagers.list[].toX: number',
  'villagers.list[].toY: number',
  'villagers.list[].tooFar.food: number',
  'villagers.list[].tooFar.leisure: number',
  'villagers.list[].tooFar.sleep: number',
  'villagers.list[].tooFar.social: number',
  'villagers.list[].tooFar.warmth: number',
  'villagers.list[].tooFar.water: number',
  'villagers.list[].tooFar: object',
  'villagers.list[].walked: number',
  'villagers.list[].wary: number',
  'villagers.list[].wound.event: number',
  'villagers.list[].wound.points: number',
  'villagers.list[].wound.seen: number',
  'villagers.list[].wound.species: string',
  'villagers.list[].wound.tick: number',
  'villagers.list[].wound: null',
  'villagers.list[].wound: object',
  'villagers.list[].x: number',
  'villagers.list[].y: number',
  'villagers.list[]: object',
  'villagers.nextId: number',
  'villagers: object',
  'wanderers.coming: array',
  'wanderers.coming[].event: number',
  'wanderers.coming[].villager: number',
  'wanderers.coming[]: object',
  'wanderers.last: number',
  'wanderers: object',
  'weather.kind = "clear"',
  'weather.kind = "cloudy"',
  'weather.kind = "rain"',
  'weather.kind = "snow"',
  'weather.since: number',
  'weather.until: number',
  'weather: object',
];

/** Fingerprint of the shape of every save format version. Append only: never rewrite a line. */
const SHAPE_HISTORY: Record<number, string> = {
  1: '87ffb58acdf6e429', // step 0.7: calendar, journal, fireflies
  2: '98f2ff92c42e9236', // step 1.1: the map (ground and object layers) and its objects
  3: '6876adc0ecc30767', // step 1.3: villagers (walking, paths), their stream and arrival events
  4: '1af16d6fbdb44747', // step 1.4: needs, health, eating and drinking, berries on bushes, minds
  5: '5daf554442d2bbea', // step 1.5: sleep (need, action, faint); fireflies over the map
  6: '63b0fccd78514df5', // step 1.7: items (on tiles, in the hands), the camp, hauling, litter stream
  7: '5d50768a02d91b51', // step 1.8: plans of villagers and their journals of decisions
  8: 'a898a8e18ce492d8', // step 1.9: the campfire, burnt wood, tending the fire, sitting at it
  9: '4421a8b21c8842c5', // step 1.10: weather and its stream, warmth, a wet fire, rotting branches, food of a meal
  10: '88a01f5330f35507', // step 1.11a: the yearly crop, food found (how far from the camp), «too far» memory
  11: 'd5667b56b227a0aa', // step 1.11b: memory of the land and of food, scouting, the store of food, spoiling
  12: 'a178a2746a5d3b29', // step 2.1: the profile — name, birth, kin, memories; names in events; «nearly died»
  13: 'a9011e1751db4eee', // step 2.2: company and leisure, relations and chemistry, talks, strolls
  14: '13b4441538fdd3c1', // step 2.3: unions, pregnancies, births, infants carried; the family stream
  15: 'a4028ab79993a345', // step 2.4: growing up, child play/follow, childhood mortality; the growth stream
  16: 'cee5e9e676559b55', // step 2.5: genes (looks, talents, marks, features), the father's genes in a pregnancy, gifted births; the genetics stream
  17: '5dce119540265a1c', // step 2.6: traits of character (and the father's in a pregnancy), things brought, quarrels, traits formed; the character stream
  18: '7a1d22050f5f7e80', // step 2.7: skills (value, last practice, teacher), the skills stream
  19: '9c6d60977bc91413', // step 2.8: the dead (archive, bodies, burial ground), bearing, the aging stream
  20: 'cdd87d6bb92c6428', // step 2.9: wanderers (state, event, the wanderers stream), generation and coming of villagers, kinship in unions and births; the kinship stream
  21: '5f1ead2f30b37e6f', // step 2.10: the journal's digest of routine events folded by year
  22: 'ae550df7b778d634', // step 3.7: wild animals — herds, hares, fish, their groups and tally; the stream `animals`
  23: '6a3bf1d9091b30c5', // step 3.1: the workshop, crafts (abilities, things made), villagers' gear, new counters of items
  24: '3e94c30e56297e50', // step 3.6: the cover of the ground and its wear
  25: '7a050ea01bc42972', // step 3.2: the board of needs, tasks and refusals of villagers, needs in reasons
  26: '3fba3a47f2b1e5e8', // step 3.9: predators — packs, remains; wounds, safety; the stream `predators`
  27: 'e3b7cca16be02e4c', // step 3.3: buildings, one's shelter, felling, unloading and building, what was built in
};

describe('форма мира и версия формата сохранения', () => {
  const shape = sampleShape();
  const advice =
    'Форма мира изменилась — старые сохранения ей не подходят. Подними SAVE_VERSION в src/sim/save.ts ' +
    'и обнови CURRENT_SHAPE и SHAPE_HISTORY в src/sim/save.test.ts (порядок — в комментарии к CURRENT_SHAPE).';

  it('мир той же формы, что записана для текущей версии', () => {
    expect(shape, advice).toEqual(CURRENT_SHAPE);
  });

  it('отпечаток формы записан в историю под текущей версией', () => {
    expect(
      SHAPE_HISTORY[SAVE_VERSION],
      `${advice}\nОтпечаток формы для версии ${SAVE_VERSION}: ${hashState(shape)}`,
    ).toBe(hashState(CURRENT_SHAPE));
  });

  it('история версий без пропусков, у каждой версии своя форма', () => {
    const versions = Object.keys(SHAPE_HISTORY).map(Number);
    expect(versions).toEqual(Array.from({ length: SAVE_VERSION }, (_, i) => i + 1));
    expect(new Set(Object.values(SHAPE_HISTORY)).size).toBe(versions.length);
  });
});
