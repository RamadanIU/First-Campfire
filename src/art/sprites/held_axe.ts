import { defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * A hand axe in the fist (step 3.1), 5×6: the chipped point sticks out below and ahead of the hand.
 * The anchor is the hand (src/render/gear.ts). `w` — the same turned left.
 */

const RIGHT = `
  .oo..
  oLHo.
  oslHo
  oksLo
  .okso
  ..oo.
`;

export default defineSprite({
  name: 'held_axe',
  title: 'Рубило в руке',
  kind: 'character',
  width: 5,
  height: 6,
  anchor: { x: 1, y: 0 },
  legend: {
    o: 'ink.0',
    k: 'stone.0',
    s: 'stone.1',
    l: 'stone.2',
    L: 'stone.2',
    H: 'stone.3',
  },
  animations: { e: { frames: [RIGHT] }, w: { frames: [mirrorFrame(RIGHT)] } },
});
