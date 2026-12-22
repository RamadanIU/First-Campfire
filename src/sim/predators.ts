/**
 * Predators (step 3.9, ADR-055, GDD §9.2, §2.5): a wolf pack and a lone bear. What a species is like —
 * data/animals.json (`predator`); numbers common to all — `predators` in data/balance.json. They live
 * in the same list as all the animals (./animals.ts: births, old age, strays); here is what they are
 * about.
 *
 * A pack has a den away from the camp, a territory about it and hunger (`food`):
 *   - fed, it lies by the den and roams the territory, keeping off people (`avoids`) and the camp;
 *   - hungry, it hunts deer and hares: steals up, chases, springs; the kill feeds the pack for days. It
 *     leaves alone a species of which few are left (`sparePercent`);
 *   - starving on a winter night (in winter the hunt mostly fails) it comes to the camp and circles
 *     the light of the campfire. No beast ever steps into the circle of light (`isLit`). The fire goes
 *     out — the pack attacks; it burns — only one who strayed far into the dark alone is in danger.
 *     After that it leaves and keeps off people for a long time (`calmDays`).
 * The bear is a loner: feeds about the forest, sleeps through the winter, steps aside from people —
 * and now and then, met close by, does not (`temper`): it rears up, roars and charges.
 *
 * What the people do about it — ./alarm.ts.
 *
 * Cheap: a pack decides at the end of its plan, a beast — at the end of its action; ways are fields of
 * distances counted once per goal.
 */
import { DATA } from '../data/index.ts';
import type { AnimalSpecies } from '../data/tables.ts';
import { hurt } from './alarm.ts';
import {
  type Animal,
  animalLimit,
  bestStep,
  countAnimals,
  habitatOf,
  inCamp,
  isLastHope,
  isPredator,
  kill,
  pause,
  pieceAt,
  placeNear,
  setPlan,
  speciesOf,
  WILDS,
} from './animals.ts';
import { calendarAt, PHASE_START, TIME } from './calendar.ts';
import { emit } from './events.ts';
import { isBurning } from './fire.ts';
import { mapVersion } from './map.ts';
import type { Tile } from './path.ts';
import { chance, intRange } from './rng.ts';
import { isCarried, isTaken, type Sex, type Villager } from './villagers.ts';
import type { System, World } from './world.ts';

/**
 * What a pack is about: `den` — rests; `roam` — goes about its land; `hunt` — after its `prey`;
 * `feast` — eats it; `come` — goes to the camp; `prowl` — circles the light; `rear` — a bear warns
 * before it charges; `raid` — attacks people; `leave` — goes away, home.
 */
export type PackMode =
  | 'den'
  | 'roam'
  | 'hunt'
  | 'feast'
  | 'come'
  | 'prowl'
  | 'rear'
  | 'raid'
  | 'leave';

export interface Pack {
  /** Its group of ./animals.ts. */
  group: number;
  den: Tile;
  /** 0…100: at 0 it starves (it lives on: hunger makes it bold, not dead). */
  food: number;
  mode: PackMode;
  /** The tick the mode began, the tick it decides next. */
  since: number;
  until: number;
  /** Where it goes; what it is after: an animal (`hunt`), a villager (`raid`; 0 — anyone). */
  x: number;
  y: number;
  prey: number;
  /** The event of its meeting with people now (0 — none); keeps off people till tick `calm`. */
  seen: number;
  calm: number;
  /** Blows it dealt in this raid; since when the fire has been out before its eyes (0 — burns). */
  bites: number;
  dark: number;
  /** Which side of the camp it circles now: 0…15 of `ROSE`. */
  side: number;
}

/** What is left of a killed animal: lies on the ground for a while. */
export interface Remains {
  species: string;
  sex: Sex;
  young: boolean;
  x: number;
  y: number;
  facing: 'e' | 'w';
  tick: number;
}

export interface Predators {
  packs: Pack[];
  remains: Remains[];
}

export function createPredators(): Predators {
  return { packs: [], remains: [] };
}

