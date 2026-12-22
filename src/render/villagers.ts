/**
 * How a villager looks on the map (step 1.3): which sprite, recoloured how, where its feet are,
 * which animation and frame — pure functions of the villager, the interpolation `alpha` and the
 * presentation time (docs/ART.md, «Жители»).
 *
 *   - Sprite `man` or `woman` (16×24, ADR-033); skin and hair — palette swaps of `skin_light` and
 *     `hair_brown` to the ramps of the variants its genes show (step 2.5, data/looks.json `ramp`).
 *   - Position: between the previous and the current tick by `alpha` (GameLoop.alpha), so the
 *     walk is smooth whatever the frame rate; the feet stand where an object's anchor would
 *     (the middle of the tile, 3 px above its lower edge), in whole pixels.
 *   - Walking: the frame of the eight-frame walk is picked by the distance walked, not by the
 *     clock: one frame per `strideTiles` (a quarter of a tile — at the pace of the sprite's 100 ms
 *     frames at ×1), so at ×20 the legs keep pace with the ground and on pause they stop
 *     mid-stride (BACKLOG, 0.4).
 *   - Standing: the breathing `idle_*`, each villager with its own phase.
 *   - Sitting by the fire (step 1.9): `sit_e` / `sit_w`, facing it, breathing.
 *   - Talking (step 2.2): the one whose turn it is gestures — `talk_*` standing, `sit_talk_*` sitting
 *     at the fire; the listener stands (`idle_*`) or sits (`sit_*`) still. `tick` picks the turn.
 *   - Asleep (step 1.5): `man_asleep` / `woman_asleep` — lying on the ground, breathing slowly; the
 *     same swaps. A bubble of sleep floats over the head (./mapRenderer.ts, `drawSigns`).
 *   - Carrying (step 1.7): arms raised — `carry_*` walking, `hold_*` standing (ADR-033) — and the
 *     load's look on the hands (./items.ts `loadLook`); walking, it sinks with the hands on the low
 *     frames of the walk (../art/people.ts `walkBob`), so the bundle bobs with the steps.
 *   - Actions (step 1.12, `animationOf`): each action has its pose (`ACTION_ANIMATION`) — squats to
 *     pick up, put down and take wood (`crouch_*`), picks from a bush (`gather_*`), eats at it
 *     (`eat_*`), eats from the store squatting (`munch_*`), drinks squatting at the water
 *     (`drink_*`), lights the fire with a drill (`kindle_*`), feeds it (`stoke_*`); sits facing any
 *     way (`sit_*`); standing cold — shivers, arms hugging the body (`shiver_*`); standing sleepy —
 *     yawns and stretches (`yawn_*`); hungry — trudges, a hand on the belly (`trudge_*`; the
 *     simulation slows it down too). Squatting, the load is not drawn overhead (it is at the hands).
 *   - The dead (step 2.8): one taking up a body or laying it in the earth squats (`crouch_*`); one
 *     carrying it holds it overhead like a load (`carry_*`, `hold_*` — the shroud, `shroudOf`); one at
 *     a funeral or a grave stands with the head bowed, hands folded (`mourn_*`).
 *   - A woman with child (step 2.3): `woman_pregnant` once it shows (../sim/family.ts
 *     `showsPregnancy`). An infant in a sling (`slingOf`): the bundle `infant` over the carrier's
 *     chest, lower when it squats or sits, in front of the chest in profile; from the back — the
 *     strap; beside a sleeper — lying on the ground. The infant itself is not drawn as a person.
 *   - Its own things (step 3.1, ./gear.ts): the basket on the back — with what it carries in it, the
 *     arms down —, the tool in the hand, the work under the hands of one making a thing (`knap_*`,
 *     `weave_*`) are overlays drawn under (`under`) and over (`over`) the figure.
 *   - Depth: like an object's (anchor y), a little in front of the low flowers and grass of its
 *     own tile (they stand up to 2 px lower), never in front of anything of the row below.
 */
