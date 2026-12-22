/**
 * Building (step 3.3, GDD §6.3): a shelter grows on its plot by the hands of the people.
 *
 *   - What can be built — data/buildings.json: a lean-to (the first roof, in a hurry), then huts. At
 *     dawn, if someone has no bed under a roof and nothing is being built, the settlement plans the
 *     next one (`planBuilding`): the plot nearest to the fire that is flat, not trodden (./wear.ts
 *     `tooWornToBuild`), clear of the pile, the workshop and the graves, with a free tile all round
 *     — so a building never shuts a passage. (Where it is better to build — step 3.5; whose it is —
 *     step 3.4.)
 *   - The stages (`BuildStage`): `marking` — pegs and a cord; `clearing` — the grass is pulled out, and
 *     from its end the plot is taken (objects `plot` on its tiles: nobody walks there); `materials` —
 *     poles and boughs are brought and lie in heaps; `frame` and `covering` — they go into the building
 *     bit by bit; `done`. Labour is counted in ticks of a grown-up novice (`work`), several work at once.
 *   - Materials (data/materials.json): a young tree is cut down for poles (`felled`: it falls, a stump
 *     is left), boughs are broken off grown trees; carried by hand to the plot and put down.
 *   - Those who build side by side grow closer (`building.helpPerDay`): building together is a feast.
 *   - A finished shelter has beds (`bedTiles`): one walks to its door, goes in (`enterShelter`,
 *     `villager.inside`) and sleeps on a tile of its own; getting up it steps out to a free tile by the
 *     door (`stepOut`). Under a roof sleep is worth `bed`, and it is `warm` degrees warmer (`feltBy`).
 *
 * The need of the board and its work — ./buildingWork.ts. Conservation (docs/ARCHITECTURE.md, rule
 * 5): what is brought to a plot is counted in `items.built` and stays in the building (`stock` — in
 * the heaps, `laid` — in the walls). No randomness.
 */

import type { BuildWork } from '../data/buildTables.ts';
import { DATA } from '../data/index.ts';
import type { BuildingDef } from '../data/tables.ts';
import { knows } from './abilities.ts';
import { stir, workCause } from './board.ts';
import { layDown } from './burial.ts';
import { emit } from './events.ts';
import { workTicks } from './family.ts';
import { wearGear } from './gear.ts';
import { canHold, type Item, isPileTile, spoilsAt } from './items.ts';
import { inside } from './map.ts';
import { defOf, findObject, objectAt, placeObject, removeObject } from './objects.ts';
import { straightWay, type Tile, tileSpeed } from './path.ts';
import { changeRelation } from './social.ts';
import { facingOf, isTaken, type Source, type Villager, type VillagerAction } from './villagers.ts';
import { tooWornToBuild } from './wear.ts';
import { airTemperature, feltAt } from './weather.ts';
import { isWorkshopTile } from './workshop.ts';
import type { System, World } from './world.ts';

/** The stages of a building in order; `materials` — waiting for what is brought. */
export const BUILD_STAGES = [
  'marking',
  'clearing',
  'materials',
  'frame',
  'covering',
  'done',
] as const;
export type BuildStage = (typeof BUILD_STAGES)[number];

export interface Building {
  id: number;
  /** Id of data/buildings.json. */
  def: string;
  /** The tile of the door: the middle of the near (southern) row of the plot. */
  x: number;
  y: number;
  stage: BuildStage;
  /** Labour put into this stage, ticks of a grown-up novice. */
  work: number;
  /** Materials lying in heaps on the plot, by resource. */
  stock: Record<string, number>;
  /** Materials in the walls. */
  laid: Record<string, number>;
  /** The tick it was planned; the tick it was finished, −1 — not yet. */
  planned: number;
  finished: number;
  /** Who put work into it, by ids, in the order they first came. */
  builders: number[];
  /** The journal event of its beginning (the cause of its completion); 0 — not begun. */
  event: number;
}

export interface Buildings {
  /** Every building, in the order of ids; one at most is not finished. */
  list: Building[];
  nextId: number;
  /** The last look for a plot was in vain: there is no place near the camp. */
  noPlace: boolean;
}