const NUMBERS = DATA.balance.predators;
const DAY = TIME.ticksPerDay;
/** The modes in which it threatens people. */
const HOSTILE: ReadonlySet<PackMode> = new Set(['come', 'prowl', 'rear', 'raid']);
/** Sixteen directions round the camp (north first, clockwise); unit vectors. */
const ROSE = [
  [0, -1],
  [0.38, -0.92],
  [0.71, -0.71],
  [0.92, -0.38],
  [1, 0],
  [0.92, 0.38],
  [0.71, 0.71],
  [0.38, 0.92],
  [0, 1],
  [-0.38, 0.92],
  [-0.71, 0.71],
  [-0.92, 0.38],
  [-1, 0],
  [-0.92, -0.38],
  [-0.71, -0.71],
  [-0.38, -0.92],
] as const;
/** The circle of light is flat on the ground, as it is drawn (src/render/fire.ts). */
const FLAT = 1.5;
/** A pack looks about every so many ticks when people are near. */
const WATCH = 5;
/** How long a spring at the prey or a person lasts. */
const SPRING = 6;
/** A spring reaches a running person this many tiles off. */
const LUNGE = 2.9;

function predatorOf(species: AnimalSpecies): NonNullable<AnimalSpecies['predator']> {
  return species.predator!;
}

/** How far a tile is from the campfire by the measure of its light. */
export function lightDistance(world: World, x: number, y: number): number {
  const dx = x - world.camp.x;
  const dy = (y - world.camp.y) * FLAT;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Is the tile within the circle of light of the burning campfire: no beast enters it (GDD §9.2). */
export function isLit(world: World, x: number, y: number): boolean {
  return isBurning(world) && lightDistance(world, x, y) < NUMBERS.lightTiles;
}

export function packOf(world: World, animal: Animal): Pack | undefined {
  return world.predators.packs.find((pack) => pack.group === animal.group);
}

export function isHostile(pack: Pack): boolean {
  return HOSTILE.has(pack.mode);
}

/** The beasts that threaten people now, with their packs. */
export function threats(world: World): { beast: Animal; pack: Pack }[] {
  const packs = world.predators.packs.filter(isHostile);
  if (packs.length === 0) return [];
  const found: { beast: Animal; pack: Pack }[] = [];
  for (const beast of world.animals.list) {
    const pack = packs.find((one) => one.group === beast.group);
    if (pack) found.push({ beast, pack });
  }
  return found;
}

function apart(a: Tile, b: Tile): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// ── Dens and packs ─────────────────────────────────────────────────────────────────────────

/** A den: far from the camp, under trees, not beside another one. */
function denFor(world: World, species: AnimalSpecies, near: Tile): Tile {
  const rng = world.rng.predators;
  const land = habitatOf(world, 'land');
  const tiles = land.tiles[1] ?? [];
  let best = near;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < 40 && tiles.length > 0; i++) {
    const tile = tiles[intRange(rng, 0, tiles.length - 1)]!;
    if (inCamp(world, species.shy.camp, tile.x, tile.y)) continue;
    let trees = 0;
    for (let y = tile.y - 2; y <= tile.y + 2; y++) {
      for (let x = tile.x - 2; x <= tile.x + 2; x++) if (pieceAt(world, land, x, y) === 0) trees++;
    }
    let score = Math.min(26, apart(tile, world.camp)) + 0.5 * Math.min(trees, 10);
    for (const pack of world.predators.packs) if (apart(tile, pack.den) < 12) score -= 12;
    if (score > bestScore) {
      bestScore = score;
      best = tile;
    }
  }
  return { x: best.x, y: best.y };
}

/** Give every group of predators its pack, forget the packs that are gone. */
export function settlePacks(world: World): void {
  const { animals, predators, tick } = world;
  predators.packs = predators.packs.filter((pack) =>
    animals.groups.some((group) => group.id === pack.group),
  );
  for (const group of animals.groups) {
    if (!isPredator(group) || predators.packs.some((pack) => pack.group === group.id)) continue;
    const species = speciesOf(group);
    const den = denFor(world, species, { x: group.x, y: group.y });
    predators.packs.push({
      group: group.id,
      den,
      food: intRange(world.rng.predators, 50, 90),
      mode: 'den',
      since: tick,
      until: tick + intRange(world.rng.predators, 20, 120),
      x: den.x,
      y: den.y,
      prey: 0,
      seen: 0,
      calm: 0,
      bites: 0,
      dark: 0,
      side: 0,
    });
  }
}

