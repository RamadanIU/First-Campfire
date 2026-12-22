import { STRIKE_FRAME_MS } from '../people.ts';
import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * A stake spear in the hand (step 3.1), 32×25: a straight pole with a sharpened, fire-hardened point.
 * From the front and the back it stands upright at the side (`s`, `n`), higher than the head; in
 * profile it is carried level at the hip, the point ahead (`e`, `w`). The anchor is the hand on it
 * (src/render/gear.ts). Step 3.9: levelled at a beast (`guard_*`) and thrust at it (`strike_*`).
 */

/** Wider than the spear: room for the thrust. */
const WIDTH = 32;
const LEFT = 4;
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

/** Levelled at a beast before one: the point towards the viewer and down, or away. */
const TOWARDS = `
  .oo..
  obBo.
  obBo.
  obBo.
  obbo.
  .obBo
  .obBo
  .oPPo
  .oPpo
  .oPpo
  ..oo.
`;
const AWAY = `
  ..oo.
  .oPpo
  .oPpo
  .oPPo
  obBo.
  obBo.
  obbo.
  obBo.
  obBo.
  obbo.
  obBo.
  .oo..
`;

const upright = composeFrame(WIDTH, HEIGHT, [{ grid: UPRIGHT, x: LEFT + 11, y: 0 }]);
const level = composeFrame(WIDTH, HEIGHT, [{ grid: LEVEL, x: LEFT, y: 13 }]);
/** The thrust: drawn back, driven forward — the way of the hands (src/art/people.ts `strike`). */
const thrust = (grid: string, x: number, y: number, way: readonly (readonly [number, number])[]) =>
  way.map(([dx, dy]) => composeFrame(WIDTH, HEIGHT, [{ grid, x: LEFT + x + dx, y: y + dy }]));
const BACK_AND_FORTH = [-2, -2, 2, 1] as const;
const ALONG = BACK_AND_FORTH.map((d) => [d, 0] as const);
const level3 = thrust(LEVEL, 0, 13, ALONG);
const DOWN = [-1, -1, 2, 1].map((d) => [0, d] as const);
const UP = [2, 2, -2, -1].map((d) => [0, d] as const);

export default defineSprite({
  name: 'held_spear',
  title: 'Копьё в руке',
  kind: 'character',
  width: WIDTH,
  height: HEIGHT,
  anchor: { x: LEFT + 12, y: 17 },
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
    guard_e: { frames: [level] },
    guard_w: { frames: [mirrorFrame(level)] },
    guard_s: { frames: thrust(TOWARDS, 9, 14, [[0, 0]]) },
    guard_n: { frames: thrust(AWAY, 11, 5, [[0, 0]]) },
    strike_e: { frames: level3, frameMs: [...STRIKE_FRAME_MS] },
    strike_w: { frames: level3.map((frame) => mirrorFrame(frame)), frameMs: [...STRIKE_FRAME_MS] },
    strike_s: { frames: thrust(TOWARDS, 9, 13, DOWN), frameMs: [...STRIKE_FRAME_MS] },
    strike_n: { frames: thrust(AWAY, 11, 5, UP), frameMs: [...STRIKE_FRAME_MS] },
  },
});
