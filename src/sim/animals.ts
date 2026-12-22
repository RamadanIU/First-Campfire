/**
 * Animals of the wild (step 3.7, ADR-053, GDD §3.2, §3.3): herds of deer, hares, shoals of fish. What a
 * species is like — data/animals.json; numbers common to all — `animals` in data/balance.json.
 *
 * An animal lives in a group (`AnimalGroup`): a herd, a shoal, a hare alone. The group decides what it
 * is about and where (`plan`): grazing, drinking at dawn, resting at midday and by night, fleeing.
 * Each member does its own small things around the group's place: plucks the grass, looks up, steps
 * aside, lies down, drinks at a free spot of the shore.
 *
 * Cheap by design (docs/ARCHITECTURE.md, rule 9):
 *   - an animal acts only when its action is over (`until`): a step onto the next tile, a mouthful of
 *     grass, a rest; on all the other ticks it costs one comparison. The renderer places it between
 *     two tiles by the time (`animalAt`), so nothing is updated on the way;
 *   - no path is ever searched for one animal: a herd walks down a field of distances to the place it
 *     goes to (`fieldOf`), counted once per place; hares and fish go straight, a tree in the way
 *     makes them give up; in flight everyone just runs away from the danger, tile by tile;
 *   - people are looked at every `animals.watchTicks`.
 *
 * Populations: young are born in the seasons of the species while there is room — `limitIn` tiles
 * of land or water feed a certain number; the old die. Taking animals (`takeAnimal` — hunting and
 * fishing, step 3.8) more than are born empties the land: it recovers only by its own births or, when
 * hardly any are left, by strays coming from the edge of the map once in several years.
 *
 * The herd keeps off the noise of the camp (`campZone`: the more people, the wider) and moves away
 * from where it was frightened. What frightens is one list — `dangersOf`: people and predators.
 *
 * Predators (step 3.9) are species with a `predator` in data/animals.json: they are born, age and die
 * here like all the others, but what they are about and where they go is decided by ./predators.ts.
 *
 * The villagers see no animals but the predators that threaten them (./alarm.ts): the rest does not
 * change their history.
 */
import { DATA } from '../data/index.ts';
import type { AnimalSpecies } from '../data/tables.ts';
import { calendarAt, PHASE_START, TICKS_PER_YEAR, TIME } from './calendar.ts';
import { type Cause, emit } from './events.ts';
import { isWater, mapVersion, type WorldMap } from './map.ts';
import { reachableFrom, type Tile } from './path.ts';
import { chance, intRange, nextFloat } from './rng.ts';
import { hasTrait } from './traits.ts';
import type { Sex } from './villagers.ts';
import type { System, World } from './world.ts';

/**
 * What an animal is doing now; `leap` — a fish out of the water. Predators (step 3.9): `stalk` — steps
 * crouching, `attack` — springs at its prey, `howl` — a wolf howls, a bear rears up and roars, `eat`.
 */
export type AnimalAction =
  | 'stand'
  | 'alert'
  | 'graze'
  | 'drink'
  | 'lie'
  | 'walk'
  | 'run'
  | 'leap'
  | 'stalk'
  | 'attack'
  | 'howl'
  | 'eat';

export interface Animal {
  id: number;
  /** Id of its species (data/animals.json). */
  species: string;
  sex: Sex;
  /** Tick of birth (before the creation — negative) and the tick it dies of age. */
  born: number;
  dies: number;
  /** Its group (`Animals.groups`). */
  group: number;
  /** The tile it stands on, or steps from; the tile it steps onto (the same — it stands). */
  x: number;
  y: number;
  toX: number;
  toY: number;
  action: AnimalAction;
  /** The action goes on from this tick (may be a fraction: a step sped up midway) to that one. */
  since: number;
  until: number;
  /** Which way it looks; land animals are seen from the side: only `e` and `w`. */
  facing: 'e' | 'w' | 'n' | 's';
}

export type GroupPlan = 'graze' | 'drink' | 'rest' | 'flee';

export interface AnimalGroup {
  id: number;
  species: string;
  plan: GroupPlan;
  /** Where the group is about: its pasture, bed, spot of the shore; fleeing — where the danger is. */
  x: number;
  y: number;
  /** The plan is over at this tick. */
  until: number;
  /** When it was last frightened or alerted (before the creation — a negative number). */
  alarm: number;
}

/** What has happened to a species since the creation. */
export interface AnimalTally {
  born: number;
  died: number;
  /** Taken by people (`takeAnimal`). */
  taken: number;
  /** Killed by predators (step 3.9). */
  eaten: number;
  /** Came from the edge of the land. */
  came: number;
}

export interface Animals {
  /** Living animals by id. */
  list: Animal[];
  nextId: number;
  /** Groups by id. */
  groups: AnimalGroup[];
  nextGroup: number;
  tally: Record<string, AnimalTally>;
}

export function createAnimals(): Animals {
  const tally: Record<string, AnimalTally> = {};
  for (const { id } of DATA.animals.records) {
    tally[id] = { born: 0, died: 0, taken: 0, eaten: 0, came: 0 };
  }
  return { list: [], nextId: 1, groups: [], nextGroup: 1, tally };
}

const NUMBERS = DATA.balance.animals;
const DAY = TIME.ticksPerDay;
/** The eight steps, sides first; `DIAGONAL_TICKS` — how much longer a slanting one takes. */
export const STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
] as const;
const DIAGONAL_TICKS = 1.4;
/** No way from here (`fieldOf`). */
const FAR = 65535;

/** Is it a predator: ./predators.ts decides what it is about. */
export function isPredator(animal: { species: string }): boolean {
  return speciesOf(animal).predator !== null;
}

/**
 * The stream of chance of a species: predators have their own (step 3.9), so that the herds live by
 * themselves as they did without them.
 */
function streamOf(world: World, species: AnimalSpecies) {
  return species.predator === null ? world.rng.animals : world.rng.predators;
}

export function speciesOf(animal: { species: string }): AnimalSpecies {
  return DATA.animals.get(animal.species);
}

// ── Where animals can be ───────────────────────────────────────────────────────────────────

/**
 * Tiles by habitat, worked out from the map and kept until its layers change (outside the world's
 * state, like the grids of ./path.ts): 0 — not for them, otherwise the number of the piece — one never
 * gets to another piece. Land is one piece: where one can walk to from the camp (the game beyond a
 * river without fords feeds no one and is not kept). Every lake or river is its own.
 */
