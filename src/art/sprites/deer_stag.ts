import { animalAnimations, type Build } from '../animals.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A stag (step 3.7, GDD §10.5): bigger than a doe, a dark mane under the neck, branching antlers with
 * pale tips. Built from volumes — src/art/animals.ts; `winter` — the grey-brown winter coat.
 */

const BUILD: Build = {
  width: 44,
  height: 42,
  anchorX: 22,
  body: 5.8,
  chest: 4.6,
  belly: 3.8,
  rump: 4.1,
  neck: [3.4, 2.1],
  neckLength: 8,
  head: 2.1,
  muzzle: 1.25,
  ear: 3,
  leg: 13.2,
  antlers: [
    // The beam: back and up in an arc; tines forward.
    [
      { x: 0, y: 0 },
      { x: -2.5, y: 3 },
      { x: -3.5, y: 6.5 },
      { x: -2, y: 10 },
    ],
    [
      { x: -0.5, y: 1 },
      { x: 3, y: 3 },
      { x: 3.6, y: 4.6 },
    ],
    [
      { x: -3, y: 5 },
      { x: 0.5, y: 6.4 },
      { x: 1, y: 8 },
    ],
    [
      { x: -3.5, y: 7 },
      { x: -5.6, y: 10 },
    ],
  ],
  spots: false,
  mane: true,
};

export default defineSprite({
  name: 'deer_stag',
  title: 'Олень',
  kind: 'character',
  width: BUILD.width,
  height: BUILD.height,
  anchor: { x: BUILD.anchorX, y: BUILD.height },
  legend: {
    o: 'bark.0',
    a: 'hair_chestnut.0',
    b: 'hair_chestnut.1',
    c: 'hair_chestnut.2',
    p: 'bone.0',
    P: 'bone.1',
    e: 'ink.0',
    h: 'hide.0',
    H: 'hide.2',
    t: 'bone.2',
  },
  animations: animalAnimations(BUILD),
  variants: { winter: { hair_chestnut: 'hide' } },
  shadow: { width: 22, height: 6, x: 1 },
});