export type BuildAction = Extract<VillagerAction, { kind: 'fell' | 'build' | 'unload' }>;

/** Id of the record in data/objects.json that takes the tiles of a plot. */
export const PLOT = 'plot';

export function createBuildings(): Buildings {
  return { list: [], nextId: 1, noPlace: false };
}

export function kindOf(building: Pick<Building, 'def'>): BuildingDef {
  return DATA.buildings.get(building.def);
}

export function findBuilding(world: World, id: number): Building | undefined {
  return world.buildings.list.find((building) => building.id === id);
}

/** The building being built now; null — none. */
export function openSite(world: World): Building | null {
  return world.buildings.list.find((building) => building.stage !== 'done') ?? null;
}

// ── The plot ──────────────────────────────────────────────────────────────────────────────────

/** The tiles a building with its door at (x, y) takes, `around` rings of tiles more on every side. */
export function plotTiles(def: BuildingDef, x: number, y: number, around = 0): Tile[] {
  const half = (def.size.width - 1) / 2;
  const tiles: Tile[] = [];
  for (let ty = y - def.size.depth + 1 - around; ty <= y + around; ty++) {
    for (let tx = x - half - around; tx <= x + half + around; tx++) tiles.push({ x: tx, y: ty });
  }
  return tiles;
}

/** Where the heaps of materials lie: one step off the plot, left and right of its near row. */
export function heapTiles({ def, x, y }: Pick<Building, 'def' | 'x' | 'y'>): Tile[] {
  const aside = (DATA.buildings.get(def).size.width + 1) / 2;
  return [
    { x: x - aside, y },
    { x: x + aside, y },
  ];
}

/**
 * The free tiles round the plot where builders stand and people come out: the ring round it but for the
 * two with the heaps — those one may walk over, not stand on.
 */
export function ringTiles(building: Pick<Building, 'def' | 'x' | 'y'>): Tile[] {
  const { x, y } = building;
  const kind = DATA.buildings.get(building.def);
  const half = (kind.size.width - 1) / 2;
  const heaps = heapTiles(building);
  return plotTiles(kind, x, y, 1).filter(
    (tile) =>
      (Math.abs(tile.x - x) > half || tile.y > y || tile.y < y - kind.size.depth + 1) &&
      !heaps.some((heap) => heap.x === tile.x && heap.y === tile.y),
  );
}

/** Nothing on the tile, or only a flower or grass that is pulled out. */
function isClear(world: World, x: number, y: number): boolean {
  const object = objectAt(world.map, world.objects, x, y);
  return object === undefined || (defOf(object).walkable && defOf(object).place === 'meadow');
}

/** Can a building take tile (x, y): land one can walk on, nothing of the camp there? */
function canTake(world: World, x: number, y: number): boolean {
  return (
    inside(world.map, x, y) &&
    tileSpeed(world.map, world.objects, x, y) > 0 &&
    isClear(world, x, y) &&
    !isPileTile(world, x, y) &&
    !isWorkshopTile(world, x, y)
  );
}

/** Distance as the crow flies (√ is the same in every engine, unlike `Math.hypot`). */
function crow(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * How many steps along the sides of tiles it is from the camp to every tile, no farther than `reach`;
 * 0 — farther, or no way.
 */
function stepsFromCamp(world: World, reach: number): Uint16Array {
  const { camp, map, objects } = world;
  const steps = new Uint16Array(map.width * map.height);
  let edge: Tile[] = [{ x: camp.x, y: camp.y }];
  for (let far = 1; far <= reach && edge.length > 0; far++) {
    const next: Tile[] = [];
    for (const { x, y } of edge) {
      for (const [dx, dy] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ] as const) {
        const tile = { x: x + dx, y: y + dy };
        if (!inside(map, tile.x, tile.y) || tileSpeed(map, objects, tile.x, tile.y) <= 0) continue;
        const at = tile.y * map.width + tile.x;
        if (steps[at] !== 0) continue;
        steps[at] = far;
        next.push(tile);
      }
    }
    edge = next;
  }
  return steps;
}

