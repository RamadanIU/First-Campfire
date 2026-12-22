/**
 * Lenses of the map (step 3.6, GDD §10.6): one field of the world shown over its picture in a few
 * steps of colour — how worn the ground is, later (step 3.5) how tempting a place is for a house.
 *
 * A lens says the step of a tile (`stepAt`, −1 — nothing there) and the colour of each step. The
 * picture under it is dimmed, so the steps read by day and by night; tiles are tinted, not covered:
 * the ground, trees and people stay in sight. A brighter line runs round each area of a step where a
 * lesser one begins: steps read as areas, not as squares.
 *
 * To add a lens: its id in src/ui/mapLayers.ts, a record here, words in `LAYERS` (src/ui/texts.ts).
 * The menu «Мир», the key L, `layer=` and the legend take it from these lists.
 */
import { PALETTE, resolveColor, toHex } from '../art/palette.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import { DATA } from '../data/index.ts';
import { wearAt } from '../sim/wear.ts';
import type { World } from '../sim/world.ts';
import type { MapLayer } from '../ui/mapLayers.ts';
import type { PixelRect } from './mapRenderer.ts';

const color = (name: string) => toHex(resolveColor(PALETTE, name)!);

export interface MapLens {
  /** CSS colours of the steps, from the least. As many words has the legend (`LAYERS`). */
  readonly colors: readonly string[];
  /** The step of tile (x, y), −1 — the lens shows nothing there. */
  stepAt(world: World, x: number, y: number): number;
}

/** The thresholds of wear (data/covers.json: those of the ways). */
const WEAR_FROM = DATA.covers.records
  .filter((cover) => cover.place !== 'camp' && cover.from > 0)
  .map((cover) => cover.from)
  .sort((a, b) => a - b);

export const MAP_LENSES: Readonly<Record<MapLayer, MapLens>> = {
  wear: {
    colors: [color('water.3'), color('fire.3'), color('fire.1'), color('berry.1')],
    stepAt(world, x, y) {
      const wear = wearAt(world.map, x, y);
      // Less than a couple of steps a season is no trace.
      if (wear < 1) return -1;
      return WEAR_FROM.filter((from) => wear >= from).length;
    },
  },
};

/** How dim the picture under a lens is, how dense the tint and the edges between steps are. */
const VEIL = { dim: 0.5, tint: 0.5, edge: 0.9 } as const;

/** Lay lens `layer` over the picture of the world: `view` — the part of it in sight, world px. */
export function drawLens(
  ctx: CanvasRenderingContext2D,
  view: PixelRect,
  world: World,
  layer: MapLayer,
): void {
  const lens = MAP_LENSES[layer];
  const { map } = world;
  const stepAt = (x: number, y: number) =>
    x < 0 || y < 0 || x >= map.width || y >= map.height ? -1 : lens.stepAt(world, x, y);
  const left = Math.max(0, Math.floor(view.x / TILE_SIZE));
  const top = Math.max(0, Math.floor(view.y / TILE_SIZE));
  const right = Math.min(map.width - 1, Math.floor((view.x + view.width) / TILE_SIZE));
  const bottom = Math.min(map.height - 1, Math.floor((view.y + view.height) / TILE_SIZE));
  ctx.save();
  ctx.globalAlpha = VEIL.dim;
  ctx.fillStyle = color('ui.0');
  ctx.fillRect(0, 0, view.width, view.height);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const step = stepAt(x, y);
      if (step < 0) continue;
      const px = x * TILE_SIZE - view.x;
      const py = y * TILE_SIZE - view.y;
      ctx.fillStyle = lens.colors[step]!;
      ctx.globalAlpha = VEIL.tint;
      ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
      ctx.globalAlpha = VEIL.edge;
      if (stepAt(x, y - 1) < step) ctx.fillRect(px, py, TILE_SIZE, 1);
      if (stepAt(x, y + 1) < step) ctx.fillRect(px, py + TILE_SIZE - 1, TILE_SIZE, 1);
      if (stepAt(x - 1, y) < step) ctx.fillRect(px, py, 1, TILE_SIZE);
      if (stepAt(x + 1, y) < step) ctx.fillRect(px + TILE_SIZE - 1, py, 1, TILE_SIZE);
    }
  }
  ctx.restore();
}
