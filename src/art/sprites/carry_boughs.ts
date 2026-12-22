import { crownFrame } from '../foliage.ts';
import { composeFrame, defineSprite } from '../sprite.ts';

/*
 * An armful of leafy boughs carried overhead (step 3.3), 24×12. The anchor — the middle of the lower
 * edge, on the hands, as of `carry_bundle`.
 */

const W = 24;
const H = 12;
const STEM = `
  DDCCBB
  .oooo.
`;

export default defineSprite({
  name: 'carry_boughs',
  title: 'Густые ветви над головой',
  kind: 'character',
  width: W,
  height: H,
  anchor: { x: 12, y: 12 },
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
        crownFrame({
          width: W,
          height: H,
          trunk: composeFrame(W, H, [{ grid: STEM, x: 0, y: 7 }]),
          clumps: [
            { x: 19, y: 7, r: 4 },
            { x: 8, y: 7, r: 4 },
            { x: 13, y: 6, r: 5 },
          ],
          outline: 'o',
          shades: ['s', 'm', 'l', 'h'],
          seed: 31,
          sway: { amplitude: 0, base: 1, top: 0 },
        }),
      ],
    },
  },
});