/** Set the pack about something. */
function turnTo(world: World, pack: Pack, mode: PackMode, place: Tile, until: number): void {
  if (pack.mode !== mode) pack.since = world.tick;
  pack.mode = mode;
  pack.x = place.x;
  pack.y = place.y;
  pack.until = until;
  // The group keeps the place too: births and the herds of ./animals.ts go by it.
  const group = world.animals.groups.find((one) => one.id === pack.group);
  if (group) setPlan(group, 'graze', place, until);
}

/** Break off: away from people, home. */
export function withdraw(world: World, pack: Pack): void {
  const rng = world.rng.predators;
  if (pack.seen !== 0) {
    pack.calm = world.tick + NUMBERS.calmDays * DAY + intRange(rng, 0, 4 * DAY);
  }
  pack.seen = 0;
  pack.prey = 0;
  pack.dark = 0;
  pack.bites = 0;
  turnTo(world, pack, 'leave', pack.den, world.tick + 200);
}

// ── Ways ───────────────────────────────────────────────────────────────────────────────────

interface Field {
  steps: Uint16Array;
  used: number;
}

const FAR = 65535;
/** Fields of distances to the goals of the beasts now; follow from the state, not a part of it. */
const fields = new WeakMap<World, { version: number; known: Map<string, Field> }>();
/** So many goals are kept at once: a pack has a slot each round the camp. */
const FIELDS_KEPT = 12;
/** Scratch space of the search: nothing is kept in it. */
let queue = new Int32Array(0);

/** Steps to (x, y) from every tile; round the circle of light (`lit`), round the camp (`zone` > 0). */
function fieldTo(world: World, x: number, y: number, lit: boolean, zone: number): Uint16Array {
  const version = mapVersion(world.map);
  let kept = fields.get(world);
  if (!kept || kept.version !== version) {
    kept = { version, known: new Map() };
    fields.set(world, kept);
  }
  const key = `${x},${y},${lit ? 1 : 0},${zone}`;
  const found = kept.known.get(key);
  if (found) {
    found.used = world.tick;
    return found.steps;
  }
  const { width, height } = world.map;
  const size = width * height;
  let steps: Uint16Array | null = null;
  if (kept.known.size >= FIELDS_KEPT) {
    let oldest = '';
    let least = Number.POSITIVE_INFINITY;
    for (const [name, field] of kept.known) {
      if (field.used >= least) continue;
      least = field.used;
      oldest = name;
      steps = field.steps;
    }
    kept.known.delete(oldest);
  }
  if (steps?.length !== size) steps = new Uint16Array(size);
  steps.fill(FAR);
  const { piece } = habitatOf(world, 'land');
  if (queue.length < size) queue = new Int32Array(size);
  const cx = world.camp.x;
  const enter = (next: number, tx: number, ty: number, far: number) => {
    if (steps[next] !== FAR || piece[next] === 0) return;
    if (
      lit &&
      Math.abs(tx - cx) < NUMBERS.lightTiles &&
      lightDistance(world, tx, ty) < NUMBERS.lightTiles
    )
      return;
    if (zone > 0 && inCamp(world, zone, tx, ty)) return;
    steps[next] = far;
    queue[end++] = next;
  };
  steps[y * width + x] = 0;
  queue[0] = y * width + x;
  let end = 1;
  for (let at = 0; at < end; at++) {
    const index = queue[at]!;
    const tx = index % width;
    const ty = (index - tx) / width;
    const far = steps[index]! + 1;
    if (ty > 0) enter(index - width, tx, ty - 1, far);
    if (tx < width - 1) enter(index + 1, tx + 1, ty, far);
    if (ty < height - 1) enter(index + width, tx, ty + 1, far);
    if (tx > 0) enter(index - 1, tx - 1, ty, far);
  }
  kept.known.set(key, { steps, used: world.tick });
  return steps;
}

/** Off a tile no beast may be on: into the light it does not step, nor onto a person. */
function barred(world: World, x: number, y: number): boolean {
  return isLit(world, x, y) || isTaken(world, x, y);
}

/**
 * A step of `beast` towards a tile; false — it is within `near` steps of it. In the light (the fire
 * was lit while it was there) it runs out of it first. No way — it waits.
 */
