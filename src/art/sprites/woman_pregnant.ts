import {
  PERSON_ANCHOR,
  PERSON_HEIGHT,
  PERSON_WIDTH,
  type PersonParts,
  personAnimations,
} from '../people.ts';
import { defineSprite } from '../sprite.ts';
import woman, { parts as womanParts } from './woman.ts';

/*
 * A woman with child (step 2.3, GDD §4.8: «виден округлившийся силуэт»): the same woman as
 * `woman`, the dress rounded over the belly — in profile it stands out in front of the waist, from
 * the front the dress is a pixel wider on both sides, lit in the middle, with no belt across it.
 * Every animation is built from these parts by ../people.ts, as for everyone; the colours and swaps
 * are the woman's. The game draws her so after `family.showSeasons` of the pregnancy.
 */

const parts: PersonParts = {
  ...womanParts,
  torsoS: `
    .....oKkkso.....
    ...ooGGgggfoo...
    ..oGGgWwWwgffo..
    ....oGgwWgfo....
    ...oGGgggggfo...
    ...oGGGggggfo...
  `,
  bodyE: `
    .......oKso.....
    ......oGGgfo....
    .....oGGwWgfo...
    ....oGGggggffo..
    ....oGgggggggfo.
    ....oGggggGggfo.
  `,
  skirt: {
    ...womanParts.skirt!,
    s: `
      ...oGGgggggfo...
      ...oGgggggffo...
      ..oGgfgfgfgffo..
    `,
    e: `
      ....oGgggggggfo.
      ...oGGgggggffo..
      ...ogfgfgfgfgo..
    `,
  },
};

export default defineSprite({
  name: 'woman_pregnant',
  title: 'Женщина ждёт ребёнка',
  kind: 'character',
  width: PERSON_WIDTH,
  height: PERSON_HEIGHT,
  anchor: PERSON_ANCHOR,
  legend: woman.legend,
  animations: personAnimations(parts),
  variants: woman.variants!,
  shadow: { width: 12, height: 4, x: 1 },
});
