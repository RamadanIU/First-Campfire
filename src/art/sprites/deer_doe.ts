import { animalAnimations, type Build } from '../animals.ts';
import { defineSprite } from '../sprite.ts';

/*
 * A doe (step 3.7, GDD §10.5): a summer coat of red-brown, a pale rump and belly; in winter the coat
 * is grey-brown (the swap `winter`). Built from volumes — src/art/animals.ts.
 */

const BUILD: Build = {
  width: 40,
  height: 30,
  anchorX: 20,
  body: 5.2,
  chest: 3.8,
  belly: 3.3,
  rump: 3.7,
  neck: [2.5, 1.5],
  neckLength: 7.8,
  head: 1.9,
  muzzle: 1.15,
  ear: 3,
  leg: 12,
  antlers: null,
  spots: false,
  mane: false,
};

export default defineSprite({
  name: 'deer_doe',
  title: 'Оленуха',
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
  shadow: { width: 20, height: 5, x: 1 },
});
