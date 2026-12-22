import { describe, expect, it } from 'vitest';
import { meadow, worldOn } from '../../tests/scenario.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import { DATA } from '../data/index.ts';
import { tileIndex } from '../sim/map.ts';
import { MAP_LAYERS, nextLayer } from '../ui/mapLayers.ts';
import { LAYERS } from '../ui/texts.ts';
import { drawLens, MAP_LENSES } from './mapLenses.ts';

describe('слои карты (линзы, шаг 3.6)', () => {
  it('у каждого слоя — название, слова и свой цвет на каждую ступень', () => {
    for (const id of MAP_LAYERS) {
      const { colors } = MAP_LENSES[id];
      expect(LAYERS[id].name, id).not.toBe('');
      expect(LAYERS[id].steps.length, id).toBe(colors.length);
      expect(new Set(colors).size, id).toBe(colors.length);
    }
  });

  it('клавиша L и меню перебирают слои по кругу и возвращаются к обычной карте', () => {
    const seen = [];
    let layer = nextLayer(null);
    while (layer !== null && seen.length < 100) {
      seen.push(layer);
      layer = nextLayer(layer);
    }
    expect(seen).toEqual([...MAP_LAYERS]);
  });

  it('износ: ступени — пороги покрытий; нехоженое не закрашено; мимо карты — ничего', () => {
    const world = worldOn(meadow(20, 12));
    const { map } = world;
    const from = (id: string) => DATA.covers.get(id).from;
    const wears = [0, 5, from('trampled'), from('trail'), from('road')];
    wears.forEach((wear, x) => {
      map.fields.wear[tileIndex(map, x, 0)] = wear * 100;
    });
    const step = (x: number, y: number) => MAP_LENSES.wear.stepAt(world, x, y);
    expect(wears.map((_, x) => step(x, 0))).toEqual([-1, 0, 1, 2, 3]);
    expect(step(-1, 0)).toBe(-1);

    // Drawn: the veil over the view, then a tint for each worn tile in sight — and no other.
    const tints: { color: string; x: number; y: number }[] = [];
    const ctx = {
      fillStyle: '',
      globalAlpha: 1,
      save() {},
      restore() {},
      fillRect(this: { fillStyle: string }, x: number, y: number, w: number, h: number) {
        if (w === TILE_SIZE && h === TILE_SIZE) tints.push({ color: this.fillStyle, x, y });
      },
    } as unknown as CanvasRenderingContext2D;
    drawLens(
      ctx,
      { x: TILE_SIZE / 2, y: 0, width: 3 * TILE_SIZE, height: 2 * TILE_SIZE },
      world,
      'wear',
    );
    expect(tints).toEqual([
      { color: MAP_LENSES.wear.colors[0], x: 0.5 * TILE_SIZE, y: 0 },
      { color: MAP_LENSES.wear.colors[1], x: 1.5 * TILE_SIZE, y: 0 },
      { color: MAP_LENSES.wear.colors[2], x: 2.5 * TILE_SIZE, y: 0 },
    ]);
  });
});
