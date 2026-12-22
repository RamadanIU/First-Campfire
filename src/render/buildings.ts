/**
 * How buildings and the work on them look (step 3.3, docs/ART.md, «Постройки»): pure functions of the
 * world — poses drawn among the villagers and the objects by depth (./mapRenderer.ts).
 *
 *   - A building is one sprite (data/buildings.json `sprite`) whose animations are the stages; the
 *     frame is the share of the work done: pegs and a cord, the bare earth, pole after pole, bough
 *     after bough; finished — `idle`, in winter `snow`. Its leaves turn with the season like any.
 *   - The materials lie in heaps on both sides of the plot (./items.ts `PILE_STEPS`), growing as they are
 *     brought and melting as they are built in.
 *   - A tree being cut down shudders at every stroke, then falls (`tree_falling`); its own picture is
 *     hidden meanwhile (`fallingTrees`).
 *   - One asleep in a hut is not seen: the bubble of sleep floats over the roof (`roofBubbles`);
 *     under a lean-to, open to the viewer, one is seen lying (`hidesSleepers`).
 */
import { TILE_SIZE } from '../art/sprite.ts';
import { DATA } from '../data/index.ts';
import {
  type Building,
  findBuilding,
  heapTiles,
  kindOf,
  materialsOf,
  stageOf,
} from '../sim/building.ts';
import type { Season as SeasonId } from '../sim/calendar.ts';
import { findObject } from '../sim/objects.ts';
import type { Villager } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';
import { PILE_STEPS, pileStep } from './items.ts';

/** A picture standing on the map: its anchor in world pixels, one frame. */
export interface StandingPose {
  readonly sprite: string;
  readonly animation: string;
  readonly frame: number;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly shadow: boolean;
}

/** Where on its tile the middle of a building stands: as an object's anchor (./mapRenderer.ts). */
const ANCHOR = { x: TILE_SIZE / 2, y: TILE_SIZE - 3 } as const;
/** The heaps stand this much farther from the plot than the middle of their tile, px. */
const HEAP_ASIDE = 5;
/** The last ticks of cutting a tree: it falls; the frames of `tree_falling`. */
export const FALL_TICKS = 15;
const FALL_FRAMES = 6;
/** A tree shudders at every stroke: ticks from one to the next (the `chop` pose, 0.8 s). */
const STROKE_TICKS = 8;

/** The number of frames of an animation of a sprite (./spriteSheet.ts `entry`). */
export type FramesOf = (sprite: string, animation: string) => number;

/** The animation and the frame of a building as it stands now; null — nothing is there yet. */
export function buildingLook(
  building: Building,
  season: SeasonId,
  framesOf: FramesOf,
): { animation: string; frame: number } | null {
  const { sprite, stages } = kindOf(building);
  if (building.stage === 'done') {
    return { animation: season === 'winter' ? 'snow' : 'idle', frame: 0 };
  }
  const stage = stageOf(building);
  if (stage) {
    // The first frame — with the first stroke of work; till then, the stage before as it was left.
    const frame = Math.ceil((building.work / stage.work) * framesOf(sprite, stage.id)) - 1;
    if (frame >= 0) return { animation: stage.id, frame };
  }
  // Waiting for materials the plot is as it was cleared.
  const last = stage ? stages[stages.indexOf(stage) - 1]?.id : 'clearing';
  return last ? { animation: last, frame: framesOf(sprite, last) - 1 } : null;
}

/** The heaps by the plot of `building`. */
function heapPoses(building: Building): StandingPose[] {
  const tiles = heapTiles(building);
  return materialsOf(building).flatMap(({ resource, count }, i) => {
    const lies = building.stock[resource] ?? 0;
    const { pile } = DATA.resources.get(resource);
    if (lies === 0 || pile === null) return [];
    const tile = tiles[i % tiles.length]!;
    const y = tile.y * TILE_SIZE + ANCHOR.y;
    return [
      {
        sprite: pile,
        animation: PILE_STEPS[pileStep(lies, count)]!,
        frame: 0,
        x: tile.x * TILE_SIZE + ANCHOR.x + (tile.x < building.x ? -HEAP_ASIDE : HEAP_ASIDE),
        y,
        depth: y,
        shadow: true,
      },
    ];
  });
}

/** Every building and heap of the world. */
export function buildingPoses(world: World, season: SeasonId, framesOf: FramesOf): StandingPose[] {
  return world.buildings.list.flatMap((building) => {
    const heaps = building.stage === 'done' ? [] : heapPoses(building);
    const look = buildingLook(building, season, framesOf);
    if (!look) return heaps;
    const { sprite, open } = kindOf(building);
    const y = building.y * TILE_SIZE + ANCHOR.y;
    // Pegs and bare earth lie flat; so does the floor of an open shelter under those asleep.
    const flat = look.animation === 'marking' || look.animation === 'clearing';
    const depth = flat || open ? y - TILE_SIZE : y;
    const x = building.x * TILE_SIZE + ANCHOR.x;
    return [{ sprite, ...look, x, y, depth, shadow: !flat }, ...heaps];
  });
}

/** The trees being cut down now, at tick `now` (a fraction is fine): their pictures, by object id. */
export function fallingTrees(world: World, now: number): Map<number, StandingPose> {
  const poses = new Map<number, StandingPose>();
  for (const { action, x } of world.villagers.list) {
    if (action.kind !== 'fell') continue;
    const tree = findObject(world.objects, action.object);
    if (!tree) continue;
    const left = action.until - now;
    const fell = 1 - left / FALL_TICKS;
    const y = tree.y * TILE_SIZE + ANCHOR.y;
    poses.set(tree.id, {
      sprite: 'tree_falling',
      // Away from the one with the axe.
      animation: left > FALL_TICKS ? 'shake' : x > tree.x ? 'fall_left' : 'fall',
      frame:
        left > FALL_TICKS
          ? (left - FALL_TICKS) % STROKE_TICKS < 1.5
            ? 1
            : 0
          : Math.max(0, Math.min(FALL_FRAMES - 1, Math.floor(fell * FALL_FRAMES))),
      x: tree.x * TILE_SIZE + ANCHOR.x,
      y,
      depth: y,
      shadow: left > FALL_TICKS,
    });
  }
  return poses;
}

/** Is the villager out of sight, asleep in a closed shelter? */
export function hidesSleeper(world: World, villager: Villager): boolean {
  if (villager.inside === null) return false;
  const building = findBuilding(world, villager.inside);
  return building !== undefined && !kindOf(building).open;
}

/** Where the bubbles of sleep float: over every closed shelter with someone asleep in it. */
export function roofBubbles(
  world: World,
  heightOf: (sprite: string) => number,
): { x: number; y: number; phase: number }[] {
  return world.buildings.list.flatMap((building) => {
    if (building.stage !== 'done' || kindOf(building).open) return [];
    if (!world.villagers.list.some((v) => v.inside === building.id && v.action.kind === 'sleep')) {
      return [];
    }
    return [
      {
        x: building.x * TILE_SIZE + ANCHOR.x,
        y: building.y * TILE_SIZE + ANCHOR.y - heightOf(kindOf(building).sprite),
        phase: building.id * 617,
      },
    ];
  });
}
