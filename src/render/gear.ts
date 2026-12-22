/**
 * How a villager's own things look on it (step 3.1, docs/ART.md, «Вещи на жителе»): overlays drawn
 * under and over its figure — pure functions of the villager and its pose.
 *
 *   - The basket on the back (`worn_basket`): over the figure from the back and in profile, behind
 *     the shoulders from the front, lower when the wearer squats, bobbing with the steps. What fits
 *     into it (everything but armfuls carried overhead, data/resources.json `carry`) peeks out of it.
 *   - One tool in the hand (`held_axe`, `held_knife`, `held_spear`), swinging with the walk: the one
 *     that serves what its owner is doing, else the most telling one — a spear, an axe, a knife. The
 *     hands busy with anything else — no tool is seen (it is at the belt).
 *   - Before a beast (step 3.9) — the spear levelled and thrust with the arms (`guard_*`, `strike_*`); a
 *     wound — a bandage round the head (`bandage`).
 *   - What is being made (`craft_knap`, `craft_weave`, `craft_whittle`), frame by frame with the
 *     figure's own animation; from the back only the elbows move.
 */
import { walkBob } from '../art/people.ts';
import { DATA } from '../data/index.ts';
import type { Facing, Villager } from '../sim/villagers.ts';

/** A sprite drawn with a figure: by the figure's own clock (`frame` null) or at one frame. */
export interface Overlay {
  readonly sprite: string;
  readonly animation: string;
  /** The sprite's anchor, whole world pixels. */
  readonly x: number;
  readonly y: number;
  readonly frame: number | null;
}

export interface Overlays {
  readonly under: readonly Overlay[];
  readonly over: readonly Overlay[];
}

/** What the overlays depend on: the figure's pose, way and feet; `frame` — of its walk. */
export interface Wearing {
  readonly pose: string;
  readonly facing: Facing;
  readonly x: number;
  readonly y: number;
  readonly frame: number | null;
  readonly elder: boolean;
  /** The top of the head over the feet, px. */
  readonly top: number;
  /** With an infant in a sling: its strap is on the chest, not the basket's. */
  readonly sling: boolean;
}

export const NO_OVERLAYS: Overlays = { under: [], over: [] };

const BASKET = 'bast_basket';
/** The tools seen in the hand, from the most telling; how each is drawn. */
const TOOLS: readonly (readonly [resource: string, sprite: string])[] = [
  ['stake_spear', 'held_spear'],
  ['hand_axe', 'held_axe'],
  ['stone_knife', 'held_knife'],
];
/** The figure's animation by what the hands do in making (data/recipes.json `motion`). */
const MOTION_POSE = { knap: 'knap', weave: 'weave', whittle: 'weave' } as const;

/** Poses in which the basket is not on the back: it stands aside. */
const BASKET_OFF: ReadonlySet<string> = new Set(['sit', 'sit_talk', 'mourn', 'play']);
/** Poses with the back low; a squatting back is this much lower, px, and a pixel forward. */
const LOW: ReadonlySet<string> = new Set([
  ...['crouch', 'munch', 'drink', 'kindle', 'stoke', 'knap', 'weave', 'cower'],
]);
const LOWER = 4;
/** Poses with a free hand hanging down. */
const HAND_FREE: ReadonlySet<string> = new Set(['idle', 'walk']);
/** The band of a bandage below the top of the head, px. */
const BAND = 3;
/** Braced against a beast (step 3.9); the hands on the spear from the feet, px. */
const BRACED: ReadonlySet<string> = new Set(['guard', 'strike']);
const SPEAR_HANDS: Readonly<Record<Facing, readonly [x: number, y: number]>> = {
  n: [6, -10],
  e: [1, -8],
  w: [-2, -8],
  s: [-3, -6],
};
/** An elder is stooped: its back is a pixel lower (../art/people.ts). */
const STOOP = 1;

/** Where the load lies in the basket: its anchor from the wearer's feet, px. */
const IN_BASKET: Readonly<Record<Facing, readonly [x: number, y: number]>> = {
  n: [0, -11],
  e: [-6, -11],
  w: [6, -11],
  s: [6, -12],
};

/** The hand over the feet, px, and its way with the eight frames of the walk (../art/people.ts). */
const HAND_Y = -7;
const SIDE_SWING = [-2, -2, -1, 1, 2, 2, 1, -1] as const;
const FRONT_SWING = [1, 1, 0, -1, -1, -1, 0, 1] as const;

/** Does it carry its load in a basket on the back (not overhead)? */
export function inBasket(villager: Pick<Villager, 'gear' | 'load'>): boolean {
  return (
    villager.load !== null &&
    villager.gear.some((thing) => thing.resource === BASKET) &&
    DATA.resources.get(villager.load.resource).carry === null
  );
}

/** The pose of one making a thing by `recipe`. */
export function craftPose(recipe: string): string {
  return MOTION_POSE[DATA.recipes.get(recipe).motion];
}

