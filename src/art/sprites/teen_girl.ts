import {
  PERSON_ANCHOR,
  PERSON_HEIGHT,
  PERSON_WIDTH,
  stageAnimations,
  usedLegend,
} from '../people.ts';
import { defineSprite } from '../sprite.ts';
import baseSprite, { parts as baseParts } from './woman.ts';

const animations = stageAnimations(baseParts, 'teen');

export default defineSprite({
  name: 'teen_girl',
  title: 'Подросток (девочка, 8–14 лет)',
  kind: 'character',
  width: PERSON_WIDTH,
  height: PERSON_HEIGHT,
  anchor: PERSON_ANCHOR,
  legend: usedLegend({ ...baseSprite.legend }, animations),
  animations,
  variants: { ...baseSprite.variants! },
  shadow: { width: 10, height: 4, x: 1 },
});
