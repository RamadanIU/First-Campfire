import { animalAnimations, type Build } from '../animals.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A wolf cub (step 3.9): a short muzzle, a big head, darker and browner than the grown. Built from
 * volumes — src/art/animals.ts.
 */

const BUILD: Build = {
  width: 30,
  height: 20,
  anchorX: 14,
  body: 3.2,
  chest: 2.4,
  belly: 2.1,
  rump: 2.1,
  neck: [1.9, 1.6],
  neckLength: 2.0,
  head: 1.8,
  muzzle: 0.85,
  ear: 1.7,
  leg: 5.8,
  antlers: null,
  spots: false,
  mane: false,
  beast: {
    tail: [3.4, 1.1],
    sharpEars: true,
    leg: 0.85,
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
  name: 'wolf_cub',
  title: 'Волчонок',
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
  shadow: { width: 13, height: 4, x: 1 },
});
