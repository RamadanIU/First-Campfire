import { CRAFT_FRAME_MS, PERSON_ANCHOR, PERSON_HEIGHT } from '../people.ts';
import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * What one knapping stone holds (step 3.1), 24×24 (4 px more on each side)
 * over the figure's `knap_*` animation, frame by
 * frame: the hammerstone in the raised hand, the flint at the knee, flakes flying off at the stroke.
 */

const CORE = `
  .ooo.
  oHLko
  oLkko
  .ooo.
`;
const HAMMER = `
  .oo.
  oLso
  osso
  .oo.
`;
const FLAKES = `
  H...L
  ..H..
  L...H
`;
const FALLEN = `
  L..H
`;

/** Columns count from the figure's left edge; the picture is wider on both sides. */
const SIDE = 4;
const WIDTH = 24;

const at = (hammer: readonly [number, number], core: readonly [number, number], extra: string[]) =>
  composeFrame(WIDTH, PERSON_HEIGHT, [
    { grid: CORE, x: core[0] + SIDE, y: core[1] },
    { grid: HAMMER, x: hammer[0] + SIDE, y: hammer[1] },
    ...(extra[0] ? [{ grid: extra[0], x: core[0] + SIDE, y: core[1] - 4 }] : []),
    ...(extra[1] ? [{ grid: extra[1], x: core[0] - 1 + SIDE, y: core[1] + 3 }] : []),
  ]);
const side = [
  at([12, 7], [11, 18], []),
  at([12, 11], [11, 18], []),
  at([12, 15], [11, 18], [FLAKES]),
  at([12, 14], [11, 18], ['', FALLEN]),
];
const front = [
  at([0, 6], [6, 18], []),
  at([1, 10], [6, 18], []),
  at([5, 15], [6, 18], [FLAKES]),
  at([3, 14], [6, 18], ['', FALLEN]),
];

export default defineSprite({
  name: 'craft_knap',
  title: 'Работа: оббивает камень',
  kind: 'character',
  width: WIDTH,
  height: PERSON_HEIGHT,
  anchor: { x: PERSON_ANCHOR.x + SIDE, y: PERSON_ANCHOR.y },
  legend: {
    o: 'ink.0',
    k: 'stone.0',
    s: 'stone.1',
    L: 'stone.2',
    H: 'stone.3',
  },
  animations: {
    e: { frames: side, frameMs: [...CRAFT_FRAME_MS.knap] },
    w: { frames: side.map((frame) => mirrorFrame(frame)), frameMs: [...CRAFT_FRAME_MS.knap] },
    s: { frames: front, frameMs: [...CRAFT_FRAME_MS.knap] },
  },
});
