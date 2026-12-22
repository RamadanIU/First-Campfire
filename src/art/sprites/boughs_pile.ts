import { type Clump, crownFrame } from '../foliage.ts';
import { composeFrame, defineSprite } from '../sprite.ts';

/*
 * Leafy boughs heaped on the plot of a building (step 3.3), 28×17: green tufts with cut ends sticking
 * out. Steps of size: `small`, `medium`, `idle` — a full heap.
 */

const W = 28;
const H = 17;

/** The cut ends of the boughs, to the left and to the right of the heap. */
const STEMS = `
  DB......................BD
  .CB....................BC.
  ..o.....................o.
  ..........................
  B........................B
`;

/** The cut end of a small armful. */
const STUB = `
  DDCB..
  ..BBBB
`;

const heap = (clumps: readonly Clump[], stemsY: number, full = false) =>
  crownFrame({
    width: W,
    height: H,
    trunk: composeFrame(W, H, [
      full ? { grid: STEMS, x: 1, y: stemsY } : { grid: STUB, x: 3, y: stemsY },
    ]),
    clumps,
    outline: 'o',
    shades: ['s', 'm', 'l', 'h'],
    seed: 23,
    sway: { amplitude: 0, base: 1, top: 0 },
  });

export default defineSprite({
  name: 'boughs_pile',
  title: 'Густые ветви у стройки',
  kind: 'object',
  width: W,
  height: H,
  anchor: { x: 14, y: 16 },
  legend: {
    o: 'leaf.0',
    s: 'leaf.1',
    m: 'leaf.2',
    l: 'leaf.3',
    h: 'leaf.4',
    B: 'bark.1',
    C: 'bark.2',
    D: 'bark.3',
  },
  animations: {
    idle: {
      frames: [
        heap(
          [
            { x: 14, y: 6, r: 5 },
            { x: 8, y: 9, r: 5 },
            { x: 20, y: 9, r: 5 },
            { x: 14, y: 11, r: 4 },
          ],
          8,
          true,
        ),
      ],
    },
    small: {
      frames: [
        heap(
          [
            { x: 11, y: 13, r: 3 },
            { x: 17, y: 13, r: 3 },
          ],
          13,
        ),
      ],
    },
    medium: {
      frames: [
        heap(
          [
            { x: 14, y: 9, r: 4 },
            { x: 8, y: 12, r: 4 },
            { x: 19, y: 12, r: 4 },
          ],
          13,
        ),
      ],
    },
  },
  shadow: { width: 26, height: 6, x: 1, y: -1 },
});