/** The way to a plot is at most this much longer than the straight one: not across a river. */
const DETOUR = { factor: 1.4, tiles: 4 } as const;

/** Is (x, y) good for the door of a building of `def`? `steps` — from the camp (`stepsFromCamp`). */
function isPlace(world: World, def: BuildingDef, x: number, y: number, steps: Uint16Array) {
  const { camp, dead, map } = world;
  const { plotFrom, graveTiles } = DATA.balance.building;
  const way = steps[y * map.width + x]!;
  const straight = Math.abs(x - camp.x) + Math.abs(y - camp.y);
  if (way === 0 || way > straight * DETOUR.factor + DETOUR.tiles) return false;
  if (!canTake(world, x, y)) return false;
  const plot = plotTiles(def, x, y);
  if (plot.some((tile) => crow(tile.x - camp.x, tile.y - camp.y) < plotFrom)) return false;
  if (plot.some((tile) => !canTake(world, tile.x, tile.y) || tooWornToBuild(map, tile.x, tile.y)))
    return false;
  // A free tile all round: whatever the building stands by, people walk past it.
  const free = plotTiles(def, x, y, 1).every((tile) => {
    const { x: tx, y: ty } = tile;
    return inside(map, tx, ty) && tileSpeed(map, world.objects, tx, ty) > 0;
  });
  if (!free) return false;
  const graves = dead.ground === null ? [] : [dead.ground];
  for (const { rest } of dead.list) if (rest.kind !== 'carried') graves.push(rest);
  if (graves.some((grave) => straightWay(grave, { x, y }) < graveTiles)) return false;
  // The roof rises over the rows behind it: not over the pile or the workshop.
  return plotTiles(def, x, y - def.size.depth).every(
    (tile) => !isPileTile(world, tile.x, tile.y) && !isWorkshopTile(world, tile.x, tile.y),
  );
}

/** The best plot for `def` near the camp (see the comment at the top); null — none. */
export function choosePlot(world: World, def: BuildingDef): Tile | null {
  const { camp } = world;
  const { plotReach, southPenalty } = DATA.balance.building;
  const steps = stepsFromCamp(world, 3 * plotReach);
  const middle = (def.size.depth - 1) / 2;
  let best: Tile | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (let y = camp.y - plotReach; y <= camp.y + plotReach; y++) {
    for (let x = camp.x - plotReach; x <= camp.x + plotReach; x++) {
      const dy = y - middle - camp.y;
      const far = crow(x - camp.x, dy) + (dy > 0 ? southPenalty : 0);
      if (far >= least || far > plotReach || !isPlace(world, def, x, y, steps)) continue;
      best = { x, y };
      least = far;
    }
  }
  return best;
}

/** Those who need a bed: everyone but the infants in arms and those still on their way here. */
export function sleepersOf(world: World): number {
  return world.villagers.list.filter(
    ({ action, plan }) => action.kind !== 'carried' && plan.activity !== 'come',
  ).length;
}

/** Beds under the finished roofs. */
export function bedsOf(world: World): number {
  let beds = 0;
  for (const building of world.buildings.list) {
    if (building.stage === 'done') beds += kindOf(building).beds;
  }
  return beds;
}

/** What to build next: the first roof is the simplest one, then the best the people can do. */
function nextKind(world: World): BuildingDef | null {
  const known = DATA.buildings.records.filter((def) => knows(world, def.ability));
  if (known.length === 0) return null;
  return world.buildings.list.length === 0 ? known[0]! : known[known.length - 1]!;
}

/** Plan the next building, if someone sleeps under the sky and there is a place for it. */
export function planBuilding(world: World): Building | null {
  const { buildings } = world;
  if (openSite(world) || sleepersOf(world) <= bedsOf(world)) return null;
  const def = nextKind(world);
  const place = def && choosePlot(world, def);
  buildings.noPlace = place === null;
  if (!def || !place) return null;
  const building: Building = {
    id: buildings.nextId,
    def: def.id,
    x: place.x,
    y: place.y,
    stage: 'marking',
    work: 0,
    stock: {},
    laid: {},
    planned: world.tick,
    finished: -1,
    builders: [],
    event: 0,
  };
  buildings.nextId += 1;
  buildings.list.push(building);
  stir(world);
  return building;
}

