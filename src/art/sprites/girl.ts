import {
  PERSON_ANCHOR,
  PERSON_HEIGHT,
  PERSON_WIDTH,
  type PersonParts,
  personAnimations,
  usedLegend,
} from '../people.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A girl of 3–7 years (step 2.4, GDD §4.3), 16×24 with native child proportions: round crown,
 * twin side puffs clearly separated from the cheeks and chin, bare arms and a short hide tunic
 * showing 4 full rows of bare legs and feet.
 */

export const parts: PersonParts = {
  headS: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJjjjjhho...
    ..oJJjKKKKjhho..
    .oJjjKKKKKKjhho.
    .ojjoKeKKekojho.
    .ojhoKoKKokohho.
    ..oo.okKKko.oo..
    ......oooo......
  `,
  glanceS: `
    .ojjoKKeKKeojho.
    .ojhoKKoKKoohho.
  `,
  headN: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJjjjjhho...
    ..oJJjjjjjjhho..
    .oJjjjjjjjjhjho.
    .ojjjjjhjjjhjho.
    .ojhjjjjjjjhhho.
    ..oo.ohhhho.oo..
    ......oooo......
  `,
  headE: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJjjjjhho...
    ..oJJjjjjjjKo...
    .oJjjjjhKKKKo...
    .ojjjjhoKKeKo...
    ..oojjhoKKoKKo..
    ...oohhoKKkso...
    ........oooo....
  `,
  torsoS: `
    .....oKkkso.....
    ....oGGggffo....
    ....oGggggfo....
    ....offffffo....
  `,
  torsoN: `
    .....okkkko.....
    ....oGGggffo....
    ....oGggggfo....
    ....offffffo....
  `,
  bodyE: `
    .......oKso.....
    ......oGGgfo....
    .....oGGggffo...
    ......offffo....
  `,
  skirt: {
    s: `
      ...oGGgggggfo...
      ...oGgfgfgffo...
    `,
    n: `
      ...oGGgggggfo...
      ...oGgfgfgffo...
    `,
    e: `
      .....oGGgggfo...
      ....oGgfgfgfo...
    `,
    y: 18,
  },
  lapE: {
    grid: `
      ........ooo.....
      .......oGggo....
      ......oGggfo....
      .....oGgfgfo....
    `,
    y: 19,
  },
  limbEdge: 'f',
  mirrorSwap: { J: 'h', G: 'f' },
  hairShades: 'Jjh',
  yawnS: {
    grid: `
      ..oo.okooko.oo..
    `,
    y: 7,
  },
  yawnE: {
    grid: `
      ...oohhoKKkoo...
    `,
    y: 7,
  },
};

const animations = personAnimations(parts, 'child');

const LEGEND = {
  o: 'ink.0',
  e: 'ink.0',
  h: 'hair_brown.0',
  j: 'hair_brown.1',
  J: 'hair_brown.2',
  s: 'skin_light.0',
  k: 'skin_light.1',
  K: 'skin_light.2',
  f: 'hide.0',
  g: 'hide.1',
  G: 'hide.2',
} as const;

export default defineSprite({
  name: 'girl',
  title: 'Девочка (3–7 лет)',
  kind: 'character',
  width: PERSON_WIDTH,
  height: PERSON_HEIGHT,
  anchor: PERSON_ANCHOR,
  legend: usedLegend(LEGEND, animations),
  animations,
  variants: {
    skin_pale: { skin_light: 'skin_pale' },
    skin_tan: { skin_light: 'skin_tan' },
    skin_olive: { skin_light: 'skin_olive' },
    skin_brown: { skin_light: 'skin_brown' },
    skin_dark: { skin_light: 'skin_dark' },
    hair_black: { hair_brown: 'hair_black' },
    hair_chestnut: { hair_brown: 'hair_chestnut' },
    hair_red: { hair_brown: 'hair_red' },
    hair_blond: { hair_brown: 'hair_blond' },
  },
  shadow: { width: 8, height: 3, x: 1 },
});
