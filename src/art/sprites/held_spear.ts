import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * A stake spear in the hand (step 3.1), 24×25: a straight pole with a sharpened, fire-hardened point.
 * From the front and the back it stands upright at the side (`s`, `n`), higher than the head; in
 * profile it is carried level at the hip, the point ahead (`e`, `w`). The anchor is the hand on it
 * (src/render/gear.ts).
 */

const WIDTH = 24;
const HEIGHT = 25;

const UPRIGHT = `
  .oo.
  .Po.
  oPpo
  oPpo
  oPpo
  oBko
  oBbo
  oBbo
  obko
  oBbo
  oBbo
  oBko
  oBbo
  oBbo
  obko
  oBbo
  oBbo
  oBbo
  oBko
  oBbo
  obbo
  oBko
  oBbo
  oBbo
  .oo.
`;
const LEVEL = `
  ....................ooo.
  ...............oooooPPPo
  .........oooooobbBBPppo.
  ...oooooobBBBBBkkooooo..
  oooBBBBBBkkkkkooo.......
  oBbkkkkkoooooo..........
  oooooooo................
`;

const upright = composeFrame(WIDTH, HEIGHT, [{ grid: UPRIGHT, x: 11, y: 0 }]);
const level = composeFrame(WIDTH, HEIGHT, [{ grid: LEVEL, y: 13 }]);

export default defineSprite({
  name: 'held_spear',
  title: 'Копьё в руке',
  kind: 'character',
  width: WIDTH,
  height: HEIGHT,
  anchor: { x: 12, y: 17 },
  legend: {
    o: 'ink.0',
    k: 'bark.1',
    b: 'bark.2',
    B: 'bark.3',
    P: 'sand.2',
    p: 'sand.0',
  },
  animations: {
    s: { frames: [upright] },
    n: { frames: [upright] },
    e: { frames: [level] },
    w: { frames: [mirrorFrame(level)] },
  },
});
