import { animalAnimations, type Build } from '../animals.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A fawn (step 3.7, GDD §10.5): half a doe high, long legs, a big head, pale spots on the back. Built
 * from volumes — src/art/animals.ts; `winter` — the grey-brown winter coat.
 */

const BUILD: Build = {
  width: 28,
  height: 20,
  anchorX: 14,
  body: 3.2,
  chest: 2.5,
  belly: 2.2,
  rump: 2.4,
  neck: [1.7, 1.2],
  neckLength: 4.2,
  head: 1.6,
  muzzle: 0.95,
  ear: 2.6,
  leg: 8.2,
  antlers: null,
  spots: true,
  mane: false,
};

export default defineSprite({
  name: 'deer_fawn',
  title: 'Оленёнок',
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
  },
  animations: animalAnimations(BUILD),
  variants: { winter: { hair_chestnut: 'hide' } },
  shadow: { width: 12, height: 4, x: 1 },
});
