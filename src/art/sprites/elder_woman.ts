import {
  PERSON_ANCHOR,
  PERSON_HEIGHT,
  PERSON_WIDTH,
  stageAnimations,
  usedLegend,
} from '../people.ts';
import { defineSprite } from '../sprite.ts';
import baseSprite, { parts as baseParts } from './woman.ts';

const animations = stageAnimations(baseParts, 'elder');

export default defineSprite({
  name: 'elder_woman',
  title: 'Пожилая женщина (50+ лет)',
  kind: 'character',
  width: PERSON_WIDTH,
  height: PERSON_HEIGHT,
  anchor: PERSON_ANCHOR,
  legend: usedLegend({ ...baseSprite.legend, t: 'bark.1', T: 'bark.2' }, animations),
  animations,
  variants: { ...baseSprite.variants!, hair_grey: { hair_brown: 'bone' } },
  shadow: { width: 12, height: 4, x: 1 },
});
