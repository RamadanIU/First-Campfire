/**
 * Trodden ground as the player sees it (step 3.6, docs/ART.md, «Тропы»): trampled grass, trails, roads
 * and the bare yard of the camp, drawn over the ground of a tile (./terrain.ts `composeTerrainTile`).
 *
 * A trail is not a row of square tiles but a strip through the middles of the tiles it goes over:
 * the middles of neighbouring trodden tiles (eight sides) are joined by strips `half` pixels to each
 * side; three or four of them round one corner fill the space between them. The strip wanders — the
 * point asked about is shifted by smooth noise (`WANDER`) — and its edge is ragged (`jitter`), both
 * functions of WORLD pixel coordinates, as with the edges of the ground: no seams between tiles.
 *
 * Bare earth (`bare`) is painted with its own colours: a shaded rim on its upper left (the trail lies
 * lower than the grass; light comes from the upper left), clods, a pebble here and there, ruts along
 * a road. Trampled grass is the ground's own colours, lighter in patches, denser towards the middle.
 * Every trodden tile is surrounded by a fringe of trampled grass. On sand both are packed sand.
 *
 * Pure functions without the browser. A pixel depends on tiles no farther than `COVER_REACH`.
 */
import { type Palette, type PaletteSwap, type Rgb, resolveColor } from './palette.ts';
import { TILE_SIZE } from './sprite.ts';

export interface CoverLook {
  /** snake_case id; the covers of data/covers.json refer to it. */
  readonly id: string;
  /** Russian name for debug screens. */
  readonly title: string;
  /** Half the width of the bare strip, px; 0 — the grass is only trampled. */
  readonly bare: number;
  /** Half the width of the trampled strip (under the bare one and to its sides), px. */
  readonly trampled: number;
  /** Two ruts along the strip (a road). */
  readonly ruts: boolean;
}

/** Looks of trodden ground (GDD §6.1), from the least worn. Half widths — no more than half a tile. */
export const COVER_LOOKS: readonly CoverLook[] = [
  { id: 'trampled', title: 'примятая трава', bare: 0, trampled: 5.5, ruts: false },
  { id: 'trail', title: 'тропинка', bare: 3.5, trampled: 7, ruts: false },
  { id: 'road', title: 'грунтовая дорога', bare: 6.5, trampled: 8, ruts: true },
  { id: 'yard', title: 'вытоптанная стоянка', bare: 7.5, trampled: 8, ruts: false },
];

/** How far a strip wanders to the sides (± px) and how long its bends are (noise cells, px). */
const WANDER = { reach: 4, grain: 23 } as const;
/** The raggedness of the edges: ± px, noise cells, px. */
const EDGE = { bare: 1.6, trampled: 2.2, grain: 3.5 } as const;

/** Whatever trodden ground shows on a tile depends on tiles at most this far (redraw them too). */
export const COVER_REACH = 2;

/** The look of the cover at a tile (an id of COVER_LOOKS), null — untouched. */
export type CoverAt = (x: number, y: number) => string | null;

/** What of trodden ground shows at a pixel. */
export interface Trodden {
  /** How deep inside the bare strip, px (≤ 0 — not bare). */
  readonly bare: number;
  /** How deep inside the trampled strip, px (≤ 0 — untouched). */
  readonly trampled: number;
  /** Px from the middle line of a road's strip; −1 — not on a road. */
  readonly rut: number;
}

const LOOKS = new Map(COVER_LOOKS.map((look) => [look.id, look]));

function lookOf(id: string): CoverLook {
  const look = LOOKS.get(id);
  if (!look) throw new Error(`Нет вида покрытия «${id}». Есть: ${[...LOOKS.keys()].join(', ')}`);
  return look;
}

