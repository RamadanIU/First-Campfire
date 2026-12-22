/**
 * How wild animals look on the map (step 3.7, docs/ART.md, «Животные»): which sprite, recoloured how,
 * where, which animation and frame — pure functions of the animal and the moment of the simulation.
 *
 *   - Position: between the tile it steps from and the one it steps onto by the time (the simulation
 *     moves an animal only once per step, ../sim/animals.ts `animalAt`); the feet stand where a
 *     villager's would, shifted by a pixel or two by the id, so a herd does not stand in ranks.
 *   - Walking and running: the frame by the distance gone, like the villagers' — at any speed of the
 *     game the hooves keep pace with the ground; a hare makes a hop per tile, in the air it is higher
 *     than its shadow. All the rest runs by the clock, each with its own phase.
 *   - Deer: a grown male — with antlers, a fawn — up to a year old, spotted. In winter the coats turn:
 *     deer grey-brown, hares white (`variants.winter` of the sprites).
 *   - Fish: a dark back under the water (`fish_shadow`: distinct in the shallows, faint in the deep),
 *     drawn right on the ground (`WaterMark`), and the leap (`fish_leap`) — above it, a frame per tick.
 *   - Beasts of prey (step 3.9): steal up step by step like a walk; a spring, a howl, a bear rearing up go
 *     from their first frame to the last once (`ONCE`); their eyes — ./beasts.ts.
 *   - Drinking: circles on the water by the muzzle.
 */
import { ANIMAL_RUN_FRAMES, ANIMAL_WALK_FRAMES } from '../art/animals.ts';
import type { PaletteSwap } from '../art/palette.ts';
import type { SeasonId } from '../art/seasons.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import { type Animal, animalAt, isGrown, LEAP_TICKS, speciesOf } from '../sim/animals.ts';
import { phaseOfTick, TICKS_PER_YEAR, TIME } from '../sim/calendar.ts';
import { terrainAt, type WorldMap } from '../sim/map.ts';
import { DEPTH_AHEAD, FEET } from './villagers.ts';

/** An animal as it is drawn among the objects and people. */
export interface AnimalPose {
  readonly id: number;
  readonly sprite: string;
  readonly swap: PaletteSwap | undefined;
  readonly animation: string;
  /** Moving, leaping: the frame; otherwise null — the animation runs by the clock. */
  readonly frame: number | null;
  readonly phase: number;
  /** The feet (sprite anchor), whole world pixels. */
  readonly x: number;
  readonly y: number;
  /** How high it is above the ground, px (a hare's hop): its shadow stays below. */
  readonly lift: number;
  readonly depth: number;
}

/** What is drawn on the water, under everything: a fish in it, circles by a drinking muzzle. */
export interface WaterMark {
  readonly sprite: string;
  readonly animation: string;
  readonly frame: number | null;
  readonly phase: number;
  readonly x: number;
  readonly y: number;
}

export interface AnimalPoses {
  readonly figures: AnimalPose[];
  readonly marks: WaterMark[];
}

/** Winter coats (step 1.10: the swap of a season recolours whole ramps). */
const WINTER_COAT: Readonly<Record<string, PaletteSwap>> = {
  deer_doe: { hair_chestnut: 'hide' },
  deer_stag: { hair_chestnut: 'hide' },
  deer_fawn: { hair_chestnut: 'hide' },
  hare: { hide: 'bone' },
};

/** The winter coat of a sprite, if it has one. */
export function winterCoat(sprite: string): PaletteSwap | undefined {
  return WINTER_COAT[sprite];
}

/** Actions shown once from the first frame to the last. */
const ONCE: ReadonlySet<string> = new Set(['attack', 'howl']);

/** Tiles gone in one cycle of the legs: a deer's stride, a hare's hop. */
const CYCLE = { walk: 1.5, run: 2.5, hop: 1 } as const;
const HOP_FRAMES = 5;
const ONCE_FRAMES = 4;
/** How high a hop lifts a hare, px. */
const HOP_LIFT = { walk: 2, run: 4 } as const;
/** From the middle of a drinking deer to its muzzle on the water, px. */
const MUZZLE = 22;
const DEEP = 'deep_water';

/** Cheap hash of an id → a whole number 0 … range − 1; presentation only. */
function byId(id: number, salt: number, range: number): number {
  const h = Math.imul(id ^ (salt * 7919), 0x9e3779b1) >>> 0;
  return Math.floor((h / 4294967296) * range);
}

/** Which sprite shows the animal: a fawn, a stag, a doe. */
export function animalSprite(animal: Animal, tick: number): string {
  const { sprites } = speciesOf(animal);
  if (tick - animal.born < TICKS_PER_YEAR) return sprites.young;
  return animal.sex === 'male' && isGrown(animal, tick) ? sprites.male : sprites.female;
}

