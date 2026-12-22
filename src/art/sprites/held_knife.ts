import { defineSprite, mirrorFrame } from '../sprite.ts';

/*
 * A flint knife in the fist (step 3.1), 5×6: a bast-bound grip and a narrow light blade. The anchor
 * is the hand (src/render/gear.ts). `w` — the same turned left.
 */

const RIGHT = `
  oo...
  obyo.
  .oHlo
  .olHo
  ..oHo
  ...o.
`;

export default defineSprite({
  name: 'held_knife',
  title: 'Нож в руке',
  kind: 'character',
  width: 5,
  height: 6,
  anchor: { x: 1, y: 0 },
  legend: {
    o: 'ink.0',
    b: 'sand.0',
    y: 'sand.1',
    l: 'stone.2',
    H: 'stone.3',
  },
  animations: { e: { frames: [RIGHT] }, w: { frames: [mirrorFrame(RIGHT)] } },
});