/** The tool seen in the hand: the one serving its work, else the most telling; none — null. */
export function toolInHand(villager: Pick<Villager, 'gear' | 'plan'>): string | null {
  const own = TOOLS.filter(([id]) => villager.gear.some((thing) => thing.resource === id));
  const serving = own.find(([id]) =>
    (DATA.gear.get(id).activities as readonly string[]).includes(villager.plan.activity),
  );
  return (serving ?? own[0])?.[1] ?? null;
}

function toolOverlay(sprite: string, at: Wearing): Overlay {
  const step = at.frame ?? 0;
  const walking = at.frame !== null;
  const bob = walking ? walkBob(step) : 0;
  const { facing } = at;
  if (facing === 'e' || facing === 'w') {
    const swing = walking ? SIDE_SWING[step]! : 0;
    // Mirrored, the figure's column 8 becomes 7.
    const x = facing === 'e' ? at.x + swing : at.x - 1 - swing;
    const lift = Math.abs(swing) > 1 ? 1 : 0;
    return { sprite, animation: facing, x, y: at.y + HAND_Y + bob - lift, frame: 0 };
  }
  // The right hand: on the left of the picture from the front, on the right from the back — an
  // elder's staff is there, so its tool is in the other one.
  const left = facing === 's' || at.elder;
  const swing = walking ? FRONT_SWING[step]! : 0;
  const lift = (left ? swing < 0 : swing > 0) ? 1 : 0;
  const animation = sprite === 'held_spear' ? facing : left ? 'w' : 'e';
  const x = at.x + (left ? -6 : 5);
  return { sprite, animation, x, y: at.y + HAND_Y + bob - lift, frame: 0 };
}

/** Everything of its own drawn with `villager` in the pose `at`. */
export function overlaysOf(
  villager: Pick<Villager, 'gear' | 'load' | 'plan' | 'action' | 'wound'>,
  at: Wearing,
): Overlays {
  const { gear, action } = villager;
  const { facing } = at;
  // Step 3.3: the axe in the trunk, a bough on its way to the roof.
  const prop = at.frame === null && facing !== 'n' ? propOf(action) : null;
  const { wound } = villager;
  if (gear.length === 0 && action.kind !== 'craft' && !wound && !prop) return NO_OVERLAYS;
  const under: Overlay[] = [];
  const over: Overlay[] = [];

  if (gear.some((thing) => thing.resource === BASKET) && !BASKET_OFF.has(at.pose)) {
    const low = LOW.has(at.pose);
    const lean = low ? (facing === 'e' ? 1 : facing === 'w' ? -1 : 0) : 0;
    const bob = at.frame !== null ? walkBob(at.frame) : 0;
    const x = at.x + lean;
    const y = at.y + bob + (low ? LOWER : 0) + (at.elder ? STOOP : 0);
    const basket = { sprite: 'worn_basket', x, y, frame: 0 };
    const layers = facing === 's' ? under : over;
    if (inBasket(villager)) {
      const [dx, dy] = IN_BASKET[facing];
      const { sprite } = DATA.resources.get(villager.load!.resource);
      layers.push({ sprite, animation: 'idle', x: x + dx, y: y + dy, frame: 0 });
    }
    layers.push({ ...basket, animation: facing === 's' ? 's_behind' : facing });
    if (facing === 's' && !at.sling) over.push({ ...basket, animation: 's' });
  }

  // Facing a beast (step 3.9): the spear levelled, thrust in step with the arms.
  if (BRACED.has(at.pose) && gear.some((thing) => thing.resource === 'stake_spear')) {
    const [dx, dy] = SPEAR_HANDS[facing];
    const spear = {
      sprite: 'held_spear',
      animation: `${at.pose}_${facing}`,
      x: at.x + dx,
      y: at.y + dy,
    };
    over.push({ ...spear, frame: null });
  }
  // A wound from a beast (step 3.9): the head is bandaged while it heals.
  if (wound) {
    const bob = at.frame !== null ? walkBob(at.frame) : 0;
    const lean = at.elder && facing === 'e' ? 1 : at.elder && facing === 'w' ? -1 : 0;
    const y = at.y - at.top + BAND + bob;
    over.push({ sprite: 'bandage', animation: facing, x: at.x + lean, y, frame: 0 });
  }
  const tool = HAND_FREE.has(at.pose) ? toolInHand(villager) : null;
  if (tool) over.push(toolOverlay(tool, at));

  if (action.kind === 'craft' && at.frame === null && facing !== 'n') {
    const { motion } = DATA.recipes.get(action.recipe);
    over.push({ sprite: `craft_${motion}`, animation: facing, x: at.x, y: at.y, frame: null });
  }
  if (prop) over.push({ sprite: prop, animation: facing, x: at.x, y: at.y, frame: null });
  return { under, over };
}

/** What the hands of one building hold (step 3.3); null — nothing drawn apart. */
function propOf(action: Villager['action']): string | null {
  if (action.kind === 'fell') return 'build_axe';
  return action.kind === 'build' && action.stage === 'covering' ? 'build_bough' : null;
}
