import { defineSprite } from '../sprite.ts';

/*
 * A grave (step 2.8, GDD §4.3: «могила с камнем»), 16×12: an oval mound of earth with a rough
 * standing stone at its head (behind it, to the north). Two states: `fresh` — new dark earth,
 * clods lit from the upper left; `old` — after `burial.freshDays` the mound grows over with grass
 * (the grass of the season: the map's seasonal swaps recolour it). The anchor is the middle of the
 * mound's lower edge, like any object on its tile.
 */

const STONE = [
  '.......ooo......',
  '......ollmo.....',
  '.....ollmmso....',
  '.....olmmmso....',
  '.....olmmsso....',
  '...EEolmssoEE...',
] as const;

const MOUND = [
  '..EDDooooooddE..',
  '.EDDDDdDDdDdddE.',
  'EDDdDDDDdDDddddE',
  'EdDDdDDdDDddEddE',
  '.EddddddddddddE.',
  '..EEEEEEEEEEEE..',
] as const;

/** The mound grown over with grass, a few lighter tufts on top. */
const GROWN = [
  '..GLLooooooggG..',
  '.GLHLLgLHgLgggG.',
  'GLLgLHLLgLLgHggG',
  'GgLLgLLgLHggGggG',
  '.GggggggggggggG.',
  '..GGGGGGGGGGGG..',
] as const;

const frame = (mound: readonly string[]) => `\n${[...STONE, ...mound].join('\n')}\n`;

export default defineSprite({
  name: 'grave',
  title: 'Могила',
  kind: 'object',
  width: 16,
  height: 12,
  anchor: { x: 8, y: 11 },
  legend: {
    o: 'stone.0',
    s: 'stone.1',
    m: 'stone.2',
    l: 'stone.3',
    E: 'dirt.0',
    d: 'dirt.1',
    D: 'dirt.2',
    G: 'grass.0',
    g: 'grass.1',
    L: 'grass.2',
    H: 'grass.3',
  },
  animations: {
    fresh: { frames: [frame(MOUND)] },
    old: { frames: [frame(GROWN)] },
  },
  shadow: { width: 16, height: 4, x: 0 },
});
