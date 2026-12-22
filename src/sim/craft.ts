/**
 * Crafts (step 3.1, GDD §5.2, §7.4): the people make simple things and use them.
 *
 *   - Who wants what (`lacksOf`): every grown-up (15+) needs the things of data/gear.json — a hand
 *     axe, a basket, a knife; the strong a spear — and makes them for itself, or, having all its own,
 *     for others.
 *   - What to do about it now (`chooseCraft`) — the one place that decides «what and for whom»: take
 *     a ready thing at the workshop (`equip`); make it, if the workshop has the raw materials
 *     (`craft`); else fetch what is short (`supply`). A settlement-wide board of needs (step 3.2) can
 *     hand out the same `Craftwork`.
 *   - Raw materials are taken from objects of the map (data/materials.json: stones and flint from a
 *     boulder, bast from a tree) into the hands, carried to the workshop (./workshop.ts) and laid
 *     there. A thing is made by a recipe (data/recipes.json) squatting beside the workshop: its raw
 *     materials go when the work is done, so a work broken off costs nothing but time.
 *   - Two do not take the same: what a crafter needs is kept for it (`reserved`), what a supplier
 *     goes for is counted as coming.
 *
 * Conservation (docs/ARCHITECTURE.md, rule 5): `items.gathered`, `used`, `crafted`, `worn`.
 * No randomness.
 */
import { DATA } from '../data/index.ts';
import type { GearDef, Recipe } from '../data/tables.ts';
import { knows, startAbilities } from './abilities.ts';
import { emit } from './events.ts';
import { handsOf, stageOf, workTicks } from './family.ts';
import { giveGear, hasGear, wearGear } from './gear.ts';
import { dropLoad, findItem, type Item, spoilsAt } from './items.ts';
import { findObject, type MapObject } from './objects.ts';
import { facingOf, isTaken, type Source, type Villager, type VillagerAction } from './villagers.ts';
import { openWorkshop } from './workshop.ts';
import type { World } from './world.ts';

/** What the settlement can do and has made. */
export interface Crafts {
  /** Abilities it has (./abilities.ts), ids of data/abilities.json. */
  abilities: string[];
  /** Kinds of things it has ever made, ids of resources in the order of the first of each. */
  made: string[];
}

export function createCrafts(): Crafts {
  return { abilities: startAbilities(), made: [] };
}

/** What to do for a thing one lacks: take it ready, make it, or fetch raw materials for it. */
export type Craftwork = { own: boolean } & (
  | { kind: 'equip'; resource: string }
  | { kind: 'craft'; recipe: string }
  | { kind: 'supply'; resource: string; count: number }
);

export type CraftAction = Extract<VillagerAction, { kind: 'collect' | 'craft' | 'equip' }>;

/** Is it grown up and of the camp (a wanderer on its way is not yet)? */
export function isCrafter(world: World, villager: Villager): boolean {
  const stage = stageOf(villager, world.tick);
  return (stage === 'adult' || stage === 'elder') && villager.plan.activity !== 'come';
}

/** Does `villager` want `thing` at all: the strong a spear, not the old… */
function isFor(world: World, villager: Villager, thing: GearDef): boolean {
  if (!thing.elders && stageOf(villager, world.tick) === 'elder') return false;
  return thing.talent === null || villager.genes.talents[thing.talent] >= thing.least;
}

/** The things `villager` needs and has not, in the order of data/gear.json. */
export function lacksOf(world: World, villager: Villager): GearDef[] {
  if (!isCrafter(world, villager)) return [];
  return DATA.gear.records.filter(
    (thing) => !hasGear(villager, thing.id) && isFor(world, villager, thing),
  );
}

/** How a thing is made: the first recipe of it `villager` is able to do; none — null. */
function recipeOf(world: World, villager: Villager, product: string): Recipe | null {
  return (
    DATA.recipes.records.find(
      (recipe) =>
        recipe.product === product &&
        knows(world, recipe.ability) &&
        (recipe.tool === null || hasGear(villager, recipe.tool)),
    ) ?? null
  );
}

/** Counts by a resource. */
type Counts = Record<string, number>;

function add(counts: Counts, resource: string, count: number): void {
  counts[resource] = (counts[resource] ?? 0) + count;
}

/** The recipe `villager` works by or goes to the workshop to work by; null — none. */
function recipeUnderWay(villager: Villager): Recipe | null {
  const { action } = villager;
  if (action.kind === 'craft') return DATA.recipes.get(action.recipe);
  if (action.kind === 'walk' && action.source?.kind === 'bench') {
    return DATA.recipes.get(action.source.recipe);
  }
  return null;
}

/** What the workshop has and what is done about it by the others than `self`. */
interface Ledger {
  /** Things and raw materials lying at the workshop and not kept for anybody. */
  free: Counts;
  /** Raw materials on their way there. */
  coming: Counts;
  /** Things the people lack, less those lying ready or being made. */
  wanted: Counts;
}

