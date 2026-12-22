import { defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * A bandage of soft hide round the head of one wounded by a beast (step 3.9), 12×6: a pale band over
 * the hair, a red spot on it, from behind — the knot with its ends. Drawn over the figure while the
 * wound heals (src/render/gear.ts). The anchor is the middle of the band's top.
 */

const FRONT = `
  ............
  .WWwRrWwWWw.
  .wwwrrwwwww.
  ............
  ............
  ............
`;
const BACK = `
  ............
  .WWwWWWwWWw.
  .wwwwowwwww.
  .....Ww.....
  ....Ww.w....
  ....w.......
`;
const SIDE = `
  ............
  .WWwWWwRrW..
  wwwwwwwrrw..
  Ww..........
  w...........
  ............
`;

export default defineSprite({
  name: 'bandage',
  title: 'Повязка раненого',
  kind: 'character',
  width: 12,
  height: 6,
  anchor: { x: 6, y: 1 },
  legend: { W: 'bone.2', w: 'bone.1', o: 'bone.0', R: 'berry.1', r: 'berry.0' },
  animations: {
    s: { frames: [FRONT] },
    n: { frames: [BACK] },
    e: { frames: [SIDE] },
    w: { frames: [mirrorFrame(SIDE)] },
  },
});
