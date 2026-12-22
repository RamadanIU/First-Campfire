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

/** A strip from the middle of one trodden tile to the next (`dx, dy` 0 — the tile alone), world px. */
interface Strip {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  /** Half widths at both ends; `bare` 0 at either end — nothing bare between them. */
  readonly bare: readonly [number, number];
  readonly trampled: readonly [number, number];
  readonly ruts: boolean;
}

/** Three or four trodden tiles round a corner fill the square between their middles, or a half of it. */
interface Patch {
  readonly x: number;
  readonly y: number;
  readonly layer: 'bare' | 'trampled';
  /** The corner that is not trodden (0…3, by rows); −1 — all four are. */
  readonly missing: number;
  /** The depth inside, px. */
  readonly depth: number;
}

/** What of trodden ground can show on a tile: worked out once for all its pixels. */
export interface TroddenShapes {
  readonly strips: readonly Strip[];
  readonly patches: readonly Patch[];
}

/** Whoever is this far from a tile, px, cannot show on it: half a strip, its wandering and rag. */
const SHOWS = TILE_SIZE / 2 + WANDER.reach + EDGE.trampled;
/** The steps to the neighbours a strip goes to: every pair of tiles once. */
const ONWARD = [
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/** The trodden ground near tile (x, y); null — none that could show on it. */
export function troddenShapes(at: CoverAt, x: number, y: number): TroddenShapes | null {
  const looks: (CoverLook | null)[] = [];
  const side = 2 * COVER_REACH + 1;
  let any = false;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const id = at(x + i - COVER_REACH, y + j - COVER_REACH);
      looks.push(id === null ? null : lookOf(id));
      if (id !== null) any = true;
    }
  }
  if (!any) return null;
  const lookAt = (i: number, j: number) =>
    i < 0 || j < 0 || i >= side || j >= side ? null : looks[j * side + i]!;
  const middle = (tile: number) => (tile + 0.5) * TILE_SIZE;
  const strips: Strip[] = [];
  const patches: Patch[] = [];
  const near = (from: number, to: number, tile: number) =>
    Math.max(from, to) > tile * TILE_SIZE - 1 - SHOWS &&
    Math.min(from, to) < (tile + 1) * TILE_SIZE + SHOWS;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const px = middle(x + i - COVER_REACH);
      const py = middle(y + j - COVER_REACH);
      const look = lookAt(i, j);
      if (look && near(px, px, x) && near(py, py, y)) {
        const { bare, trampled } = look;
        const ends = { bare: [bare, bare], trampled: [trampled, trampled] } as const;
        strips.push({ x: px, y: py, dx: 0, dy: 0, ...ends, ruts: false });
      }
      for (const [stepX, stepY] of ONWARD) {
        const next = look && lookAt(i + stepX, j + stepY);
        const dx = stepX * TILE_SIZE;
        const dy = stepY * TILE_SIZE;
        if (!next || !near(px, px + dx, x) || !near(py, py + dy, y)) continue;
        strips.push({
          x: px,
          y: py,
          dx,
          dy,
          bare: look.bare > 0 && next.bare > 0 ? [look.bare, next.bare] : [0, 0],
          trampled: [look.trampled, next.trampled],
          ruts: look.ruts && next.ruts,
        });
      }
      if (!near(px, px + TILE_SIZE, x) || !near(py, py + TILE_SIZE, y)) continue;
      const corners = [look, lookAt(i + 1, j), lookAt(i, j + 1), lookAt(i + 1, j + 1)];
      for (const layer of ['bare', 'trampled'] as const) {
        const widths = corners.map((corner) => corner?.[layer] ?? 0);
        const trodden = widths.filter((width) => width > 0);
        if (trodden.length < 3) continue;
        const missing = widths.findIndex((width) => width <= 0);
        patches.push({ x: px, y: py, layer, missing, depth: Math.min(...trodden) * 0.75 });
      }
    }
  }
  return { strips, patches };
}