function ledgerOf(world: World, self: Villager): Ledger {
  const free: Counts = {};
  const coming: Counts = {};
  const wanted: Counts = {};
  for (const item of world.items.list) {
    if (item.place === 'pile') add(free, item.resource, item.count);
  }
  for (const other of world.villagers.list) {
    for (const thing of lacksOf(world, other)) add(wanted, thing.id, 1);
    if (other === self) continue;
    const recipe = recipeUnderWay(other);
    if (recipe) {
      for (const need of recipe.needs) add(free, need.resource, -need.count);
      add(wanted, recipe.product, -recipe.count);
    }
    const { action } = other;
    if (action.kind === 'equip') add(free, action.resource, -1);
    if (action.kind === 'walk' && action.source?.kind === 'ready') {
      add(free, action.source.resource, -1);
    }
    if (action.kind === 'walk' && action.source?.kind === 'quarry') {
      add(coming, action.source.resource, action.source.count);
    } else if (action.kind === 'collect') {
      add(coming, action.resource, action.count);
    } else if (other.load && other.plan.activity === 'supply') {
      add(coming, other.load.resource, other.load.count);
    }
  }
  // A thing lying ready answers a want of it (whoever took it is no longer free nor wanted).
  for (const thing of DATA.gear.records) {
    const ready = free[thing.id] ?? 0;
    if (ready > 0) add(wanted, thing.id, -ready);
  }
  return { free, coming, wanted };
}

/** What is short for `recipe`, to fetch now; `made` — everything of it is at the workshop. */
function stepFor(
  world: World,
  villager: Villager,
  recipe: Recipe,
  ledger: Ledger,
  own: boolean,
): Craftwork | null {
  const { free, coming, wanted } = ledger;
  const short = recipe.needs.filter((need) => (free[need.resource] ?? 0) < need.count);
  if (short.length === 0) return { kind: 'craft', recipe: recipe.id, own };
  for (const { resource, count } of short) {
    if (!DATA.materials.has(resource)) return null;
    // Enough for everybody who lacks a thing made of it, in one trip.
    let all = own ? count : 0;
    let demand = 0;
    for (const other of DATA.recipes.records) {
      const things = Math.max(0, wanted[other.product] ?? 0);
      const need = other.needs.find((entry) => entry.resource === resource);
      if (need) demand += Math.ceil(things / other.count) * need.count;
    }
    all = Math.max(all, demand) - Math.max(0, free[resource] ?? 0) - (coming[resource] ?? 0);
    if (all > 0) {
      const hands = handsOf(world, villager, resource);
      return { kind: 'supply', resource, count: Math.min(all, hands), own };
    }
  }
  // What is short is being brought.
  return null;
}

/**
 * What `villager` does now about the things that are lacking — «what and for whom»: for itself first,
 * in the order of data/gear.json, then for others. Null — nothing to do.
 */
export function chooseCraft(world: World, villager: Villager): Craftwork | null {
  if (world.camp.workshop === null || !isCrafter(world, villager)) return null;
  const ledger = ledgerOf(world, villager);
  const mine = lacksOf(world, villager);
  for (const thing of mine) {
    if ((ledger.free[thing.id] ?? 0) > 0) {
      return { kind: 'equip', resource: thing.id, own: true };
    }
    const recipe = recipeOf(world, villager, thing.id);
    const step = recipe && stepFor(world, villager, recipe, ledger, true);
    if (step) return step;
  }
  for (const thing of DATA.gear.records) {
    const others = (ledger.wanted[thing.id] ?? 0) - (mine.includes(thing) ? 1 : 0);
    if (others <= 0) continue;
    const recipe = recipeOf(world, villager, thing.id);
    const step = recipe && stepFor(world, villager, recipe, ledger, false);
    if (step) return step;
  }
  return null;
}

/** The objects of the map `resource` is taken from (data/materials.json). */
export function quarriesOf(world: World, resource: string): MapObject[] {
  const { from } = DATA.materials.get(resource);
  return world.objects.list.filter((object) => from.includes(object.def));
}

/** The things of `resource` lying ready at the workshop that nobody else stands at. */
export function readyThings(world: World, villager: Villager, resource: string): Item[] {
  return world.items.list.filter(
    (item) =>
      item.place === 'pile' &&
      item.resource === resource &&
      !isTaken(world, item.x, item.y, villager),
  );
}

/** Are the raw materials of `recipe` at the workshop, not kept for others than `villager`? */
function canMake(world: World, villager: Villager, recipe: Recipe): boolean {
  const { free } = ledgerOf(world, villager);
  return recipe.needs.every((need) => (free[need.resource] ?? 0) >= need.count);
}

/**
 * At the end of the way: begin to gather raw materials, to make the thing or to take a ready one.
 * Null — it cannot (what it came for is gone): the plan fails.
 */
