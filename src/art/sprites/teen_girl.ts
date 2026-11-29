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
 * A teenage girl of 8–14 years (step 2.4, GDD §4.3), 16×24 with native teen proportions: full
 * hair falling down her back (`headN`, `backE`) while leaving cheeks and chin completely clean in
 * front portraits, hide dress with small bone bead and swaying skirt, and clear bare legs.
 */

export const parts: PersonParts = {
  headS: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJJjjjjho...
    ..oJJjjjjjjhho..
    ..ojjKKKKKkjho..
    ..ojhKeKKekhjo..
    ..ojhKoKKokhjo..
    ...oosKKKKsoo...
    ....osKKKKso....
    .....oooooo.....
  `,
  glanceS: `
    ..ojhKKeKKehjo..
    ..ojhKKoKKohjo..
  `,
  headN: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJJjjjjho...
    ..oJJjjjjjjhho..
    ..oJjjjjjjjhho..
    ..ojJjjhjjjhho..
    ..ohjjjjjjjhho..
    ..ohjjhjjjhjho..
    ...ohjjjjjjho...
    ...ohjjhhjjho...
    ....ohjjjjho....
    .....ohhhho.....
  `,
  headE: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJJjjjjho...
    ..oJJjjjjjjhKo..
    ..ojjjjhhKKKKo..
    ..ohjjjhoKKeKo..
    ..ohjjjhsKKoKKo.
    ..ohjjjhoKKkso..
    ...oohho.oooo...
  `,
  backE: {
    grid: `
      ...ohjjho.......
      ...ohjhjo.......
      ....ohjho.......
      ....ohho........
      .....oo.........
    `,
    y: 12,
  },
  torsoS: `
    .....oKkkso.....
    ...ooGGgggfoo...
    ...oGGgWwgffo...
    ....oGggggfo....
    ....offffffo....
  `,
  torsoN: `
    .....okkkko.....
    ...ooGGgggfoo...
    ...oGGggggffo...
    ....oGggggfo....
    ....offffffo....
  `,
  bodyE: `
    .......oKso.....
    ......oGGgfo....
    .....oGGwgffo...
    .....oGgggffo...
    ......offffo....
  `,
  skirt: {
    s: `
      ...oGGgggggfo...
      ..oGgfgfgfgffo..
    `,
    n: `
      ...oGGgggggfo...
      ..oGgfgfgfgffo..
    `,
    e: `
      ....oGGggggfo...
      ...ogfgfgfgfgo..
    `,
    y: 17,
  },
  lapE: {
    grid: `
      .........ooo....
      ........oGggo...
      .......oGggfo...
      ......oGgggfo...
      .....oGgfgfgo...
    `,
    y: 18,
  },
  limbEdge: 'f',
  mirrorSwap: { J: 'h', G: 'f', W: 'w' },
  hairShades: 'Jjh',
  yawnS: {
    grid: `
      ....osKookso....
    `,
    y: 8,
  },
  yawnE: {
    grid: `
      ..ohjjjhoKKkoo..
    `,
    y: 7,
  },
};

const animations = personAnimations(parts, 'teen');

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
  w: 'bone.1',
  W: 'bone.2',
} as const;

export default defineSprite({
  name: 'teen_girl',
  title: 'Подросток (девочка, 8–14 лет)',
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
  shadow: { width: 10, height: 4, x: 1 },
});
