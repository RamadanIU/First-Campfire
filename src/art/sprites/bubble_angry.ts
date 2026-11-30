import { defineSprite } from '../sprite.ts';

/*
 * A quarrel in a speech bubble, 12×12 (step 2.6, GDD §4.7: a talk of two whose traits clash may
 * turn into a quarrel): a red jagged scribble instead of the three dots of `bubble_talk` floats
 * over the one whose turn it is, and shakes (the second frame a pixel aside). The anchor is the tip
 * of the tail.
 */

export default defineSprite({
  name: 'bubble_angry',
  title: 'Пузырёк: ссора',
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
  },
  animations: {
    idle: {
      frames: [
        `
          ............
          .oooooooooo.
          oWWWWWWWWWWo
          oWWrWWWrWWWo
          oWWrrWrrrWwo
          oWWWrrrWrrwo
          oWWWWRWWWRwo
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
          oWWWrWWWrWWo
          oWWWrrWrrrwo
          oWWWWrrrWrro
          oWWWWWRWWWRo
          .oWWoooooooo
          ..oWo.......
          ..oo........
          .oo.........
          ............
          `,
      ],
      frameMs: [150, 150],
    },
  },
});
