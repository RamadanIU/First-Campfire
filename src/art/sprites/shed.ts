import { usedLegend } from '../people.ts';
import { LEAN_TO, leanToFrames, SHELTER_LEGEND, shelterAnimations } from '../shelter.ts';
import { defineSprite } from '../sprite.ts';

/*
 * The lean-to (навес-заслон, step 3.3), 54×42: a roof of boughs on two forked posts, slanting to the
 * ground behind, open towards the viewer — those who sleep under it are seen. Its stages are
 * animations, like the hut's (../shelter.ts).
 */

const animations = shelterAnimations(leanToFrames());

export default defineSprite({
  name: 'shed',
  title: 'Навес-заслон (стадии стройки)',
  kind: 'object',
  width: LEAN_TO.width,
  height: LEAN_TO.height,
  anchor: LEAN_TO.anchor,
  legend: usedLegend(SHELTER_LEGEND, animations),
  animations,
  shadow: { width: 52, height: 14, x: 2, y: -6 },
});
