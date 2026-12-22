import { CRAFT_FRAME_MS, PERSON_ANCHOR, PERSON_HEIGHT } from '../people.ts';
import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * What one sharpening a stake holds (step 3.1), 24×24 (4 px more on each side)
 * over the figure's `weave_*` animation, frame
 * by frame: a long pole across the knees with a light sharpened end, shavings curling off it.
 */

const POLE_SIDE = `
  ..........ooo
  ........ooPPo
  ......ooPPpo.
  ....ooBBpoo..
  ..ooBBboo....
  ooBBboo......
  oBboo........
  ooo..........
`;
const POLE_FRONT = `
  ...............oooo.
  ..........oooooPPPPo
  .....oooooBBBBPpppo.
  oooooBBBBBbbbooooo..
  oBBBBbbbbooooo......
  obbbboooo...........
  ooooo...............
`;
const CURL = `
  .P
  P.
`;

/** Columns count from the figure's left edge; the picture is wider on both sides. */
const SIDE = 4;
const WIDTH = 24;

const at = (pole: string, x: number, y: number, curl: readonly [number, number] | null) =>
  composeFrame(WIDTH, PERSON_HEIGHT, [
    { grid: pole, x: x + SIDE, y },
    ...(curl ? [{ grid: CURL, x: curl[0] + SIDE, y: curl[1] }] : []),
  ]);
const side = [
  at(POLE_SIDE, 6, 14, null),
  at(POLE_SIDE, 6, 14, [14, 13]),
  at(POLE_SIDE, 6, 14, [16, 17]),
  at(POLE_SIDE, 6, 14, [15, 20]),
];
const front = [
  at(POLE_FRONT, -2, 15, null),
  at(POLE_FRONT, -2, 15, [13, 14]),
  at(POLE_FRONT, -2, 15, [14, 18]),
  at(POLE_FRONT, -2, 15, [13, 20]),
];

export default defineSprite({
  name: 'craft_whittle',
  title: 'Работа: заостряет кол',
  kind: 'character',
  width: WIDTH,
  height: PERSON_HEIGHT,
  anchor: { x: PERSON_ANCHOR.x + SIDE, y: PERSON_ANCHOR.y },
  legend: {
    o: 'ink.0',
    b: 'bark.2',
    B: 'bark.3',
    P: 'sand.2',
    p: 'sand.0',
  },
  animations: {
    e: { frames: side, frameMs: [...CRAFT_FRAME_MS.weave] },
    w: { frames: side.map((frame) => mirrorFrame(frame)), frameMs: [...CRAFT_FRAME_MS.weave] },
    s: { frames: front, frameMs: [...CRAFT_FRAME_MS.weave] },
  },
});
