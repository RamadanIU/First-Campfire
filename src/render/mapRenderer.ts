/**
 * The map of the world on a canvas (step 1.1): the ground by chunks, the shadows, the objects
 * from the back to the front (docs/ART.md, «Сборка картинки»).
 *
 *   - Ground: one ./terrainLayer.ts per chunk of the map (`chunkSize` tiles), each with its own
 *     cache of ripple states; a chunk without water has a single state.
 *   - Shadows: one layer for every object, drawn once (objects stand still) and put on the
 *     ground with the shadow colour's opacity, so overlapping shadows merge; redone when objects
 *     appear or disappear. (Step 1.13 removed the ground pictures with the shadows baked in: they
 *     were made but never drawn — the villagers' and items' shadows join the layer every frame.)
 *   - Objects: sorted by depth once (anchor y, then x); rebuilt only when objects appear or
 *     disappear. Each object stands on its tile, shifted by a few pixels by its id so the forest
 *     does not look planted in rows; it sways in the wind's wave (`WIND`) — later to the right and
 *     down, with a jitter of its own.
 *   - Villagers (step 1.3, ./villagers.ts): they move, so every frame they are placed between the
 *     previous and the current tick (`alpha`) and drawn among the objects by depth — behind a
 *     tree of the row below, in front of one of the row above. Their shadows go into the shadow
 *     layer like everyone's (they merge with the shadows of trees instead of darkening twice):
 *     a «live» copy of the still layer, where the last frame's villager shadows are wiped
 *     (copied back from the still layer) and this frame's are drawn.
 *
 *   - Items (step 1.7, ./items.ts): stacks lying loose and the pile at the camp come and go, so
 *     like villagers they are placed every frame and drawn among the objects by depth, their
 *     shadows in the live layer (only those near the view: up to a hundred stacks lie about the
 *     map). A villager's load is drawn over its head, right after the villager.
 *
 *   - Animals (step 3.7, ./animals.ts): among the objects by depth like the villagers, their shadows in the
 *     live layer; fish and circles on the water — right on the ground, under every shadow.
 *
 * Trails (step 3.6, src/art/trails.ts): the cover of the map is compared with the one drawn whenever it
 * changes (`coverVersion`, once a day at most) and only the tiles near the difference are composed
 * again; flowers and grass trodden down (`TRODDEN`) are not drawn.
 *
 * Seasons (step 1.10, src/art/seasons.ts): the ground of each season is its own set of chunk layers,
 * made when the season is first shown (the two last seasons are kept); objects are drawn with the
 * season's recolouring — autumn leaves (and leaves falling from the crowns, ./leaves.ts), snow on
 * the crowns in winter; a bush out of season shows its empty state; flowers do not bloom in winter.
 *
 * Signs — thought bubbles over the villagers (step 1.5: sleep; step 1.12: needs and intentions,
 * ./thoughts.ts) — are drawn separately (`drawSigns`), after the light of the time of day: they
 * stay readable at night.
 *
 * Only reads the world. Draws one canvas pixel per world pixel; scaling is the caller's.
 */

import { objectSwap, type SeasonId } from '../art/seasons.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import type { TerrainArt } from '../art/terrain.ts';
import { COVER_REACH, troddenGround } from '../art/trails.ts';
import { DATA } from '../data/index.ts';
import { isPredator } from '../sim/animals.ts';
import { PLOT } from '../sim/building.ts';
import { findDeceased } from '../sim/burial.ts';
import { calendarAt, TIME } from '../sim/calendar.ts';
import { chunkGrid, chunkRect, coverVersion, groundAt } from '../sim/map.ts';
import { defOf, type MapObject, TRODDEN } from '../sim/objects.ts';
import type { Villager } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';
import { type AnimalPose, animalPoses } from './animals.ts';
import { drawEyes, remainsPose } from './beasts.ts';
import {
  buildingPoses,
  type FramesOf,
  fallingTrees,
  hidesSleeper,
  roofBubbles,
  type StandingPose,
} from './buildings.ts';
import type { Overlay } from './gear.ts';
import { type ItemPose, itemPoses, LOAD, type LoadLook, loadLook } from './items.ts';
import { drawLeaves, fallingLeaves, SHEDDING } from './leaves.ts';
import { drawOrder, type Placement } from './scenery.ts';
import type { SpriteSheet } from './spriteSheet.ts';
import { createTerrainLayer, type TerrainLayer } from './terrainLayer.ts';
import { BUBBLE_SPRITE, bubbleOf } from './thoughts.ts';
import { shroudOf, strideOf, type VillagerPose, villagerPose } from './villagers.ts';