export function beginCraftwork(
  world: World,
  villager: Villager,
  source: Source,
): CraftAction | null {
  if (source.kind === 'quarry') {
    const object = findObject(world.objects, source.object);
    if (!object || !DATA.materials.get(source.resource).from.includes(object.def)) return null;
    villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
    return {
      kind: 'collect',
      object: source.object,
      resource: source.resource,
      count: source.count,
      next: world.tick + collectTicks(world, villager, source.resource),
    };
  }
  if (source.kind === 'bench') {
    const recipe = DATA.recipes.get(source.recipe);
    if (!canMake(world, villager, recipe)) return null;
    openWorkshop(world);
    villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
    return {
      kind: 'craft',
      recipe: recipe.id,
      until: world.tick + workTicks(world, villager, recipe.work),
    };
  }
  if (source.kind === 'ready') {
    if (source.x !== villager.x || source.y !== villager.y) return null;
    return {
      kind: 'equip',
      item: source.item,
      resource: source.resource,
      until: world.tick + DATA.balance.craft.equipTicks,
    };
  }
  return null;
}

/** How long one unit of `resource` takes to gather. */
function collectTicks(world: World, villager: Villager, resource: string): number {
  return workTicks(world, villager, DATA.materials.get(resource).ticks);
}

/** One tick of such work: it goes on (`busy`), is done, or cannot go on (`failed`). */
export function doCraftwork(
  world: World,
  villager: Villager,
  action: CraftAction,
): 'busy' | 'done' | 'failed' {
  switch (action.kind) {
    case 'collect':
      return collect(world, villager, action);
    case 'craft':
      return make(world, villager, action);
    case 'equip':
      return take(world, villager, action);
  }
}

/** Gathering (`collect`): a unit into the hands every `collectTicks`, till it has `count`. */
function collect(
  world: World,
  villager: Villager,
  action: Extract<CraftAction, { kind: 'collect' }>,
): 'busy' | 'done' | 'failed' {
  if (world.tick < action.next) return 'busy';
  if (findObject(world.objects, action.object) === undefined) {
    return villager.load ? 'done' : 'failed';
  }
  const { load } = villager;
  if (load && load.resource !== action.resource) return 'failed';
  if (load) load.count += 1;
  else {
    villager.load = {
      id: world.items.nextId++,
      resource: action.resource,
      count: 1,
      spoils: spoilsAt(action.resource, world.tick),
    };
  }
  world.items.gathered += 1;
  wearGear(world, villager, 'work');
  if (villager.load!.count >= action.count) return 'done';
  action.next = world.tick + collectTicks(world, villager, action.resource);
  return 'busy';
}

/** Take `count` of `resource` lying at the workshop out of the world: it goes into a thing. */
function spend(world: World, resource: string, count: number): void {
  const { list } = world.items;
  let left = count;
  for (let i = list.length - 1; i >= 0 && left > 0; i--) {
    const item = list[i]!;
    if (item.place !== 'pile' || item.resource !== resource) continue;
    const spent = Math.min(left, item.count);
    item.count -= spent;
    left -= spent;
    if (item.count === 0) list.splice(i, 1);
  }
  world.items.used += count - left;
}

/**
 * Making (`craft`): when done, the raw materials go and the thing is there — the maker's own if it
 * lacks one, else laid at the workshop for others.
 */
function make(
  world: World,
  villager: Villager,
  action: Extract<CraftAction, { kind: 'craft' }>,
): 'busy' | 'done' | 'failed' {
  if (world.tick < action.until) return 'busy';
  const recipe = DATA.recipes.get(action.recipe);
  if (!canMake(world, villager, recipe)) return 'failed';
  for (const need of recipe.needs) spend(world, need.resource, need.count);
  world.items.crafted += recipe.count;
  const { product } = recipe;
  const own = lacksOf(world, villager).some((thing) => thing.id === product);
  if (own) giveGear(villager, product);
  const count = recipe.count - (own ? 1 : 0);
  if (count > 0) {
    villager.load = {
      id: world.items.nextId++,
      resource: product,
      count,
      spoils: spoilsAt(product, world.tick),
    };
    dropLoad(world, villager);
  }
  const first = !world.crafts.made.includes(product);
  if (first) world.crafts.made.push(product);
  emit(
    world,
    {
      type: 'item_crafted',
      villager: villager.id,
      sex: villager.sex,
      recipe: recipe.id,
      item: product,
      own,
      first,
      x: villager.x,
      y: villager.y,
    },
    { kind: 'decision', villager: villager.id, activity: villager.plan.activity },
  );
  return 'done';
}

/** Taking a ready thing (`equip`) from the stack it stands on: it is its own now. */
function take(
  world: World,
  villager: Villager,
  action: Extract<CraftAction, { kind: 'equip' }>,
): 'busy' | 'done' | 'failed' {
  if (world.tick < action.until) return 'busy';
  const item = findItem(world, action.item);
  if (!item || item.x !== villager.x || item.y !== villager.y || item.place !== 'pile') {
    return 'failed';
  }
  if (hasGear(villager, item.resource) || !DATA.gear.has(item.resource)) return 'failed';
  item.count -= 1;
  if (item.count === 0) world.items.list.splice(world.items.list.indexOf(item), 1);
  giveGear(villager, item.resource);
  return 'done';
}
