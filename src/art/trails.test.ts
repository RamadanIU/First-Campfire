import { describe, expect, it } from 'vitest';
import { PALETTE, resolveColor } from './palette.ts';
import { SPRITES } from './registry.ts';
import { terrainSwap } from './seasons.ts';
import { TILE_SIZE } from './sprite.ts';
import { composeTerrainTile, prepareTerrain, TERRAIN_LOOKS, terrainGrid } from './terrain.ts';
import {
  COVER_LOOKS,
  COVER_REACH,
  type CoverAt,
  troddenAt,
  troddenGround,
  troddenShapes,
} from './trails.ts';

const ART = prepareTerrain(TERRAIN_LOOKS, SPRITES, PALETTE);
const GRASS = () => 'grass';

/** Covers of a map drawn in rows: `:` trampled, `+` trail, `#` road, `o` yard. */
function covers(rows: readonly string[]): CoverAt {
  const looks: Record<string, string> = { ':': 'trampled', '+': 'trail', '#': 'road', o: 'yard' };
  return (x, y) => looks[rows[y]?.[x] ?? '.'] ?? null;
}

const tile = (
  cover: CoverAt | null,
  x: number,
  y: number,
  at = GRASS as (x: number, y: number) => string,
) => composeTerrainTile(ART, at, x, y, 0, cover && troddenGround(cover)).pixels;

/** How deep inside bare earth world pixel (px, py) is (0 — it is not). */
function bareAt(cover: CoverAt, px: number, py: number): number {
  const shapes = troddenShapes(cover, Math.floor(px / TILE_SIZE), Math.floor(py / TILE_SIZE));
  return Math.max(0, (shapes && troddenAt(shapes, px, py)?.bare) ?? 0);
}

/** Rows of bare pixels in column `px` of the world, from `top` to `bottom`. */
function bareIn(cover: CoverAt, px: number, top: number, bottom: number): number[] {
  const rows: number[] = [];
  for (let py = top; py < bottom; py++) if (bareAt(cover, px, py) > 0) rows.push(py);
  return rows;
}

describe('виды покрытий', () => {
  it('чем больше износ, тем шире голая земля; полоса не выходит за свой тайл наполовину', () => {
    const [trampled, trail, road] = COVER_LOOKS;
    expect(trampled!.bare).toBe(0);
    expect(trail!.bare).toBeGreaterThan(0);
    expect(road!.bare).toBeGreaterThan(trail!.bare);
    for (const look of COVER_LOOKS) {
      expect(look.trampled).toBeGreaterThan(look.bare);
      expect(look.trampled).toBeLessThanOrEqual(TILE_SIZE / 2);
    }
    expect(new Set(COVER_LOOKS.map((look) => look.id)).size).toBe(COVER_LOOKS.length);
  });

  it('неизвестный вид — понятная ошибка', () => {
    expect(() => troddenShapes(() => 'asphalt', 0, 0)).toThrow('Нет вида покрытия «asphalt»');
  });
});

describe('тропа на земле', () => {
  const ROWS = ['............', '............', '..++++++++..', '............', '............'];
  const TRAIL = covers(ROWS);

  it('сплошная от тайла до тайла, но не ровная лента: ширина и середина гуляют', () => {
    const widths = new Set<number>();
    const middles = new Set<number>();
    for (let px = 3 * TILE_SIZE; px < 9 * TILE_SIZE; px++) {
      const rows = bareIn(TRAIL, px, 0, 5 * TILE_SIZE);
      expect(rows.length, `столбец ${px}`).toBeGreaterThanOrEqual(3);
      // Narrower than a tile: grass is left on both sides.
      expect(rows.length).toBeLessThan(TILE_SIZE - 2);
      widths.add(rows.length);
      middles.add(Math.round((rows[0]! + rows.at(-1)!) / 2));
    }
    expect(widths.size).toBeGreaterThanOrEqual(4);
    expect(middles.size).toBeGreaterThanOrEqual(4);
  });

  it('наискосок — тоже сплошная: ни одного разрыва между тайлами по диагонали', () => {
    const diagonal = covers(['+.....', '.+....', '..+...', '...+..', '....+.', '.....+']);
    for (let px = TILE_SIZE; px < 5 * TILE_SIZE; px++) {
      expect(bareIn(diagonal, px, 0, 6 * TILE_SIZE).length, `столбец ${px}`).toBeGreaterThan(0);
    }
  });

  it('вытоптанная площадка — без травы внутри', () => {
    const yard = covers(['......', '.oooo.', '.oooo.', '.oooo.', '......']);
    for (let py = 2 * TILE_SIZE; py < 3 * TILE_SIZE; py++) {
      for (let px = 2 * TILE_SIZE; px < 4 * TILE_SIZE; px++) {
        expect(bareAt(yard, px, py), `${px},${py}`).toBeGreaterThan(0);
      }
    }
  });

  it('картинка меняется не дальше COVER_REACH тайлов от покрытия; без троп — земля как была', () => {
    const lone = covers([
      '.......',
      '.......',
      '.......',
      '...#...',
      '.......',
      '.......',
      '.......',
    ]);
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const far = Math.max(Math.abs(x - 3), Math.abs(y - 3)) >= COVER_REACH;
        const same = tile(lone, x, y).every((value, i) => value === tile(null, x, y)[i]);
        if (far) expect(same, `${x},${y}`).toBe(true);
      }
    }
    expect(tile(lone, 3, 3)).not.toEqual(tile(null, 3, 3));
    expect(tile(() => null, 3, 3)).toEqual(tile(null, 3, 3));
  });

  it('воды тропа не закрывает: залитые пиксели те же', () => {
    const at = terrainGrid([
      ['grass', 'sand', 'shallow_water'],
      ['grass', 'sand', 'shallow_water'],
    ]);
    const all = () => 'road';
    expect(tile(all, 0, 0, at)).not.toEqual(tile(null, 0, 0, at));
    const water = [0, 1, 2, 3, 4].map((shade) => resolveColor(PALETTE, `water.${shade}`)!);
    const plain = tile(null, 2, 0, at);
    const trodden = tile(all, 2, 0, at);
    for (let i = 0; i < plain.length; i += 4) {
      const wet = water.some(
        ([r, g, b]) => plain[i] === r && plain[i + 1] === g && plain[i + 2] === b,
      );
      if (wet) expect([...trodden.subarray(i, i + 3)]).toEqual([...plain.subarray(i, i + 3)]);
    }
  });

  it('только цвета палитры; зимой примятый снег темнее чистого', () => {
    const winter = prepareTerrain(TERRAIN_LOOKS, SPRITES, PALETTE, terrainSwap('winter'));
    const known = new Set<string>();
    for (const ramp of PALETTE.ramps.values())
      for (const [r, g, b] of ramp) known.add(`${r},${g},${b}`);
    const light = (pixels: Uint8ClampedArray) => pixels.reduce((sum, value) => sum + value, 0);
    const lone = covers(['...', '.:.', '...']);
    for (const cover of [lone, TRAIL]) {
      for (const art of [ART, winter]) {
        const pixels = composeTerrainTile(
          art,
          GRASS,
          1,
          1,
          0,
          cover && troddenGround(cover),
        ).pixels;
        for (let i = 0; i < pixels.length; i += 4) {
          expect(known.has(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`)).toBe(true);
        }
      }
    }
    const trodden = composeTerrainTile(winter, GRASS, 1, 1, 0, troddenGround(lone)).pixels;
    const clean = composeTerrainTile(winter, GRASS, 1, 1, 0, null).pixels;
    expect(light(trodden)).toBeLessThan(light(clean));
  });
});