import type { PaletteSwap } from '../art/palette.ts';
import { WALK_FRAMES, walkBob } from '../art/people.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import type { BuildWork } from '../data/buildTables.ts';
import { type LifeStage, showsPregnancy, stageOf } from '../sim/family.ts';
import { lookOf } from '../sim/genetics.ts';
import { isShivering } from '../sim/needs.ts';
import { isSpeaking } from '../sim/social.ts';
import type { Villager, VillagerAction } from '../sim/villagers.ts';
import { isTrudging, positionOf } from '../sim/villagers.ts';
import { craftPose, inBasket, NO_OVERLAYS, type Overlay, overlaysOf } from './gear.ts';
import type { LoadLook } from './items.ts';

/** The sprite's own skin and hair ramps: recoloured to the ramps of the villager's genes. */
export const SKIN_BASE = 'skin_light';
export const HAIR_BASE = 'hair_brown';

/** Where on its tile a villager's feet are: as an object's anchor (./mapRenderer.ts). */
export const FEET = { x: TILE_SIZE / 2, y: TILE_SIZE - 3 } as const;
/** Depth in front of the low decorations of the villager's own tile (shifted ≤ 2 px down). */
export const DEPTH_AHEAD = 2.5;

/**
 * Sprites of a villager: standing and walking, or asleep on the ground (step 1.5); a woman with
 * child (step 2.3) — rounded.
 */
export type VillagerSprite =
  | 'man'
  | 'woman'
  | 'woman_pregnant'
  | 'boy'
  | 'girl'
  | 'teen_boy'
  | 'teen_girl'
  | 'elder_man'
  | 'elder_woman'
  | 'man_asleep'
  | 'woman_asleep'
  | 'boy_asleep'
  | 'girl_asleep'
  | 'teen_boy_asleep'
  | 'teen_girl_asleep'
  | 'infant';

/**
 * An infant in a sling on its carrier (step 2.3): the sprite `infant`, its animation (`sling_*` by
 * the way the carrier faces, `lying` — beside one asleep), its anchor and the infant's own colours.
 */
export interface SlingPose {
  readonly animation: string;
  readonly x: number;
  readonly y: number;
  readonly swap: PaletteSwap;
}

export interface VillagerPose {
  readonly id: number;
  readonly sprite: VillagerSprite;
  readonly swap: PaletteSwap;
  /** The feet (sprite anchor), whole world pixels. */
  readonly x: number;
  readonly y: number;
  readonly animation: string;
  /** Walking: the frame by distance; standing: null — the animation runs by time. */
  readonly frame: number | null;
  /** Standing: shift of the breathing clock, ms. */
  readonly phase: number;
  /** Drawing order among the objects (compare with their anchor y). */
  readonly depth: number;
  readonly walking: boolean;
  /** Asleep (step 1.5): lying, with a bubble of sleep over the head. */
  readonly asleep: boolean;
  /** How high the head's top is above the feet, px: a bubble floats over it (step 1.12). */
  readonly top: number;
  /** What it carries (step 1.7): the load's sprite and its anchor on the raised hands; or null. */
  readonly load: {
    readonly sprite: string;
    readonly x: number;
    readonly y: number;
  } | null;
  /** The infant it carries in a sling (step 2.3), drawn over it; or null. */
  readonly sling: SlingPose | null;
  /** Its own things (step 3.1): drawn before the figure and after it. */
  readonly under: readonly Overlay[];
  readonly over: readonly Overlay[];
}

export function spriteOf(villager: Villager): 'man' | 'woman' {
  return villager.sex === 'male' ? 'man' : 'woman';
}

/** The palette swap for the villager's skin and hair (none for the sprite's own colours). */
export function swapOf(villager: Pick<Villager, 'genes' | 'born'>, tick?: number): PaletteSwap {
  const swap: Record<string, string> = {};
  const skin = lookOf(villager.genes, 'skin').ramp ?? SKIN_BASE;
  const hair = lookOf(villager.genes, 'hair').ramp ?? HAIR_BASE;
  if (skin !== SKIN_BASE) swap[SKIN_BASE] = skin;
  if (tick !== undefined && stageOf(villager, tick) === 'elder') {
    // Elders (50+, GDD §4.3) have grey/silver hair (the `bone` ramp).
    swap[HAIR_BASE] = 'bone';
  } else if (hair !== HAIR_BASE) {
    swap[HAIR_BASE] = hair;
  }
  return swap;
}

