/**
 * What the settlement can do (step 3.1): one flag per ability of data/abilities.json. In epoch 0
 * the first two know them all (`start`); from stage 4 on (GDD §6) a discovery adds an ability to
 * `world.crafts.abilities` — everything that asks `knows` starts working by itself.
 */
import { DATA } from '../data/index.ts';
import type { World } from './world.ts';

/** The abilities a new world begins with, ids in the order of the table. */
export function startAbilities(): string[] {
  return DATA.abilities.records.filter((ability) => ability.start).map((ability) => ability.id);
}

/** Can the settlement do `ability` (an id of data/abilities.json)? */
export function knows(world: World, ability: string): boolean {
  return world.crafts.abilities.includes(ability);
}
