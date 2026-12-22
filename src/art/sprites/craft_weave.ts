import { CRAFT_FRAME_MS, PERSON_ANCHOR, PERSON_HEIGHT } from '../people.ts';
import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * What one weaving holds (step 3.1), 24×24 (4 px more on each side)
 * over the figure's `weave_*` animation, frame by frame: a
 * half-made basket in the lap, its strips sticking up, and the strip being pulled through.
 */

const BASKET = `
  Y..Y.Y..Y.
  oY.oYyo.Yo
  oYyYyYyYdo
  oyYyYyYydo
  oYyYyYyYdo
  .oyddddoo.
  ..oooooo..
`;
const LONG = `
  Y
  y
  Y
  y
`;
const SHORT = `
  Y
  y
`;

/** Columns count from the figure's left edge; the picture is wider on both sides. */
const SIDE = 4;
const WIDTH = 24;

const at = (
  basket: readonly [number, number],
  strips: readonly (readonly [string, number, number])[],
) =>
  composeFrame(WIDTH, PERSON_HEIGHT, [
    ...strips.map(([grid, x, y]) => ({ grid, x: x + SIDE, y })),
    { grid: BASKET, x: basket[0] + SIDE, y: basket[1] },
  ]);
const side = [
  at([8, 16], [[SHORT, 15, 15]]),
  at([8, 16], [[LONG, 16, 12]]),
  at([8, 16], [[SHORT, 16, 15]]),
  at([8, 16], [[LONG, 15, 13]]),
];
const front = [
  at([3, 16], [[SHORT, 11, 15]]),
  at([3, 16], [[LONG, 4, 13]]),
  at([3, 16], [[SHORT, 4, 15]]),
  at([3, 16], [[LONG, 11, 13]]),
];

export default defineSprite({
  name: 'craft_weave',
  title: 'Работа: плетёт корзину',
  kind: 'character',
  width: WIDTH,
  height: PERSON_HEIGHT,
  anchor: { x: PERSON_ANCHOR.x + SIDE, y: PERSON_ANCHOR.y },
  legend: {
    o: 'bark.0',
    Y: 'sand.2',
    y: 'sand.1',
    d: 'sand.0',
  },
  animations: {
    e: { frames: side, frameMs: [...CRAFT_FRAME_MS.weave] },
    w: { frames: side.map((frame) => mirrorFrame(frame)), frameMs: [...CRAFT_FRAME_MS.weave] },
    s: { frames: front, frameMs: [...CRAFT_FRAME_MS.weave] },
  },
});