/** Frame of the walking cycle after `walked` tiles, one frame per `strideTiles`. */
export function walkFrame(walked: number, strideTiles: number): number {
  return Math.floor(walked / strideTiles + 1e-9) % WALK_FRAMES;
}

/**
 * How far one frame of walking carries a villager, tiles: the sprite's walking frame lasts
 * `frameMs` at ×1, and a tile takes `walkTicksPerTile` ticks of `1000 / ticksPerSecond` ms.
 */
export function strideOf(
  frameMs: number,
  walkTicksPerTile: number,
  ticksPerSecond: number,
): number {
  return (frameMs * ticksPerSecond) / (walkTicksPerTile * 1000);
}

/** The pose of each action done standing on its place (step 1.12); the rest stand, walk or sleep. */
export const ACTION_ANIMATION = {
  eat: 'eat',
  eat_stored: 'munch',
  pick: 'gather',
  drink: 'drink',
  pick_up: 'crouch',
  put_down: 'crouch',
  take: 'crouch',
  kindle: 'kindle',
  stoke: 'stoke',
  sit: 'sit',
  play: 'play',
  feed: 'crouch',
  lift: 'crouch',
  bury: 'crouch',
  mourn: 'mourn',
  collect: 'gather',
  equip: 'crouch',
  // Step 3.3: cutting a tree down, putting the load by the plot (the work itself — `buildPose`).
  fell: 'chop',
  unload: 'crouch',
  // Step 3.9: what one does when a beast is near.
  cower: 'cower',
  guard: 'guard',
  strike: 'strike',
} as const satisfies Partial<Record<VillagerAction['kind'], string>>;

/**
 * Work on a building by its stage (step 3.3): pegs are driven in (a teen presses them with both hands),
 * grass is pulled out, poles are lashed and boughs laid with raised hands.
 */
export function buildPose(stage: BuildWork, age: LifeStage): string {
  if (stage === 'marking') return age === 'teen' ? 'crouch' : 'knap';
  if (stage === 'clearing') return 'gather';
  return 'build';
}

/**
 * The shroud of one who died (step 2.8): a grown body — `shroud`; a child's (under 8 at its death) —
 * `shroud_small`.
 */
export function shroudOf(dead: Pick<Villager, 'born'> & { died: number }): string {
  const stage = stageOf(dead, dead.died);
  return stage === 'infant' || stage === 'child' ? 'shroud_small' : 'shroud';
}

/** Poses low to the ground: the load is at the hands, not overhead; the head is lower. */
const SQUATTING: ReadonlySet<string> = new Set([
  ...['crouch', 'munch', 'drink', 'kindle', 'stoke', 'knap', 'weave', 'cower'],
]);
/** How high the head's top is above the feet in a pose, px (bubbles float over it). */
const TOP: Readonly<Record<string, number>> = {
  sit: 19,
  sit_talk: 19,
  crouch: 20,
  munch: 20,
  drink: 20,
  knap: 20,
  weave: 20,
  cower: 19,
};
const STANDING_TOP = 24;
/**
 * Where an infant in a sling sits on its carrier (step 2.3): the bundle's anchor (its bottom
 * middle) above the carrier's feet, px — on the chest standing; lower squatting and sitting (the
 * body is lower by as much as the head); in profile in front of the chest, a pixel out of it.
 */
const SLING = { chest: 7, side: 4 } as const;
/** Beside one asleep the infant lies on the ground, in front of the chest (px from the feet). */
const LYING = { x: -3, y: 3 } as const;
/** A load overhead reaches this far above its anchor (a bundle 6 px, an item's icon up to 10). */
const LOAD_TOP = 10;
/** Below this much sleep a villager standing idle yawns and stretches (step 1.12). */
export const SLEEPY_POINTS = 35;