export interface Habitat {
  version: number;
  piece: Uint8Array;
  /** Tiles of each piece, by its number. */
  tiles: Tile[][];
  /** Pieces that touch the edge of the map: tiles where strays come in. */
  edges: Tile[];
}

interface Grounds {
  land?: Habitat;
  water?: Habitat;
}

const grounds = new WeakMap<WorldMap, Grounds>();

function measure(map: WorldMap, version: number, piece: Uint8Array, pieces: number): Habitat {
  const tiles: Tile[][] = Array.from({ length: pieces + 1 }, () => []);
  const edges: Tile[] = [];
  for (let index = 0; index < piece.length; index++) {
    const number = piece[index]!;
    if (number === 0) continue;
    const x = index % map.width;
    const tile = { x, y: (index - x) / map.width };
    tiles[number]!.push(tile);
    if (x === 0 || tile.y === 0 || x === map.width - 1 || tile.y === map.height - 1) {
      edges.push(tile);
    }
  }
  return { version, piece, tiles, edges };
}

/** Lakes and rivers numbered from 1; puddles smaller than `animals.leastWater` hold no fish. */
function waters(map: WorldMap, version: number): Habitat {
  const { width, height } = map;
  const piece = new Uint8Array(width * height);
  const seen = new Uint8Array(width * height);
  let pieces = 0;
  for (let start = 0; start < piece.length; start++) {
    if (seen[start] === 1 || !isWater(map, start % width, Math.floor(start / width))) continue;
    const found = [start];
    seen[start] = 1;
    for (let i = 0; i < found.length; i++) {
      const x = found[i]! % width;
      const y = (found[i]! - x) / width;
      for (let side = 0; side < 4; side++) {
        const nx = x + STEPS[side]![0];
        const ny = y + STEPS[side]![1];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (seen[next] === 1 || !isWater(map, nx, ny)) continue;
        seen[next] = 1;
        found.push(next);
      }
    }
    if (found.length < NUMBERS.leastWater || pieces === 255) continue;
    pieces += 1;
    for (const index of found) piece[index] = pieces;
  }
  return measure(map, version, piece, pieces);
}

export function habitatOf(world: World, habitat: AnimalSpecies['habitat']): Habitat {
  const { map } = world;
  const version = mapVersion(map);
  let kept = grounds.get(map);
  if (!kept) {
    kept = {};
    grounds.set(map, kept);
  }
  const known = kept[habitat];
  if (known && known.version === version) return known;
  const measured = habitat === 'water' ? waters(map, version) : walkable(world, version);
  kept[habitat] = measured;
  return measured;
}

/** The land one can walk to from the camp. */
function walkable(world: World, version: number): Habitat {
  const { map } = world;
  const reach = reachableFrom(map, world.objects, world.camp).slice();
  // The middle of the camp is where the walk began, whether one can stand there or not.
  if (map.object[world.camp.y * map.width + world.camp.x] !== 0) {
    reach[world.camp.y * map.width + world.camp.x] = 0;
  }
  return measure(map, version, reach, 1);
}

/** How many animals of the species a piece of its habitat feeds. */
export function limitIn(world: World, species: AnimalSpecies, piece: number): number {
  const tiles = habitatOf(world, species.habitat).tiles[piece]?.length ?? 0;
  const limit = Math.min(species.most, Math.floor(tiles / species.tilesEach));
  return limit < species.group.min ? 0 : limit;
}

/** How many of the species the whole land feeds: births stop there. */
export function animalLimit(world: World, id: string): number {
  const species = DATA.animals.get(id);
  const { tiles } = habitatOf(world, species.habitat);
  let limit = 0;
  for (let piece = 1; piece < tiles.length; piece++) limit += limitIn(world, species, piece);
  return limit;
}

/** How many of the species live now. */
export function countAnimals(world: World, id: string): number {
  let count = 0;
  for (const animal of world.animals.list) if (animal.species === id) count++;
  return count;
}

/** Tiles from the middle of the camp that the species keeps off: noise, smoke, people about. */
export function campZone(world: World, species: AnimalSpecies): number {
  if (species.shy.camp === 0) return 0;
  return species.shy.camp + Math.floor(world.villagers.list.length * NUMBERS.campPerPerson);
}

export function inCamp(world: World, zone: number, x: number, y: number): boolean {
  const dx = x - world.camp.x;
  const dy = y - world.camp.y;
  return dx * dx + dy * dy < zone * zone;
}

export function pieceAt(world: World, habitat: Habitat, x: number, y: number): number {
  const { width, height } = world.map;
  return x < 0 || y < 0 || x >= width || y >= height ? 0 : habitat.piece[y * width + x]!;
}

/** Can one step from (x, y) by (dx, dy) within its piece (no cutting corners)? */
function canGo(world: World, habitat: Habitat, x: number, y: number, dx: number, dy: number) {
  const next = pieceAt(world, habitat, x + dx, y + dy);
  if (next === 0) return false;
  if (dx === 0 || dy === 0) return true;
  return pieceAt(world, habitat, x + dx, y) !== 0 && pieceAt(world, habitat, x, y + dy) !== 0;
}

/** Is the tile taken by another animal of the same habitat (standing on it or stepping there)? */
function takenBy(world: World, self: Animal | null, x: number, y: number): boolean {
  for (const other of world.animals.list) {
    if (other.toX === x && other.toY === y && other !== self) return true;
  }
  return false;
}

/** Is there someone of its kind on a tile next to it: drawn wider than a tile, two would merge into one. */
function crowded(world: World, animal: Animal): boolean {
  for (const other of world.animals.list) {
    if (other === animal || other.species !== animal.species) continue;
    if (Math.abs(other.toX - animal.x) <= 1 && Math.abs(other.toY - animal.y) <= 1) return true;
  }
  return false;
}

// ── The way of a herd ──────────────────────────────────────────────────────────────────────

interface Field {
  version: number;
  plan: GroupPlan;
  x: number;
  y: number;
  zone: number;
  /** Steps to the place from the tiles reached so far; `FAR` — not yet, or no way. */
  steps: Uint16Array;
  /** The tiles reached, in the order of their steps: `at` — the next to spread from, `end` — of them all. */
  queue: Int32Array;
  at: number;
  end: number;
}

