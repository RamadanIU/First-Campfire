/**
 * Things of one's own (step 3.1, GDD §4.1, §5.2): a villager keeps its basket and tools for good —
 * in the hand and on the back, not in the load — and they help it at work (data/gear.json): with a
 * basket it carries twice as much, with a hand axe or a knife it gathers faster. Every use wears a
 * thing (`left` — how many are left); worn out, it is gone, and the villager makes or takes another
 * (./craft.ts). The dead are buried with their things.
 */
import { DATA } from '../data/index.ts';
import type { GearDef, MindActivity } from '../data/tables.ts';
import { emit } from './events.ts';
import type { Villager } from './villagers.ts';
import type { World } from './world.ts';

/** A thing of one's own: its resource and how many uses it has left. */
export interface Gear {
  resource: string;
  left: number;
}

/** The things of `villager`, with their records. */
function defsOf(villager: Villager): GearDef[] {
  return villager.gear.map((thing) => DATA.gear.get(thing.resource));
}

export function hasGear(villager: Villager, resource: string): boolean {
  return villager.gear.some((thing) => thing.resource === resource);
}

/** Give `villager` a new thing of `resource`; the things stay in the order of data/gear.json. */
export function giveGear(villager: Villager, resource: string): void {
  villager.gear.push({ resource, left: DATA.gear.get(resource).uses });
  const order = (thing: Gear) =>
    DATA.gear.records.findIndex((record) => record.id === thing.resource);
  villager.gear.sort((a, b) => order(a) - order(b));
}

/** How many times more it carries with its things (a basket — ×2). */
export function carryFactor(villager: Villager): number {
  let factor = 1;
  for (const def of defsOf(villager)) factor = Math.max(factor, def.carry);
  return factor;
}

function serves(def: GearDef, activity: string): boolean {
  return (def.activities as readonly string[]).includes(activity);
}

/** How many times faster its tools make the work of `activity`: the best of them counts. */
export function toolSpeed(villager: Villager, activity: MindActivity | string): number {
  let factor = 1;
  for (const def of defsOf(villager)) {
    if (serves(def, activity)) factor = Math.max(factor, def.speed);
  }
  return factor;
}

/**
 * The things that serve the activity of its plan are used `times`: tools (`work` — a unit gathered,
 * an armful picked up) or what one carries with (`carry` — a unit brought). Worn out — gone, with an
 * event; `holds` — not now: it is in use, its last use is still ahead.
 */
export function wearGear(
  world: World,
  villager: Villager,
  use: 'work' | 'carry',
  times = 1,
  holds = false,
): void {
  const { activity } = villager.plan;
  for (const thing of [...villager.gear]) {
    const def = DATA.gear.get(thing.resource);
    if (def.carry > 1 !== (use === 'carry') || !serves(def, activity)) continue;
    thing.left -= times;
    if (holds) thing.left = Math.max(1, thing.left);
    if (thing.left <= 0) wearOut(world, villager, thing);
  }
}

/** A thing used once not at the work of a plan (step 3.9: a blow of the spear). */
export function useGear(world: World, villager: Villager, resource: string): void {
  const thing = villager.gear.find((one) => one.resource === resource);
  if (!thing) return;
  thing.left -= 1;
  if (thing.left <= 0) wearOut(world, villager, thing);
}

/** The thing has served its time: it is gone. */
function wearOut(world: World, villager: Villager, thing: Gear): void {
  villager.gear.splice(villager.gear.indexOf(thing), 1);
  world.items.worn += 1;
  emit(
    world,
    {
      type: 'gear_worn',
      villager: villager.id,
      item: thing.resource,
      x: villager.x,
      y: villager.y,
    },
    { kind: 'decision', villager: villager.id, activity: villager.plan.activity },
  );
}

/** The dead takes its things into the grave: they are gone from the world, counted as worn. */
export function buryGear(world: World, villager: Villager): void {
  world.items.worn += villager.gear.length;
  villager.gear = [];
}
