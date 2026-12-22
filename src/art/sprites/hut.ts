import { HUT, hutFrames, SHELTER_LEGEND, shelterAnimations } from '../shelter.ts';
import { defineSprite } from '../sprite.ts';

/*
 * The hut (шалаш, step 3.3), 56×58 — two and a half people high, three tiles wide: a cone of twelve
 * poles covered with leafy boughs and dry grass, a dark doorway towards the viewer. Its stages are
 * animations: `marking`, `clearing`, `frame`, `covering` (../shelter.ts).
 */

export default defineSprite({
  name: 'hut',
  title: 'Шалаш (стадии стройки)',
  kind: 'object',
  width: HUT.width,
  height: HUT.height,
  anchor: HUT.anchor,
  legend: SHELTER_LEGEND,
  animations: shelterAnimations(hutFrames()),
  shadow: { width: 54, height: 16, x: 3, y: -7 },
});
