import { defineSprite } from '../sprite.ts';

/*
 * A heart in a speech bubble, 12×12 (step 2.3, GDD §4.7: «иконки-сердечки над головой»): husband
 * and wife talking — it floats over the one whose turn it is to speak instead of the three dots of
 * `bubble_talk`, and beats (smaller on the second frame). The anchor is the tip of the tail.
 */

export default defineSprite({
  name: 'bubble_heart',
  title: 'Пузырёк: сердечко',
  kind: 'icon',
  width: 12,
  height: 12,
  anchor: { x: 1, y: 11 },
  legend: {
    o: 'ink.0',
    W: 'bone.2',
    w: 'bone.1',
    r: 'berry.1',
    R: 'berry.0',
    x: 'bone.2',
  },
  animations: {
    idle: {
      frames: [
        `
          ............
          .oooooooooo.
          oWWWrrWrrWWo
          oWWrxrrrrRWo
          oWWWrrrrRWwo
          oWWWWrrRWWwo
          oWWWWWRWWwwo
          .oWWoooooooo
          ..oWo.......
          ..oo........
          .oo.........
          ............
          `,
        `
          ............
          .oooooooooo.
          oWWWWWWWWWWo
          oWWWWrWrWWWo
          oWWWrxrrRWWo
          oWWWWrrRWWwo
          oWWWWWRWWwwo
          .oWWoooooooo
          ..oWo.......
          ..oo........
          .oo.........
          ............
          `,
      ],
      frameMs: [500, 300],
    },
  },
});
