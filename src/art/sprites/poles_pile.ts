import { polesHeap, SHELTER_LEGEND } from '../shelter.ts';
import { defineSprite } from '../sprite.ts';

/*
 * Poles brought to the plot of a building (step 3.3), 32×14: peeled young trunks laid side by side.
 * Steps of size, as any heap has (data/resources.json `pile`): `small`, `medium`, `idle` — a full one.
 */

const W = 32;
const H = 14;
const { o, C, D, j, s } = SHELTER_LEGEND;

export default defineSprite({
  name: 'poles_pile',
  title: 'Жерди у стройки',
  kind: 'object',
  width: W,
  height: H,
  anchor: { x: 16, y: 13 },
  legend: { o, C, D, j, s },
  animations: {
    idle: { frames: [polesHeap(W, H, 6)] },
    small: { frames: [polesHeap(W, H, 2)] },
    medium: { frames: [polesHeap(W, H, 4)] },
  },
  shadow: { width: 30, height: 5, x: 1, y: -1 },
});
