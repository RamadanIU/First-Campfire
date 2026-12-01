import { defineSprite } from '../sprite.ts';

/*
 * The body of a child who died (step 2.8), 9×4: the same shroud as `shroud`, smaller — for a child,
 * an infant or a teenager under 8 (src/render/villagers.ts `shroudOf`).
 */

export default defineSprite({
  name: 'shroud_small',
  title: 'Тело ребёнка в саване',
  kind: 'character',
  width: 9,
  height: 4,
  anchor: { x: 4, y: 4 },
  legend: {
    o: 'ink.0',
    W: 'bone.2',
    w: 'bone.1',
    h: 'hide.0',
  },
  animations: {
    idle: {
      frames: [
        `
          .oo.oooo.
          oWWohWWWo
          owwohwwwo
          .oo.oooo.
        `,
      ],
    },
  },
});
