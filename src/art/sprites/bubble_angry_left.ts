import { defineSprite } from '../sprite.ts';

/*
 * The quarrel bubble (./bubble_angry.ts) mirrored, 12×12 (step 2.6): it reaches to the left of the
 * speaker's head — over one who faces right. The anchor is the tip of the tail.
 */

export default defineSprite({
  name: 'bubble_angry_left',
  title: 'Пузырёк: ссора (влево)',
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
  },
  animations: {
    idle: {
      frames: [
        `
          ............
          .oooooooooo.
          oWWWWWWWWWWo
          oWWWrWWWrWWo
          owWrrrWrrWWo
          owrrWrrrWWWo
          owRWWWRWWWWo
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
          oWWrWWWrWWWo
          owrrrWrrWWWo
          orrWrrrWWWWo
          oRWWWRWWWWWo
          ooooooooWWo.
          .......oWo..
          ........oo..
          .........oo.
          ............
          `,
      ],
      frameMs: [150, 150],
    },
  },
});
