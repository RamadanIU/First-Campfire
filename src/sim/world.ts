/**
 * The world: the whole simulation state and the step that moves it one tick forward.
 *
 * State is plain data (docs/ARCHITECTURE.md, rule 7): objects, arrays, numbers, strings — no
 * classes, closures or Maps. It can be hashed (./hash.ts), saved and compared.
 *
 * `world.tick` counts ticks already simulated. `stepWorld` advances it by one and then runs
 * every system in the fixed order of SYSTEMS; systems see the new tick.
 */
import { agingSystem } from './aging.ts';
import { alarmSystem } from './alarm.ts';
import { type Animals, animalsSystem, createAnimals, settleAnimals } from './animals.ts';
import { type Board, boardSystem, createBoard } from './board.ts';
import { type Buildings, buildingSystem, createBuildings } from './building.ts';
import { burialSystem, createDead, type Dead } from './burial.ts';
import { type Crafts, createCrafts } from './craft.ts';
import { createJournal, type EventJournal, emit, journalSystem } from './events.ts';
import { familySystem } from './family.ts';
import { createFire, type Fire, fireSystem } from './fire.ts';
import { harvestSystem, setCrops } from './harvest.ts';
import {
  type Camp,
  createCamp,
  createItems,
  type Items,
  litterSystem,
  scatterLitter,
  spoilSystem,
} from './items.ts';
import { lifeSystem } from './life.ts';
import type { WorldMap } from './map.ts';
import { type GeneratedMap, generateMap } from './mapgen.ts';
import type { MapObjects } from './objects.ts';
import { createPredators, type Predators, predatorsSystem, settlePacks } from './predators.ts';
import { memoriesSystem, recallTick } from './profile.ts';
import { createRng, type Rng } from './rng.ts';
import { skillsSystem } from './skills.ts';
import { type Relation, socialSystem } from './social.ts';
import { calendarEventsSystem } from './systems/calendarEvents.ts';
import { createFireflies, type Fireflies, firefliesSystem } from './systems/fireflies.ts';
import { traitsSystem } from './traits.ts';
import { createVillagers, settleFirstPair, type Villagers, villagersSystem } from './villagers.ts';
import { createWanderers, type Wanderers, wanderersSystem } from './wanderers.ts';
import { wearSystem } from './wear.ts';
import { createWeather, type Weather, weatherSystem } from './weather.ts';

/**
 * Named random streams, one per system. A new system adds its name to the end; streams are
 * derived from (seed, name), so adding one does not change the numbers of the others.
 */
export const RNG_STREAMS = [
  'fireflies',
  'map',
  'villagers',
  'minds',
  'items',
  'weather',
  'profiles',
  'social',
  'family',
  'growth',
  'genetics',
  'character',
  'skills',
  'aging',
  'kinship',
  'wanderers',
  'animals',
  'predators',
] as const;
export type RngStream = (typeof RNG_STREAMS)[number];

export interface World {
  /** One seed — one history. */
  seed: number;
  /** Ticks simulated so far. Tick 0 is the moment of creation. */
  tick: number;
  rng: Record<RngStream, Rng>;
  events: EventJournal;
  /** The night swarm of fireflies (ADR-018); see ./systems/fireflies.ts. */
  fireflies: Fireflies;
  /** The map: ground, cover and object layers (./map.ts), made from the seed by ./mapgen.ts. */
  map: WorldMap;
  /** Trees, bushes, boulders… standing on the map (./objects.ts). */
  objects: MapObjects;
  /** The people of the world (./villagers.ts, step 1.3), their needs and health (step 1.4). */
  villagers: Villagers;
  /** The camp: its middle and the place of the pile (./items.ts, step 1.7). */
  camp: Camp;
  /** Things lying on tiles — on the ground and in the pile (./items.ts, step 1.7). */
  items: Items;
  /** The campfire on the middle of the camp (./fire.ts, step 1.9). */
  fire: Fire;
  /** Crafts (step 3.1, ./craft.ts): what the settlement can do and has made. */
  crafts: Crafts;
  /** What people build and have built (./building.ts, step 3.3): huts and their plots. */
  buildings: Buildings;
  /** The board of needs (./board.ts, step 3.2): what the settlement lacks, how loudly it is asked for. */
  board: Board;
  /** The weather now (./weather.ts, step 1.10); the temperature follows from it and the calendar. */
  weather: Weather;
  /** Relations of acquaintances (./social.ts, step 2.2), sorted by the pair. */
  relations: Relation[];
  /** The dead: the archive of who died, where their bodies are, the burial ground (./burial.ts, step 2.8). */
  dead: Dead;
  /** The wanderers (./wanderers.ts, step 2.9): when the last came, who is on the way to the camp. */
  wanderers: Wanderers;
  /** Wild animals: herds, hares, shoals of fish (./animals.ts, step 3.7). */
  animals: Animals;
  /** Packs of predators and what is left of their prey (./predators.ts, step 3.9). */
  predators: Predators;
}

