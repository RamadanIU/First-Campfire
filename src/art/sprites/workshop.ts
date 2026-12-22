import { defineSprite } from '../sprite.ts';

/*
 * The workshop on the ground (step 3.1), 22×15: a spread hide with ragged edges, a flat anvil stone
 * in the middle of it, flakes of flint and shavings around, a coil of bast. Flat: people walk over it.
 * It is a little wider than its tile — the crafters squat around it.
 */

export default defineSprite({
  name: 'workshop',
  title: 'Мастерская на земле',
  kind: 'object',
  width: 22,
  height: 15,
  anchor: { x: 11, y: 12 },
  legend: {
    o: 'bark.0',
    G: 'hide.2',
    g: 'hide.1',
    f: 'hide.0',
    k: 'stone.0',
    s: 'stone.1',
    L: 'stone.2',
    H: 'stone.3',
    Y: 'sand.2',
    y: 'sand.0',
  },
  animations: {
    idle: {
      frames: [
        `
          ...oo...oooooo...oo...
          ..oGGoooogggggoooGGo..
          .oGGGGGgGGGGGGGgGGgfo.
          oGGgGGGGGGGHGGGGGGGgfo
          .oGGGGGkkkkkkGGYYGgfo.
          .oGHGGksLLLLLkYyyYgfo.
          oGGGGkLHHLLLLskyGyYgfo
          oGgGGksLLLLLsskYYYGgfo
          .oGGGkkssssskkGGGGggfo
          .oGGGGkkkkkkkGHGGGGgfo
          oGGLGGGGGGGGGGGGGLgfo.
          oGggGGgGHGGgGGGGGgffo.
          .offgGgggGggggGgfffo..
          ..oofffofffffoffooo...
          .....ooo.ooooo.oo.....
          `,
      ],
    },
  },
});