function go(
  world: World,
  beast: Animal,
  to: Tile,
  near: number,
  gait: 'walk' | 'run' | 'stalk',
  zone = 0,
): boolean {
  const land = habitatOf(world, 'land');
  if (isLit(world, beast.x, beast.y)) {
    const out = (x: number, y: number) =>
      isTaken(world, x, y)
        ? -9
        : lightDistance(world, x, y) - lightDistance(world, beast.x, beast.y);
    if (!bestStep(world, beast, land, true, -1, out)) pause(world, beast, 'alert', 3);
    return true;
  }
  const { width } = world.map;
  const lit = isBurning(world);
  let steps = fieldTo(world, to.x, to.y, lit, zone);
  let here = steps[beast.y * width + beast.x]!;
  if (here === FAR && zone > 0) {
    steps = fieldTo(world, to.x, to.y, lit, 0);
    here = steps[beast.y * width + beast.x]!;
  }
  if (here <= near) return false;
  if (here !== FAR) {
    const went = bestStep(world, beast, land, gait === 'run', -2.5, (x, y) => {
      const there = steps[y * width + x]!;
      return there === FAR || barred(world, x, y) ? -9 : here - there;
    });
    if (went) {
      if (gait === 'stalk') beast.action = 'stalk';
      return true;
    }
  }
  pause(world, beast, 'alert', intRange(world.rng.predators, 4, 9));
  return true;
}

/** A step at a run straight towards what is close; false — something is in the way: round it (`go`). */
function closeIn(world: World, beast: Animal, to: Tile, far: number): boolean {
  if (isLit(world, beast.x, beast.y)) return false;
  return bestStep(world, beast, habitatOf(world, 'land'), true, 0.2, (x, y) =>
    barred(world, x, y) ? -9 : far - apart({ x, y }, to),
  );
}

/** A small step aside near the pack's place, so that they do not stand in a heap. */
function shift(world: World, beast: Animal, place: Tile, spread: number): boolean {
  const land = habitatOf(world, 'land');
  return bestStep(world, beast, land, false, -9, (x, y) => {
    if (Math.max(Math.abs(x - place.x), Math.abs(y - place.y)) > spread) return -9;
    if (barred(world, x, y)) return -9;
    return intRange(world.rng.predators, 0, 9);
  });
}

// ── What a pack is about ───────────────────────────────────────────────────────────────────

/** Is a hunt of this species allowed: enough of them are left? */
function plentiful(world: World, id: string): boolean {
  return countAnimals(world, id) * 100 >= animalLimit(world, id) * NUMBERS.sparePercent;
}

/** A herd at its smallest is left to breed (loners — hares — go by `plentiful` alone). */
function lastOfHerd(world: World, animal: Animal): boolean {
  const { group } = speciesOf(animal);
  if (group.max === 1) return false;
  let count = 0;
  for (const other of world.animals.list) if (other.group === animal.group) count += 1;
  return count <= group.min;
}

/** The animal to go after: the nearest within reach, away from the camp. */
function quarryFor(world: World, species: AnimalSpecies, from: Tile): Animal | null {
  const hunted = predatorOf(species).hunts.filter((id) => plentiful(world, id));
  let best: Animal | null = null;
  let least: number = NUMBERS.chaseTiles;
  for (const animal of world.animals.list) {
    if (!hunted.includes(animal.species)) continue;
    if (inCamp(world, species.shy.camp - 4, animal.toX, animal.toY)) continue;
    const far = apart(from, { x: animal.toX, y: animal.toY });
    if (far >= least || lastOfHerd(world, animal) || isLastHope(world, animal)) continue;
    best = animal;
    least = far;
  }
  return best;
}