/** Plans at dawn, before the board counts the needs. */
export const buildingSystem: System = {
  id: 'building',
  step(world) {
    if (world.tick % DATA.balance.time.ticksPerDay === 0) planBuilding(world);
  },
};

// ── The work ──────────────────────────────────────────────────────────────────────────────────

/** The labour and the materials of the stage under way; null — none is worked on by hand now. */
export function stageOf(building: Building): BuildingDef['stages'][number] | null {
  return kindOf(building).stages.find((stage) => stage.id === building.stage) ?? null;
}

/** How much of `resource` still has to be brought to the plot. */
export function lacksMaterial(building: Building, resource: string): number {
  let needs = 0;
  for (const stage of kindOf(building).stages) {
    if (stage.needs?.resource === resource) needs += stage.needs.count;
  }
  return Math.max(0, needs - (building.stock[resource] ?? 0) - (building.laid[resource] ?? 0));
}

/** The materials of a building, by resource, in the order of its stages. */
export function materialsOf(
  building: Pick<Building, 'def'>,
): { resource: string; count: number }[] {
  return kindOf(building).stages.flatMap(({ needs }) => (needs ? [needs] : []));
}

const MATERIALS: ReadonlySet<string> = new Set(
  DATA.buildings.records.flatMap((def) =>
    def.stages.flatMap(({ needs }) => (needs ? [needs.resource] : [])),
  ),
);

/** Is `resource` what buildings are made of: it is carried to a plot, never to the pile? */
export function isBuildingMaterial(resource: string): boolean {
  return MATERIALS.has(resource);
}

/** How much of a building material the villager carries at once: in the hands, not in a basket. */
export function armfulOf(world: World, villager: Villager, resource: string): number {
  const { stack } = DATA.resources.get(resource);
  // As long as the work takes it longer than a grown-up, so much less it carries.
  const share = Math.min(1, 100 / workTicks(world, villager, 100));
  return Math.max(1, Math.round(stack * share));
}

/**
 * At the end of the way: begin to cut down a tree, to put the load down on the plot or to build.
 * Null — it cannot (the tree is gone, the stage is over): the plan fails.
 */
export function beginBuildwork(
  world: World,
  villager: Villager,
  source: Source,
): BuildAction | null {
  if (source.kind === 'quarry') {
    const object = findObject(world.objects, source.object);
    const material = DATA.materials.get(source.resource);
    if (!object || material.felled === null || !material.from.includes(object.def)) return null;
    villager.facing = facingOf(source.x - villager.x, source.y - villager.y);
    return {
      kind: 'fell',
      object: source.object,
      resource: source.resource,
      until: world.tick + workTicks(world, villager, material.ticks),
    };
  }
  if (source.kind !== 'site') return null;
  const building = findBuilding(world, source.building);
  if (!building || building.stage === 'done') return null;
  const middle = building.y - (kindOf(building).size.depth - 1) / 2;
  const dx = building.x - villager.x;
  const dy = middle - villager.y;
  const half = (kindOf(building).size.width - 1) / 2;
  villager.facing = Math.abs(dx) > half ? facingOf(dx, 0) : facingOf(0, dy);
  const { shiftTicks, unloadTicks } = DATA.balance.building;
  if (villager.plan.activity === 'timber') {
    if (!villager.load) return null;
    return {
      kind: 'unload',
      building: building.id,
      until: world.tick + workTicks(world, villager, unloadTicks),
    };
  }
  const stage = stageOf(building);
  if (stage === null) return null;
  const { id, def } = building;
  return { kind: 'build', building: id, def, stage: stage.id, until: world.tick + shiftTicks };
}

/** One tick of such work: it goes on (`busy`), is done, or cannot go on (`failed`). */
export function doBuildwork(
  world: World,
  villager: Villager,
  action: BuildAction,
): 'busy' | 'done' | 'failed' {
  switch (action.kind) {
    case 'fell':
      return fell(world, villager, action);
    case 'unload':
      return unload(world, villager, action);
    case 'build':
      return build(world, villager, action);
  }
}