/**
 * The animation of an awake villager (its name without the direction): walking — with a load arms
 * up, hungry — trudging; an action's own pose; standing — cold: shivering, sleepy: yawning, with a
 * load: holding it overhead.
 */
export function animationOf(
  villager: Villager,
  walking: boolean,
  loaded: boolean,
  tick = 0,
): string {
  if (walking) return loaded ? 'carry' : isTrudging(villager) ? 'trudge' : 'walk';
  const kind = villager.action.kind;
  // Talking (step 2.2): the speaker gestures, the listener stands or sits still.
  if (kind === 'talk') {
    const seated = villager.action.seated;
    if (isSpeaking(villager, tick)) return seated ? 'sit_talk' : 'talk';
    return seated ? 'sit' : 'idle';
  }
  if (kind === 'craft') return craftPose(villager.action.recipe);
  if (kind === 'build') return buildPose(villager.action.stage, stageOf(villager, tick));
  if (kind in ACTION_ANIMATION) return ACTION_ANIMATION[kind as keyof typeof ACTION_ANIMATION];
  if (loaded) return 'hold';
  if (isShivering(villager.needs.warmth)) return 'shiver';
  if (villager.needs.sleep < SLEEPY_POINTS) return 'yawn';
  return 'idle';
}

/**
 * The sprite of an awake villager: a woman whose pregnancy shows (step 2.3) — rounded.
 */
export function bodyOf(villager: Villager, tick: number): VillagerSprite {
  if (villager.sex === 'female' && showsPregnancy(villager, tick)) {
    const stage = stageOf(villager, tick);
    if (stage === 'adult') return 'woman_pregnant';
  }
  return standingOf(villager, tick);
}

/** The standing sprite by sex and life stage at `tick` (step 2.4; an infant has none — the adult's). */
export function standingOf(villager: Pick<Villager, 'sex' | 'born'>, tick: number): VillagerSprite {
  const stage = stageOf(villager, tick);
  const male = villager.sex === 'male';
  if (stage === 'child') return male ? 'boy' : 'girl';
  if (stage === 'teen') return male ? 'teen_boy' : 'teen_girl';
  if (stage === 'elder') return male ? 'elder_man' : 'elder_woman';
  return male ? 'man' : 'woman';
}

/** The sprite of a sleeping villager by life stage and sex. */
export function asleepOf(villager: Villager, tick: number): VillagerSprite {
  const stage = stageOf(villager, tick);
  if (stage === 'child') return villager.sex === 'male' ? 'boy_asleep' : 'girl_asleep';
  if (stage === 'teen') return villager.sex === 'male' ? 'teen_boy_asleep' : 'teen_girl_asleep';
  return `${spriteOf(villager)}_asleep`;
}

/** Standing head height above feet by life stage (for thought bubbles). */
function stageTop(villager: Villager, tick: number): number {
  const stage = stageOf(villager, tick);
  if (stage === 'child') return 17;
  if (stage === 'teen') return 20;
  if (stage === 'elder') return 22;
  return STANDING_TOP;
}

/** Downward pixel shift for overhead loads so bundles rest on shorter stages' raised hands. */
function loadShift(villager: Villager, tick: number): number {
  const stage = stageOf(villager, tick);
  if (stage === 'child') return 5;
  if (stage === 'teen') return 3;
  if (stage === 'elder') return 2;
  return 0;
}

/**
 * Where the infant `infant` carried by one in pose `pose` (facing `facing`, feet at (x, y), `bob` —
 * the walk's) is drawn (step 2.3): on the chest by the pose's height, in front of it in profile;
 * from the back only the strap shows; beside one asleep — lying on the ground.
 */
