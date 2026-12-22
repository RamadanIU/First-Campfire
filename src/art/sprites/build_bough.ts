import { BUILD_FRAME_MS, BUILD_HANDS, PERSON_ANCHOR, PERSON_HEIGHT } from '../people.ts';
import { composeFrame, defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * A leafy bough in the hands of one covering a roof (step 3.3), over the figure's `build_*`
 * animation, frame by frame: raised to the wall, laid, and the next one is taken.
 */

const BOUGH = `
  ..oooo..
  .oGgHgo.
  oGHgGHgo
  ogGHgGgo
  .oogGoo.
  ...obo..
`;

const SIDE = 6;
const WIDTH = 28;

const frames = (hands: readonly (readonly [number, number])[]) =>
  hands.map(([x, y], i) =>
    composeFrame(
      WIDTH,
      PERSON_HEIGHT,
      // Laid on the second frame: the hand comes down empty.
      i === 2 ? [] : [{ grid: BOUGH, x: x - 4 + SIDE, y: Math.max(0, y - 5) }],
    ),
  );
const side = frames(BUILD_HANDS.build.e);
const front = frames(BUILD_HANDS.build.s);
const frameMs = [...BUILD_FRAME_MS.build];

export default defineSprite({
  name: 'build_bough',
  title: 'Работа: кладёт ветвь на крышу',
  kind: 'character',
  width: WIDTH,
  height: PERSON_HEIGHT,
  anchor: { x: PERSON_ANCHOR.x + SIDE, y: PERSON_ANCHOR.y },
  legend: { o: 'ink.0', g: 'leaf.1', G: 'leaf.2', H: 'leaf.3', b: 'bark.1' },
  animations: {
    e: { frames: side, frameMs },
    w: { frames: side.map((frame) => mirrorFrame(frame)), frameMs },
    s: { frames: front, frameMs },
  },
});