/** What a pack does next, once its plan is over and it does not trouble people. */
function plan(world: World, pack: Pack, species: AnimalSpecies, lead: Animal): void {
  const rng = world.rng.predators;
  const { tick } = world;
  const { season, phase } = calendarAt(tick);
  const kind = predatorOf(species);
  const at = { x: lead.toX, y: lead.toY };
  if (kind.sleepsWinter && season === 'winter') {
    turnTo(world, pack, 'den', pack.den, tick + 200);
    return;
  }
  if (kind.hunts.length > 0 && pack.food < kind.huntsBelow && pack.mode !== 'hunt') {
    const prey = quarryFor(world, species, at);
    if (prey) {
      pack.prey = prey.id;
      turnTo(world, pack, 'hunt', { x: prey.toX, y: prey.toY }, tick + 2 * NUMBERS.chaseTicks);
      return;
    }
  }
  pack.prey = 0;
  // Wolves lie by day and go about at dusk and by night; the bear — the other way round.
  const dark = phase === 'night' || phase === 'dusk';
  const rests = kind.raids ? !dark : dark;
  if (rests && chance(rng, 0.75)) {
    turnTo(world, pack, 'den', pack.den, tick + intRange(rng, 90, 160));
    return;
  }
  const range = 2 * species.group.max + 6;
  const home = apart(at, pack.den) > 24 ? pack.den : at;
  turnTo(
    world,
    pack,
    'roam',
    placeNear(world, species, home, range),
    tick + intRange(rng, 70, 140),
  );
}

/**
 * The nearest person a beast could reach, not in arms, not under a roof (step 3.3: a beast does not go in
 * where people sleep); `only` — this one alone.
 */
function victimFor(world: World, from: Tile, only: number, reach: number): Villager | null {
  let best: Villager | null = null;
  let least = reach;
  for (const person of world.villagers.list) {
    if (isCarried(person) || person.inside !== null || (only !== 0 && person.id !== only)) continue;
    if (isLit(world, person.toX, person.toY)) continue;
    const far = apart(from, { x: person.toX, y: person.toY });
    if (far >= least) continue;
    best = person;
    least = far;
  }
  return best;
}

/** One who strayed into the dark far from the camp and from others, near the pack; null — none. */
function strayFor(world: World, from: Tile): Villager | null {
  const { campTiles, aloneTiles } = NUMBERS;
  const person = victimFor(world, from, 0, 9);
  if (!person || apart(person, world.camp) <= campTiles) return null;
  const alone = world.villagers.list.every(
    (other) => other === person || isCarried(other) || apart(other, person) > aloneTiles,
  );
  return alone ? person : null;
}

/** The slot of the `index`-th of `count` beasts round the light: outside it, near its edge. */
function slotFor(world: World, pack: Pack, index: number, count: number): Tile | null {
  const land = habitatOf(world, 'land');
  const turn = pack.side + 2 * index - (count - 1);
  const [ux, uy] = ROSE[((turn % 16) + 16) % 16]!;
  const { lightTiles, ringTiles } = NUMBERS;
  for (let far = 0.7 + (index % 2) * 0.6; far <= ringTiles + 3; far += 0.5) {
    const x = Math.round(world.camp.x + ux * (lightTiles + far));
    const y = Math.round(world.camp.y + (uy * (lightTiles + far)) / FLAT);
    if (pieceAt(world, land, x, y) === 0 || lightDistance(world, x, y) < lightTiles) continue;
    return { x, y };
  }
  return null;
}

/** The side of `ROSE` a tile is on, seen from the camp. */
function sideOf(world: World, at: Tile): number {
  let best = 0;
  let most = Number.NEGATIVE_INFINITY;
  ROSE.forEach(([ux, uy], i) => {
    const along = ux * (at.x - world.camp.x) + uy * (at.y - world.camp.y);
    if (along <= most) return;
    best = i;
    most = along;
  });
  return best;
}

/** The meeting begins: the journal knows, the people see it (./alarm.ts). */
function announce(world: World, pack: Pack, lead: Animal, count: number, person: number): void {
  if (pack.seen !== 0) return;
  const event = emit(
    world,
    {
      type: 'beasts_came',
      species: lead.species,
      count,
      villager: person,
      lit: isBurning(world),
      x: lead.toX,
      y: lead.toY,
    },
    { kind: 'rule', rule: person === 0 ? 'hunger' : 'wilds' },
  );
  pack.seen = event.id;
}