/** Cutting down (`fell`): when done, the tree is gone, a stump stands there, its poles are in the hands. */
function fell(
  world: World,
  villager: Villager,
  action: Extract<BuildAction, { kind: 'fell' }>,
): 'busy' | 'done' | 'failed' {
  const tree = findObject(world.objects, action.object);
  if (tree === undefined) return 'failed';
  if (world.tick < action.until) return 'busy';
  const { felled } = DATA.materials.get(action.resource);
  if (villager.load !== null || felled === null) return 'failed';
  removeObject(world.map, world.objects, tree.id);
  placeObject(world.map, world.objects, felled.leaves, tree.x, tree.y);
  villager.load = {
    id: world.items.nextId++,
    resource: action.resource,
    count: felled.count,
    spoils: spoilsAt(action.resource, world.tick),
  };
  world.items.gathered += felled.count;
  wearGear(world, villager, 'work');
  return 'done';
}

/** Putting the load down on the plot: it belongs to the building now. */
function unload(
  world: World,
  villager: Villager,
  action: Extract<BuildAction, { kind: 'unload' }>,
): 'busy' | 'done' | 'failed' {
  if (world.tick < action.until) return 'busy';
  const building = findBuilding(world, action.building);
  const { load } = villager;
  if (!building || building.stage === 'done' || !load) return 'failed';
  building.stock[load.resource] = (building.stock[load.resource] ?? 0) + load.count;
  world.items.built += load.count;
  villager.load = null;
  helped(building, villager);
  if (building.stage === 'materials' && isSupplied(building)) advance(building);
  return 'done';
}

function isSupplied(building: Building): boolean {
  return materialsOf(building).every(({ resource }) => lacksMaterial(building, resource) === 0);
}

function helped(building: Building, villager: Villager): void {
  if (!building.builders.includes(villager.id)) building.builders.push(villager.id);
}

/** The next stage begins; `materials` is passed by if all is there. */
function advance(building: Building): void {
  building.stage = BUILD_STAGES[BUILD_STAGES.indexOf(building.stage) + 1]!;
  building.work = 0;
  if (building.stage === 'materials' && isSupplied(building)) building.stage = 'frame';
}

/** The others building the same thing at this moment. */
function mates(world: World, villager: Villager, building: Building): Villager[] {
  return world.villagers.list.filter(
    ({ id, action }) =>
      id !== villager.id && action.kind === 'build' && action.building === building.id,
  );
}

/** A tick of building: labour goes in, materials go from the heaps into the walls, neighbours grow closer. */
function build(
  world: World,
  villager: Villager,
  action: Extract<BuildAction, { kind: 'build' }>,
): 'busy' | 'done' | 'failed' {
  const building = findBuilding(world, action.building);
  const stage = building ? stageOf(building) : null;
  if (!building || !stage) return building ? 'done' : 'failed';
  action.stage = stage.id;
  helped(building, villager);
  building.work = Math.min(stage.work, building.work + 100 / workTicks(world, villager, 100));
  if (stage.needs) {
    const { resource, count } = stage.needs;
    const target = Math.min(count, Math.ceil((count * building.work) / stage.work));
    const more = target - (building.laid[resource] ?? 0);
    if (more > 0) {
      building.laid[resource] = target;
      building.stock[resource] = (building.stock[resource] ?? 0) - more;
    }
  }
  const { helpPerDay } = DATA.balance.building;
  const closer = helpPerDay / DATA.balance.time.ticksPerDay;
  for (const other of mates(world, villager, building)) {
    // Each pair once a tick.
    if (villager.id < other.id) changeRelation(world, villager.id, other.id, closer);
  }
  if (building.work >= stage.work) {
    // The last stroke waits for those standing in the way.
    if (!finishStage(world, villager, building, stage.id)) return 'busy';
    return 'done';
  }
  return world.tick < action.until ? 'busy' : 'done';
}

