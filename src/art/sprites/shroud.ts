import { defineSprite } from '../sprite.ts';

/*
 * The body of one who died (step 2.8), wrapped in a shroud of pale hide and tied with cords, 14×5 —
 * restrained, no face or limbs (GDD §15.1, «Тяжёлые темы»): it lies on the ground where one died
 * (`idle`, the head to the left) and is carried overhead to the burial ground in both raised hands
 * (`carry_*`, src/render/villagers.ts), like any load. The anchor is the middle of the lower edge.
 */

export default defineSprite({
  name: 'shroud',
  title: 'Тело в саване',
  kind: 'character',
  width: 14,
  height: 5,
  anchor: { x: 7, y: 5 },
  legend: {
    o: 'ink.0',
    W: 'bone.2',
    w: 'bone.1',
    v: 'bone.0',
    h: 'hide.0',
  },
  animations: {
    idle: {
      frames: [
        `
          .ooo.oooooooo.
          oWWWohWWWWhWWo
          oWWwvhWWwWhWwo
          ovwwvhwwwwhwvo
          .ooo.oooooooo.
        `,
      ],
    },
  },
});
