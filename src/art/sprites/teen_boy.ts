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
 * A teenage boy of 8–14 years (step 2.4, GDD §4.3), 16×24 with native teen proportions: tousled
 * hair, clean beardless youthful face, light hide chest strap and loincloth (no adult fur cape),
 * clear bare legs.
 */

export const parts: PersonParts = {
  headS: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJJjjjjho...
    ..oJJjjjjjjhho..
    ..ojjKKjKKkjho..
    ..ojhKeKKekhjo..
    ..ojhKoKKokhjo..
    ...ohsKKKKsho...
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
    ..oJjjjjhjjhho..
    ..ojJjjjhjjhho..
    ..ohjjjjjjjhho..
    ...ohhjjhjhho...
    ....ohhhhhho....
    .....oooooo.....
  `,
  headE: `
    .....oooooo.....
    ....oJJjjjho....
    ...oJJJjjjjho...
    ..oJJjjjjjjhKo..
    ..ojjjjhhKKKKo..
    ..ohjjjhoKKeKo..
    ..ohjjjhsKKoKKo.
    ...ohjjhoKKkso..
    ....oooo.oooo...
  `,
  torsoS: `
    .....oKkkso.....
    ...ooKkcKKsoo...
    ....oKckkkso....
    ....oGGgggfo....
    ....oGggggfo....
    .....ogfgfo.....
  `,
  torsoN: `
    .....okkkko.....
    ...ookkckksoo...
    ....okckkkso....
    ....oGGgggfo....
    ....oGggggfo....
    .....ogfgfo.....
  `,
  bodyE: `
    .......oKso.....
    ......oKkkso....
    .....oKckkkso...
    .....oGGggfo....
    .....oGgggfo....
    ......ogfgo.....
  `,
  limbEdge: 's',
  mirrorSwap: { J: 'h', G: 'f', c: 'b' },
  hairShades: 'Jjh',
  yawnS: {
    grid: `
      ....osKookso....
    `,
    y: 8,
  },
  yawnE: {
    grid: `
      ...ohjjhoKKkoo..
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
  b: 'bark.1',
  c: 'bark.2',
} as const;

export default defineSprite({
  name: 'teen_boy',
  title: 'Подросток (мальчик, 8–14 лет)',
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
