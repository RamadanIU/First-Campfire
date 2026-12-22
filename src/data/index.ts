/**
 * The game's data, loaded and checked once when the module is first imported.
 *
 * The files are imported as JSON modules: the bundler (Vite) puts them into the build, and Node
 * reads them directly — the same code in the browser, in tests and in headless runs, with no
 * fetching and no file system. A broken table stops the start with a `DataError` naming the
 * file, record and field (main.ts shows it on the page).
 */
import abilities from '../../data/abilities.json' with { type: 'json' };
import animals from '../../data/animals.json' with { type: 'json' };
import balance from '../../data/balance.json' with { type: 'json' };
import board from '../../data/board.json' with { type: 'json' };
import buildings from '../../data/buildings.json' with { type: 'json' };
import chronicle from '../../data/chronicle.json' with { type: 'json' };
import covers from '../../data/covers.json' with { type: 'json' };
import gear from '../../data/gear.json' with { type: 'json' };
import heredity from '../../data/heredity.json' with { type: 'json' };
import looks from '../../data/looks.json' with { type: 'json' };
import materials from '../../data/materials.json' with { type: 'json' };
import names from '../../data/names.json' with { type: 'json' };
import objects from '../../data/objects.json' with { type: 'json' };
import recipes from '../../data/recipes.json' with { type: 'json' };
import resources from '../../data/resources.json' with { type: 'json' };
import skills from '../../data/skills.json' with { type: 'json' };
import terrain from '../../data/terrain.json' with { type: 'json' };
import traits from '../../data/traits.json' with { type: 'json' };
import { type GameData, loadTables, type RawTables } from './tables.ts';

/** The files exactly as written, before the check (tests corrupt copies of them). */
export const RAW_TABLES: RawTables = {
  balance,
  resources,
  terrain,
  covers,
  objects,
  names,
  looks,
  heredity,
  traits,
  skills,
  chronicle,
  abilities,
  recipes,
  gear,
  materials,
  animals,
  buildings,
  board,
};

export const DATA: GameData = loadTables(RAW_TABLES);