/** Distance gone along the present step's direction, tiles: goes on evenly from step to step. */
function wayOf(animal: Animal, x: number, y: number): number {
  const dx = animal.toX - animal.x;
  const dy = animal.toY - animal.y;
  return dx !== 0 && dy !== 0 ? (x * dx + y * dy) * 0.7 : x * dx + y * dy;
}

function cycleFrame(way: number, tiles: number, frames: number, id: number): number {
  const turn = way / tiles + byId(id, 5, frames) / frames;
  return Math.floor((turn - Math.floor(turn)) * frames) % frames;
}

/**
 * The land animals and leaping fish (`figures`, unsorted) and what is on the water (`marks`) at the
 * moment `time` of the simulation, ticks — for the animals near `view` (world pixels).
 */
export function animalPoses(
  animals: readonly Animal[],
  map: WorldMap,
  time: number,
  season: SeasonId,
  view: { x: number; y: number; width: number; height: number },
): AnimalPoses {
  const figures: AnimalPose[] = [];
  const marks: WaterMark[] = [];
  const tick = Math.max(0, Math.floor(time));
  const night = phaseOfTick(tick % TIME.ticksPerDay) === 'night';
  const margin = 3 * TILE_SIZE;
  for (const animal of animals) {
    const at = animalAt(animal, time);
    let x = Math.round(at.x * TILE_SIZE) + FEET.x;
    let y = Math.round(at.y * TILE_SIZE) + FEET.y;
    if (x < view.x - margin || y < view.y - margin) continue;
    if (x > view.x + view.width + margin || y > view.y + view.height + margin) continue;
    const { habitat, group, predator } = speciesOf(animal);
    const phase = byId(animal.id, 3, 4000);
    const moving =
      animal.action === 'walk' ||
      animal.action === 'run' ||
      (animal.action === 'stalk' && (animal.toX !== animal.x || animal.toY !== animal.y));
    if (habitat === 'water') {
      x += byId(animal.id, 1, 5) - 2;
      y += byId(animal.id, 2, 5) - 7;
      if (animal.action === 'leap') {
        const frame = Math.min(LEAP_TICKS - 1, Math.max(0, Math.floor(time - animal.since)));
        figures.push({
          id: animal.id,
          sprite: 'fish_leap',
          swap: undefined,
          animation: animal.facing === 'w' ? 'leap_w' : 'leap_e',
          frame,
          phase,
          x,
          y,
          lift: 0,
          depth: y,
        });
        continue;
      }
      const under = terrainAt(map, Math.round(at.x), Math.round(at.y)).id;
      marks.push({
        sprite: speciesOf(animal).sprites.female,
        animation: `${under === DEEP ? 'deep' : 'swim'}_${animal.facing}`,
        frame: null,
        phase,
        x,
        y,
      });
      continue;
    }
    const sprite = animalSprite(animal, tick);
    const side = animal.facing === 'w' ? 'w' : 'e';
    y += byId(animal.id, 2, 3) - 1;
    let frame: number | null = null;
    let lift = 0;
    if (moving) {
      const way = wayOf(animal, at.x, at.y);
      const run = animal.action === 'run';
      if (group.max === 1 && predator === null) {
        // A hop per tile: it begins and ends on the ground whatever its length.
        const gone = Math.min(
          0.999,
          Math.max(0, (time - animal.since) / (animal.until - animal.since)),
        );
        frame = Math.floor(gone * HOP_FRAMES);
        lift = Math.round(4 * gone * (1 - gone) * (run ? HOP_LIFT.run : HOP_LIFT.walk));
      } else {
        frame = run
          ? cycleFrame(way, CYCLE.run, ANIMAL_RUN_FRAMES, animal.id)
          : cycleFrame(way, CYCLE.walk, ANIMAL_WALK_FRAMES, animal.id);
      }
    }
    if (ONCE.has(animal.action)) {
      const gone = (time - animal.since) / Math.max(1, animal.until - animal.since);
      frame = Math.max(0, Math.min(ONCE_FRAMES - 1, Math.floor(gone * ONCE_FRAMES)));
    }
    const action = animal.action === 'lie' && night ? 'sleep' : animal.action;
    figures.push({
      id: animal.id,
      sprite,
      swap: season === 'winter' ? WINTER_COAT[sprite] : undefined,
      animation: `${action}_${side}`,
      frame,
      phase,
      x,
      y,
      lift,
      depth: y + DEPTH_AHEAD,
    });
    if (action === 'drink') {
      marks.push({
        sprite: 'fish_leap',
        animation: 'ring',
        frame: null,
        phase,
        x: x + (side === 'e' ? MUZZLE : -MUZZLE),
        y: y + 1,
      });
    }
  }
  return { figures, marks };
}
