import { BUILD_FRAME_MS, BUILD_HANDS, PERSON_ANCHOR, PERSON_HEIGHT } from '../people.ts';
import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * The hand axe cutting a young tree down (step 3.3), over the figure's `chop_*` animation, frame by
 * frame: raised by the ear, on its way, in the trunk — chips fly, — and back.
 */

const AXE = `
  .oo..
  oLHo.
  oslHo
  oksLo
  .okso
  ..oo.
`;
const CHIPS = `
  C..c.
  ...C.
  c....
  ..C.c
`;
const FALLEN = `
  C...c
  ..c..
`;

/** Columns count from the figure's left edge; the picture is wider on both sides. */
const SIDE = 6;
const WIDTH = 28;

const frames = (hands: readonly (readonly [number, number])[], chips: readonly [number, number]) =>
  hands.map(([x, y], i) =>
    composeFrame(WIDTH, PERSON_HEIGHT, [
      { grid: AXE, x: x - 1 + SIDE, y },
      ...(i === 2 ? [{ grid: CHIPS, x: chips[0] + SIDE, y: chips[1] }] : []),
      ...(i === 3 ? [{ grid: FALLEN, x: chips[0] + SIDE, y: chips[1] + 5 }] : []),
    ]),
  );
const side = frames(BUILD_HANDS.chop.e, [15, 10]);
const front = frames(BUILD_HANDS.chop.s, [7, 14]);
const frameMs = [...BUILD_FRAME_MS.chop];

export default defineSprite({
  name: 'build_axe',
  title: 'Работа: рубит дерево',
  kind: 'character',
  width: WIDTH,
  height: PERSON_HEIGHT,
  anchor: { x: PERSON_ANCHOR.x + SIDE, y: PERSON_ANCHOR.y },
  legend: {
    o: 'ink.0',
    k: 'stone.0',
    s: 'stone.1',
    l: 'stone.2',
    L: 'stone.2',
    H: 'stone.3',
    c: 'bark.2',
    C: 'bark.3',
  },
  animations: {
    e: { frames: side, frameMs },
    w: { frames: side.map((frame) => mirrorFrame(frame)), frameMs },
    s: { frames: front, frameMs },
  },
});
