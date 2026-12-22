import { defineSprite } from '../sprite.ts';

/*
 * Fear in a speech bubble, 12×12 (step 3.9, GDD §4.2): the burning eyes of a beast in the dark over
 * the one who saw it. They narrow in the second frame. The anchor is the tip of the tail.
 */

export default defineSprite({
  name: 'bubble_fear',
  title: 'Пузырёк: зверь рядом',
  kind: 'icon',
  width: 12,
  height: 12,
  anchor: { x: 1, y: 11 },
  legend: {
    o: 'ink.0',
    n: 'stone.0',
    r: 'fire.0',
    y: 'fire.2',
    Y: 'fire.3',
  },
  animations: {
    idle: {
      frames: [
        `
          ............
          .oooooooooo.
          onnnnnnnnnno
          onynnnnnnyno
          onyYnnnnYyno
          onnyrnnrynno
          onnnnnnnnnno
          .onnoooooooo
          ..ono.......
          ..oo........
          .oo.........
          ............
          `,
        `
          ............
          .oooooooooo.
          onnnnnnnnnno
          onnnnnnnnnno
          onyynnnnyyno
          onnrrnnrrnno
          onnnnnnnnnno
          .onnoooooooo
          ..ono.......
          ..oo........
          .oo.........
          ............
          `,
      ],
      frameMs: [900, 160],
    },
  },
});