/** A pack that troubles people looks about: comes, circles, attacks, leaves. */
function press(world: World, pack: Pack, species: AnimalSpecies, members: readonly Animal[]): void {
  const rng = world.rng.predators;
  const { tick } = world;
  const lead = members[0]!;
  const from = { x: lead.toX, y: lead.toY };
  const kind = predatorOf(species);
  const spent = tick - pack.since;
  if (pack.mode === 'raid') {
    // Lit again — it is over; enough blows, too long, nobody left in reach — too.
    const lit = pack.prey === 0 && isBurning(world);
    const gone = members.every((one) => !victimFor(world, one, pack.prey, 12));
    if (lit || gone || pack.bites >= kind.bites || spent >= NUMBERS.raidTicks) {
      withdraw(world, pack);
    } else pack.until = tick + WATCH;
    return;
  }
  if (pack.mode === 'rear') {
    if (spent < 16) {
      pack.until = tick + WATCH;
      return;
    }
    // Warned enough: the one who did not run far is charged.
    if (victimFor(world, from, pack.prey, 7)) turnTo(world, pack, 'raid', from, tick + WATCH);
    else withdraw(world, pack);
    return;
  }
  if (tick % DAY < SETS_OFF) {
    withdraw(world, pack);
    return;
  }
  const stray = members.map((one) => strayFor(world, one)).find((one) => one !== null);
  if (stray) {
    pack.prey = stray.id;
    announce(world, pack, lead, members.length, stray.id);
    turnTo(world, pack, 'raid', { x: stray.toX, y: stray.toY }, tick + WATCH);
    return;
  }
  if (pack.mode === 'come') {
    const { lightTiles, ringTiles } = NUMBERS;
    const near = members.filter(
      (one) => lightDistance(world, one.toX, one.toY) < lightTiles + ringTiles + 1,
    );
    if (near.length * 2 >= members.length) {
      announce(world, pack, near[0]!, members.length, 0);
      turnTo(world, pack, 'prowl', world.camp, tick + 10);
    } else pack.until = tick + 10;
    return;
  }
  // Prowling.
  pack.until = tick + WATCH;
  if (isBurning(world)) pack.dark = 0;
  else if (pack.dark === 0) pack.dark = tick;
  if (pack.dark !== 0 && tick - pack.dark >= NUMBERS.darkTicks) {
    pack.prey = 0;
    turnTo(world, pack, 'raid', world.camp, tick + WATCH);
  } else if (spent >= NUMBERS.prowlTicks) {
    withdraw(world, pack);
  } else if (chance(rng, 0.05)) {
    pack.side = (pack.side + (chance(rng, 0.5) ? 1 : 15)) % 16;
  }
}

/** Fed or not, a pack about its own business steps aside from people — a bear not always. */
function shun(world: World, pack: Pack, species: AnimalSpecies, members: readonly Animal[]): void {
  const kind = predatorOf(species);
  if (kind.sleepsWinter && calendarAt(world.tick).season === 'winter') return;
  for (const beast of members) {
    const person = victimFor(world, { x: beast.toX, y: beast.toY }, 0, kind.avoids);
    if (!person) continue;
    const rng = world.rng.predators;
    const early = world.villagers.list.length < DATA.balance.danger.wardPeople ? 0.5 : 1;
    if (
      kind.temper > 0 &&
      world.tick >= pack.calm &&
      person.action.kind !== 'sleep' &&
      chance(rng, (kind.temper / 100) * early)
    ) {
      pack.prey = person.id;
      announce(world, pack, beast, 1, person.id);
      turnTo(world, pack, 'rear', { x: person.toX, y: person.toY }, world.tick + WATCH);
      beast.until = Math.min(beast.until, world.tick + 1);
      return;
    }
    pack.prey = 0;
    const place = placeNear(world, species, pack.den, 9);
    turnTo(world, pack, 'leave', place, world.tick + 60);
    for (const one of members) if (!isMoving(one)) one.until = Math.min(one.until, world.tick + 1);
    return;
  }
}

function isMoving(beast: Animal): boolean {
  return beast.toX !== beast.x || beast.toY !== beast.y;
}

// ── One beast ──────────────────────────────────────────────────────────────────────────────

function look(beast: Animal, at: Tile): void {
  if (at.x !== beast.x) beast.facing = at.x > beast.x ? 'e' : 'w';
}

function spring(world: World, beast: Animal, at: Tile): void {
  look(beast, at);
  pause(world, beast, 'attack', SPRING);
}

function isBeside(beast: Animal, x: number, y: number): boolean {
  return Math.max(Math.abs(beast.x - x), Math.abs(beast.y - y)) <= 1;
}