/** Fields of the herds walking now; follow from the state, so they are not a part of it. */
const fields = new WeakMap<World, Map<number, Field>>();

/** A tile of the land beside water on its left or right: seen from the side, the muzzle is over it. */
function isShore(world: World, land: Habitat, x: number, y: number): boolean {
  if (pieceAt(world, land, x, y) === 0) return false;
  return (
    (x > 0 && isWater(world.map, x - 1, y)) ||
    (x < world.map.width - 1 && isWater(world.map, x + 1, y))
  );
}

/**
 * The way to the group's place from every tile, round the camp: spread only as far as somebody asks
 * (step 3.2, `stepsFrom`).
 */
function fieldOf(world: World, group: AnimalGroup, species: AnimalSpecies): Field {
  let known = fields.get(world);
  if (!known) {
    known = new Map();
    fields.set(world, known);
  }
  const version = mapVersion(world.map);
  const zone = campZone(world, species);
  const { plan, x, y } = group;
  const kept = known.get(group.id);
  if (
    kept &&
    kept.version === version &&
    kept.plan === plan &&
    kept.x === x &&
    kept.y === y &&
    kept.zone === zone
  ) {
    return kept;
  }
  const { width, height } = world.map;
  const land = habitatOf(world, species.habitat);
  const steps =
    kept?.steps.length === width * height ? kept.steps : new Uint16Array(width * height);
  steps.fill(FAR);
  const queue = kept?.steps === steps ? kept.queue : new Int32Array(width * height);
  let end = 0;
  const start = (tx: number, ty: number) => {
    const index = ty * width + tx;
    if (steps[index] === 0) return;
    steps[index] = 0;
    queue[end++] = index;
  };
  start(x, y);
  // At the water every free spot of the shore near the chosen one will do.
  if (plan === 'drink') {
    const reach = NUMBERS.shoreTiles;
    for (let ty = y - reach; ty <= y + reach; ty++) {
      for (let tx = x - reach; tx <= x + reach; tx++) {
        if (isShore(world, land, tx, ty) && !inCamp(world, zone, tx, ty)) start(tx, ty);
      }
    }
  }
  const field: Field = { version, plan, x, y, zone, steps, queue, at: 0, end };
  known.set(group.id, field);
  return field;
}

/** Steps to the place of the `field` from tile `index`; `FAR` — no way. */
function stepsFrom(world: World, land: Habitat, field: Field, index: number): number {
  const { steps, queue, zone } = field;
  const { width } = world.map;
  while (steps[index] === FAR && field.at < field.end) {
    const from = queue[field.at++]!;
    const tx = from % width;
    const ty = (from - tx) / width;
    for (let side = 0; side < 4; side++) {
      const nx = tx + STEPS[side]![0];
      const ny = ty + STEPS[side]![1];
      if (pieceAt(world, land, nx, ny) === 0) continue;
      const next = ny * width + nx;
      if (steps[next] !== FAR || inCamp(world, zone, nx, ny)) continue;
      steps[next] = steps[from]! + 1;
      queue[field.end++] = next;
    }
  }
  return steps[index]!;
}

// ── Groups ─────────────────────────────────────────────────────────────────────────────────

/** The group of an animal (they are kept by id: a search by halves). */
export function groupOf(world: World, id: number): AnimalGroup {
  const { groups } = world.animals;
  let low = 0;
  let high = groups.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const group = groups[middle]!;
    if (group.id === id) return group;
    if (group.id < id) low = middle + 1;
    else high = middle - 1;
  }
  throw new Error(`Нет группы животных ${id}`);
}

export function membersOf(world: World, group: number): Animal[] {
  return world.animals.list.filter((animal) => animal.group === group);
}

/** How open the land (or the water) is about a tile: the share of tiles one can stand on. */
function openness(world: World, habitat: Habitat, x: number, y: number): number {
  let free = 0;
  for (let ty = y - 2; ty <= y + 2; ty++) {
    for (let tx = x - 2; tx <= x + 2; tx++) if (pieceAt(world, habitat, tx, ty) !== 0) free++;
  }
  return free / 25;
}

/** How far (up to `most`) the nearest person is from a tile. */
function peopleFrom(world: World, x: number, y: number, most: number): number {
  let least = most * most;
  for (const person of world.villagers.list) {
    const dx = person.x - x;
    const dy = person.y - y;
    const d = dx * dx + dy * dy;
    if (d < least) least = d;
  }
  return Math.sqrt(least);
}

/**
 * A place for the group within `range` tiles of `from`: open, not far, away from people and off the
 * camp. A few tries at random, the best is taken; none good — any tile of its piece off the camp.
 */
export function placeNear(world: World, species: AnimalSpecies, from: Tile, range: number): Tile {
  const rng = streamOf(world, species);
  const habitat = habitatOf(world, species.habitat);
  const zone = campZone(world, species);
  const piece = pieceAt(world, habitat, from.x, from.y);
  const notice = Math.max(species.shy.notice, species.predator?.avoids ?? 0);
  let best: Tile | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < NUMBERS.placeTries; i++) {
    const x = from.x + intRange(rng, -range, range);
    const y = from.y + intRange(rng, -range, range);
    if (pieceAt(world, habitat, x, y) !== piece || piece === 0) continue;
    if (inCamp(world, zone, x, y)) continue;
    let score = 10 * openness(world, habitat, x, y);
    score -= 0.15 * Math.max(Math.abs(x - from.x), Math.abs(y - from.y));
    if (notice > 0) score += 0.6 * peopleFrom(world, x, y, notice + 6);
    if (score > bestScore) {
      bestScore = score;
      best = { x, y };
    }
  }
  if (best) return best;
  const tiles = habitat.tiles[piece] ?? [];
  for (let i = 0; i < NUMBERS.placeTries && tiles.length > 0; i++) {
    const tile = tiles[intRange(rng, 0, tiles.length - 1)]!;
    if (!inCamp(world, zone, tile.x, tile.y)) return { x: tile.x, y: tile.y };
  }
  return { x: from.x, y: from.y };
}