/** A rectangle of the world in pixels. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapRenderer {
  /** Size of the whole map in pixels. */
  readonly width: number;
  readonly height: number;
  /** Compose every state of the ground of every chunk now (at scene start). */
  prepare(): void;
  /**
   * Draw the part `view` of the map (world pixels) at presentation time `timeMs`: the view's
   * top-left corner lands on (0, 0) of `ctx`. Villagers stand between the previous and the
   * current tick by `alpha` (0…1, GameLoop.alpha; 1 — exactly at the current tick).
   */
  draw(ctx: CanvasRenderingContext2D, timeMs: number, view: PixelRect, alpha?: number): void;
  /**
   * Signs over the world, drawn after the light of the time of day (they are not lit): thought
   * bubbles (./thoughts.ts) — at zoom step `signs.zoom`, none if `signs.bubbles` is false. Same
   * other arguments as `draw`.
   */
  /** The eyes of beasts burning in the dark (step 3.9), over the light; `dark` — how dark it is, 0…1. */
  drawEyes(
    ctx: CanvasRenderingContext2D,
    timeMs: number,
    view: PixelRect,
    tickAlpha: number,
    dark: number,
  ): void;
  drawSigns(
    ctx: CanvasRenderingContext2D,
    timeMs: number,
    view: PixelRect,
    alpha?: number,
    signs?: SignOptions,
  ): void;
  /** Where and how every villager is drawn at `alpha` (hit tests, the debug overlay). */
  villagers(alpha: number): VillagerPose[];
}

/** Where the bubble of sleep floats: its tail tip from a sleeper's anchor, px (over the head). */
export const SLEEP_BUBBLE = { sprite: 'bubble_sleep', x: -6, y: -11 } as const;
/** Where a thought bubble floats over one awake: its tail tip from the feet, px over the head's top. */
export const THOUGHT_BUBBLE = { x: 3, above: 2 } as const;

/** How thought bubbles are shown (step 1.12): the zoom step, and whether at all. */
export interface SignOptions {
  readonly zoom: number;
  readonly bubbles: boolean;
}

/** Where on its tile an object stands: the anchor's offset from the tile's top-left corner. */
const ANCHOR = { x: TILE_SIZE / 2, y: TILE_SIZE - 3 } as const;
/** How far an object may stand from the middle of its tile, px (by its id). */
const SHIFT = { x: 3, y: 2 } as const;
/**
 * The wind runs over the map from the upper left (ADR-033, GDD §10.5 «трава колышется волнами»): an
 * object sways this much later per tile to the right and down, ms, plus a jitter of its own — so a
 * gust rolls over a meadow or a forest as a wave instead of every plant keeping its own time.
 */
export const WIND = { perTileX: 90, perTileY: 40, jitter: 300 } as const;