/** Deterministic hash of three integers → [0, 1). Presentation only (as in ./terrain.ts). */
function hash3(a: number, b: number, c: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function smooth(x: number, y: number, grain: number, salt: number): number {
  const gx = (x + 0.5) / grain;
  const gy = (y + 0.5) / grain;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = hash3(x0, y0, salt) * (1 - sx) + hash3(x0 + 1, y0, salt) * sx;
  const bottom = hash3(x0, y0 + 1, salt) * (1 - sx) + hash3(x0 + 1, y0 + 1, salt) * sx;
  return top * (1 - sy) + bottom * sy;
}

/** Pairs of the nine tiles round a point (indices of a 3×3 window) that touch: strips join them. */
const PAIRS: readonly (readonly [number, number])[] = (() => {
  const pairs: [number, number][] = [];
  for (let a = 0; a < 9; a++) {
    for (let b = a + 1; b < 9; b++) {
      const dx = Math.abs((a % 3) - (b % 3));
      const dy = Math.abs(Math.floor(a / 3) - Math.floor(b / 3));
      if (dx <= 1 && dy <= 1) pairs.push([a, b]);
    }
  }
  return pairs;
})();

/** The four squares between the middles of the nine tiles: their upper left tile. */
const SQUARES = [0, 1, 3, 4] as const;

const window9: (CoverLook | null)[] = new Array(9).fill(null);

/** What of trodden ground shows at world pixel (px, py). */
export function troddenAt(at: CoverAt, px: number, py: number): Trodden | null {
  const x = px + 0.5 + (2 * smooth(px, py, WANDER.grain, 0x51ab) - 1) * WANDER.reach;
  const y = py + 0.5 + (2 * smooth(px, py, WANDER.grain, 0x7e3d) - 1) * WANDER.reach;
  const tileX = Math.floor(x / TILE_SIZE);
  const tileY = Math.floor(y / TILE_SIZE);
  let any = false;
  for (let i = 0; i < 9; i++) {
    const id = at(tileX + (i % 3) - 1, tileY + Math.floor(i / 3) - 1);
    window9[i] = id === null ? null : lookOf(id);
    if (id !== null) any = true;
  }
  if (!any) return null;
  /** The middle of tile `i` of the window. */
  const cx = (i: number) => (tileX + (i % 3) - 0.5) * TILE_SIZE;
  const cy = (i: number) => (tileY + Math.floor(i / 3) - 0.5) * TILE_SIZE;

  let bare = Number.NEGATIVE_INFINITY;
  let trampled = Number.NEGATIVE_INFINITY;
  let rut = -1;
  for (let i = 0; i < 9; i++) {
    const look = window9[i];
    if (!look) continue;
    const d = Math.hypot(x - cx(i), y - cy(i));
    if (look.bare > 0) bare = Math.max(bare, look.bare - d);
    trampled = Math.max(trampled, look.trampled - d);
  }
  for (const [a, b] of PAIRS) {
    const from = window9[a];
    const to = window9[b];
    if (!from || !to) continue;
    const ax = cx(a);
    const ay = cy(a);
    const dx = cx(b) - ax;
    const dy = cy(b) - ay;
    const along = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(x - ax - dx * along, y - ay - dy * along);
    trampled = Math.max(trampled, from.trampled + (to.trampled - from.trampled) * along - d);
    if (from.bare > 0 && to.bare > 0) {
      const depth = from.bare + (to.bare - from.bare) * along - d;
      if (depth > bare) {
        bare = depth;
        rut = from.ruts && to.ruts ? d : -1;
      }
    }
  }
  for (const corner of SQUARES) {
    const tiles = [corner, corner + 1, corner + 3, corner + 4];
    const u = (x - cx(corner)) / TILE_SIZE;
    const v = (y - cy(corner)) / TILE_SIZE;
    if (u < 0 || v < 0 || u > 1 || v > 1) continue;
    for (const layer of ['bare', 'trampled'] as const) {
      const missing = tiles.filter((i) => !((window9[i]?.[layer] ?? 0) > 0));
      if (missing.length > 1) continue;
      if (missing.length === 1) {
        // Three round a corner: the triangle between them, away from the fourth.
        const i = tiles.indexOf(missing[0]!);
        const fromMissing = (i % 2 === 0 ? u : 1 - u) + (i < 2 ? v : 1 - v);
        if (fromMissing < 1) continue;
      }
      const inside = Math.min(...tiles.map((i) => window9[i]?.[layer] ?? 8)) * 0.75;
      if (layer === 'trampled') trampled = Math.max(trampled, inside);
      else if (inside > bare) {
        bare = inside;
        rut = -1;
      }
    }
  }
  const ragged = 2 * smooth(px, py, EDGE.grain, 0x2f6b) - 1;
  const result = {
    bare: bare + ragged * EDGE.bare,
    trampled: trampled + ragged * EDGE.trampled,
    rut,
  };
  return result.bare > 0 || result.trampled > 0 ? result : null;
}

/** Colours of trodden ground, resolved from the palette (recoloured by the season). */
export interface TroddenColors {
  readonly earth: readonly [Rgb, Rgb, Rgb];
  readonly pebble: Rgb;
  /** Trampled grass: lighter than the grass (in winter — packed snow, darker). */
  readonly blade: Rgb;
  /** Dry straws in it. */
  readonly straw: Rgb;
  /** Packed sand: darker than the loose. */
  readonly sand: Rgb;
}

export function troddenColors(palette: Palette, swap: PaletteSwap): TroddenColors {
  const color = (name: Parameters<typeof resolveColor>[1]): Rgb => {
    const found = resolveColor(palette, name, swap);
    if (!found) throw new Error(`Тропы: цвета ${name} нет в палитре`);
    return found;
  };
  const snowy = swap.grass === 'snow';
  return {
    earth: [color('dirt.0'), color('dirt.1'), color('dirt.2')],
    pebble: color('stone.2'),
    blade: color(snowy ? 'grass.1' : 'grass.3'),
    straw: color(snowy ? 'grass.1' : 'sand.0'),
    sand: color('sand.0'),
  };
}

/**
 * The colour of trodden ground at world pixel (px, py): `here` — what shows there, `above` — what
 * shows one pixel up and to the left; `sandy` — the ground is sand. Null — the ground as it is.
 */
export function troddenColor(
  colors: TroddenColors,
  here: Trodden | null,
  above: Trodden | null,
  sandy: boolean,
  px: number,
  py: number,
): Rgb | null {
  if (!here) return null;
  const grit = hash3(px, py, 0x3c1f);
  // Soft patches: large ones broken by small ones, their borders dithered pixel by pixel.
  const patch =
    0.55 * smooth(px, py, 9, 0x1b87) + 0.45 * smooth(px, py, 3.5, 0x44d3) + 0.16 * (grit - 0.5);
  if (sandy) {
    if (here.bare > 0) return patch < 0.6 ? colors.sand : null;
    return patch < 0.36 ? colors.sand : null;
  }
  const speck = hash3(px, py, 0x6a09);
  if (here.bare > 0) {
    const [dark, middle, light] = colors.earth;
    // The rim of the upper left: the strip lies lower than the grass.
    if (!above || above.bare <= 0) return middle;
    if (here.rut >= 2.2 && here.rut < 3.8 && patch < 0.62) return middle;
    if (speck < 0.004) return colors.pebble;
    if (speck < 0.012) return dark;
    return patch < 0.33 ? middle : light;
  }
  // Trampled grass: denser towards the middle of the strip.
  const dense = Math.min(1, here.trampled / 5);
  if (speck < 0.07 * dense) return colors.straw;
  return patch < 0.28 + 0.38 * dense ? colors.blade : null;
}
