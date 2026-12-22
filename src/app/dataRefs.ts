import { PALETTE } from '../art/palette.ts';
import { SPRITES } from '../art/registry.ts';
import { TERRAIN_LOOKS } from '../art/terrain.ts';
import { COVER_LOOKS } from '../art/trails.ts';
import { checkExternalRefs, type DataIssue } from '../data/schema.ts';
import { EXTERNAL_KINDS, type GameData } from '../data/tables.ts';

/**
 * Names the data tables may refer to outside src/data, by kind: sprites (src/art/sprites/),
 * looks of the ground (TERRAIN_LOOKS), of trodden ground (COVER_LOOKS, step 3.6) and ramps of the palette (people's colours, step 2.5). src/data cannot import src/art, so the check lives here,
 * where both are known; tests/data.test.ts and the start of the game (main.ts) use it.
 */
export const DATA_CATALOGS: Readonly<Record<string, readonly string[]>> = {
  [EXTERNAL_KINDS.sprite]: SPRITES.map((sprite) => sprite.name),
  [EXTERNAL_KINDS.terrainLook]: TERRAIN_LOOKS.map((look) => look.id),
  [EXTERNAL_KINDS.coverLook]: COVER_LOOKS.map((look) => look.id),
  [EXTERNAL_KINDS.ramp]: [...PALETTE.ramps.keys()],
};

/** References from the tables to sprites and looks of the ground that do not exist. */
export function checkDataRefs(data: GameData): DataIssue[] {
  return checkExternalRefs(data.external, DATA_CATALOGS);
}
