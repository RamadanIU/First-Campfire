import { defineSprite } from '../sprite.ts';

/** Leafy boughs for a roof, 10×10: a cut branch thick with leaves — an icon and a stack on the ground. */
export default defineSprite({
  name: 'boughs',
  title: 'Густые ветви',
  kind: 'item',
  width: 10,
  height: 10,
  anchor: { x: 5, y: 9 },
  legend: {
    o: 'leaf.0',
    m: 'leaf.2',
    l: 'leaf.3',
    h: 'leaf.4',
    B: 'bark.1',
    D: 'bark.3',
  },
  animations: {
    idle: {
      frames: [
        `
          ....oooo..
          ..oohhlmo.
          .ohllhllmo
          .olhmlmhlo
          ohlmDlhlmo
          olhlDmlmo.
          omlDmlmo..
          .ooDBooo..
          ..DBo.....
          ..Bo......
        `,
      ],
    },
  },
});