/** Cheap deterministic hash → [0, 1). Presentation only; the simulation has its own RNG. */
function hash(a: number, b: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Shown {
  readonly object: MapObject;
  readonly placement: Placement;
  /** The sprite's box in world pixels, for skipping what is out of view. */
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where and how an object is drawn: its sprite on its tile, shifted and phased by its id. */
export function placementOf(object: MapObject): Placement {
  const sprite = defOf(object).sprite;
  const shift = (salt: number, range: number) =>
    Math.floor(hash(object.id, salt) * (2 * range + 1)) - range;
  return {
    sprite,
    x: object.x * TILE_SIZE + ANCHOR.x + shift(1, SHIFT.x),
    y: object.y * TILE_SIZE + ANCHOR.y + shift(2, SHIFT.y),
    phase:
      Math.floor(hash(object.id, 3) * WIND.jitter) -
      object.x * WIND.perTileX -
      object.y * WIND.perTileY,
  };
}

/**
 * The state an object is drawn in this season (step 1.10): a bush with food out of its harvest's
 * seasons looks picked clean (raspberries in winter); otherwise its own state.
 */
export function seasonalState(object: MapObject, season: SeasonId): string {
  const harvest = defOf(object).harvest;
  if (harvest && !(harvest.seasons as readonly string[]).includes(season)) return harvest.empty;
  return object.state;
}

/** The ground of every season (src/art/seasons.ts): the art of the season shown is used. */
export type SeasonalArt = Readonly<Record<SeasonId, TerrainArt>>;

/** What season the world shows now (its calendar). */
function seasonOf(world: World): SeasonId {
  return calendarAt(world.tick).season;
}

export function createMapRenderer(
  sheet: SpriteSheet,
  arts: SeasonalArt,
  world: World,
): MapRenderer {
  const { map } = world;
  const width = map.width * TILE_SIZE;
  const height = map.height * TILE_SIZE;
  const at = (x: number, y: number) => groundAt(map, x, y);
  // Step 3.6: the look of the trodden ground of a tile, null — untouched.
  const coverLooks = map.coverTypes.map((id) => DATA.covers.get(id).look);
  const coverAt = (x: number, y: number) =>
    x < 0 || y < 0 || x >= map.width || y >= map.height
      ? null
      : coverLooks[map.cover[y * map.width + x]!]!;
  const trodden = troddenGround(coverAt);
  /** The cover as drawn, and its version: what changed since is composed again. */
  const drawnCover = map.cover.slice();
  let drawnVersion = coverVersion(map);

  const grid = chunkGrid(map);
  const chunks: {
    /** Ground layers by season, made when a season is first shown. */
    layers: Map<SeasonId, TerrainLayer>;
    rect: { x: number; y: number; width: number; height: number };
    x: number;
    y: number;
  }[] = [];
  for (let cy = 0; cy < grid.rows; cy++) {
    for (let cx = 0; cx < grid.cols; cx++) {
      const rect = chunkRect(map, cx, cy);
      chunks.push({
        layers: new Map(),
        rect,
        x: rect.x * TILE_SIZE,
        y: rect.y * TILE_SIZE,
      });
    }
  }
  /** The season whose ground was shown last (the one before it is kept too). */
  let shownSeason: SeasonId | null = null;
  let keptSeason: SeasonId | null = null;
  /** The ground layer of a chunk in `season`: made on first use; at most two seasons are kept. */
  const layerOf = (chunk: (typeof chunks)[number], season: SeasonId): TerrainLayer => {
    if (season !== shownSeason) {
      keptSeason = shownSeason;
      shownSeason = season;
      for (const other of chunks) {
        for (const kept of [...other.layers.keys()]) {
          if (kept !== shownSeason && kept !== keptSeason) other.layers.delete(kept);
        }
      }
    }
    let layer = chunk.layers.get(season);
    if (!layer) {
      const { rect } = chunk;
      layer = createTerrainLayer(arts[season], at, rect.width, rect.height, rect, trodden);
      chunk.layers.set(season, layer);
    }
    return layer;
  };
  const chunkPx = map.chunkSize * TILE_SIZE;

  /** Trails appeared or grew over since the last frame: the ground near them is out of date. */
  function followCover(): void {
    if (coverVersion(map) === drawnVersion) return;
    drawnVersion = coverVersion(map);
    const near = new Set<number>();
    for (let index = 0; index < drawnCover.length; index++) {
      if (map.cover[index] === drawnCover[index]) continue;
      drawnCover[index] = map.cover[index]!;
      const x = index % map.width;
      const y = (index - x) / map.width;
      for (let ny = Math.max(0, y - COVER_REACH); ny <= y + COVER_REACH; ny++) {
        for (let nx = Math.max(0, x - COVER_REACH); nx <= x + COVER_REACH; nx++) {
          if (nx < map.width && ny < map.height) near.add(ny * map.width + nx);
        }
      }
    }
    const tiles = [...near].map((index) => ({
      x: index % map.width,
      y: Math.floor(index / map.width),
    }));
    for (const tile of tiles) trodden.forget(tile.x, tile.y);
    for (const chunk of chunks) for (const layer of chunk.layers.values()) layer.refresh(tiles);
  }

  const shadows = document.createElement('canvas');
  shadows.width = width;
  shadows.height = height;
  const shadowCtx = shadows.getContext('2d')!;
  // The still shadows plus this frame's villagers (see the header).
  const live = document.createElement('canvas');
  live.width = width;
  live.height = height;
  const liveCtx = live.getContext('2d')!;
  /** Boxes of the villager shadows drawn into `live` last frame, world pixels. */
  let patched: PixelRect[] = [];

  // One frame of walking carries a villager this far: legs keep pace with the ground.
  const walkMs = sheet.entry('man').animations.get('walk_s')?.durations[0] ?? 200;
  const stride = strideOf(walkMs, DATA.balance.movement.walkTicksPerTile, TIME.ticksPerSecond);
  const posesAt = (alpha: number) => {
    // Infants in arms (step 2.3) are drawn on their carriers (the youngest one shows), not alone.
    const slings = new Map<number, Villager>();
    for (const villager of world.villagers.list) {
      if (villager.action.kind === 'carried' && villager.carrier !== null) {
        slings.set(villager.carrier, villager);
      }
    }
    return world.villagers.list
      .filter((villager) => villager.action.kind !== 'carried' || villager.carrier === null)
      .map((villager) =>
        villagerPose(
          villager,
          alpha,
          stride,
          villager.load ? loadLook(villager.load.resource) : bearingLook(villager),
          world.tick,
          slings.get(villager.id) ?? null,
        ),
      )
      .sort((a, b) => a.depth - b.depth || a.x - b.x || a.id - b.id);
  };

  /** Those seen: one asleep in a closed hut is not (step 3.3, ./buildings.ts). */
  const seenAt = (alpha: number) => {
    const hidden = new Set(
      world.villagers.list.filter((villager) => hidesSleeper(world, villager)).map(({ id }) => id),
    );
    return posesAt(alpha).filter(({ id }) => !hidden.has(id));
  };

  /** The body a bearer carries overhead to the burial ground (step 2.8), as a load. */
  const bearingLook = (villager: Villager): LoadLook | null => {
    const dead = villager.bearing === null ? undefined : findDeceased(world, villager.bearing);
    return dead ? { sprite: shroudOf(dead), y: LOAD.hands } : null;
  };

  /** Items lying on tiles near `view` (a tile of margin), as they are drawn. */
  const itemsNear = (view: PixelRect): ItemPose[] => {
    const poses: ItemPose[] = [];
    const margin = 2 * TILE_SIZE;
    // The bodies of the dead lying on the ground or on their plot (step 2.8): flat, like a stack.
    for (const dead of world.dead.list) {
      const { rest } = dead;
      if (rest.kind !== 'lying' && rest.kind !== 'burying') continue;
      const x = rest.x * TILE_SIZE + ANCHOR.x;
      const y = rest.y * TILE_SIZE + ANCHOR.y + 1;
      poses.push({
        id: -dead.id,
        sprite: shroudOf(dead),
        animation: undefined,
        x,
        y,
        depth: y,
        shadow: false,
      });
    }
    for (const item of world.items.list) {
      const px = item.x * TILE_SIZE;
      const py = item.y * TILE_SIZE;
      if (px + margin < view.x || py + margin < view.y) continue;
      if (px - margin > view.x + view.width || py - margin > view.y + view.height) continue;
      poses.push(...itemPoses(item));
    }
    return poses;
  };

  /** The live shadow layer for this frame: last frame's villagers and items wiped, these drawn. */
  function patchShadows(people: readonly { sprite: string; x: number; y: number }[]): void {
    for (const box of patched) {
      liveCtx.clearRect(box.x, box.y, box.width, box.height);
      liveCtx.drawImage(
        shadows,
        box.x,
        box.y,
        box.width,
        box.height,
        box.x,
        box.y,
        box.width,
        box.height,
      );
    }
    patched = [];
    for (const person of people) {
      const shadow = sheet.entry(person.sprite).shadow;
      if (!shadow) continue;
      sheet.drawShadow(liveCtx, person.sprite, person.x, person.y, { opaque: true });
      // A pixel of margin around the drawn box (drawShadow rounds the corner).
      patched.push({
        x: Math.floor(person.x - shadow.anchor.x) - 1,
        y: Math.floor(person.y - shadow.anchor.y) - 1,
        width: shadow.rect.w + 2,
        height: shadow.rect.h + 2,
      });
    }
  }

  const framesOf: FramesOf = (sprite, animation) =>
    sheet.entry(sprite).animations.get(animation)?.frames.length ?? 1;

  let shown: Shown[] = [];
  /** What the sorted list was built from: rebuild when objects appear or disappear. */
  let builtFor = '';
  const builtOf = () => `${world.objects.nextId}/${world.objects.list.length}/${coverVersion(map)}`;

  function rebuild(): void {
    // Flowers trodden down on a trail (step 3.6) are not there to be seen.
    // The tiles a building takes (step 3.3) are drawn as the building (./buildings.ts).
    const objects = world.objects.list.filter(
      (object) => object.state !== TRODDEN && object.def !== PLOT,
    );
    const placements = objects.map(placementOf);
    shown = drawOrder(placements).map((index) => {
      const placement = placements[index]!;
      const entry = sheet.entry(placement.sprite);
      const left = placement.x - entry.anchor.x;
      const top = placement.y - entry.anchor.y;
      return {
        object: objects[index]!,
        placement,
        left,
        top,
        right: left + entry.width,
        bottom: top + entry.height,
      };
    });
    shadowCtx.clearRect(0, 0, width, height);
    for (const { placement } of shown) {
      sheet.drawShadow(shadowCtx, placement.sprite, placement.x, placement.y, { opaque: true });
    }
    builtFor = builtOf();
    liveCtx.clearRect(0, 0, width, height);
    liveCtx.drawImage(shadows, 0, 0);
    patched = [];
  }

  return {
    width,
    height,
    prepare() {
      rebuild();
      for (const chunk of chunks) {
        layerOf(chunk, seasonOf(world)).composeAll();
      }
    },
    villagers: posesAt,
    drawEyes(ctx, timeMs, view, tickAlpha, dark) {
      if (dark <= 0 || world.predators.packs.length === 0) return;
      const now = world.tick - 1 + tickAlpha;
      const beasts = world.animals.list.filter(isPredator);
      const { figures } = animalPoses(beasts, map, now, seasonOf(world), view);
      drawEyes(ctx, figures, view.x, view.y, timeMs, dark);
    },
    drawSigns(ctx, timeMs, view, tickAlpha = 1, signs = { zoom: 2, bubbles: true }) {
      if (!signs.bubbles) return;
      for (const roof of roofBubbles(world, (sprite) => sheet.entry(sprite).anchor.y)) {
        sheet.draw(ctx, SLEEP_BUBBLE.sprite, roof.x - view.x, roof.y - view.y, {
          timeMs: timeMs + roof.phase,
        });
      }
      const byId = new Map(world.villagers.list.map((villager) => [villager.id, villager]));
      for (const person of seenAt(tickAlpha)) {
        const villager = byId.get(person.id);
        if (!villager) continue;
        const thought = bubbleOf(villager, world.tick, person.asleep, signs.zoom);
        if (!thought) continue;
        const sleepOffset =
          person.sprite === 'boy_asleep' || person.sprite === 'girl_asleep'
            ? { x: -5, y: -9 }
            : person.sprite === 'teen_boy_asleep' || person.sprite === 'teen_girl_asleep'
              ? { x: -5, y: -10 }
              : SLEEP_BUBBLE;
        const x = person.x + (person.asleep ? sleepOffset.x : THOUGHT_BUBBLE.x) - view.x;
        const y =
          person.y + (person.asleep ? sleepOffset.y : -person.top - THOUGHT_BUBBLE.above) - view.y;
        if (
          x < -TILE_SIZE ||
          y < -TILE_SIZE ||
          x > view.width + TILE_SIZE ||
          y > view.height + TILE_SIZE
        )
          continue;
        sheet.draw(ctx, BUBBLE_SPRITE[thought], x, y, { timeMs: timeMs + person.phase });
      }
    },
    draw(ctx, timeMs, view, tickAlpha = 1) {
      if (builtFor !== builtOf()) rebuild();
      followCover();
      ctx.imageSmoothingEnabled = false;
      const people = seenAt(tickAlpha);
      const things = itemsNear(view);
      const season = seasonOf(world);
      // Animals move by the time of the simulation: the same moment the villagers are shown at.
      const now = world.tick - 1 + tickAlpha;
      const wild = animalPoses(world.animals.list, map, now, season, view);
      const felled = fallingTrees(world, now);
      const standing = [...buildingPoses(world, season, framesOf), ...felled.values()];
      patchShadows([
        ...standing.filter((pose) => pose.shadow),
        ...things.filter((thing) => thing.shadow),
        ...people,
        ...wild.figures,
      ]);
      // Villagers and items, by depth: a villager in front of an item on its own tile.
      type Figure =
        | { person: VillagerPose; depth: number; x: number }
        | { thing: ItemPose; depth: number; x: number }
        | { animal: AnimalPose; depth: number; x: number }
        | { standing: StandingPose; depth: number; x: number }
        | { remains: ReturnType<typeof remainsPose>; depth: number; x: number };
      const figures: Figure[] = [
        ...standing.map((pose) => ({ standing: pose, depth: pose.depth, x: pose.x })),
        ...people.map((person) => ({ person, depth: person.depth, x: person.x })),
        ...things.map((thing) => ({ thing, depth: thing.depth, x: thing.x })),
        ...wild.figures.map((animal) => ({ animal, depth: animal.depth, x: animal.x })),
        // What a pack left of its prey (step 3.9).
        ...world.predators.remains.map((one) => {
          const remains = remainsPose(one, season);
          return { remains, depth: remains.depth, x: remains.x };
        }),
      ].sort((a, b) => a.depth - b.depth || a.x - b.x);
      const right = view.x + view.width;
      const bottom = view.y + view.height;

      const swap = objectSwap(season);
      for (const chunk of chunks) {
        if (chunk.x >= right || chunk.y >= bottom) continue;
        if (chunk.x + chunkPx <= view.x || chunk.y + chunkPx <= view.y) continue;
        ctx.drawImage(layerOf(chunk, season).canvasAt(timeMs), chunk.x - view.x, chunk.y - view.y);
      }

      for (const mark of wild.marks) {
        sheet.draw(ctx, mark.sprite, mark.x - view.x, mark.y - view.y, {
          animation: mark.animation,
          ...(mark.frame === null ? { timeMs: timeMs + mark.phase } : { frame: mark.frame }),
        });
      }

      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * sheet.shadowOpacity;
      ctx.drawImage(live, view.x, view.y, view.width, view.height, 0, 0, view.width, view.height);
      ctx.globalAlpha = alpha;

      const drawPerson = (person: VillagerPose) => {
        const entry = sheet.entry(person.sprite);
        const left = person.x - entry.anchor.x;
        const top = person.y - entry.anchor.y;
        if (left >= right || top >= bottom || left + entry.width <= view.x) return;
        if (top + entry.height <= view.y) return;
        const clock = { timeMs: timeMs + person.phase };
        // Its own things (step 3.1): the basket behind the shoulders, the tool in the hand…
        const drawOverlays = (overlays: readonly Overlay[]) => {
          for (const { sprite, animation, x, y, frame } of overlays) {
            const at = frame === null ? clock : { frame };
            sheet.draw(ctx, sprite, x - view.x, y - view.y, { animation, ...at });
          }
        };
        drawOverlays(person.under);
        sheet.draw(ctx, person.sprite, person.x - view.x, person.y - view.y, {
          animation: person.animation,
          swap: person.swap,
          ...(person.frame === null ? clock : { frame: person.frame }),
        });
        if (person.sling) {
          const { sling } = person;
          sheet.draw(ctx, 'infant', sling.x - view.x, sling.y - view.y, {
            animation: sling.animation,
            swap: sling.swap,
            frame: 0,
          });
        }
        drawOverlays(person.over);
        if (person.load) {
          sheet.draw(ctx, person.load.sprite, person.load.x - view.x, person.load.y - view.y);
        }
      };
      const drawThing = (thing: ItemPose) => {
        sheet.draw(ctx, thing.sprite, thing.x - view.x, thing.y - view.y, {
          ...(thing.animation === undefined ? {} : { animation: thing.animation }),
        });
      };
      const drawAnimal = (animal: AnimalPose) => {
        sheet.draw(ctx, animal.sprite, animal.x - view.x, animal.y - animal.lift - view.y, {
          animation: animal.animation,
          ...(animal.swap ? { swap: animal.swap } : {}),
          ...(animal.frame === null ? { timeMs: timeMs + animal.phase } : { frame: animal.frame }),
        });
      };
      const drawStanding = ({ sprite, animation, frame, x, y }: StandingPose) => {
        const entry = sheet.entry(sprite);
        if (x - entry.anchor.x >= right || y - entry.anchor.y >= bottom) return;
        if (x - entry.anchor.x + entry.width <= view.x) return;
        if (y - entry.anchor.y + entry.height <= view.y) return;
        sheet.draw(ctx, sprite, x - view.x, y - view.y, { animation, frame, swap });
      };
      const drawFigure = (figure: Figure) => {
        if ('person' in figure) drawPerson(figure.person);
        else if ('animal' in figure) drawAnimal(figure.animal);
        else if ('standing' in figure) drawStanding(figure.standing);
        else if ('remains' in figure) {
          const { remains } = figure;
          sheet.draw(ctx, remains.sprite, remains.x - view.x, remains.y - view.y, {
            animation: remains.animation,
            ...(remains.swap ? { swap: remains.swap } : {}),
            frame: 0,
          });
        } else drawThing(figure.thing);
      };

      let next = 0;
      for (const item of shown) {
        // Villagers and items standing behind this object are drawn before it.
        while (next < figures.length && figures[next]!.depth < item.placement.y) {
          drawFigure(figures[next]!);
          next++;
        }
        if (
          item.left >= right ||
          item.top >= bottom ||
          item.right <= view.x ||
          item.bottom <= view.y
        ) {
          continue;
        }
        const { placement, object } = item;
        const def = defOf(object);
        // Being cut down (step 3.3): drawn among the figures, shaking and falling.
        if (felled.has(object.id)) continue;
        // Flowers do not bloom in winter (step 1.10): the tile is snow.
        if (season === 'winter' && def.id === 'flowers') continue;
        const entry = sheet.entry(placement.sprite);
        const state = seasonalState(object, season);
        sheet.draw(ctx, placement.sprite, placement.x - view.x, placement.y - view.y, {
          animation: entry.animations.has(state) ? state : entry.defaultAnimation,
          timeMs: timeMs + (placement.phase ?? 0),
          swap,
        });
      }
      for (; next < figures.length; next++) drawFigure(figures[next]!);
      // Autumn (ADR-033): leaves come off the crowns in view and flutter down.
      if (season === 'autumn') {
        for (const item of shown) {
          const { object, placement } = item;
          if (!(placement.sprite in SHEDDING)) continue;
          // A leaf drifts up to ~16 px right of its crown and lands by the trunk.
          if (item.left >= right || item.top >= bottom || item.bottom <= view.y) continue;
          if (item.right + 16 <= view.x) continue;
          const leaves = fallingLeaves(
            object.id,
            placement.sprite,
            placement.x,
            placement.y,
            timeMs + (placement.phase ?? 0),
          );
          drawLeaves(ctx, leaves, view.x, view.y);
        }
      }
    },
  };
}