/** A system updates one aspect of the world once per tick. */
export interface System {
  id: string;
  step(world: World): void;
}

/**
 * Systems in the order they run every tick. The order is part of the rules: do not reorder.
 * The weather (./weather.ts — step 1.10) changes first, after the calendar: life feels the
 * temperature of this tick. The crops (./harvest.ts — step 1.11) ripen and fall at the start of a
 * day, before anyone looks for food; stored food that has kept its time spoils then too (./items.ts
 * — step 1.11b); trails appear and grow over (./wear.ts — step 3.6), before anyone chooses a way.
 * Life (needs, health, death — ./life.ts) goes before the villagers act, and old age
 * (./aging.ts — step 2.8: once a day the old may die) right after it; the board of needs
 * (./board.ts — step 3.2) is counted right before the villagers act; the graves grow over
 * (./burial.ts — step 2.8) after the villagers have buried their dead;
 * the fire (./fire.ts — step 1.9) burns after they have fed it; litter (branches falling from trees,
 * ./items.ts — step 1.7) comes after them; social life (./social.ts — step 2.2: company and leisure come
 * back by what each one did, acquaintances, time together) follows; the wanderers (./wanderers.ts — step 2.9:
 * the newcomers are taken in at the camp, new ones come out at the edge at the start of a day) after it; the wild
 * animals (./animals.ts — step 3.7) look at where people are now and go about their own, the predators (./predators.ts — step 3.9) after their
 * prey, and the people threatened by them take alarm (./alarm.ts) — they act on it next tick; the family (./family.ts — step 2.3:
 * conceptions at the start of a season, births, infants kept with their carriers) after it; memories (./profile.ts — step 2.1) are last: villagers remember the
 * events of the tick once every system has had its say; then the journal folds the routine events of
 * old years (./events.ts — step 2.10) at the start of a year.
 */
export const SYSTEMS: readonly System[] = [
  calendarEventsSystem,
  weatherSystem,
  harvestSystem,
  spoilSystem,
  wearSystem,
  firefliesSystem,
  lifeSystem,
  agingSystem,
  buildingSystem,
  boardSystem,
  villagersSystem,
  burialSystem,
  fireSystem,
  litterSystem,
  socialSystem,
  wanderersSystem,
  animalsSystem,
  predatorsSystem,
  alarmSystem,
  familySystem,
  traitsSystem,
  skillsSystem,
  memoriesSystem,
  journalSystem,
];

export interface WorldOptions {
  /**
   * A ready map instead of the generated one (scenario tests: a small map drawn by hand). The
   * stream `map` is created all the same, so the other streams do not change.
   */
  map?: GeneratedMap;
}

/**
 * A new world: the map from the seed with the crops of its first day (./harvest.ts), the camp
 * (./items.ts), the first two people at it, the branches that fell before the world began.
 */
export function createWorld(seed: number, options: WorldOptions = {}): World {
  const rng = {} as Record<RngStream, Rng>;
  for (const stream of RNG_STREAMS) rng[stream] = createRng(seed, stream);
  const { map, objects } = options.map ?? generateMap(rng.map);
  const world: World = {
    seed,
    tick: 0,
    rng,
    events: createJournal(),
    fireflies: createFireflies(),
    map,
    objects,
    villagers: createVillagers(),
    camp: createCamp(map, objects),
    items: createItems(),
    fire: createFire(),
    crafts: createCrafts(),
    buildings: createBuildings(),
    board: createBoard(),
    weather: createWeather(rng.weather),
    relations: [],
    dead: createDead(),
    wanderers: createWanderers(),
    animals: createAnimals(),
    predators: createPredators(),
  };
  setCrops(world);
  const created = emit(world, { type: 'world_created', seed }, { kind: 'rule', rule: 'genesis' });
  settleFirstPair(world, { kind: 'event', event: created.id });
  scatterLitter(world);
  settleAnimals(world);
  settlePacks(world);
  // The events of the creation are the first memories (no system runs on tick 0).
  recallTick(world);
  return world;
}

/** Advance the world by one tick. */
export function stepWorld(world: World): void {
  world.tick += 1;
  for (const system of SYSTEMS) system.step(world);
}

/** Advance the world by `ticks` ticks. */
export function runTicks(world: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepWorld(world);
}
