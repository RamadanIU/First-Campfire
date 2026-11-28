import { defineSprite } from '../sprite.ts';

/*
 * The heart bubble (./bubble_heart.ts) mirrored, 12×12 (step 2.3): it reaches to the left of the
 * speaker's head — over one who faces right. The anchor is the tip of the tail.
 */

export default defineSprite({
  name: 'bubble_heart_left',
  title: 'Пузырёк: сердечко (влево)',
  kind: 'icon',
  width: 12,
  height: 12,
  anchor: { x: 10, y: 11 },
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
          ooooooooWWo.
          .......oWo..
          ........oo..
          .........oo.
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
          ooooooooWWo.
          .......oWo..
          ........oo..
          .........oo.
          ............
          `,
      ],
      frameMs: [500, 300],
    },
  },
});
