import { animalAnimations, type Build } from '../animals.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A brown bear (step 3.9, GDD §9.2, §10.5): a heavy body higher at the shoulders, a low broad head,
 * round ears, thick legs; reared up it is taller than a man. Built from volumes — src/art/animals.ts.
 */

const BUILD: Build = {
  width: 60,
  height: 46,
  anchorX: 27,
  body: 7.6,
  chest: 6.4,
  belly: 6.0,
  rump: 6.0,
  neck: [4.6, 3.6],
  neckLength: 4.2,
  head: 3.4,
  muzzle: 2.3,
  ear: 1.5,
  leg: 11.5,
  antlers: null,
  spots: false,
  mane: false,
  beast: {
    tail: [1.2, 1.4],
    sharpEars: false,
    leg: 2.5,
    mask: false,
    face: `
      .oo.....oo.
      obbo.o.obbo
      obabcccbabo
      .obbcccbbo.
      obbybbbybbo
      obbbbbbbbbo
      obbbPPPbbbo
      .obPPePPbo.
      .obbPPPbbo.
      ..oobbboo..
      ....ooo....
    `,
  },
};

export default defineSprite({
  name: 'bear',
  title: 'Медведь',
  kind: 'character',
  width: BUILD.width,
  height: BUILD.height,
  anchor: { x: BUILD.anchorX, y: BUILD.height },
  legend: {
    o: 'ink.0',
    a: 'bark.1',
    b: 'bark.2',
    c: 'bark.3',
    P: 'hide.2',
    e: 'ink.0',
    y: 'fire.2',
    m: 'berry.0',
  },
  animations: animalAnimations(BUILD),
  shadow: { width: 34, height: 8, x: 1 },
});