/** The stage is done: what it leaves on the ground. False — someone stands there: wait. */
function finishStage(
  world: World,
  villager: Villager,
  building: Building,
  stage: BuildWork,
): boolean {
  const def = kindOf(building);
  if (stage === 'marking') {
    const event = emit(
      world,
      {
        type: 'building_begun',
        building: building.id,
        def: building.def,
        villager: villager.id,
        x: building.x,
        y: building.y,
      },
      workCause(villager),
    );
    building.event = event.id;
  }
  if (stage === 'clearing') {
    const tiles = plotTiles(def, building.x, building.y);
    // Something has come to stand here since the plan (a grave, a workshop): another place is found.
    if (tiles.some(({ x, y }) => !canTake(world, x, y))) {
      const { buildings } = world;
      buildings.list.splice(buildings.list.indexOf(building), 1);
      stir(world);
      return true;
    }
    if (tiles.some(({ x, y }) => isTaken(world, x, y))) return false;
    for (const { x, y } of tiles) {
      const plant = objectAt(world.map, world.objects, x, y);
      if (plant) removeObject(world.map, world.objects, plant.id);
    }
    const lying = world.items.list.filter((item) =>
      tiles.some(({ x, y }) => item.x === x && item.y === y),
    );
    for (const { x, y } of tiles) placeObject(world.map, world.objects, PLOT, x, y);
    for (const item of lying) moveAside(world, item);
  }
  advance(building);
  if (building.stage === 'done') complete(world, building);
  stir(world);
  return true;
}

/** A stack lying on the plot goes to the nearest free tile. */
function moveAside(world: World, item: Item): void {
  const { map, objects, camp } = world;
  for (let r = 1; r < Math.max(map.width, map.height); r++) {
    for (let y = item.y - r; y <= item.y + r; y++) {
      for (let x = item.x - r; x <= item.x + r; x++) {
        if (Math.max(Math.abs(x - item.x), Math.abs(y - item.y)) !== r) continue;
        if (!canHold(map, objects, x, y) || (x === camp.x && y === camp.y)) continue;
        if (isPileTile(world, x, y)) continue;
        if (world.items.list.some((other) => other.x === x && other.y === y)) continue;
        item.x = x;
        item.y = y;
        return;
      }
    }
  }
}

/** The roof is ready: what was left over in the heaps is tucked in, too. */
function complete(world: World, building: Building): void {
  for (const [resource, count] of Object.entries(building.stock)) {
    building.laid[resource] = (building.laid[resource] ?? 0) + count;
    building.stock[resource] = 0;
  }
  building.finished = world.tick;
  const same = world.buildings.list.filter(
    ({ def, stage }) => def === building.def && stage === 'done',
  );
  const days = (world.tick - building.planned) / DATA.balance.time.ticksPerDay;
  emit(
    world,
    {
      type: 'building_finished',
      building: building.id,
      def: building.def,
      builders: [...building.builders],
      days: Math.round(days * 10) / 10,
      first: same.length === 1,
      x: building.x,
      y: building.y,
    },
    { kind: 'event', event: building.event },
  );
}

// ── Sleeping under a roof ─────────────────────────────────────────────────────────────────────

/** The tiles of the plot one sleeps on: by the door first, then to the sides and deeper. */
export function bedTiles(building: Building): Tile[] {
  const def = kindOf(building);
  const { x, y } = building;
  const near = (tile: Tile) =>
    (y - tile.y) * 10 + Math.abs(tile.x - x) * (def.open ? -1 : 1) + (tile.x < x ? 0 : 0.5);
  return plotTiles(def, x, y)
    .sort((a, b) => near(a) - near(b))
    .slice(0, def.beds);
}

/** The tiles before the door one goes in from and comes out to. */
export function doorTiles(building: Building): Tile[] {
  const { x, y } = building;
  return [x, x - 1, x + 1].map((tx) => ({ x: tx, y: y + 1 }));
}