/** A spring at an animal: did it get it? */
function pounce(world: World, pack: Pack, species: AnimalSpecies, prey: Animal): boolean {
  const kind = predatorOf(species);
  const luck = calendarAt(world.tick).season === 'winter' ? NUMBERS.winterLuck : 1;
  if (!chance(world.rng.predators, (kind.kill / 100) * luck)) return false;
  layRemains(world, prey);
  kill(world, prey, WILDS, 'eaten');
  // A hare is a mouthful of a deer.
  const share = speciesOf(prey).group.max === 1 ? 0.4 : 1;
  pack.food = Math.min(100, pack.food + kind.meal * share);
  pack.prey = 0;
  const place = { x: prey.toX, y: prey.toY };
  turnTo(world, pack, 'feast', place, world.tick + Math.round(NUMBERS.feastTicks * share));
  return true;
}

/** What is left of an animal lies where it fell. */
export function layRemains(world: World, animal: Animal): void {
  world.predators.remains.push({
    species: animal.species,
    sex: animal.sex,
    young: world.tick - animal.born < TIME.ticksPerDay * 12,
    x: animal.toX,
    y: animal.toY,
    facing: animal.facing === 'w' ? 'w' : 'e',
    tick: world.tick,
  });
}

/** The spring at a person is over: a blow, or a miss. */
function maul(world: World, pack: Pack, species: AnimalSpecies, beast: Animal): void {
  const { bite } = predatorOf(species);
  const rng = world.rng.predators;
  const person = victimFor(world, beast, pack.prey, LUNGE);
  if (!person || !chance(rng, bite.chance / 100)) return;
  pack.bites += 1;
  hurt(world, person, intRange(rng, bite.min, bite.max), species, pack.seen);
}

/** A beast whose action is over does the next small thing of what its pack is about. */
function act(world: World, pack: Pack, beast: Animal, index: number, count: number): void {
  const rng = world.rng.predators;
  const species = speciesOf(beast);
  const { tick } = world;
  const place = { x: pack.x, y: pack.y };
  if (beast.action === 'attack' && pack.mode === 'raid') {
    maul(world, pack, species, beast);
    pause(world, beast, 'alert', intRange(rng, 10, 18));
    return;
  }
  switch (pack.mode) {
    case 'den': {
      if (go(world, beast, place, species.spread - 1, 'walk', species.shy.camp)) return;
      if (chance(rng, 0.5)) beast.facing = beast.facing === 'e' ? 'w' : 'e';
      pause(world, beast, 'lie', Math.max(20, pack.until - tick) + intRange(rng, 0, 20));
      return;
    }
    case 'roam': {
      if (go(world, beast, place, species.spread, 'walk', species.shy.camp)) return;
      const mood = intRange(rng, 0, 99);
      if (mood < 30 && shift(world, beast, place, species.spread)) return;
      const night = calendarAt(tick).phase === 'night';
      if (species.predator!.hunts.length === 0) pause(world, beast, 'eat', intRange(rng, 30, 70));
      else if (night && mood > 90) pause(world, beast, 'howl', 24);
      else pause(world, beast, mood > 60 ? 'alert' : 'stand', intRange(rng, 15, 40));
      return;
    }
    case 'hunt': {
      const prey = world.animals.list.find((one) => one.id === pack.prey);
      if (!prey) {
        pack.until = tick;
        pause(world, beast, 'stand', 4);
        return;
      }
      const at = { x: prey.toX, y: prey.toY };
      if (isBeside(beast, at.x, at.y)) {
        look(beast, at);
        const got = pounce(world, pack, species, prey);
        pause(world, beast, 'attack', got ? SPRING : SPRING / 2);
        return;
      }
      const far = apart(beast, at);
      const gait = far > 14 ? 'walk' : far > 7 ? 'stalk' : 'run';
      // From afar the pack follows the trail, not each step of the prey: the way is found less often.
      if (far > 7) {
        if (apart(place, at) > 4) {
          pack.x = at.x;
          pack.y = at.y;
        }
        if (go(world, beast, { x: pack.x, y: pack.y }, 0, gait)) return;
      } else if (closeIn(world, beast, at, far)) return;
      go(world, beast, at, 0, gait);
      return;
    }
    case 'feast': {
      if (go(world, beast, place, 1, 'walk')) return;
      look(beast, place);
      pause(world, beast, 'eat', Math.max(10, pack.until - tick) + intRange(rng, 0, 10));
      return;
    }
    case 'come':
    case 'prowl': {
      const slot = slotFor(world, pack, index, count);
      const gait = pack.mode === 'prowl' ? 'stalk' : 'walk';
      if (slot && go(world, beast, slot, 0, gait)) return;
      look(beast, world.camp);
      const mood = intRange(rng, 0, 99);
      if (mood < 18) pause(world, beast, 'howl', 24);
      else pause(world, beast, mood < 75 ? 'alert' : 'stand', intRange(rng, 10, 22));
      return;
    }
    case 'rear': {
      look(beast, place);
      pause(world, beast, 'howl', 16);
      return;
    }
    case 'raid': {
      const person = victimFor(world, beast, pack.prey, 14);
      if (!person) {
        pause(world, beast, 'alert', 6);
        return;
      }
      const at = { x: person.toX, y: person.toY };
      if (isBeside(beast, at.x, at.y)) spring(world, beast, at);
      else go(world, beast, at, 0, 'run');
      return;
    }
    case 'leave': {
      const hurry = tick - pack.since < 50;
      if (go(world, beast, place, species.spread, hurry ? 'run' : 'walk')) return;
      pause(world, beast, 'alert', intRange(rng, 10, 25));
      return;
    }
  }
}