export function slingOf(
  infant: Villager,
  pose: string,
  facing: VillagerPose['animation'],
  asleep: boolean,
  x: number,
  y: number,
  bob: number,
): SlingPose {
  const swap = swapOf(infant);
  if (asleep) return { animation: 'lying', x: x + LYING.x, y: y + LYING.y, swap };
  const top = TOP[pose] ?? STANDING_TOP;
  const lower = STANDING_TOP - top;
  const side = facing === 'e' ? SLING.side : facing === 'w' ? -SLING.side : 0;
  return { animation: `sling_${facing}`, x: x + side, y: y - SLING.chest + lower + bob, swap };
}

/**
 * Where (between the last two ticks, by `alpha`) and how a villager is drawn; `load` — how what it
 * carries looks (./items.ts `loadLook`), if anything; `infant` — the infant it carries in a sling
 * (step 2.3), if any.
 */
export function villagerPose(
  villager: Villager,
  alpha: number,
  strideTiles: number,
  load: LoadLook | null = null,
  tick = 0,
  infant: Villager | null = null,
): VillagerPose {
  const now = positionOf(villager);
  const x = villager.prevX + (now.x - villager.prevX) * alpha;
  const y = villager.prevY + (now.y - villager.prevY) * alpha;
  const walking = now.x !== villager.prevX || now.y !== villager.prevY;
  const asleep = villager.action.kind === 'sleep' && !walking;
  const feetY = Math.round(y * TILE_SIZE + FEET.y);
  // The distance at the drawn moment: the last tick's way is covered by alpha.
  const lastStep = Math.hypot(now.x - villager.prevX, now.y - villager.prevY);
  const walked = Math.max(0, villager.walked - (1 - alpha) * lastStep);
  const frame = walking ? walkFrame(walked, strideTiles) : null;
  const feetX = Math.round(x * TILE_SIZE + FEET.x);
  // On the low frames of the walk the body is a pixel lower, and the hands with the load.
  const bob = frame !== null ? walkBob(frame) : 0;
  if (villager.action.kind === 'carried') {
    // An infant no one carries (step 2.3: no adult is left) lies on the ground where it was.
    return {
      id: villager.id,
      sprite: 'infant',
      swap: swapOf(villager),
      x: feetX,
      y: feetY,
      animation: 'lying',
      frame: 0,
      phase: 0,
      depth: feetY + DEPTH_AHEAD,
      walking: false,
      asleep: false,
      top: 4,
      load: null,
      sling: null,
      ...NO_OVERLAYS,
    };
  }
  // What lies in the basket is not overhead (step 3.1).
  const overhead = load !== null && !inBasket(villager);
  const pose = asleep ? 'idle' : animationOf(villager, walking, overhead, tick);
  const loaded = overhead && !asleep && !SQUATTING.has(pose);
  const body = bodyOf(villager, tick);
  const safePose = pose === 'play' && body !== 'boy' && body !== 'girl' ? 'idle' : pose;
  const standTop = stageTop(villager, tick);
  const poseTop = TOP[safePose] !== undefined ? Math.min(TOP[safePose]!, standTop) : standTop;
  const things = asleep
    ? NO_OVERLAYS
    : overlaysOf(villager, {
        pose: safePose,
        facing: villager.facing,
        x: feetX,
        y: feetY,
        frame,
        top: poseTop,
        elder: stageOf(villager, tick) === 'elder',
        sling: infant !== null,
      });
  const loadY = load ? load.y + loadShift(villager, tick) : 0;
  return {
    id: villager.id,
    sprite: asleep ? asleepOf(villager, tick) : body,
    swap: swapOf(villager, tick),
    x: feetX,
    y: feetY,
    animation: asleep ? 'idle' : `${safePose}_${villager.facing}`,
    frame,
    phase: (villager.id * 617) % 1600,
    depth: feetY + DEPTH_AHEAD,
    walking,
    asleep,
    top: asleep ? 0 : Math.max(poseTop, loaded ? LOAD_TOP - loadY : 0),
    load: loaded ? { sprite: load.sprite, x: feetX, y: feetY + loadY + bob } : null,
    sling: infant ? slingOf(infant, safePose, villager.facing, asleep, feetX, feetY, bob) : null,
    under: things.under,
    over: things.over,
  };
}
