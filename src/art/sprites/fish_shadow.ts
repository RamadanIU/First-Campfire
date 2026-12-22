import { type AnimationDef, defineSprite, mirrorFrame, parseGrid } from '../sprite.ts';

/*
 * A fish seen from above through the water (step 3.7, GDD §10.5): a dark back in the shallows
 * (`swim_*`), a faint glint in the deep (`deep_*`); the tail beats. Drawn right on the water, under
 * everything that stands — it has no shadow of its own.
 */

const MIDDLE = `
  ............
  o...oooo....
  oo.oddddooo.
  .ooddddddooo
  oo.oddddooo.
  o...oooo....
  ............
`;
const LEFT = `
  oo..........
  .oo.ooooo...
  ..oodddddoo.
  ...odddddooo
  ....ooooooo.
  ............
  ............
`;
const RIGHT = `
  ............
  ............
  ....ooooooo.
  ...odddddooo
  ..oodddddoo.
  .oo.ooooo...
  oo..........
`;

/** Rows become columns: the fish facing right turns to face down; upside down — up. */
function turn(grid: string, up: boolean): string {
  const rows = parseGrid(grid);
  const size = rows[0]!.length;
  const turned = Array.from({ length: size }, (_, y) =>
    rows.map((row) => row[up ? size - 1 - y : y]!).join(''),
  );
  return square(turned.join('\n'));
}

/** Every direction on one 12×12 field, the middle of the fish in the middle of it. */
function square(grid: string): string {
  const rows = parseGrid(grid);
  const side = (12 - rows[0]!.length) / 2;
  const over = Math.floor((12 - rows.length) / 2);
  const under = 12 - rows.length - over;
  const empty = '.'.repeat(12);
  return [
    ...Array<string>(over).fill(empty),
    ...rows.map((row) => `${'.'.repeat(Math.floor(side))}${row}${'.'.repeat(Math.ceil(side))}`),
    ...Array<string>(under).fill(empty),
  ].join('\n');
}

const BEAT = [MIDDLE, LEFT, MIDDLE, RIGHT];
const animations: Record<string, AnimationDef> = {};
for (const [name, dark, light] of [
  ['swim', 'o', 'd'],
  ['deep', 'x', 'y'],
] as const) {
  const paint = (grid: string) =>
    grid.replaceAll('d', '#').replaceAll('o', dark).replaceAll('#', light);
  animations[`${name}_e`] = { frames: BEAT.map((g) => paint(square(g))), frameMs: 200 };
  animations[`${name}_w`] = {
    frames: BEAT.map((g) => paint(mirrorFrame(square(g)))),
    frameMs: 200,
  };
  animations[`${name}_s`] = { frames: BEAT.map((g) => paint(turn(g, false))), frameMs: 200 };
  animations[`${name}_n`] = { frames: BEAT.map((g) => paint(turn(g, true))), frameMs: 200 };
}

export default defineSprite({
  name: 'fish_shadow',
  title: 'Рыба в воде',
  kind: 'character',
  width: 12,
  height: 12,
  anchor: { x: 6, y: 6 },
  legend: { o: 'water.1', d: 'water.0', x: 'water.1', y: 'water.2' },
  animations,
});