/** Beds free for `villager`: nobody sleeps there and nobody else is on the way to them. */
export function freeBeds(world: World, building: Building, villager: Villager): number {
  if (building.stage !== 'done') return 0;
  let free = kindOf(building).beds;
  for (const other of world.villagers.list) {
    if (other === villager) continue;
    if (other.inside === building.id && other.action.kind !== 'carried') free -= 1;
    const { action } = other;
    if (action.kind === 'walk' && action.source?.kind === 'door') {
      if (action.source.building === building.id) free -= 1;
    }
  }
  return free;
}

function moveTo(villager: Villager, { x, y }: Tile): void {
  villager.x = x;
  villager.y = y;
  villager.toX = x;
  villager.toY = y;
  villager.progress = 0;
  // Not glided to: it is out of sight on the way.
  villager.prevX = x;
  villager.prevY = y;
}

/** The infants `villager` carries go where it goes. */
function moveInfants(world: World, villager: Villager): void {
  for (const other of world.villagers.list) {
    if (other.action.kind !== 'carried' || other.carrier !== villager.id) continue;
    moveTo(other, villager);
    other.inside = villager.inside;
  }
}

/** At the door: go in and take a bed. False — there is none left. */
export function enterShelter(world: World, villager: Villager, id: number): boolean {
  const building = findBuilding(world, id);
  if (!building || freeBeds(world, building, villager) <= 0) return false;
  const bed = bedTiles(building).find(
    ({ x, y }) =>
      !world.villagers.list.some(
        (other) =>
          other.inside === id && other.action.kind !== 'carried' && other.x === x && other.y === y,
      ),
  );
  if (!bed) return false;
  // The dead stay outside: a body on the plot could not be reached.
  if (villager.bearing !== null) layDown(world, villager);
  villager.inside = id;
  moveTo(villager, bed);
  moveInfants(world, villager);
  return true;
}

/** Where one inside steps out to: the free tile nearest to the door; null — none near. */
function wayOut(world: World, building: Building): Tile | null {
  const isFree = ({ x, y }: Tile) =>
    canHold(world.map, world.objects, x, y) &&
    (x !== world.camp.x || y !== world.camp.y) &&
    !isTaken(world, x, y);
  return doorTiles(building).find(isFree) ?? ringTiles(building).find(isFree) ?? null;
}

/**
 * One sleeping under a roof steps out (it thinks of something to do): it stands by the door.
 * Returns how to go back in — to its bed, as if it had not moved; null — there is no room outside.
 */
export function stepOut(world: World, villager: Villager): (() => void) | null {
  const building = villager.inside === null ? undefined : findBuilding(world, villager.inside);
  const out = building && wayOut(world, building);
  if (!building || !out) return null;
  const bed = { x: villager.x, y: villager.y };
  villager.inside = null;
  moveTo(villager, out);
  moveInfants(world, villager);
  return () => {
    villager.inside = building.id;
    moveTo(villager, bed);
    moveInfants(world, villager);
  };
}

/** One who died under a roof is carried out: its body lies by the door, whoever stands there. */
export function carryOut(world: World, villager: Villager): void {
  const building = villager.inside === null ? undefined : findBuilding(world, villager.inside);
  if (!building) return;
  const out = wayOut(world, building) ?? doorTiles(building)[0]!;
  villager.inside = null;
  moveTo(villager, out);
  moveInfants(world, villager);
}

/** The roof over the villager; undefined — it is under the sky. */
export function roofOver(world: World, villager: Villager): BuildingDef | undefined {
  if (villager.inside === null) return undefined;
  const building = findBuilding(world, villager.inside);
  return building && kindOf(building);
}

/**
 * The temperature the villager feels (step 1.10; step 3.3): under a roof it is `warm` degrees
 * warmer than outside — breath, bedding, no wind and rain — up to what one needs; the heat of a
 * fire nearby adds to it as anywhere.
 */
export function feltBy(world: World, villager: Villager): number {
  const felt = feltAt(world, villager.x, villager.y);
  const roof = roofOver(world, villager);
  if (!roof) return felt;
  const air = airTemperature(world);
  const { comfort } = DATA.balance.needs.warmth;
  return felt + Math.max(0, Math.min(roof.warm, comfort - air));
}
