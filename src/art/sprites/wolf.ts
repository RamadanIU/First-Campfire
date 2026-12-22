import { animalAnimations, type Build } from '../animals.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A wolf (step 3.9, GDD §9.2, §10.5): a long grey coat, a pale mask and chest, sharp ears, a bushy tail
 * hanging down; eyes that burn in the night (src/render/beasts.ts). Built from volumes — src/art/animals.ts.
 */

const BUILD: Build = {
  width: 44,
  height: 30,
  anchorX: 21,
  body: 5.6,
  chest: 3.7,
  belly: 2.9,
  rump: 3.0,
  neck: [3.0, 2.1],
  neckLength: 3.6,
  head: 2.1,
  muzzle: 1.0,
  ear: 2.4,
  leg: 9.6,
  antlers: null,
  spots: false,
  mane: false,
  beast: {
    tail: [7.4, 1.7],
    sharpEars: true,
    leg: 1.15,
    mask: true,
    face: `
      o.......o
      oo.....oo
      oboocoobo
      .obcccbo.
      .obybybo.
      .obbbbbo.
      .oPPbPPo.
      ..oPePo..
      ...ooo...
    `,
  },
};

export default defineSprite({
  name: 'wolf',
  title: 'Волк',
  kind: 'character',
  width: BUILD.width,
  height: BUILD.height,
  anchor: { x: BUILD.anchorX, y: BUILD.height },
  legend: {
    o: 'ink.0',
    a: 'stone.1',
    b: 'stone.2',
    c: 'stone.3',
    p: 'bone.0',
    P: 'bone.1',
    e: 'ink.0',
    y: 'fire.2',
    m: 'berry.0',
  },
  animations: animalAnimations(BUILD),
  shadow: { width: 22, height: 5, x: 1 },
});