/** What of trodden ground shows at world pixel (px, py) of the tile `shapes` were worked out for. */
export function troddenAt(shapes: TroddenShapes, px: number, py: number): Trodden | null {
  const x = px + 0.5 + (2 * smooth(px, py, WANDER.grain, 0x51ab) - 1) * WANDER.reach;
  const y = py + 0.5 + (2 * smooth(px, py, WANDER.grain, 0x7e3d) - 1) * WANDER.reach;
  let bare = Number.NEGATIVE_INFINITY;
  let trampled = Number.NEGATIVE_INFINITY;
  let rut = -1;
  for (const patch of shapes.patches) {
    const u = (x - patch.x) / TILE_SIZE;
    const v = (y - patch.y) / TILE_SIZE;
    if (u < 0 || v < 0 || u > 1 || v > 1) continue;
    const { missing, depth } = patch;
    // Three round a corner: the half of the square away from the fourth.
    if (missing >= 0 && (missing % 2 === 0 ? u : 1 - u) + (missing < 2 ? v : 1 - v) < 1) continue;
    // Inside a bare patch nothing else matters: it is bare, without ruts.
    if (patch.layer === 'bare') return { bare: depth, trampled: depth, rut: -1 };
    trampled = Math.max(trampled, depth);
  }
  for (const strip of shapes.strips) {
    const { dx, dy } = strip;
    const toX = x - strip.x;
    const toY = y - strip.y;
    const length2 = dx * dx + dy * dy;
    const along = length2 === 0 ? 0 : Math.min(1, Math.max(0, (toX * dx + toY * dy) / length2));
    const offX = toX - dx * along;
    const offY = toY - dy * along;
    const d = Math.sqrt(offX * offX + offY * offY);
    const [t0, t1] = strip.trampled;
    trampled = Math.max(trampled, t0 + (t1 - t0) * along - d);
    const [b0, b1] = strip.bare;
    if (b0 <= 0) continue;
    const depth = b0 + (b1 - b0) * along - d;
    if (depth > bare) {
      bare = depth;
      rut = strip.ruts ? d : -1;
    }
  }
  const ragged = 2 * smooth(px, py, EDGE.grain, 0x2f6b) - 1;
  bare += ragged * EDGE.bare;
  trampled += ragged * EDGE.trampled;
  return bare > 0 || trampled > 0 ? { bare, trampled, rut } : null;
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

/** What a pixel of a trodden tile is: nothing, the shaded rim of bare earth, a rut, bare earth… */
const PIXEL = { none: 0, rim: 1, rut: 2, bare: 3, trampled: 4 } as const;
/** …or trampled grass: `PIXEL.trampled` and on, by how dense it is — this many shades. */
const DENSITIES = 251;

/** The trodden ground of a map, tile by tile, for `composeTerrainTile` (./terrain.ts). */
export interface TroddenGround {
  /** What shows on tile (x, y): a code per pixel, by rows; null — nothing there. */
  tile(x: number, y: number): Uint8Array | null;
  /** The covers near tile (x, y) changed: work it out anew. */
  forget(x: number, y: number): void;
}

/**
 * The trodden ground of the covers `at`. A tile is worked out once and kept: a new season only
 * recolours it. After a cover changed, `forget` every tile within `COVER_REACH` of it.
 */
export function troddenGround(at: CoverAt): TroddenGround {
  const kept = new Map<string, Uint8Array | null>();
  return {
    tile(x, y) {
      const key = `${x},${y}`;
      const known = kept.get(key);
      if (known !== undefined) return known;
      const codes = codesOf(at, x, y);
      kept.set(key, codes);
      return codes;
    },
    forget(x, y) {
      kept.delete(`${x},${y}`);
    },
  };
}

function codesOf(at: CoverAt, x: number, y: number): Uint8Array | null {
  const shapes = troddenShapes(at, x, y);
  if (!shapes) return null;
  const codes = new Uint8Array(TILE_SIZE * TILE_SIZE);
  for (let j = 0; j < TILE_SIZE; j++) {
    for (let i = 0; i < TILE_SIZE; i++) {
      const px = x * TILE_SIZE + i;
      const py = y * TILE_SIZE + j;
      const here = troddenAt(shapes, px, py);
      if (!here) continue;
      let code: number;
      if (here.bare > 0) {
        // The rim of the upper left: the strip lies lower than the grass.
        const above = troddenAt(shapes, px - 1, py - 1);
        if (!above || above.bare <= 0) code = PIXEL.rim;
        else code = here.rut >= 2.2 && here.rut < 3.8 ? PIXEL.rut : PIXEL.bare;
      } else {
        // Trampled grass: denser towards the middle of the strip.
        const dense = Math.min(1, here.trampled / 5);
        code = PIXEL.trampled + Math.round(dense * (DENSITIES - 1));
      }
      codes[j * TILE_SIZE + i] = code;
    }
  }
  return codes;
}

/**
 * The colour of trodden ground at world pixel (px, py): `code` — what shows there (`TroddenGround`),
 * `sandy` — the ground is sand. Null — the ground as it is.
 */
export function troddenColor(
  colors: TroddenColors,
  code: number,
  sandy: boolean,
  px: number,
  py: number,
): Rgb | null {
  if (code === PIXEL.none) return null;
  const [dark, middle, light] = colors.earth;
  if (code === PIXEL.rim && !sandy) return middle;
  const grit = hash3(px, py, 0x3c1f);
  // Soft patches: large ones broken by small ones, their borders dithered pixel by pixel.
  const patch =
    0.55 * smooth(px, py, 9, 0x1b87) + 0.45 * smooth(px, py, 3.5, 0x44d3) + 0.16 * (grit - 0.5);
  const bare = code < PIXEL.trampled;
  if (sandy) return patch < (bare ? 0.6 : 0.36) ? colors.sand : null;
  const speck = hash3(px, py, 0x6a09);
  if (bare) {
    if (code === PIXEL.rut && patch < 0.62) return middle;
    if (speck < 0.004) return colors.pebble;
    if (speck < 0.012) return dark;
    return patch < 0.33 ? middle : light;
  }
  const dense = (code - PIXEL.trampled) / (DENSITIES - 1);
  if (speck < 0.07 * dense) return colors.straw;
  return patch < 0.28 + 0.38 * dense ? colors.blade : null;
}
