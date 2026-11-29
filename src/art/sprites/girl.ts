import {
  PERSON_ANCHOR,
  PERSON_HEIGHT,
  PERSON_WIDTH,
  stageAnimations,
  usedLegend,
} from '../people.ts';
import { defineSprite } from '../sprite.ts';
import baseSprite, { parts as baseParts } from './woman.ts';

const animations = stageAnimations(baseParts, 'child');

export default defineSprite({
  name: 'girl',
  title: 'Девочка (3–7 лет)',
  kind: 'character',
  width: PERSON_WIDTH,
  height: PERSON_HEIGHT,
  anchor: PERSON_ANCHOR,
  legend: usedLegend({ ...baseSprite.legend }, animations),
  animations,
  variants: { ...baseSprite.variants! },
  shadow: { width: 8, height: 3, x: 1 },
});
