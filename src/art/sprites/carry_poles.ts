import { defineSprite } from '../sprite.ts';

/*
 * Poles carried overhead (step 3.3), 32×6: three long young trunks lying across, tied with a strip of
 * bast, their cut ends light. The anchor — the middle of the lower edge, on the hands, as of
 * `carry_bundle`.
 */

export default defineSprite({
  name: 'carry_poles',
  title: 'Жерди над головой',
  kind: 'character',
  width: 32,
  height: 6,
  anchor: { x: 16, y: 6 },
  legend: { o: 'bark.0', B: 'bark.1', C: 'bark.2', D: 'bark.3', s: 'sand.1', g: 'hide.2' },
  animations: {
    idle: {
      frames: [
        `
          .oooooooooooooooooooooooooooo...
          osDDDDDDDDgDDDDDDDDDgDDDDDDDCoo.
          .oCsDDDDDDgDDDDDDDDDgDDDDDDDDDCo
          osDDCCCCCCgCCCCCCCCCgCCCCCCCCoo.
          .oBBBBBBBBgBBBBBBBBBgBBBBBBBBBo.
          ..ooooooooooooooooooooooooooo...
        `,
      ],
    },
  },
});
