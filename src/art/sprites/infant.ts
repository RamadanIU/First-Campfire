import { defineSprite } from '../sprite.ts';

/*
 * An infant (step 2.3, GDD §4.3: «свёрток 4×4»), 8×8: a bundle of light cloth with a small head
 * peeking out — carried in a sling on the chest, so the carrier's hands stay free (it is drawn over
 * the carrier, src/render/villagers.ts `slingOf`). From the front (`sling_s`), in profile facing
 * right (`sling_e`) and left (`sling_w`); from the back it is hidden by the carrier, only the strap
 * shows over the shoulder (`sling_n`). Asleep, it lies on the ground beside its carrier (`lying`).
 * Skin and hair are the child's own (the same swaps as a person's); the anchor is the bottom middle.
 */

const legend = {
  o: 'ink.0',
  h: 'hair_brown.0',
  j: 'hair_brown.1',
  J: 'hair_brown.2',
  s: 'skin_light.0',
  k: 'skin_light.1',
  K: 'skin_light.2',
  w: 'bone.1',
  W: 'bone.2',
  f: 'hide.0',
} as const;

export default defineSprite({
  name: 'infant',
  title: 'Младенец',
  kind: 'character',
  width: 8,
  height: 8,
  anchor: { x: 4, y: 8 },
  legend,
  animations: {
    sling_s: {
      frames: [
        `
          ........
          ........
          ...oo...
          ..ojJo..
          .oKKkso.
          .oWWWwo.
          .oWWwwo.
          ..oooo..
        `,
      ],
      frameMs: 1000,
    },
    sling_e: {
      frames: [
        `
          ........
          ........
          ..oo....
          .oJjo...
          .oKkKo..
          oWWWWwo.
          oWWWwwo.
          .ooooo..
        `,
      ],
      frameMs: 1000,
    },
    sling_w: {
      frames: [
        `
          ........
          ........
          ....oo..
          ...ojJo.
          ..oKkKo.
          .owWWWWo
          .owwWWWo
          ..ooooo.
        `,
      ],
      frameMs: 1000,
    },
    sling_n: {
      frames: [
        `
          ........
          ........
          ........
          ........
          ..f.....
          ...f....
          ....f...
          ........
        `,
      ],
      frameMs: 1000,
    },
    lying: {
      frames: [
        `
          ........
          ........
          ........
          ........
          .oooooo.
          ojKWWWwo
          ohkwwwwo
          .oooooo.
        `,
      ],
      frameMs: 1000,
    },
  },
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
});