/** A spot of the shore for the herd to drink at: near it, off the camp; null — no water to come to. */
function shoreFor(world: World, species: AnimalSpecies, from: Tile): Tile | null {
  const rng = world.rng.animals;
  const land = habitatOf(world, 'land');
  const zone = campZone(world, species);
  const reach = species.shy.notice + 6;
  let best: Tile | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  const luck = intRange(rng, 0, 1023);
  for (const tile of land.tiles[1] ?? []) {
    if (!isShore(world, land, tile.x, tile.y) || inCamp(world, zone, tile.x, tile.y)) continue;
    // Not always the same spot: a small shift by the tile and the day's luck.
    const shift = ((tile.x * 31 + tile.y * 17 + luck) % 16) / 2;
    const far = Math.max(Math.abs(tile.x - from.x), Math.abs(tile.y - from.y));
    const score = far + shift - 0.5 * peopleFrom(world, tile.x, tile.y, reach);
    if (score < bestScore) {
      bestScore = score;
      best = tile;
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

/** Set the group about something. */
export function setPlan(group: AnimalGroup, plan: GroupPlan, place: Tile, until: number): void {
  group.plan = plan;
  group.x = place.x;
  group.y = place.y;
  group.until = until;
}

/** When the night's rest of a drinking species ends: it is at the water by dawn. */
const DRINK_FROM = DAY - NUMBERS.drinkLeadTicks;

/**
 * What the group does next. The day of the land: at dawn to the water (those who drink), by day grazing
 * with a rest at noon, from dusk to the end of the night — rest. After a fright — a new pasture
 * farther off. Predators have plans of their own (./predators.ts).
 */
function planLand(world: World, group: AnimalGroup, species: AnimalSpecies, at: Tile): void {
  const rng = world.rng.animals;
  const { tick } = world;
  const time = tick % DAY;
  const before = group.plan;
  const morning = species.drinks && before !== 'drink';
  if (morning && (time >= DRINK_FROM || time < PHASE_START.day)) {
    const shore = shoreFor(world, species, at);
    if (shore) {
      const far = Math.max(Math.abs(shore.x - at.x), Math.abs(shore.y - at.y));
      const way = Math.round(1.5 * far * species.pace.walk);
      setPlan(group, 'drink', shore, tick + way + NUMBERS.drinkTicks);
      return;
    }
  }
  const nightEnds = species.drinks ? DRINK_FROM : DAY;
  if (time >= PHASE_START.night && time < nightEnds - 10) {
    setPlan(group, 'rest', placeNear(world, species, at, 5), tick - time + nightEnds);
    return;
  }
  const noon = (PHASE_START.day + PHASE_START.dusk) / 2;
  if (Math.abs(time - noon) < 40 && before === 'graze' && chance(rng, 0.6)) {
    setPlan(group, 'rest', placeNear(world, species, at, 3), tick + intRange(rng, 40, 80));
    return;
  }
  const range = before === 'flee' ? species.shy.runTiles + 8 : 8;
  // Dusk and night find the herd resting, whatever it was about.
  const until = tick + intRange(rng, 60, 130);
  const night = tick - time + PHASE_START.night + intRange(rng, 0, 20);
  setPlan(
    group,
    'graze',
    placeNear(world, species, at, range),
    time < PHASE_START.night ? Math.min(until, Math.max(night, tick + 20)) : until,
  );
}

function planGroup(world: World, group: AnimalGroup, leader: Animal): void {
  const species = speciesOf(group);
  const at = { x: leader.toX, y: leader.toY };
  if (species.habitat === 'water') {
    const until = world.tick + intRange(world.rng.animals, 100, 260);
    setPlan(group, 'graze', placeNear(world, species, at, 9), until);
    return;
  }
  planLand(world, group, species, at);
}

// ── One animal ─────────────────────────────────────────────────────────────────────────────

/** Begin an action standing on the tile, for `ticks`. */
export function pause(world: World, animal: Animal, action: AnimalAction, ticks: number): void {
  animal.action = action;
  animal.since = world.tick;
  animal.until = world.tick + ticks;
}

/** Begin a step onto the next tile. */
function step(world: World, animal: Animal, dx: number, dy: number, run: boolean): void {
  const { pace, habitat } = speciesOf(animal);
  const ticks = (run ? pace.run : pace.walk) * (dx !== 0 && dy !== 0 ? DIAGONAL_TICKS : 1);
  animal.toX = animal.x + dx;
  animal.toY = animal.y + dy;
  if (dx !== 0) animal.facing = dx > 0 ? 'e' : 'w';
  else if (habitat === 'water') animal.facing = dy > 0 ? 's' : 'n';
  animal.action = run ? 'run' : 'walk';
  animal.since = world.tick;
  animal.until = world.tick + Math.max(1, Math.round(ticks));
}

/**
 * The best step by `worth` (the greater the better) among those one can make onto a free tile; false —
 * none is worth more than `least`. The order of the eight is turned by the animal's luck, so ties do
 * not always go the same way.
 */
export function bestStep(
  world: World,
  animal: Animal,
  habitat: Habitat,
  run: boolean,
  least: number,
  worth: (x: number, y: number) => number,
): boolean {
  const turn = intRange(streamOf(world, speciesOf(animal)), 0, 7);
  let best = -1;
  let bestWorth = least;
  for (let i = 0; i < 8; i++) {
    const at = (i + turn) % 8;
    const [dx, dy] = STEPS[at]!;
    if (!canGo(world, habitat, animal.x, animal.y, dx, dy)) continue;
    const value = worth(animal.x + dx, animal.y + dy);
    if (value <= bestWorth || takenBy(world, animal, animal.x + dx, animal.y + dy)) continue;
    best = at;
    bestWorth = value;
  }
  if (best < 0) return false;
  step(world, animal, STEPS[best]![0], STEPS[best]![1], run);
  return true;
}

/** Run from the danger at the group's place: every step farther from it, not into the camp. */
function flee(world: World, animal: Animal, group: AnimalGroup, species: AnimalSpecies): void {
  const habitat = habitatOf(world, species.habitat);
  const zone = campZone(world, species);
  const from = (x: number, y: number) => {
    const dx = x - group.x;
    const dy = y - group.y;
    return Math.sqrt(dx * dx + dy * dy);
  };
  const now = from(animal.x, animal.y);
  const forward = animal.facing === 'e' ? 0.25 : -0.25;
  const went = bestStep(world, animal, habitat, true, -1.2, (x, y) => {
    const camp = zone > 0 && inCamp(world, zone, x, y) ? 1.5 : 0;
    return from(x, y) - now + forward * (x - animal.x) - camp;
  });
  if (!went) pause(world, animal, 'alert', 4);
}

/** Step to a free tile near the group's place at random; false — there is none. */
function stroll(world: World, animal: Animal, group: AnimalGroup, species: AnimalSpecies): boolean {
  const { spread } = species;
  const mates = world.animals.list.filter(
    (other) =>
      other.group === animal.group &&
      other !== animal &&
      Math.abs(other.toX - animal.x) <= 2 &&
      Math.abs(other.toY - animal.y) <= 2,
  );
  return bestStep(world, animal, habitatOf(world, species.habitat), false, -9, (x, y) => {
    const far = Math.max(Math.abs(x - group.x), Math.abs(y - group.y));
    if (far > spread) return -9;
    // Room for everyone: away from those right beside.
    let close = 0;
    for (const mate of mates) {
      if (Math.abs(mate.toX - x) <= 1 && Math.abs(mate.toY - y) <= 1) close++;
    }
    return nextFloat(world.rng.animals) - close;
  });
}

/** Go towards the group's place; a herd by its field, others straight. False — there already. */
function approach(
  world: World,
  animal: Animal,
  group: AnimalGroup,
  species: AnimalSpecies,
  near: number,
): boolean {
  const habitat = habitatOf(world, species.habitat);
  const { width } = world.map;
  if (species.group.max > 1 && species.habitat === 'land') {
    const field = fieldOf(world, group, species);
    const here = stepsFrom(world, habitat, field, animal.y * width + animal.x);
    if (here !== FAR) {
      if (here <= near) return false;
      const went = bestStep(world, animal, habitat, false, -FAR, (x, y) => {
        const there = stepsFrom(world, habitat, field, y * width + x);
        return there > here ? -FAR : here - there;
      });
      if (!went) pause(world, animal, 'stand', intRange(world.rng.animals, 4, 10));
      return true;
    }
  }
  const from = (x: number, y: number) => {
    const dx = x - group.x;
    const dy = y - group.y;
    return Math.sqrt(dx * dx + dy * dy);
  };
  const here = from(animal.x, animal.y);
  if (here <= near) return false;
  if (!bestStep(world, animal, habitat, false, -0.5, (x, y) => here - from(x, y))) {
    // Something in the way: the group thinks of another place.
    group.until = world.tick;
    pause(world, animal, 'stand', intRange(world.rng.animals, 5, 15));
  }
  return true;
}

/** A land animal whose action is over does the next small thing of its group's plan. */
function actOnLand(world: World, animal: Animal, group: AnimalGroup): void {
  const rng = world.rng.animals;
  const species = speciesOf(animal);
  if (group.plan === 'flee') {
    flee(world, animal, group, species);
    return;
  }
  if (group.plan === 'drink') {
    if (approach(world, animal, group, species, 0)) return;
    const { map } = world;
    const land = habitatOf(world, 'land');
    if (!isShore(world, land, animal.x, animal.y) || crowded(world, animal)) {
      if (chance(rng, 0.6) && stroll(world, animal, group, species)) return;
    }
    if (isShore(world, land, animal.x, animal.y)) {
      const east = animal.x < map.width - 1 && isWater(map, animal.x + 1, animal.y);
      const west = animal.x > 0 && isWater(map, animal.x - 1, animal.y);
      if (!(animal.facing === 'e' ? east : west)) animal.facing = east ? 'e' : 'w';
      const sip = chance(rng, 0.75);
      pause(world, animal, sip ? 'drink' : 'stand', sip ? intRange(rng, 35, 60) : 15);
      return;
    }
    pause(world, animal, 'stand', intRange(rng, 15, 30));
    return;
  }
  if (approach(world, animal, group, species, species.spread)) return;
  if (crowded(world, animal) && chance(rng, 0.7) && stroll(world, animal, group, species)) return;
  if (group.plan === 'rest') {
    if (chance(rng, 0.5)) animal.facing = animal.facing === 'e' ? 'w' : 'e';
    const left = Math.max(10, group.until - world.tick);
    pause(world, animal, 'lie', left + intRange(rng, 0, 12));
    return;
  }
  const mood = nextFloat(rng);
  if (mood < 0.25 && stroll(world, animal, group, species)) return;
  if (mood > 0.9) animal.facing = animal.facing === 'e' ? 'w' : 'e';
  if (mood > 0.75) pause(world, animal, 'stand', intRange(rng, 15, 35));
  else pause(world, animal, 'graze', intRange(rng, 25, 70));
}

/** How long a leap of a fish lasts, ticks: a frame of the picture each (sprite `fish_leap`). */
export const LEAP_TICKS = 8;

/** A fish drifts about with its shoal, hangs in place, now and then leaps out; in winter it stays low. */
function actInWater(world: World, animal: Animal, group: AnimalGroup): void {
  const rng = world.rng.animals;
  const species = speciesOf(animal);
  if (approach(world, animal, group, species, species.spread)) return;
  const mood = nextFloat(rng);
  const { season, phase } = calendarAt(world.tick);
  const warm = season !== 'winter' && phase !== 'night';
  if (warm && mood * 100 < species.leaps * (phase === 'day' ? 1 : 3)) {
    if (animal.facing !== 'w') animal.facing = 'e';
    pause(world, animal, 'leap', LEAP_TICKS);
    return;
  }
  if (mood < 0.45 && stroll(world, animal, group, species)) return;
  pause(world, animal, 'stand', intRange(rng, 15, season === 'winter' ? 90 : 45));
}

// ── Fright ─────────────────────────────────────────────────────────────────────────────────

/** Someone animals are afraid of; `factor` — how much closer it is let (an animal lover — closer). */
interface Danger {
  x: number;
  y: number;
  factor: number;
}

/** A predator steals up: it is noticed closer than a person is, all the more one in no hurry. */
const PREDATOR_FACTOR = 0.7;

/** Everything wild animals watch for: people awake and about, predators (step 3.9). */
function dangersOf(world: World): Danger[] {
  const dangers: Danger[] = [];
  for (const person of world.villagers.list) {
    if (person.action.kind === 'carried') continue;
    const factor = hasTrait(person, 'animal_lover') ? NUMBERS.loverFactor : 1;
    dangers.push({ x: person.x, y: person.y, factor });
  }
  // A pack at rest by its den frightens no one: herds graze in its sight.
  const abroad = new Set<number>();
  for (const pack of world.predators.packs) if (pack.mode !== 'den') abroad.add(pack.group);
  if (abroad.size === 0) return dangers;
  for (const animal of world.animals.list) {
    if (!abroad.has(animal.group)) continue;
    dangers.push({ x: animal.toX, y: animal.toY, factor: PREDATOR_FACTOR });
  }
  return dangers;
}

/** Frighten a group: all of it runs from tile `from` at once. */
export function frighten(world: World, group: AnimalGroup, from: Tile): void {
  const species = speciesOf(group);
  const { tick } = world;
  setPlan(group, 'flee', from, tick + species.shy.runTiles * species.pace.run);
  group.alarm = tick;
  for (const animal of world.animals.list) {
    if (animal.group !== group.id || animal.until <= tick) continue;
    if (animal.action === 'walk') {
      // Midway between two tiles: the rest of the step is run.
      const gone = (tick - animal.since) / (animal.until - animal.since);
      const left = Math.max(1, Math.round((1 - gone) * species.pace.run));
      animal.until = tick + left;
      animal.since = tick - (gone * left) / (1 - gone);
      animal.action = 'run';
    } else if (animal.action !== 'run') {
      animal.until = tick;
      if (species.habitat === 'land' && animal.x !== from.x) {
        animal.facing = animal.x > from.x ? 'e' : 'w';
      }
    }
  }
}

/** Animals look round: too close — the group flees, near — it raises its heads and looks. */
function watch(world: World): void {
  const { list } = world.animals;
  const { tick } = world;
  for (const danger of dangersOf(world)) {
    for (const animal of list) {
      const dx = danger.x - animal.toX;
      const dy = danger.y - animal.toY;
      // The widest notice first: most animals are far from most people.
      if (dx > MOST_NOTICE || dx < -MOST_NOTICE || dy > MOST_NOTICE || dy < -MOST_NOTICE) continue;
      const { shy } = speciesOf(animal);
      const far = Math.sqrt(dx * dx + dy * dy) / danger.factor;
      if (far >= shy.notice) continue;
      const group = groupOf(world, animal.group);
      if (far < shy.flee) {
        if (group.plan !== 'flee' || tick > group.alarm) frighten(world, group, danger);
      } else if (group.plan !== 'flee' && tick - group.alarm > NUMBERS.calmTicks) {
        group.alarm = tick;
        for (const mate of list) {
          if (mate.group !== group.id || mate.action === 'walk' || mate.action === 'run') continue;
          if (danger.x !== mate.x) mate.facing = danger.x > mate.x ? 'e' : 'w';
          pause(world, mate, 'alert', intRange(world.rng.animals, 12, NUMBERS.alertTicks));
        }
      }
    }
  }
}

const MOST_NOTICE = Math.max(...DATA.animals.records.map((species) => species.shy.notice));

/** Frighten every group with a member within `radius` tiles of (x, y): a shout, a blow, a falling tree. */
export function startle(world: World, x: number, y: number, radius: number): void {
  const found = new Set<number>();
  for (const animal of world.animals.list) {
    const dx = animal.toX - x;
    const dy = animal.toY - y;
    if (dx * dx + dy * dy <= radius * radius && !isPredator(animal)) found.add(animal.group);
  }
  for (const id of found) frighten(world, groupOf(world, id), { x, y });
}

// ── Births, deaths, strays ─────────────────────────────────────────────────────────────────

export function isGrown(animal: Animal, tick: number): boolean {
  return tick - animal.born >= speciesOf(animal).years.adult * TICKS_PER_YEAR;
}

/** Add an animal on tile (x, y) to a group. */
export function addAnimal(
  world: World,
  group: AnimalGroup,
  x: number,
  y: number,
  born: number,
): Animal {
  const { animals, tick } = world;
  const { young, years } = speciesOf(group);
  const rng = streamOf(world, speciesOf(group));
  const sex: Sex = chance(rng, young.males / 100) ? 'male' : 'female';
  const life = intRange(
    rng,
    Math.round(years.lifeMin * TICKS_PER_YEAR),
    Math.round(years.lifeMax * TICKS_PER_YEAR),
  );
  const animal: Animal = {
    id: animals.nextId++,
    species: group.species,
    sex,
    born,
    dies: born + life,
    group: group.id,
    x,
    y,
    toX: x,
    toY: y,
    action: 'stand',
    since: tick,
    until: tick + intRange(rng, 1, 30),
    facing: chance(rng, 0.5) ? 'e' : 'w',
  };
  animals.list.push(animal);
  return animal;
}

export function addGroup(world: World, species: string, x: number, y: number): AnimalGroup {
  const group: AnimalGroup = {
    id: world.animals.nextGroup++,
    species,
    plan: 'graze',
    x,
    y,
    until: world.tick + intRange(streamOf(world, DATA.animals.get(species)), 20, 120),
    alarm: world.tick - DAY,
  };
  world.animals.groups.push(group);
  return group;
}

/** A free tile of the same piece near (x, y), the tile itself if there is none. */
export function freeNear(world: World, species: AnimalSpecies, x: number, y: number): Tile {
  const habitat = habitatOf(world, species.habitat);
  const piece = pieceAt(world, habitat, x, y);
  const { spread } = species;
  const rng = streamOf(world, species);
  for (let i = 0; i < 12; i++) {
    const tx = x + intRange(rng, -spread, spread);
    const ty = y + intRange(rng, -spread, spread);
    if (pieceAt(world, habitat, tx, ty) === piece && !takenBy(world, null, tx, ty)) {
      return { x: tx, y: ty };
    }
  }
  return { x, y };
}

/** A group of `size` around a tile, of all ages. */
function settleGroup(world: World, species: AnimalSpecies, at: Tile, size: number): AnimalGroup {
  const rng = streamOf(world, species);
  const group = addGroup(world, species.id, at.x, at.y);
  for (let i = 0; i < size; i++) {
    const tile = i === 0 ? at : freeNear(world, species, at.x, at.y);
    // The first of a group is grown, the others of any age a year or more short of the oldest.
    const oldest = Math.max(1, Math.floor(species.years.lifeMin) - 1);
    const age = intRange(
      rng,
      i === 0 ? Math.min(oldest, Math.ceil(species.years.adult)) : 0,
      oldest,
    );
    const born = world.tick - (world.tick % TICKS_PER_YEAR) - age * TICKS_PER_YEAR;
    const animal = addAnimal(world, group, tile.x, tile.y, born);
    // A herd without a doe has no future; loners are male and female by turns.
    if (size === 1) animal.sex = group.id % 2 === 0 ? 'female' : 'male';
    if (i === 0 && size > 1) animal.sex = 'female';
    if (i === 1) animal.sex = 'male';
  }
  return group;
}

/** Fill the new world with animals: `starts` percent of what the land feeds. */
export function settleAnimals(world: World): void {
  for (const species of DATA.animals.records) {
    const rng = streamOf(world, species);
    const habitat = habitatOf(world, species.habitat);
    const zone = campZone(world, species);
    for (let piece = 1; piece < habitat.tiles.length; piece++) {
      const limit = limitIn(world, species, piece);
      let left = Math.round((limit * species.starts) / 100);
      if (limit > 0) left = Math.max(left, species.group.min);
      const tiles = habitat.tiles[piece]!.filter(({ x, y }) => !inCamp(world, zone, x, y));
      if (tiles.length === 0) continue;
      while (left > 0) {
        let size = Math.min(left, intRange(rng, species.group.min, species.group.max));
        if (left - size < species.group.min) size = Math.min(left, species.group.max);
        const tile = tiles[intRange(rng, 0, tiles.length - 1)]!;
        settleGroup(world, species, placeNear(world, species, tile, 4), size);
        left -= size;
      }
    }
  }
}

/** Remove an animal; the last one of its group takes the group along. */
export function removeAnimal(world: World, animal: Animal): void {
  const { animals } = world;
  animals.list.splice(animals.list.indexOf(animal), 1);
  if (animals.list.some((other) => other.group === animal.group)) return;
  animals.groups = animals.groups.filter((group) => group.id !== animal.group);
  fields.get(world)?.delete(animal.group);
}

/** The last of its species is gone: an event with the cause that took it. */
function noteGone(world: World, animal: Animal, cause: Cause): void {
  if (countAnimals(world, animal.species) > 0) return;
  emit(
    world,
    { type: 'animals_gone', species: animal.species, x: animal.toX, y: animal.toY },
    cause,
  );
}

/** The law of nature behind births, old age, strays and the hunt of predators. */
export const WILDS: Cause = { kind: 'rule', rule: 'wilds' };

/**
 * Take an animal from the wild (hunting and fishing, step 3.8): it is gone from the land, its group
 * flees from the spot. `cause` — whose decision it was: the last one of its species leaves an event
 * with it. Returns the animal, or null if it is not there any more.
 */
export function takeAnimal(world: World, id: number, cause: Cause): Animal | null {
  const animal = world.animals.list.find((one) => one.id === id);
  return animal ? kill(world, animal, cause, 'taken') : null;
}

/** An animal is killed — by people (`taken`) or by a predator (`eaten`, step 3.9): its group flees. */
export function kill(world: World, animal: Animal, cause: Cause, by: 'taken' | 'eaten'): Animal {
  removeAnimal(world, animal);
  world.animals.tally[animal.species]![by] += 1;
  const group = world.animals.groups.find((one) => one.id === animal.group);
  if (group && !isPredator(animal)) frighten(world, group, { x: animal.toX, y: animal.toY });
  noteGone(world, animal, cause);
  return animal;
}

/** The animal of the species (null — any) nearest to a tile, no farther than `reach` in a straight line. */
export function nearestAnimal(
  world: World,
  from: Tile,
  reach: number,
  species: string | null = null,
): Animal | null {
  let best: Animal | null = null;
  let least = reach * reach;
  for (const animal of world.animals.list) {
    if (species !== null && animal.species !== species) continue;
    const dx = animal.toX - from.x;
    const dy = animal.toY - from.y;
    const d = dx * dx + dy * dy;
    if (d > least || (d === least && best !== null)) continue;
    best = animal;
    least = d;
  }
  return best;
}

/**
 * The last grown one of its sex where a mate is still alive: it lives on until a young one grows up.
 * Without it a pond of five fish would die out by chance alone; a species must vanish only when taken.
 */
export function isLastHope(world: World, animal: Animal): boolean {
  const habitat = habitatOf(world, speciesOf(animal).habitat);
  const piece = pieceAt(world, habitat, animal.toX, animal.toY);
  let mate = false;
  for (const other of world.animals.list) {
    if (other === animal || other.species !== animal.species || !isGrown(other, world.tick))
      continue;
    if (pieceAt(world, habitat, other.toX, other.toY) !== piece) continue;
    if (other.sex === animal.sex) return false;
    mate = true;
  }
  return mate;
}

/** In the dead of night the old are gone: no one sees them vanish. */
function buryOld(world: World): void {
  for (const animal of world.animals.list.filter((one) => one.dies <= world.tick)) {
    if (isLastHope(world, animal)) {
      animal.dies += TICKS_PER_YEAR;
      continue;
    }
    removeAnimal(world, animal);
    world.animals.tally[animal.species]!.died += 1;
    noteGone(world, animal, WILDS);
  }
}

/** Has the other sex of a newborn at most one of its kind there, while its own has more? */
function fewOf(
  world: World,
  species: AnimalSpecies,
  habitat: Habitat,
  piece: number,
  cub: Animal,
): boolean {
  let same = 0;
  let other = 0;
  for (const one of world.animals.list) {
    if (one === cub || one.species !== species.id) continue;
    if (pieceAt(world, habitat, one.toX, one.toY) !== piece) continue;
    if (one.sex === cub.sex) same++;
    else other++;
  }
  return other <= 1 && same > other;
}

/** At the start of a season of births: every grown female may have young, while there is room. */
function bearYoung(world: World, species: AnimalSpecies): void {
  const rng = streamOf(world, species);
  const habitat = habitatOf(world, species.habitat);
  const room = habitat.tiles.map((_, piece) => limitIn(world, species, piece));
  const males = new Set<number>();
  const mothers: Animal[] = [];
  for (const animal of world.animals.list) {
    if (animal.species !== species.id) continue;
    const piece = pieceAt(world, habitat, animal.toX, animal.toY);
    room[piece]! -= 1;
    if (!isGrown(animal, world.tick)) continue;
    if (animal.sex === 'male') males.add(piece);
    else mothers.push(animal);
  }
  for (const mother of mothers) {
    const piece = pieceAt(world, habitat, mother.toX, mother.toY);
    const born = chance(rng, species.young.chance / 100);
    const litter = intRange(rng, species.young.min, species.young.max);
    if (!born || !males.has(piece)) continue;
    for (let i = 0; i < litter && room[piece]! > 0; i++) {
      // One who lives alone gives its young a life of its own.
      const alone = species.group.max === 1;
      const tile = freeNear(world, species, mother.toX, mother.toY);
      const group = alone
        ? addGroup(world, species.id, mother.toX, mother.toY)
        : groupOf(world, mother.group);
      const cub = addAnimal(world, group, tile.x, tile.y, world.tick);
      // Both sexes are always kept up: where one has nobody but a parent, the first young one is it.
      if (fewOf(world, species, habitat, piece, cub))
        cub.sex = cub.sex === 'male' ? 'female' : 'male';
      world.animals.tally[species.id]!.born += 1;
      room[piece]! -= 1;
    }
  }
}

/** Herds grown too big split in two; the last ones of a herd join another of the same piece. */
function sortGroups(world: World, species: AnimalSpecies): void {
  if (species.group.max === 1) return;
  const habitat = habitatOf(world, species.habitat);
  const pieceOf = (animal: Animal) => pieceAt(world, habitat, animal.toX, animal.toY);
  for (const group of world.animals.groups.filter((one) => one.species === species.id)) {
    const members = membersOf(world, group.id);
    if (members.length > species.group.max) {
      const half = members.filter((_, i) => i % 2 === 1);
      const place = placeNear(world, species, { x: half[0]!.toX, y: half[0]!.toY }, 14);
      const next = addGroup(world, species.id, place.x, place.y);
      for (const animal of half) animal.group = next.id;
    } else if (members.length < species.group.min) {
      const piece = pieceOf(members[0]!);
      const home = world.animals.groups.find((other) => {
        if (other.id === group.id || other.species !== species.id) return false;
        const others = membersOf(world, other.id);
        return pieceOf(others[0]!) === piece && others.length + members.length <= species.group.max;
      });
      if (!home) continue;
      for (const animal of members) animal.group = home.id;
      world.animals.groups = world.animals.groups.filter((one) => one.id !== group.id);
      fields.get(world)?.delete(group.id);
    }
  }
}

/** Once a year: where hardly any of a species are left, strays may come from the edge of the land. */
function letStraysIn(world: World, species: AnimalSpecies): void {
  const rng = streamOf(world, species);
  const comes = chance(rng, 1 / species.returnYears);
  const limit = animalLimit(world, species.id);
  if (!comes || limit === 0) return;
  const left = world.animals.list.filter((one) => one.species === species.id);
  // A loner finds no mate among its own cubs: the first of the other sex comes from afar.
  const lonely = species.group.max === 1 && left.length === 1;
  if (!lonely && left.length * 100 >= limit * NUMBERS.strayPercent) return;
  const zone = campZone(world, species);
  const edges = habitatOf(world, species.habitat).edges.filter(
    ({ x, y }) => !inCamp(world, zone, x, y),
  );
  if (edges.length === 0) return;
  const edge = edges[intRange(rng, 0, edges.length - 1)]!;
  const count = lonely ? 1 : Math.min(limit, Math.max(2, species.group.min));
  if (left.length + count > limit) return;
  if (species.group.max === 1) {
    for (let i = 0; i < count; i++) {
      const group = settleGroup(world, species, freeNear(world, species, edge.x, edge.y), 1);
      if (lonely) membersOf(world, group.id)[0]!.sex = left[0]!.sex === 'male' ? 'female' : 'male';
    }
  } else {
    settleGroup(world, species, edge, count);
  }
  world.animals.tally[species.id]!.came += count;
  emit(world, { type: 'animals_came', species: species.id, count, x: edge.x, y: edge.y }, WILDS);
}

// ── The system ─────────────────────────────────────────────────────────────────────────────

/** Where an animal is at a moment (ticks, may be a fraction): between two tiles as it steps. */
export function animalAt(animal: Animal, time: number): { x: number; y: number } {
  if (animal.toX === animal.x && animal.toY === animal.y) return { x: animal.x, y: animal.y };
  const gone = (time - animal.since) / (animal.until - animal.since);
  const t = Math.max(0, Math.min(gone, 1));
  return {
    x: animal.x + (animal.toX - animal.x) * t,
    y: animal.y + (animal.toY - animal.y) * t,
  };
}

const DEAD_OF_NIGHT = Math.round((PHASE_START.night + DAY) / 2);

export const animalsSystem: System = {
  id: 'animals',
  step(world) {
    const { animals, tick } = world;
    if (tick % DAY === DEAD_OF_NIGHT) buryOld(world);
    if (tick % DAY === 0) {
      const { season, dayOfSeason } = calendarAt(tick);
      if (dayOfSeason === 1) {
        for (const species of DATA.animals.records) {
          if ((species.young.seasons as readonly string[]).includes(season))
            bearYoung(world, species);
          if (season === 'summer') letStraysIn(world, species);
          sortGroups(world, species);
        }
      }
    }
    if (animals.list.length === 0) return;
    if (tick % NUMBERS.watchTicks === 0) watch(world);
    for (const group of animals.groups) {
      if (group.until > tick || isPredator(group)) continue;
      const leader = animals.list.find((animal) => animal.group === group.id);
      if (leader) planGroup(world, group, leader);
    }
    for (const animal of animals.list) {
      if (animal.until > tick || isPredator(animal)) continue;
      animal.x = animal.toX;
      animal.y = animal.toY;
      const group = groupOf(world, animal.group);
      if (speciesOf(animal).habitat === 'water') actInWater(world, animal, group);
      else actOnLand(world, animal, group);
    }
  },
};

/** Debug and measurements: animals of the species added until there are `count` of them. */
export function crowdAnimals(world: World, id: string, count: number): void {
  const species = DATA.animals.get(id);
  const tiles = habitatOf(world, species.habitat).tiles.flat();
  while (countAnimals(world, id) < count && tiles.length > 0) {
    const tile = tiles[intRange(world.rng.animals, 0, tiles.length - 1)]!;
    const left = count - countAnimals(world, id);
    settleGroup(world, species, tile, Math.min(left, species.group.max));
  }
}
