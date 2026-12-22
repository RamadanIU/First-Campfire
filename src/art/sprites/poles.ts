import { defineSprite } from '../sprite.ts';

/** Poles, 10×10: three peeled young trunks crossed — an icon and a stack let go on the way. */
export default defineSprite({
  name: 'poles',
  title: 'Жерди',
  kind: 'item',
  width: 10,
  height: 10,
  anchor: { x: 5, y: 9 },
  legend: { o: 'bark.0', C: 'bark.2', D: 'bark.3', s: 'sand.1' },
  animations: {
    idle: {
      frames: [
        `
          .......oso
          oso...oDCo
          oDDo.oDCo.
          .oCDoDCo..
          ..oCDCosso
          ossoDCDDCo
          oCDDDCCoo.
          .ooDCoCDo.
          ..oDCooCDo
          ..ooo..ooo
        `,
      ],
    },
  },
});