// ── The system ─────────────────────────────────────────────────────────────────────────────

/** At dusk a starving pack may set off for the camp: a far one is there in the dead of night. */
const SETS_OFF = PHASE_START.dusk + 15;

function setsOff(world: World, pack: Pack, species: AnimalSpecies, lead: Animal): boolean {
  const { season, year } = calendarAt(world.tick);
  if (!predatorOf(species).raids || season !== 'winter' || year < NUMBERS.fromYear) return false;
  if (pack.food >= NUMBERS.hungry || world.tick < pack.calm) return false;
  if (!chance(world.rng.predators, NUMBERS.visitChance / 100)) return false;
  sendToCamp(world, pack, lead);
  return true;
}

/** The pack goes to the camp (a starving one on a winter night; tests and debug — any). */
export function sendToCamp(world: World, pack: Pack, lead: Animal): void {
  pack.side = sideOf(world, { x: lead.toX, y: lead.toY });
  pack.seen = 0;
  pack.bites = 0;
  pack.dark = 0;
  turnTo(world, pack, 'come', world.camp, world.tick + 10);
  for (const beast of world.animals.list) {
    if (beast.group === pack.group && !isMoving(beast)) beast.until = world.tick;
  }
}

export const predatorsSystem: System = {
  id: 'predators',
  step(world) {
    const { predators, tick } = world;
    if (tick % DAY === 0) {
      settlePacks(world);
      predators.remains = predators.remains.filter((one) => tick - one.tick < NUMBERS.remainsTicks);
    }
    if (predators.packs.length === 0) return;
    let dead = false;
    for (const pack of predators.packs) {
      let lead: Animal | null = null;
      let due = pack.until <= tick || tick % WATCH === 0 || tick % DAY === SETS_OFF;
      for (const animal of world.animals.list) {
        if (animal.group !== pack.group) continue;
        lead ??= animal;
        due ||= animal.until <= tick;
      }
      if (!lead) {
        dead = true;
        continue;
      }
      const species = speciesOf(lead);
      pack.food = Math.max(0, pack.food - 100 / (predatorOf(species).hungerDays * DAY));
      // Most of the time nobody of the pack has anything to decide.
      if (!due) continue;
      const members = world.animals.list.filter((animal) => animal.group === pack.group);
      if (isHostile(pack)) {
        if (pack.until <= tick) press(world, pack, species, members);
      } else {
        if (tick % DAY === SETS_OFF) setsOff(world, pack, species, lead);
        if (!isHostile(pack)) {
          if (tick % WATCH === 0 && pack.mode !== 'leave') shun(world, pack, species, members);
          if (pack.until <= tick) plan(world, pack, species, lead);
        }
      }
      members.forEach((beast, index) => {
        if (beast.until > tick) return;
        beast.x = beast.toX;
        beast.y = beast.toY;
        act(world, pack, beast, index, members.length);
      });
    }
    if (dead) settlePacks(world);
  },
};
