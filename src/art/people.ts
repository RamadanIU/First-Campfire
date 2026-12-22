/**
 * People are put together like paper dolls (GDD §10.2, ADR-033): every person sprite gives its
 * hand-drawn parts — heads, bodies, clothes, hair — and this module assembles all the animations
 * from them, the same for everyone: standing (breathing, blinking, glancing aside), walking
 * (eight frames: the body bobs, the head follows a frame late, arms swing against the legs, a
 * skirt sways), sitting on the ground, holding a load overhead and carrying it. Arms and legs that
 * move a lot are drawn from joints (./rig.ts); legs seen from the front and the back are small
 * hand-drawn grids shared by everyone.
 *
 * The frame is 16×24 (ADR-033 over GDD §10.1's 12×18), the feet at the bottom middle; light falls
 * from the upper left, so facing left is the mirror of facing right with the light and the shade
 * of each material swapped back (docs/ART.md). Characters every part must use for this to work:
 * `o` outline, `e` the upper pixel of an eye (closed in a blink), `K k s` skin from light to shade;
 * the person's own legend maps the rest (hair `J j h`, clothes, ornaments).
 */
import { drawLimb, type Joint, type LimbInk } from './rig.ts';
import { type AnimationDef, composeFrame, type Layer, mirrorFrame, recolorGrid } from './sprite.ts';

export const PERSON_WIDTH = 16;
export const PERSON_HEIGHT = 24;
/** Between the feet on the bottom edge. */
export const PERSON_ANCHOR = { x: 8, y: 24 } as const;

/** Directions, as in the sprite's animation names: towards the viewer, away, right, left. */
export const DIRECTIONS = ['s', 'n', 'e', 'w'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Frames of the walking cycle: contact, down, passing, up — on one foot, then the other. */
export const WALK_FRAMES = 8;
/** How long a walking frame lasts at ×1, ms (the frame is picked by distance on the map). */
export const WALK_FRAME_MS = 100;

/** The hand-drawn parts of one person. Grids are 16 wide unless said otherwise. */
export interface PersonParts {
  /** Head from the front, from the top of the hair down (rows 0…); may hang locks over the shoulders. */
  readonly headS: string;
  /** Rows 6–7 of the front head with the eyes looking aside (a glance while standing). */
  readonly glanceS: string;
  readonly headN: string;
  /** Head in profile, facing right. */
  readonly headE: string;
  /** Front and back body from the neck (row 10): shoulders, chest, clothes; arms are separate. */
  readonly torsoS: string;
  readonly torsoN: string;
  /** Profile body from the neck (row 10), facing right, without arms and legs. */
  readonly bodyE: string;
  /** Drawn over the near arm in profile from row 11 (a fur cape on the shoulder); optional. */
  readonly shoulderE?: string;
  /** Drawn over the body but under the near arm in profile, from row `y` (hair down the back). */
  readonly backE?: { readonly grid: string; readonly y: number };
  /** A skirt that sways with the steps, from row `y`; front, back and profile. */
  readonly skirt?: {
    readonly s: string;
    readonly n: string;
    readonly e: string;
    readonly y: number;
  };
  /** Sitting in profile: drawn over the thighs (a skirt on the lap), from row `y`; optional. */
  readonly lapE?: { readonly grid: string; readonly y: number };
  /** What a limb's outline turns into where it crosses the body (e.g. `s`, a line of shade). */
  readonly limbEdge: string;
  /**
   * Swapped back after mirroring a profile (light stays upper left): pairs of a material's light
   * and dark characters, e.g. `{ J: 'h', G: 'f' }`; the skin's `K`/`s` is always swapped.
   */
  readonly mirrorSwap: Readonly<Record<string, string>>;
  /** Characters of the hair: on a head turned left only these swap light and shade. */
  readonly hairShades: string;
  /** Rows of the front head with the mouth open (a yawn, step 1.12), from row `y` of the head. */
  readonly yawnS: { readonly grid: string; readonly y: number };
  /** The same in profile (facing right). */
  readonly yawnE: { readonly grid: string; readonly y: number };
}

const W = PERSON_WIDTH;
const H = PERSON_HEIGHT;
const j = (x: number, y: number): Joint => ({ x, y });

/** Body bob over the walk, px down: low on the contact and the step after it. */
const BOB = [1, 1, 0, 0, 1, 1, 0, 0] as const;
/** How far the body (and what the hands hold overhead) is down on walking frame `frame`, px. */
export function walkBob(frame: number): number {
  return BOB[((frame % WALK_FRAMES) + WALK_FRAMES) % WALK_FRAMES]!;
}
/** The head follows the body a frame late — the neck squashes and stretches a little. */
const headBob = (i: number) => BOB[(i + WALK_FRAMES - 1) % WALK_FRAMES]!;
/** The skirt follows the hips: a pixel aside after each step. */
const SKIRT_SWAY = [0, 1, 1, 0, 0, -1, -1, 0] as const;

// ---- Front and back: arms and legs are small hand-drawn grids shared by everyone. ----

export type PersonScale = 'adult' | 'teen' | 'child';

/** Front/back arm and leg grids + vertical layout for one body scale (16×24 canvas, feet on row 23). */
interface ScaleGeometry {
  readonly scale: PersonScale;
  readonly headY: number;
  readonly glanceOffset: number;
  readonly mouthY: number;
  readonly torsoY: number;
  readonly shoulderY: number;
  readonly shoulderExtraY: number;
  readonly armY: number;
  readonly armLeftX: number;
  readonly armRightX: number;
  readonly armLeft: string;
  readonly armRight: string;
  readonly armLen: number;
  readonly raisedTopY: number;
  readonly sideRaisedTopY: number;
  readonly hipY: number;
  readonly legsY: number;
  readonly legs: string;
  readonly frontSteps: readonly (readonly [string, -1 | 0 | 1])[];
  readonly sideSteps: readonly (readonly [LegPose, LegPose])[];
  readonly underLeg: LegPose;
  readonly sitLift: number;
  readonly sitLegs: string;
  readonly sitLegsY: number;
  readonly sitHand: readonly Joint[];
  readonly squatLower: number;
  readonly squatKnees: string;
  readonly squatKneesY: number;
  readonly squatBackLegs: string;
  readonly squatBackLegsY: number;
  readonly squatHipY: number;
  readonly crossedLegsY: number;
}

const ARM_LEFT_ADULT = `
oKko
oKko
oKko
oKko
oKKo
.oo.
`;
const ARM_RIGHT_ADULT = `
okso
okso
okso
okso
okko
.oo.
`;
const ARM_LEFT_TEEN = `
oKko
oKko
oKko
oKKo
.oo.
`;
const ARM_RIGHT_TEEN = `
okso
okso
okso
okko
.oo.
`;
const ARM_LEFT_CHILD = `
oKko
oKko
oKKo
.oo.
`;
const ARM_RIGHT_CHILD = `
okso
okso
okko
.oo.
`;

const LEGS_ADULT = `
....oKkookso....
....oKkookso....
....oKkookso....
....oKkookso....
...oKkkookkso...
...oooo..oooo...
`;
/** The left leg (as seen) lifted a pixel, then two, the right one standing. */
const LEGS_LIFT_1_ADULT = `
....oKkookso....
....oKkookso....
....oKkookso....
...oKkkookso....
...oooo.okkso...
.........oooo...
`;
const LEGS_LIFT_2_ADULT = `
....oKkookso....
....oKkookso....
...oKkkookso....
...oooo.okso....
........okkso...
.........oooo...
`;

const LEGS_CHILD = `
....oKkookso....
....oKkookso....
....oKkookso....
...oKkkookkso...
...oooo..oooo...
`;
const LEGS_LIFT_1_CHILD = `
....oKkookso....
....oKkookso....
...oKkkookso....
...oooo.okkso...
.........oooo...
`;
const LEGS_LIFT_2_CHILD = `
....oKkookso....
...oKkkookso....
...oooo.okso....
........okkso...
.........oooo...
`;

const LIGHT_SWAP = { K: 's' } as const;

function makeFrontSteps(
  stand: string,
  lift1: string,
  lift2: string,
): readonly (readonly [string, -1 | 0 | 1])[] {
  return [
    [stand, 1],
    [lift1, 1],
    [lift2, 0],
    [lift1, -1],
    [stand, -1],
    [mirrorFrame(lift1, LIGHT_SWAP), -1],
    [mirrorFrame(lift2, LIGHT_SWAP), 0],
    [mirrorFrame(lift1, LIGHT_SWAP), 1],
  ];
}

const FRONT_STEPS_ADULT = makeFrontSteps(LEGS_ADULT, LEGS_LIFT_1_ADULT, LEGS_LIFT_2_ADULT);
const FRONT_STEPS_CHILD = makeFrontSteps(LEGS_CHILD, LEGS_LIFT_1_CHILD, LEGS_LIFT_2_CHILD);

const NEAR: LimbInk = { light: 'K', shade: 'k', outline: 'o' };
const FAR: LimbInk = { light: 'k', shade: 's', outline: 'o' };

/** A front or back frame. `arms` — 'down' (swinging by `swing`) or 'up' (holding a load overhead). */
interface FrontPose {
  readonly legs: string;
  readonly body: number;
  readonly head: number;
  readonly swing: -1 | 0 | 1;
  readonly arms: 'down' | 'up';
  readonly eyes: 'open' | 'blink' | 'glance';
  readonly sway: number;
  /** Raised hands: px down (they follow the walk's bob, not the breath). */
  readonly hands: number;
}

function raisedArm(geo: ScaleGeometry, side: -1 | 1, body: number): string {
  const x = side < 0 ? geo.armLeftX + 1 : geo.armRightX + 1;
  const out = side < 0 ? -1 : 1;
  const startY = geo.shoulderY + 1 + body;
  const endY = geo.raisedTopY + body;
  const midY = Math.round((startY + endY) / 2);
  return drawLimb(W, H, {
    joints: [j(x, startY), j(x + out, midY), j(x + out, endY)],
    ink: side < 0 ? NEAR : FAR,
    hand: true,
  });
}

function frontFrame(
  parts: PersonParts,
  geo: ScaleGeometry,
  back: boolean,
  pose: FrontPose,
): string {
  const head = back
    ? parts.headN
    : pose.eyes === 'blink'
      ? recolorGrid(parts.headS, { e: 'K' })
      : parts.headS;
  const layers: Layer[] = [{ grid: pose.legs, y: geo.legsY }];
  if (pose.arms === 'down') {
    // A swinging arm is foreshortened: a pixel shorter, drawn further up under the shoulder.
    layers.push(
      { grid: geo.armLeft, x: geo.armLeftX, y: geo.armY + pose.body - (pose.swing < 0 ? 1 : 0) },
      { grid: geo.armRight, x: geo.armRightX, y: geo.armY + pose.body - (pose.swing > 0 ? 1 : 0) },
    );
  }
  layers.push({ grid: back ? parts.torsoN : parts.torsoS, y: geo.torsoY + pose.body });
  if (parts.skirt) {
    layers.push({
      grid: back ? parts.skirt.n : parts.skirt.s,
      x: pose.sway,
      y: parts.skirt.y + pose.body,
    });
  }
  // Raised hands hold the load where the walk carries it (`hands`), whatever the breath does.
  if (pose.arms === 'up' && back) {
    layers.push(
      { grid: raisedArm(geo, -1, pose.hands), over: { o: parts.limbEdge } },
      { grid: raisedArm(geo, 1, pose.hands), over: { o: parts.limbEdge } },
    );
  }
  layers.push({ grid: head, y: geo.headY + pose.head });
  if (!back && pose.eyes === 'glance') {
    layers.push({ grid: parts.glanceS, y: geo.headY + geo.glanceOffset + pose.head });
  }
  if (pose.arms === 'up' && !back) {
    layers.push(
      { grid: raisedArm(geo, -1, pose.hands), over: { o: parts.limbEdge } },
      { grid: raisedArm(geo, 1, pose.hands), over: { o: parts.limbEdge } },
    );
  }
  return composeFrame(W, H, layers);
}

// ---- Profile: limbs from joints. ----

/** Where a leg's knee and ankle are relative to its hip (hip at x 7); lifted — toes down. */
type LegPose = readonly [knee: Joint, ankle: Joint, lifted: boolean];
const FWD: LegPose = [j(8, 19), j(9, 21), false];
const FWD_BENT: LegPose = [j(8, 19), j(8, 21), false];
const UNDER: LegPose = [j(7, 19), j(7, 21), false];
const BACK: LegPose = [j(6, 19), j(5, 21), false];
const BACK_LIFT: LegPose = [j(5, 19), j(4, 20), true];
const PASS_LIFT: LegPose = [j(7, 19), j(6, 20), true];
const FWD_LIFT: LegPose = [j(8, 18), j(9, 20), true];
/** [near leg, far leg] over the walk. */
const SIDE_STEPS_ADULT: readonly (readonly [LegPose, LegPose])[] = [
  [FWD, BACK],
  [FWD_BENT, BACK_LIFT],
  [UNDER, PASS_LIFT],
  [BACK, FWD_LIFT],
  [BACK, FWD],
  [BACK_LIFT, FWD_BENT],
  [PASS_LIFT, UNDER],
  [FWD_LIFT, BACK],
];

const CHILD_FWD: LegPose = [j(8, 20), j(9, 21), false];
const CHILD_FWD_BENT: LegPose = [j(8, 20), j(8, 21), false];
const CHILD_UNDER: LegPose = [j(7, 20), j(7, 21), false];
const CHILD_BACK: LegPose = [j(6, 20), j(5, 21), false];
const CHILD_BACK_LIFT: LegPose = [j(6, 19), j(5, 20), true];
const CHILD_PASS_LIFT: LegPose = [j(7, 19), j(6, 20), true];
const CHILD_FWD_LIFT: LegPose = [j(8, 19), j(9, 20), true];
const SIDE_STEPS_CHILD: readonly (readonly [LegPose, LegPose])[] = [
  [CHILD_FWD, CHILD_BACK],
  [CHILD_FWD_BENT, CHILD_BACK_LIFT],
  [CHILD_UNDER, CHILD_PASS_LIFT],
  [CHILD_BACK, CHILD_FWD_LIFT],
  [CHILD_BACK, CHILD_FWD],
  [CHILD_BACK_LIFT, CHILD_FWD_BENT],
  [CHILD_PASS_LIFT, CHILD_UNDER],
  [CHILD_FWD_LIFT, CHILD_BACK],
];

/** The near hand's way forward of the shoulder over the walk, px (against the near leg). */
const SIDE_SWING = [-2, -2, -1, 1, 2, 2, 1, -1] as const;

interface SidePose {
  readonly legs: readonly [LegPose, LegPose];
  readonly body: number;
  readonly head: number;
  readonly swing: number;
  readonly arms: 'down' | 'up';
  readonly blink: boolean;
  readonly sway: number;
  readonly hands: number;
}

function leg(hipX: number, hipY: number, baseHipY: number, pose: LegPose, ink: LimbInk): string {
  const [knee, ankle, lifted] = pose;
  const dx = hipX - 7;
  return drawLimb(W, H, {
    joints: [
      j(hipX, hipY),
      j(knee.x + dx, Math.max(knee.y + hipY - baseHipY, hipY + 1)),
      j(ankle.x + dx, ankle.y),
    ],
    ink,
    foot: { length: 3, dir: 1, lift: lifted },
  });
}

/** An arm hanging from the shoulder, its hand `swing` px forward (negative — back). */
function sideArm(
  shoulderX: number,
  shoulderY: number,
  swing: number,
  ink: LimbInk,
  armLen = 5,
): string {
  const elbowDy = Math.max(1, Math.floor(armLen / 2));
  const elbow = j(shoulderX + Math.sign(swing), shoulderY + elbowDy);
  const hand = j(shoulderX + swing, shoulderY + armLen - (Math.abs(swing) > 1 ? 1 : 0));
  return drawLimb(W, H, { joints: [j(shoulderX, shoulderY), elbow, hand], ink, hand: true });
}

/** An arm raised to hold a load over the head (profile): up past the back of the head, the hand on top. */
function sideArmUp(shoulderX: number, shoulderY: number, topY: number, ink: LimbInk): string {
  const midY = Math.round((shoulderY + topY) / 2);
  return drawLimb(W, H, {
    joints: [j(shoulderX, shoulderY), j(shoulderX - 2, midY), j(shoulderX - 1, topY)],
    ink,
    hand: true,
  });
}

/** A layer of a profile frame; `head` — mirrored without swapping the skin (see `mirrorSide`). */
type SideLayer = Layer & { readonly head?: boolean };

function sideFrame(parts: PersonParts, geo: ScaleGeometry, pose: SidePose): SideLayer[] {
  const [near, far] = pose.legs;
  const hipY = geo.hipY + pose.body;
  const shoulderY = geo.shoulderY + pose.body;
  const handsY = geo.shoulderY + pose.hands;
  const topY = geo.sideRaisedTopY + pose.hands;
  const head = pose.blink ? recolorGrid(parts.headE, { e: 'K' }) : parts.headE;
  const edge = { o: parts.limbEdge };
  const layers: SideLayer[] = [
    {
      grid:
        pose.arms === 'up'
          ? sideArmUp(6, handsY, topY, FAR)
          : sideArm(7, shoulderY, -pose.swing - 1, FAR, geo.armLen),
    },
    { grid: leg(6, hipY, geo.hipY, far, FAR) },
    { grid: leg(8, hipY, geo.hipY, near, NEAR), over: { o: parts.limbEdge } },
    { grid: parts.bodyE, y: geo.torsoY + pose.body },
  ];
  if (parts.skirt) {
    layers.push({ grid: parts.skirt.e, x: pose.sway, y: parts.skirt.y + pose.body });
  }
  if (parts.backE) layers.push({ grid: parts.backE.grid, y: parts.backE.y + pose.head });
  if (pose.arms === 'down') {
    layers.push({ grid: sideArm(8, shoulderY, pose.swing, NEAR, geo.armLen), over: edge });
  }
  if (parts.shoulderE) layers.push({ grid: parts.shoulderE, y: geo.shoulderExtraY + pose.body });
  layers.push({ grid: head, y: geo.headY + pose.head, head: true });
  // The near arm raised over the back of the head (not the face): the hold reads at a glance.
  if (pose.arms === 'up') layers.push({ grid: sideArmUp(8, handsY, topY, NEAR) });
  return layers;
}

/** Legs of a person sitting on the ground in profile: knees up, bare feet forward. */
const SIT_LEGS_ADULT = `
  ..........ooo...
  .........oKkko..
  ........oKkskso.
  .......oKkookso.
  ......oKkkookso.
  .....oKkkkooKkko
  .....oooooo.oooo
`;
const SIT_LEGS_TEEN = `
  .........ooo....
  ........oKkko...
  .......oKkskso..
  ......oKkookso..
  .....oKkkkooKkko
  .....oooooo.oooo
`;
const SIT_LEGS_CHILD = `
  ........ooo.....
  .......oKkko....
  ......oKkskso...
  .....oKkkkoKkko.
  .....oooooo.ooo.
`;

/** The near arm of one sitting in profile: the hand on the knee. */
const SIT_HAND_ADULT: readonly Joint[] = [j(8, 17), j(9, 19), j(11, 18)];
const SIT_HAND_TEEN: readonly Joint[] = [j(8, 18), j(9, 20), j(10, 19)];
const SIT_HAND_CHILD: readonly Joint[] = [j(8, 19), j(9, 20), j(10, 20)];

/**
 * Sitting on the ground in profile (by the fire): knees up, the near hand on the knee — or, talking
 * (step 2.2), where `hand` puts it (joints from the shoulder before the breath).
 */
function sitFrame(
  parts: PersonParts,
  geo: ScaleGeometry,
  exhale: number,
  blink: boolean,
  hand: readonly Joint[] = geo.sitHand,
): SideLayer[] {
  const lift = geo.sitLift;
  const head = blink ? recolorGrid(parts.headE, { e: 'K' }) : parts.headE;
  const edge = { o: parts.limbEdge };
  const layers: SideLayer[] = [
    { grid: geo.sitLegs, y: geo.sitLegsY },
    { grid: parts.bodyE, y: geo.torsoY + lift },
  ];
  if (parts.lapE) layers.push({ grid: parts.lapE.grid, y: parts.lapE.y });
  if (parts.backE) layers.push({ grid: parts.backE.grid, y: parts.backE.y + lift + exhale });
  layers.push({
    grid: drawLimb(W, H, {
      joints: hand.map((joint, i) => (i === 0 ? j(joint.x, joint.y + exhale) : joint)),
      ink: NEAR,
      hand: true,
    }),
    over: edge,
  });
  if (parts.shoulderE) {
    layers.push({ grid: parts.shoulderE, y: geo.shoulderExtraY + lift + exhale });
  }
  layers.push({ grid: head, y: geo.headY + lift + exhale, head: true });
  return layers;
}

// ---- Actions (step 1.12): squatting, reaching, eating, drinking, the fire, cold, yawning. ----

/** An arm of a front or back action pose: its joints, whose ink (−1 lit, 1 shaded), its layer. */
interface Arm {
  readonly joints: readonly Joint[];
  readonly side: -1 | 1;
  /**
   * `under` — behind the body (from the back an arm reaching forward hides behind it), `body` —
   * over the body, under the head, `top` — over the head (a hand at the mouth; from the back —
   * over the body, under the head).
   */
  readonly on: 'under' | 'body' | 'top';
}

/** A front or back frame of an action (step 1.12). */
interface ActionFront {
  /** Body and head down, px (squatting, hunching). */
  readonly lower: number;
  readonly legs: string;
  readonly legsY: number;
  /** The legs in front of the body (knees of one squatting, seen from the front). */
  readonly legsOver?: boolean;
  /** Arms drawn from joints; `down` — the hanging arms, lowered with the body (and `reach` more). */
  readonly arms: readonly Arm[] | 'down';
  readonly reach?: number;
  /** With arms from joints: which of the hanging arms (as seen) stays down. */
  readonly hang?: 'left' | 'right';
  /** The head further down (a nod while chewing), px. */
  readonly nod?: number;
  readonly blink?: boolean;
  /** The mouth open (a yawn). */
  readonly mouth?: boolean;
  /** The whole figure aside, px (shivering). */
  readonly shift?: number;
}

/** Squatting seen from the front: the knees come forward over the belly, the feet flat. */
const SQUAT_KNEES_ADULT = `
...oooo..oooo...
..oKkksooKkkso..
..oKkksooKkkso..
...oksso.oksso..
...oKso...oKso..
..oKkso..oKkso..
..ooooo..ooooo..
`;
const SQUAT_KNEES_CHILD = `
...oooo..oooo...
..oKkksooKkkso..
...oksso.oksso..
..oKkso..oKkso..
..ooooo..ooooo..
`;
/** Squatting seen from the back: the knees stick out to the sides, the feet flat. */
const SQUAT_LEGS = `
...oKko..okso...
..oKkkso.okkso..
.oKkkso...okkso.
.oKkso.....okso.
.ooooo.....oooo.
`;
/** Sitting cross-legged from the front: shins crossed before the body. */
const CROSSED_LEGS = `
...ooooooooooo..
..oKkkkoKkkkkso.
.oKkkkkkkkkkksso
.ooooooooooooooo
`;

const GEOMETRIES: Readonly<Record<PersonScale, ScaleGeometry>> = {
  adult: {
    scale: 'adult',
    headY: 0,
    glanceOffset: 6,
    mouthY: 9,
    torsoY: 10,
    shoulderY: 12,
    shoulderExtraY: 11,
    armY: 12,
    armLeftX: 1,
    armRightX: 11,
    armLeft: ARM_LEFT_ADULT,
    armRight: ARM_RIGHT_ADULT,
    armLen: 5,
    raisedTopY: 4,
    sideRaisedTopY: 3,
    hipY: 17,
    legsY: 18,
    legs: LEGS_ADULT,
    frontSteps: FRONT_STEPS_ADULT,
    sideSteps: SIDE_STEPS_ADULT,
    underLeg: UNDER,
    sitLift: 5,
    sitLegs: SIT_LEGS_ADULT,
    sitLegsY: 17,
    sitHand: SIT_HAND_ADULT,
    squatLower: 4,
    squatKnees: SQUAT_KNEES_ADULT,
    squatKneesY: 17,
    squatBackLegs: SQUAT_LEGS,
    squatBackLegsY: 19,
    squatHipY: 16,
    crossedLegsY: 20,
  },
  teen: {
    scale: 'teen',
    headY: 4,
    glanceOffset: 5,
    mouthY: 12,
    torsoY: 13,
    shoulderY: 14,
    shoulderExtraY: 14,
    armY: 14,
    armLeftX: 2,
    armRightX: 10,
    armLeft: ARM_LEFT_TEEN,
    armRight: ARM_RIGHT_TEEN,
    armLen: 4,
    raisedTopY: 7,
    sideRaisedTopY: 6,
    hipY: 17,
    legsY: 18,
    legs: LEGS_ADULT,
    frontSteps: FRONT_STEPS_ADULT,
    sideSteps: SIDE_STEPS_ADULT,
    underLeg: UNDER,
    sitLift: 4,
    sitLegs: SIT_LEGS_TEEN,
    sitLegsY: 18,
    sitHand: SIT_HAND_TEEN,
    squatLower: 3,
    squatKnees: SQUAT_KNEES_ADULT,
    squatKneesY: 17,
    squatBackLegs: SQUAT_LEGS,
    squatBackLegsY: 19,
    squatHipY: 17,
    crossedLegsY: 20,
  },
  child: {
    scale: 'child',
    headY: 7,
    glanceOffset: 5,
    mouthY: 14,
    torsoY: 15,
    shoulderY: 16,
    shoulderExtraY: 16,
    armY: 16,
    armLeftX: 2,
    armRightX: 10,
    armLeft: ARM_LEFT_CHILD,
    armRight: ARM_RIGHT_CHILD,
    armLen: 3,
    raisedTopY: 9,
    sideRaisedTopY: 8,
    hipY: 18,
    legsY: 19,
    legs: LEGS_CHILD,
    frontSteps: FRONT_STEPS_CHILD,
    sideSteps: SIDE_STEPS_CHILD,
    underLeg: CHILD_UNDER,
    sitLift: 3,
    sitLegs: SIT_LEGS_CHILD,
    sitLegsY: 19,
    sitHand: SIT_HAND_CHILD,
    squatLower: 2,
    squatKnees: SQUAT_KNEES_CHILD,
    squatKneesY: 19,
    squatBackLegs: SQUAT_LEGS,
    squatBackLegsY: 19,
    squatHipY: 18,
    crossedLegsY: 20,
  },
};

function armLayer(parts: PersonParts, arm: Arm): Layer {
  return {
    grid: drawLimb(W, H, { joints: arm.joints, ink: arm.side < 0 ? NEAR : FAR, hand: true }),
    over: { o: parts.limbEdge },
  };
}

/** A whole frame moved `dx` px aside. */
function shifted(frame: string, dx: number): string {
  return dx === 0 ? frame : composeFrame(W, H, [{ grid: frame, x: dx }]);
}

function actionFront(
  parts: PersonParts,
  geo: ScaleGeometry,
  back: boolean,
  pose: ActionFront,
): string {
  const body = pose.lower;
  const headY = geo.headY + body + (pose.nod ?? 0);
  const arms = pose.arms === 'down' ? [] : pose.arms;
  const on = (layer: Arm['on']) => arms.filter((arm) => arm.on === layer);
  const layers: Layer[] = pose.legsOver ? [] : [{ grid: pose.legs, y: pose.legsY }];
  const hangY = geo.armY + body + (pose.reach ?? 0);
  if (pose.arms === 'down' || pose.hang === 'left') {
    layers.push({ grid: geo.armLeft, x: geo.armLeftX, y: hangY });
  }
  if (pose.arms === 'down' || pose.hang === 'right') {
    layers.push({ grid: geo.armRight, x: geo.armRightX, y: hangY });
  }
  const before = back ? [...on('under'), ...on('body')] : on('under');
  for (const arm of before) layers.push(armLayer(parts, arm));
  layers.push({ grid: back ? parts.torsoN : parts.torsoS, y: geo.torsoY + body });
  if (parts.skirt) {
    layers.push({ grid: back ? parts.skirt.n : parts.skirt.s, y: parts.skirt.y + body });
  }
  if (pose.legsOver) layers.push({ grid: pose.legs, y: pose.legsY });
  for (const arm of back ? on('top') : on('body')) layers.push(armLayer(parts, arm));
  const shut = (grid: string) => (pose.blink || pose.mouth ? recolorGrid(grid, { e: 'K' }) : grid);
  layers.push({ grid: back ? parts.headN : shut(parts.headS), y: headY });
  if (!back && pose.mouth) layers.push({ grid: shut(parts.yawnS.grid), y: parts.yawnS.y + headY });
  if (!back) for (const arm of on('top')) layers.push(armLayer(parts, arm));
  return shifted(composeFrame(W, H, layers), pose.shift ?? 0);
}

/** A profile frame of an action, facing right (step 1.12). */
interface ActionSide {
  /** Body and head down, px; `lean` — forward. */
  readonly lower: number;
  readonly lean: number;
  /** The head further down (a nod), px. */
  readonly nod?: number;
  readonly legs: 'stand' | 'squat';
  /** Walking legs instead of standing ones (the hungry trudge). */
  readonly steps?: readonly [LegPose, LegPose];
  /** The near and the far arm by their joints; null — hanging. */
  readonly near: readonly Joint[] | null;
  readonly far: readonly Joint[] | null;
  /** The near arm over the head (a hand at the mouth). */
  readonly nearOnTop?: boolean;
  readonly blink?: boolean;
  readonly mouth?: boolean;
  /** Drawn in the hands (a fire drill), over everything but the near arm. */
  readonly prop?: string;
}

/** A squatting leg in profile: the thigh forward and up to the knee, the shin down to the foot. */
function squatLeg(hipX: number, hipY: number, ink: LimbInk, child: boolean): string {
  const kneeDx = child ? 3 : 4;
  const kneeDy = child ? -2 : -3;
  return drawLimb(W, H, {
    joints: [j(hipX, hipY), j(hipX + kneeDx, hipY + kneeDy), j(hipX + 3, 21)],
    ink,
    foot: { length: 3, dir: 1 },
  });
}

function actionSide(parts: PersonParts, geo: ScaleGeometry, pose: ActionSide): SideLayer[] {
  const { lower, lean } = pose;
  const headY = geo.headY + lower + (pose.nod ?? 0);
  const shoulderY = geo.shoulderY + lower;
  const edge = { o: parts.limbEdge };
  const head = pose.blink || pose.mouth ? recolorGrid(parts.headE, { e: 'K' }) : parts.headE;
  const limb = (joints: readonly Joint[], ink: LimbInk) =>
    drawLimb(W, H, { joints, ink, hand: true });
  const layers: SideLayer[] = [
    {
      grid: pose.far ? limb(pose.far, FAR) : sideArm(7 + lean, shoulderY, -1, FAR, geo.armLen),
    },
  ];
  const isChildScale = geo.scale === 'child';
  if (pose.legs === 'squat') {
    layers.push({ grid: squatLeg(6 + lean, geo.squatHipY + lower, FAR, isChildScale) });
  } else {
    const [nearLeg, farLeg] = pose.steps ?? [geo.underLeg, geo.underLeg];
    layers.push(
      { grid: leg(6, geo.hipY + lower, geo.hipY, farLeg, FAR) },
      { grid: leg(8, geo.hipY + lower, geo.hipY, nearLeg, NEAR), over: edge },
    );
  }
  layers.push({ grid: parts.bodyE, x: lean, y: geo.torsoY + lower });
  if (parts.skirt) layers.push({ grid: parts.skirt.e, x: lean, y: parts.skirt.y + lower });
  if (parts.backE)
    layers.push({ grid: parts.backE.grid, x: lean, y: parts.backE.y + lower + (pose.nod ?? 0) });
  const near = pose.near
    ? limb(pose.near, NEAR)
    : sideArm(8 + lean, shoulderY, 0, NEAR, geo.armLen);
  if (!pose.nearOnTop) layers.push({ grid: near, over: edge });
  // The near thigh of one squatting is in front of the belly and the arm, its outline kept dark.
  if (pose.legs === 'squat') {
    layers.push({ grid: squatLeg(8 + lean, geo.squatHipY + lower, NEAR, isChildScale) });
  }
  if (parts.shoulderE) {
    layers.push({ grid: parts.shoulderE, x: lean, y: geo.shoulderExtraY + lower });
  }
  layers.push({ grid: head, x: lean, y: headY, head: true });
  if (pose.mouth) {
    const yawn = recolorGrid(parts.yawnE.grid, { e: 'K' });
    layers.push({ grid: yawn, x: lean, y: parts.yawnE.y + headY, head: true });
  }
  if (pose.prop) layers.push({ grid: pose.prop });
  if (pose.nearOnTop) layers.push({ grid: near, over: edge });
  return layers;
}

/** Joints from (x, y) pairs. */
const js = (...points: readonly (readonly [number, number])[]): Joint[] =>
  points.map(([x, y]) => j(x, y));

/** A fire drill held upright between the palms (profile, facing right). */
const DRILL = composeFrame(W, H, [
  {
    grid: `
      .o.
      .o.
      .o.
      .o.
      ogo
      ooo
    `,
    x: 12,
    y: 17,
  },
]);

/** Every action animation (step 1.12) in four directions: name → frames and their times. */
function actionAnimations(parts: PersonParts, geo: ScaleGeometry): Record<string, AnimationDef> {
  const right = (frames: readonly SideLayer[][]) => frames.map(facingRight);
  const left = (frames: readonly SideLayer[][]) => frames.map((f) => facingLeft(parts, f));
  const sides = (name: string, frames: SideLayer[][], frameMs: number | number[]) => ({
    [`${name}_e`]: { frames: right(frames), frameMs },
    [`${name}_w`]: { frames: left(frames), frameMs },
  });
  const fronts = (
    name: string,
    front: readonly ActionFront[],
    back: readonly ActionFront[],
    frameMs: number | number[],
  ) => ({
    [`${name}_s`]: { frames: front.map((pose) => actionFront(parts, geo, false, pose)), frameMs },
    [`${name}_n`]: { frames: back.map((pose) => actionFront(parts, geo, true, pose)), frameMs },
  });

  const shY = geo.shoulderY;
  const sq = geo.squatLower;
  const sqShY = shY + sq;
  const sitShY = shY + geo.sitLift;
  const lx = geo.armLeftX + 1;
  const rx = geo.armRightX + 2;
  const mY = geo.mouthY;
  const sqMY = mY + sq;
  const clampY = (y: number) => Math.min(22, Math.max(2, y));

  const stand = { lower: 0, legs: geo.legs, legsY: geo.legsY } as const;
  const squat = {
    lower: sq,
    legs: geo.squatKnees,
    legsY: geo.squatKneesY,
    legsOver: true,
  } as const;
  const squatBack = { lower: sq, legs: geo.squatBackLegs, legsY: geo.squatBackLegsY } as const;
  const squatSide = { lower: sq, lean: 1, legs: 'squat' } as const;
  const standSide = { lower: 0, lean: 0, legs: 'stand' } as const;

  // Squatting to the ground: picks up, puts down, takes from the pile — hands at the feet, busy.
  const crouchMs = [450, 450];
  const crouchE: SideLayer[][] = [
    actionSide(parts, geo, {
      ...squatSide,
      near: js([9, sqShY], [11, clampY(sqShY + 2)], [12, 21]),
      far: js([8, sqShY], [10, clampY(sqShY + 2)], [10, 21]),
    }),
    actionSide(parts, geo, {
      ...squatSide,
      near: js([9, sqShY], [11, clampY(sqShY + 2)], [13, 20]),
      far: js([8, sqShY], [10, clampY(sqShY + 2)], [11, 21]),
    }),
  ];
  const ground = (a: number, b: number, on: Arm['on']): Arm[] => [
    { joints: js([lx, sqShY], [lx + 1, clampY(sqShY + 3)], [5, 21 + a]), side: -1, on },
    { joints: js([rx, sqShY], [rx - 1, clampY(sqShY + 3)], [9, 21 + b]), side: 1, on },
  ];
  const crouchS: ActionFront[] = [
    { ...squat, arms: 'down', reach: 2 },
    { ...squat, arms: 'down', reach: 1 },
  ];
  const crouchN: ActionFront[] = [
    { ...squatBack, arms: ground(1, 0, 'under') },
    { ...squatBack, arms: ground(0, 1, 'under') },
  ];

  // Picking from a bush in front: the near hand reaches into it, pulls back, reaches higher.
  const gatherMs = [350, 250, 350];
  const reach = js([8, shY], [10, shY], [13, shY - 1]);
  const pull = js([8, shY], [10, shY + 2], [11, shY + 1]);
  const reachHigh = js([8, shY], [10, shY - 1], [13, shY - 3]);
  const gatherE = [reach, pull, reachHigh].map((near) =>
    actionSide(parts, geo, { ...standSide, near, far: null }),
  );
  const nearReach: Arm = {
    joints: js([lx, shY], [lx, clampY(shY + 3)], [5, clampY(shY + 5)]),
    side: -1,
    on: 'body',
  };
  const nearPull: Arm = {
    joints: js([lx, shY], [lx, clampY(shY + 3)], [5, clampY(shY + 2)]),
    side: -1,
    on: 'body',
  };
  const farReach: Arm = {
    joints: js([rx, shY], [rx, clampY(shY + 3)], [9, clampY(shY + 5)]),
    side: 1,
    on: 'body',
  };
  const gatherS: ActionFront[] = [
    { ...stand, arms: [nearReach], hang: 'right' },
    { ...stand, arms: [nearPull], hang: 'right' },
    { ...stand, arms: [farReach], hang: 'left' },
  ];
  const backReach = (hand: number): Arm[] => [
    {
      joints: js([lx, shY], [Math.max(0, lx - 1), shY + 2 - hand], [4, shY + 1]),
      side: -1,
      on: 'under',
    },
    { joints: js([rx, shY], [Math.min(15, rx + 1), shY + 3], [11, shY + 2]), side: 1, on: 'under' },
  ];
  const gatherN = [1, 0, 2].map((hand) => ({ ...stand, arms: backReach(hand) }));

  // Eating at a bush: reach, pull, the hand to the mouth, chew (the head nods).
  const eatMs = [300, 200, 350, 200, 200, 200];
  const toMouth = js([8, shY], [10, clampY(shY + 3)], [11, mY]);
  const eatE = [
    actionSide(parts, geo, { ...standSide, near: reach, far: null }),
    actionSide(parts, geo, { ...standSide, near: pull, far: null }),
    actionSide(parts, geo, { ...standSide, near: toMouth, far: null, nearOnTop: true }),
    actionSide(parts, geo, {
      ...standSide,
      lower: 1,
      near: js([8, shY + 1], [10, clampY(shY + 4)], [11, mY + 1]),
      far: null,
      nearOnTop: true,
    }),
    actionSide(parts, geo, { ...standSide, near: toMouth, far: null, nearOnTop: true }),
    actionSide(parts, geo, {
      ...standSide,
      lower: 1,
      near: js([8, shY + 1], [10, clampY(shY + 4)], [11, mY + 1]),
      far: null,
      nearOnTop: true,
    }),
  ];
  const mouthS = (body: number): Arm[] => [
    {
      joints: js([lx, shY + body], [lx, clampY(shY + 3 + body)], [6, mY + body]),
      side: -1,
      on: 'top',
    },
  ];
  const eatS: ActionFront[] = [
    { ...stand, arms: [nearReach], hang: 'right' },
    { ...stand, arms: [nearPull], hang: 'right' },
    { ...stand, arms: mouthS(0), hang: 'right' },
    { ...stand, lower: 1, arms: mouthS(1), hang: 'right' },
    { ...stand, arms: mouthS(0), hang: 'right' },
    { ...stand, lower: 1, arms: mouthS(1), hang: 'right' },
  ];
  const mouthN = (body: number): Arm[] => [
    {
      joints: js([lx, shY + body], [Math.max(0, lx - 2), clampY(shY + 2 + body)], [4, mY + body]),
      side: -1,
      on: 'under',
    },
  ];
  const eatN = [
    { ...stand, arms: backReach(1) },
    { ...stand, arms: backReach(0) },
    { ...stand, arms: mouthN(0) },
    { ...stand, lower: 1, arms: mouthN(1) },
    { ...stand, arms: mouthN(0) },
    { ...stand, lower: 1, arms: mouthN(1) },
  ];

  // Eating from the store at one's feet: squat, take a handful, eat it.
  const munchMs = [450, 350, 200, 200, 200];
  const squatMouth = js([9, sqShY], [11, clampY(sqShY + 2)], [12, sqMY]);
  const squatChew = js([9, clampY(sqShY + 1)], [11, clampY(sqShY + 3)], [12, clampY(sqMY + 1)]);
  const munchE = [
    crouchE[0]!,
    actionSide(parts, geo, { ...squatSide, near: squatMouth, far: null, nearOnTop: true }),
    actionSide(parts, geo, {
      ...squatSide,
      lower: sq + 1,
      near: squatChew,
      far: null,
      nearOnTop: true,
    }),
    actionSide(parts, geo, { ...squatSide, near: squatMouth, far: null, nearOnTop: true }),
    actionSide(parts, geo, {
      ...squatSide,
      lower: sq + 1,
      near: squatChew,
      far: null,
      nearOnTop: true,
    }),
  ];
  const squatMouthS = (body: number): Arm[] => [
    {
      joints: js(
        [lx, clampY(sqShY + body)],
        [lx, clampY(sqShY + 3 + body)],
        [6, clampY(sqMY + body)],
      ),
      side: -1,
      on: 'top',
    },
  ];
  const squatMouthN = (body: number): Arm[] => [
    {
      joints: js(
        [lx, clampY(sqShY + body)],
        [Math.max(0, lx - 2), clampY(sqShY + 2 + body)],
        [4, clampY(sqMY + body)],
      ),
      side: -1,
      on: 'under',
    },
  ];
  const munchS = [
    crouchS[0]!,
    { ...squat, arms: squatMouthS(0) },
    { ...squat, lower: sq + 1, arms: squatMouthS(1) },
    { ...squat, arms: squatMouthS(0) },
    { ...squat, lower: sq + 1, arms: squatMouthS(1) },
  ];
  const munchN = [
    crouchN[0]!,
    { ...squatBack, arms: squatMouthN(0) },
    { ...squatBack, lower: sq + 1, arms: squatMouthN(1) },
    { ...squatBack, arms: squatMouthN(0) },
    { ...squatBack, lower: sq + 1, arms: squatMouthN(1) },
  ];

  // Drinking at the water's edge: squat, scoop with both hands, lift them to the mouth, sip.
  const drinkMs = [350, 150, 450, 200];
  const drinkE = [
    actionSide(parts, geo, {
      ...squatSide,
      lean: 2,
      near: js([10, sqShY], [12, clampY(sqShY + 2)], [14, 21]),
      far: js([9, sqShY], [11, clampY(sqShY + 2)], [13, 21]),
    }),
    actionSide(parts, geo, {
      ...squatSide,
      near: js([9, sqShY], [11, clampY(sqShY + 2)], [13, clampY(sqMY + 4)]),
      far: js([8, sqShY], [10, clampY(sqShY + 2)], [12, clampY(sqMY + 4)]),
    }),
    actionSide(parts, geo, {
      ...squatSide,
      near: squatMouth,
      far: js([8, sqShY], [10, clampY(sqShY + 2)], [11, sqMY]),
      nearOnTop: true,
    }),
    actionSide(parts, geo, {
      ...squatSide,
      nod: -1,
      near: js([9, sqShY], [11, clampY(sqShY + 2)], [12, sqMY - 1]),
      far: js([8, sqShY], [10, clampY(sqShY + 2)], [11, sqMY - 1]),
      nearOnTop: true,
    }),
  ];
  const cup = (y: number, on: Arm['on']): Arm[] => [
    { joints: js([lx, sqShY], [lx, clampY(sqShY + 2)], [6, clampY(y)]), side: -1, on },
    { joints: js([rx, sqShY], [rx, clampY(sqShY + 2)], [8, clampY(y)]), side: 1, on },
  ];
  const drinkS = [
    { ...squat, arms: 'down', reach: 2 },
    { ...squat, arms: cup(sqMY + 4, 'body') },
    { ...squat, arms: cup(sqMY, 'top') },
    { ...squat, nod: -1, arms: cup(sqMY - 1, 'top') },
  ] as const;
  const drinkN = [
    { ...squatBack, arms: 'down', reach: 2 },
    { ...squatBack, arms: cup(sqMY + 4, 'under') },
    { ...squatBack, arms: cup(sqMY, 'under') },
    { ...squatBack, nod: -1, arms: cup(sqMY - 1, 'under') },
  ] as const;

  // Lighting the fire: squatting, the palms rub a drill to and fro.
  const kindleMs = 120;
  const kindleE = [0, 1, 0, -1].map((dx) =>
    actionSide(parts, geo, {
      ...squatSide,
      near: js([9, sqShY], [11, clampY(sqShY + 2)], [12 + dx, clampY(sqShY + 2)]),
      far: js([8, sqShY], [10, clampY(sqShY + 3)], [12 - dx, clampY(sqShY + 3)]),
      prop: DRILL,
    }),
  );
  const rub = (dx: number, on: Arm['on']): Arm[] => [
    {
      joints: js([lx, sqShY], [lx + 1, clampY(sqShY + 3)], [6 + dx, clampY(sqShY + 2)]),
      side: -1,
      on,
    },
    {
      joints: js([rx, sqShY], [rx - 1, clampY(sqShY + 3)], [8 + dx, clampY(sqShY + 2)]),
      side: 1,
      on,
    },
  ];
  const kindleS = [0, 1, 0, -1].map((dx) => ({ ...squat, arms: rub(dx, 'body') }));
  const kindleN = [0, 1, 0, -1].map((dx) => ({ ...squatBack, arms: rub(dx, 'under'), shift: 0 }));

  // Feeding the fire: squatting, the near arm draws back and pushes the wood in.
  const stokeMs = [450, 350];
  const stokeE = [
    actionSide(parts, geo, {
      ...squatSide,
      near: js([9, sqShY], [10, clampY(sqShY + 2)], [11, clampY(sqShY + 2)]),
      far: null,
    }),
    actionSide(parts, geo, {
      ...squatSide,
      lean: 2,
      near: js([10, sqShY], [12, clampY(sqShY + 1)], [14, clampY(sqShY + 2)]),
      far: null,
    }),
  ];
  const push = (y: number, on: Arm['on']): Arm[] => [
    { joints: js([lx, sqShY], [lx, clampY(sqShY + 2)], [5, clampY(y)]), side: -1, on },
  ];
  const stokeS = [
    { ...squat, arms: push(sqShY + 3, 'body') },
    { ...squat, arms: push(sqShY + 5, 'body') },
  ];
  const stokeN = [
    { ...squatBack, arms: push(sqShY + 2, 'under') },
    { ...squatBack, arms: push(sqShY + 4, 'under') },
  ];

  // Shivering with cold: hunched, the arms hugging the body, the whole figure trembling.
  const shiverMs = 90;
  const hug = (dx: number) =>
    actionSide(parts, geo, {
      lower: 1,
      lean: dx,
      legs: 'stand',
      near: js([8 + dx, shY + 1], [10 + dx, clampY(shY + 3)], [7 + dx, clampY(shY + 2)]),
      far: js([7 + dx, shY + 1], [9 + dx, clampY(shY + 3)], [9 + dx, clampY(shY + 2)]),
    });
  const shiverE = [hug(0), hug(1), hug(0), hug(1)];
  const hugFront = (on: Arm['on']): Arm[] => [
    { joints: js([lx, shY + 1], [lx, clampY(shY + 4)], [10, clampY(shY + 2)]), side: -1, on },
    { joints: js([rx, shY + 1], [rx, clampY(shY + 4)], [6, clampY(shY + 3)]), side: 1, on },
  ];
  const shiverS = [0, 1, 0, 1].map((shift) => ({
    ...stand,
    lower: 1,
    arms: hugFront('body'),
    shift,
  }));
  const shiverN = [0, 1, 0, 1].map((shift) => ({
    ...stand,
    lower: 1,
    arms: hugFront('under'),
    shift,
  }));

  // Mourning (step 2.8): stands still, the head bowed, both hands folded low in front; the eyes
  // close now and then. Restrained — at a funeral and at a grave (GDD §15.1, «Тяжёлые темы»).
  const mournMs = [2600, 900];
  const foldE = (blink: boolean) =>
    actionSide(parts, geo, {
      lower: 0,
      lean: 0,
      legs: 'stand',
      nod: 1,
      blink,
      near: js([8, shY + 1], [9, clampY(shY + 4)], [10, clampY(shY + 6)]),
      far: js([7, shY + 1], [8, clampY(shY + 4)], [9, clampY(shY + 6)]),
    });
  const mournE = [foldE(false), foldE(true)];
  const foldFront = (on: Arm['on']): Arm[] => [
    { joints: js([lx, shY + 1], [lx, clampY(shY + 4)], [7, clampY(shY + 6)]), side: -1, on },
    { joints: js([rx, shY + 1], [rx, clampY(shY + 4)], [8, clampY(shY + 6)]), side: 1, on },
  ];
  const mournS: ActionFront[] = [false, true].map((blink) => ({
    ...stand,
    nod: 1,
    blink,
    arms: foldFront('body'),
  }));
  const mournN: ActionFront[] = [0, 0].map(() => ({ ...stand, nod: 1, arms: foldFront('under') }));

  // Fear of a beast (step 3.9): squatting low by the fire, hugging the knees, trembling.
  const cowerMs = [420, 110, 110, 110, 700, 160];
  const huddle = (shift: number, blink = false) =>
    actionSide(parts, geo, {
      lower: sq,
      lean: shift,
      legs: 'squat',
      nod: 1,
      blink,
      near: js([8 + shift, sqShY + 1], [11 + shift, clampY(sqShY + 3)], [12, clampY(sqShY + 5)]),
      far: js([7 + shift, sqShY + 1], [10 + shift, clampY(sqShY + 3)], [12, clampY(sqShY + 4)]),
    });
  const cowerE = [huddle(1), huddle(0), huddle(1), huddle(0), huddle(1), huddle(1, true)];
  const huddleArms = (on: Arm['on']): Arm[] => [
    { joints: js([lx, sqShY + 1], [lx, clampY(sqShY + 4)], [9, clampY(sqShY + 4)]), side: -1, on },
    { joints: js([rx, sqShY + 1], [rx, clampY(sqShY + 4)], [6, clampY(sqShY + 5)]), side: 1, on },
  ];
  const huddleFront = (back: boolean) =>
    [0, 1, 0, 1, 0, 0].map(
      (shift, i): ActionFront => ({
        ...(back ? squatBack : squat),
        nod: 1,
        shift,
        blink: i === 5,
        arms: huddleArms(back ? 'under' : 'top'),
      }),
    );

  // Facing a beast (step 3.9): braced, both hands on the spear held level (or out before one);
  // the thrust — drawn back, driven forward. The spear itself — src/render/gear.ts.
  const brace = (hand: number, lower: number, lean: number) =>
    actionSide(parts, geo, {
      lower,
      lean,
      legs: 'stand',
      near: js([8 + lean, shY + lower], [9 + hand, clampY(shY + 4)], [11 + hand, clampY(shY + 3)]),
      far: js([7 + lean, shY + lower], [7 + hand, clampY(shY + 4)], [8 + hand, clampY(shY + 4)]),
    });
  const guardMs = [900, 500];
  const guardE = [brace(0, 1, 0), brace(0, 1, 1)];
  const strikeE = [brace(-2, 1, 0), brace(-2, 1, 0), brace(2, 1, 1), brace(1, 1, 1)];
  const braceFront = (on: Arm['on'], hand: number, shift = 0): ActionFront => ({
    ...stand,
    lower: 1,
    shift,
    arms: [
      {
        joints: js([lx, shY + 1], [lx, clampY(shY + 4)], [5, clampY(shY + 3 + hand)]),
        side: -1,
        on,
      },
      {
        joints: js([rx, shY + 1], [rx, clampY(shY + 4)], [9, clampY(shY + 4 + hand)]),
        side: 1,
        on,
      },
    ],
  });
  const guardS = [braceFront('body', 0), braceFront('body', 0, 1)];
  const guardN = [braceFront('under', 0), braceFront('under', 0, 1)];
  const strikeS = [-1, -1, 2, 1].map((hand) => braceFront('body', hand));
  const strikeN = [1, 1, -2, -1].map((hand) => braceFront('under', hand));

  // Yawning: stands, stretches both arms up, the mouth wide open, the eyes shut; then stands.
  const yawnMs = [1300, 300, 900, 300, 1200];
  const stretchHighY = geo.sideRaisedTopY;
  const stretchMidY = Math.round((shY + stretchHighY) / 2);
  const stretchE = (high: boolean): SideLayer[] =>
    actionSide(parts, geo, {
      ...standSide,
      nod: high ? -1 : 0,
      near: high
        ? js([8, shY], [6, stretchMidY], [7, stretchHighY])
        : js([8, shY], [10, shY - 2], [9, stretchMidY]),
      far: high
        ? js([7, shY], [5, stretchMidY], [6, stretchHighY])
        : js([7, shY], [9, shY - 2], [8, stretchMidY]),
      mouth: high,
    });
  const yawnE = [
    actionSide(parts, geo, { ...standSide, near: null, far: null }),
    stretchE(false),
    stretchE(true),
    stretchE(false),
    actionSide(parts, geo, { ...standSide, near: null, far: null, blink: true }),
  ];
  const upArms = (high: boolean, on: Arm['on']): Arm[] => [
    {
      joints: js(
        [lx, shY],
        [Math.max(0, lx - 1), high ? stretchMidY : shY - 2],
        [lx, high ? stretchHighY : stretchMidY],
      ),
      side: -1,
      on,
    },
    {
      joints: js(
        [rx, shY],
        [Math.min(15, rx + 1), high ? stretchMidY : shY - 2],
        [rx, high ? stretchHighY : stretchMidY],
      ),
      side: 1,
      on,
    },
  ];
  const yawnS = [
    { ...stand, arms: 'down' },
    { ...stand, arms: upArms(false, 'top') },
    { ...stand, nod: -1, arms: upArms(true, 'top'), mouth: true },
    { ...stand, arms: upArms(false, 'top') },
    { ...stand, arms: 'down', blink: true },
  ] as const;
  const yawnN = [
    { ...stand, arms: 'down' },
    { ...stand, arms: upArms(false, 'top') },
    { ...stand, nod: -1, arms: upArms(true, 'top') },
    { ...stand, arms: upArms(false, 'top') },
    { ...stand, arms: 'down' },
  ] as const;

  // Sitting facing the viewer or the fire beyond (from the back): cross-legged, hands on the knees.
  const sitMs = [900, 800, 100];
  const sitPose = (breath: number, blink: boolean, back: boolean): ActionFront => ({
    lower: geo.sitLift + breath,
    legs: CROSSED_LEGS,
    legsY: geo.crossedLegsY,
    legsOver: !back,
    arms: 'down',
    reach: -breath,
    blink,
  });
  const sitS = [sitPose(0, false, false), sitPose(1, false, false), sitPose(0, true, false)];
  const sitN = [sitPose(0, false, true), sitPose(1, false, true), sitPose(0, true, true)];

  // Talking (step 2.2): standing, the near hand speaks — forward at the chest, higher, open — then
  // rests while the head nods; from the front and the back one hand, then the other, rises.
  const talkMs = [350, 300, 400, 450];
  const talkE = [
    actionSide(parts, geo, {
      ...standSide,
      near: js([8, shY], [10, shY + 2], [12, shY]),
      far: null,
    }),
    actionSide(parts, geo, {
      ...standSide,
      near: js([8, shY], [10, shY + 1], [12, shY - 2]),
      far: null,
    }),
    actionSide(parts, geo, {
      ...standSide,
      near: js([8, shY], [10, shY + 2], [12, shY]),
      far: js([7, shY], [9, shY + 2], [11, shY + 1]),
    }),
    actionSide(parts, geo, { ...standSide, nod: 1, near: null, far: null }),
  ];
  const nearTalk = (hand: number, on: Arm['on']): Arm => ({
    joints: js([lx, shY], [Math.max(0, lx - 2), shY + 2], [Math.max(0, lx - 1), shY - hand]),
    side: -1,
    on,
  });
  const farTalk = (on: Arm['on']): Arm => ({
    joints: js([rx, shY], [Math.min(15, rx + 2), shY + 2], [Math.min(15, rx + 1), shY]),
    side: 1,
    on,
  });
  const talkS: ActionFront[] = [
    { ...stand, arms: [nearTalk(0, 'body')], hang: 'right' },
    { ...stand, arms: [nearTalk(2, 'body')], hang: 'right' },
    { ...stand, arms: [farTalk('body')], hang: 'left' },
    { ...stand, nod: 1, arms: 'down' },
  ];
  const talkN: ActionFront[] = [
    { ...stand, arms: [nearTalk(0, 'under')], hang: 'right' },
    { ...stand, arms: [nearTalk(2, 'under')], hang: 'right' },
    { ...stand, arms: [farTalk('under')], hang: 'left' },
    { ...stand, arms: 'down' },
  ];
  // Talking sitting at the fire: the near hand leaves the knee and speaks.
  const sitTalkE = [
    sitFrame(parts, geo, 0, false, js([8, sitShY], [10, clampY(sitShY + 1)], [12, sitShY - 1])),
    sitFrame(parts, geo, 0, false, js([8, sitShY], [10, sitShY], [12, sitShY - 3])),
    sitFrame(parts, geo, 1, false, js([8, sitShY], [10, clampY(sitShY + 1)], [12, sitShY - 1])),
    sitFrame(parts, geo, 0, false),
  ];
  const sitTalkPose = (arms: readonly Arm[] | 'down', back: boolean): ActionFront => ({
    lower: geo.sitLift,
    legs: CROSSED_LEGS,
    legsY: geo.crossedLegsY,
    legsOver: !back,
    arms,
    ...(arms === 'down' ? {} : { hang: 'right' as const }),
  });
  const sitHand = (hand: number, on: Arm['on']): Arm[] => [
    {
      joints: js(
        [lx, sitShY],
        [Math.max(0, lx - 2), clampY(sitShY + 2)],
        [Math.max(0, lx - 1), sitShY - 1 - hand],
      ),
      side: -1,
      on,
    },
  ];
  const sitTalkS = [
    sitTalkPose(sitHand(0, 'body'), false),
    sitTalkPose(sitHand(2, 'body'), false),
    sitTalkPose(sitHand(0, 'body'), false),
    sitTalkPose('down', false),
  ];
  const sitTalkN = [
    sitTalkPose(sitHand(0, 'under'), true),
    sitTalkPose(sitHand(2, 'under'), true),
    sitTalkPose(sitHand(0, 'under'), true),
    sitTalkPose('down', true),
  ];

  // The hungry trudge (GDD, pillar 2): hunched, the head hanging forward, a hand on the belly;
  // the legs of the walk, the frame picked by the way walked like any walk.
  const trudgeE = geo.sideSteps.map((steps, i) => {
    const b = BOB[i]!;
    return actionSide(parts, geo, {
      lower: 1 + b,
      lean: 0,
      nod: 0,
      legs: 'stand',
      steps,
      near: js([8, shY + 1 + b], [10, clampY(shY + 3 + b)], [11, clampY(shY + 2 + b)]),
      far: js(
        [7, shY + 1 + b],
        [7 + (SIDE_SWING[i]! > 0 ? 0 : 1), clampY(shY + 3 + b)],
        [7, clampY(shY + 4 + b)],
      ),
    }).map((layer) => (layer.head ? { ...layer, x: (layer.x ?? 0) + 1 } : layer));
  });
  const belly = (b: number, on: Arm['on']): Arm[] => [
    {
      joints: js([lx, shY + 1 + b], [lx, clampY(shY + 4 + b)], [7, clampY(shY + 4 + b)]),
      side: -1,
      on,
    },
  ];
  const trudgeFront = (back: boolean) =>
    geo.frontSteps.map(([legs], i) =>
      actionFront(parts, geo, back, {
        lower: 1 + BOB[i]!,
        legs,
        legsY: geo.legsY,
        nod: 1,
        arms: belly(BOB[i]!, back ? 'under' : 'body'),
        hang: 'right',
      }),
    );

  return {
    trudge_s: { frames: trudgeFront(false), frameMs: WALK_FRAME_MS },
    trudge_n: { frames: trudgeFront(true), frameMs: WALK_FRAME_MS },
    trudge_e: { frames: right(trudgeE), frameMs: WALK_FRAME_MS },
    trudge_w: { frames: left(trudgeE), frameMs: WALK_FRAME_MS },
    ...sides('crouch', crouchE, crouchMs),
    ...fronts('crouch', crouchS, crouchN, crouchMs),
    ...sides('gather', gatherE, gatherMs),
    ...fronts('gather', gatherS, gatherN, gatherMs),
    ...sides('eat', eatE, eatMs),
    ...fronts('eat', eatS, eatN, eatMs),
    ...sides('munch', munchE, munchMs),
    ...fronts('munch', munchS, munchN, munchMs),
    ...sides('drink', drinkE, drinkMs),
    ...fronts('drink', drinkS, drinkN, drinkMs),
    ...sides('kindle', kindleE, kindleMs),
    ...fronts('kindle', kindleS, kindleN, kindleMs),
    ...sides('stoke', stokeE, stokeMs),
    ...fronts('stoke', stokeS, stokeN, stokeMs),
    ...sides('shiver', shiverE, shiverMs),
    ...fronts('shiver', shiverS, shiverN, shiverMs),
    ...sides('yawn', yawnE, yawnMs),
    ...fronts('yawn', yawnS, yawnN, yawnMs),
    ...sides('cower', cowerE, cowerMs),
    ...fronts('cower', huddleFront(false), huddleFront(true), cowerMs),
    ...sides('guard', guardE, guardMs),
    ...fronts('guard', guardS, guardN, guardMs),
    ...sides('strike', strikeE, [...STRIKE_FRAME_MS]),
    ...fronts('strike', strikeS, strikeN, [...STRIKE_FRAME_MS]),
    ...sides('mourn', mournE, mournMs),
    ...fronts('mourn', mournS, mournN, mournMs),
    ...fronts('sit', sitS, sitN, sitMs),
    ...sides('talk', talkE, talkMs),
    ...fronts('talk', talkS, talkN, talkMs),
    ...sides('sit_talk', sitTalkE, talkMs),
    ...fronts('sit_talk', sitTalkS, sitTalkN, talkMs),
  };
}

/** Frames of a thrust at a beast (step 3.9), ms: the spear is drawn in step with the arms. */
export const STRIKE_FRAME_MS = [260, 240, 200, 500] as const;

/** Frames of making things (step 3.1): how long each lasts, ms — props are drawn in step with them. */
export const CRAFT_FRAME_MS = {
  knap: [300, 90, 160, 200],
  weave: [240, 200, 240, 200],
} as const;

/** Frames of building (step 3.3): how long each lasts, ms — the axe and the boughs in step with them. */
export const BUILD_FRAME_MS = {
  chop: [340, 90, 200, 170],
  build: [300, 240, 300, 240],
} as const;

/** Where the busy hand is in each frame of the poses of building, px of the figure (step 3.3). */
export const BUILD_HANDS = {
  chop: {
    e: [
      [10, 4],
      [14, 9],
      [14, 14],
      [13, 12],
    ],
    s: [
      [1, 4],
      [1, 8],
      [5, 15],
      [4, 13],
    ],
  },
  build: {
    e: [
      [13, 5],
      [14, 8],
      [13, 11],
      [14, 8],
    ],
    s: [
      [2, 4],
      [1, 8],
      [2, 11],
      [1, 8],
    ],
  },
} as const satisfies Record<string, Record<string, readonly (readonly [number, number])[]>>;

/**
 * Building (step 3.3), grown-ups and teens: `chop` — the axe goes up by the ear and down on the
 * trunk the other hand holds; `build` — both hands at the wall by turns: up to lash a pole or lay a
 * bough, down for the next one. What is in the hands is drawn over the figure (src/render/gear.ts).
 */
function buildAnimations(parts: PersonParts, geo: ScaleGeometry): Record<string, AnimationDef> {
  const drop = geo.shoulderY - 12;
  const sy = geo.shoulderY;
  const lx = geo.armLeftX + 1;
  const rx = geo.armRightX + 2;
  const stand = { lower: 0, legs: geo.legs, legsY: geo.legsY } as const;
  const side = { lower: 0, legs: 'stand' } as const;
  /** The elbow of a hand: between it and the shoulder, a pixel out. */
  const reach = (from: readonly [number, number], hand: readonly [number, number]): Joint[] =>
    js(
      from,
      [Math.round((from[0] + hand[0]) / 2) + 1, Math.round((from[1] + hand[1]) / 2) + 1],
      hand,
    );
  const bend = (hand: readonly [number, number], dir: -1 | 1): Joint[] => {
    const from = [dir < 0 ? lx : rx, sy] as const;
    const elbow = dir < 0 ? Math.min(from[0], hand[0]) : Math.max(from[0], hand[0]);
    return js(from, [Math.min(15, Math.max(0, elbow)), Math.round((sy + hand[1]) / 2)], hand);
  };
  const low = ([x, y]: readonly [number, number]) => [x, Math.min(21, y + drop)] as const;
  const four = (
    name: 'chop' | 'build',
    sideFrames: readonly SideLayer[][],
    pose: (i: number, on: Arm['on']) => ActionFront,
  ): Record<string, AnimationDef> => {
    const frameMs = [...BUILD_FRAME_MS[name]];
    const facing = (back: boolean) =>
      [0, 1, 2, 3].map((i) => actionFront(parts, geo, back, pose(i, back ? 'under' : 'top')));
    return {
      [`${name}_e`]: { frames: sideFrames.map(facingRight), frameMs },
      [`${name}_w`]: { frames: sideFrames.map((layers) => facingLeft(parts, layers)), frameMs },
      [`${name}_s`]: { frames: facing(false), frameMs },
      [`${name}_n`]: { frames: facing(true), frameMs },
    };
  };
  const nods = [0, 0, 1, 0];
  const chopSide = BUILD_HANDS.chop.e.map((hand, i) =>
    actionSide(parts, geo, {
      ...side,
      lean: i === 2 ? 1 : 0,
      nod: nods[i]!,
      near: reach([8, sy], low(hand)),
      far: js([7, sy], [10, sy + 2], [14, sy + 1]),
      nearOnTop: true,
    }),
  );
  const buildSide = BUILD_HANDS.build.e.map((hand, i) =>
    actionSide(parts, geo, {
      ...side,
      lean: 0,
      near: reach([8, sy], low(hand)),
      far: reach([7, sy], low(BUILD_HANDS.build.e[(i + 2) % 4]!)),
      nearOnTop: true,
    }),
  );
  const mirrored = ([x, y]: readonly [number, number]) => [15 - x, y] as const;
  return {
    ...four('chop', chopSide, (i, on) => ({
      ...stand,
      nod: nods[i]!,
      arms: [{ joints: bend(low(BUILD_HANDS.chop.s[i]!), -1), side: -1, on }],
      hang: 'right',
    })),
    ...four('build', buildSide, (i, on) => ({
      ...stand,
      arms: [
        { joints: bend(low(BUILD_HANDS.build.s[i]!), -1), side: -1, on },
        { joints: bend(low(mirrored(BUILD_HANDS.build.s[(i + 2) % 4]!)), 1), side: 1, on },
      ],
    })),
  };
}

/**
 * Making things squatting at the workshop (step 3.1), grown-ups only: `knap` — the near hand lifts
 * the hammerstone and strikes the stone held at the knee; `weave` — both hands work by turns over
 * what lies in the lap. What is being made is drawn over the figure (src/render/gear.ts).
 */
function craftAnimations(parts: PersonParts, geo: ScaleGeometry): Record<string, AnimationDef> {
  const sq = geo.squatLower;
  const sy = geo.shoulderY + sq;
  const lx = geo.armLeftX + 1;
  const rx = geo.armRightX + 2;
  const squatSide = { lower: sq, lean: 1, legs: 'squat' } as const;
  const squat = {
    lower: sq,
    legs: geo.squatKnees,
    legsY: geo.squatKneesY,
    legsOver: true,
  } as const;
  const squatBack = { lower: sq, legs: geo.squatBackLegs, legsY: geo.squatBackLegsY } as const;
  const four = (
    name: 'knap' | 'weave',
    side: readonly SideLayer[][],
    front: readonly ActionFront[],
    back: readonly ActionFront[],
  ): Record<string, AnimationDef> => {
    const frameMs = [...CRAFT_FRAME_MS[name]];
    return {
      [`${name}_e`]: { frames: side.map(facingRight), frameMs },
      [`${name}_w`]: { frames: side.map((layers) => facingLeft(parts, layers)), frameMs },
      [`${name}_s`]: { frames: front.map((pose) => actionFront(parts, geo, false, pose)), frameMs },
      [`${name}_n`]: { frames: back.map((pose) => actionFront(parts, geo, true, pose)), frameMs },
    };
  };

  // The hammer hand: up by the brow, half way, down on the stone, rebounding.
  const swing = [
    js([9, sy], [12, sy - 1], [13, sy - 6]),
    js([9, sy], [12, sy + 1], [14, sy - 2]),
    js([9, sy], [11, sy + 2], [13, sy + 2]),
    js([9, sy], [11, sy + 2], [13, sy + 1]),
  ];
  const nods = [0, 0, 1, 0];
  const knapE = swing.map((near, i) =>
    actionSide(parts, geo, {
      ...squatSide,
      nod: nods[i]!,
      near,
      far: js([8, sy], [10, sy + 3], [12, sy + 4]),
      nearOnTop: true,
    }),
  );
  const hammer: readonly (readonly [Joint[], Arm['on']])[] = [
    [js([lx, sy], [0, sy - 3], [1, sy - 7]), 'top'],
    [js([lx, sy], [0, sy - 1], [2, sy - 3]), 'top'],
    [js([lx, sy], [lx - 1, sy + 2], [5, sy + 3]), 'top'],
    [js([lx, sy], [lx - 1, sy + 1], [4, sy + 1]), 'top'],
  ];
  const hold: Arm = { joints: js([rx, sy], [rx, sy + 3], [10, sy + 4]), side: 1, on: 'top' };
  const knapS = hammer.map(
    ([joints, on], i): ActionFront => ({
      ...squat,
      nod: nods[i]!,
      arms: [{ joints, side: -1, on }, hold],
    }),
  );
  const knapN = hammer.map(
    ([joints], i): ActionFront => ({
      ...squatBack,
      nod: nods[i]!,
      arms: [{ joints, side: -1, on: 'under' }],
      hang: 'right',
    }),
  );

  // The hands over the lap: one pulls a strip up, the other holds; then they change.
  const lap = [
    [js([9, sy], [11, sy + 2], [13, sy + 1]), js([8, sy], [10, sy + 2], [11, sy + 3])],
    [js([9, sy], [12, sy + 1], [14, sy - 1]), js([8, sy], [10, sy + 2], [11, sy + 3])],
    [js([9, sy], [11, sy + 2], [12, sy + 2]), js([8, sy], [11, sy + 2], [14, sy + 1])],
    [js([9, sy], [11, sy + 2], [12, sy + 2]), js([8, sy], [11, sy + 1], [14, sy - 1])],
  ] as const;
  const weaveE = lap.map(([near, far]) =>
    actionSide(parts, geo, { ...squatSide, nod: 1, near, far, nearOnTop: true }),
  );
  const hands: readonly (readonly [number, number])[] = [
    [2, 1],
    [0, 2],
    [1, 2],
    [2, 0],
  ];
  const twoHands = ([left, right]: readonly [number, number], on: Arm['on']): Arm[] => [
    { joints: js([lx, sy], [lx - 1, sy + 2], [4, sy + left]), side: -1, on },
    { joints: js([rx, sy], [rx + 1, sy + 2], [11, sy + right]), side: 1, on },
  ];
  const weaveS = hands.map(
    (pair): ActionFront => ({ ...squat, nod: 1, arms: twoHands(pair, 'top') }),
  );
  const weaveN = hands.map(
    (pair): ActionFront => ({ ...squatBack, nod: 1, arms: twoHands(pair, 'under') }),
  );
  return { ...four('knap', knapE, knapS, knapN), ...four('weave', weaveE, weaveS, weaveN) };
}

/** A profile frame facing right. */
function facingRight(layers: readonly SideLayer[]): string {
  return composeFrame(W, H, layers);
}

/**
 * The same frame facing left: every part mirrored, and the light and the shade of its materials
 * swapped back so that light still falls from the upper left — except the skin of the head: the
 * face turned left looks into the light and keeps its colours (only the hair swaps).
 */
function facingLeft(parts: PersonParts, layers: readonly SideLayer[]): string {
  const body = { ...LIGHT_SWAP, ...parts.mirrorSwap };
  const head = Object.fromEntries(
    Object.entries(parts.mirrorSwap).filter(
      ([a, b]) => parts.hairShades.includes(a) || parts.hairShades.includes(b),
    ),
  );
  return composeFrame(
    W,
    H,
    layers.map((layer) => {
      const grid = mirrorFrame(layer.grid, layer.head ? head : body);
      const width = grid.indexOf('\n') < 0 ? grid.length : grid.indexOf('\n');
      return { ...layer, grid, x: W - (layer.x ?? 0) - width };
    }),
  );
}

/**
 * Every animation of a person, in the order the game and the gallery expect: standing, walking,
 * sitting, holding overhead, carrying — each in the four directions where it has them.
 * `scale` picks native body proportions (`adult`, `teen`, `child`); children also get `play_*`.
 */
export function personAnimations(
  parts: PersonParts,
  scale: PersonScale = 'adult',
): Record<string, AnimationDef> {
  const geo = GEOMETRIES[scale];
  const still = { legs: geo.legs, swing: 0, arms: 'down', sway: 0, hands: 0 } as const;
  // Standing: breathe out (all but the legs sink a pixel), blink, glance aside.
  const idleS = [
    frontFrame(parts, geo, false, { ...still, body: 0, head: 0, eyes: 'open' }),
    frontFrame(parts, geo, false, { ...still, body: 1, head: 1, eyes: 'open' }),
    frontFrame(parts, geo, false, { ...still, body: 0, head: 0, eyes: 'open' }),
    frontFrame(parts, geo, false, { ...still, body: 0, head: 0, eyes: 'blink' }),
    frontFrame(parts, geo, false, { ...still, body: 0, head: 0, eyes: 'open' }),
    frontFrame(parts, geo, false, { ...still, body: 1, head: 1, eyes: 'open' }),
    frontFrame(parts, geo, false, { ...still, body: 0, head: 0, eyes: 'glance' }),
  ];
  const idleMs = [800, 700, 600, 100, 500, 800, 900];
  const idleN = [0, 1, 0, 0, 0, 1, 0].map((sink) =>
    frontFrame(parts, geo, true, { ...still, body: sink, head: sink, eyes: 'open' }),
  );
  const sideStill = {
    legs: [geo.underLeg, geo.underLeg] as readonly [LegPose, LegPose],
    swing: 0,
    arms: 'down' as const,
    sway: 0,
    hands: 0,
  };
  const idleE = [0, 1, 0, -1, 0, 1, 0].map((sink) =>
    sideFrame(parts, geo, {
      ...sideStill,
      body: Math.max(sink, 0),
      head: Math.max(sink, 0),
      blink: sink < 0,
    }),
  );

  const walk = (back: boolean, arms: 'down' | 'up') =>
    geo.frontSteps.map(([legs, swing], i) =>
      frontFrame(parts, geo, back, {
        legs,
        body: BOB[i]!,
        head: headBob(i),
        swing: arms === 'down' ? swing : 0,
        arms,
        eyes: 'open',
        sway: SKIRT_SWAY[i]!,
        hands: BOB[i]!,
      }),
    );
  const walkSide = (arms: 'down' | 'up') =>
    geo.sideSteps.map((legs, i) =>
      sideFrame(parts, geo, {
        legs,
        body: BOB[i]!,
        head: headBob(i),
        swing: SIDE_SWING[i]!,
        arms,
        blink: false,
        sway: -Math.abs(SKIRT_SWAY[i]!),
        hands: BOB[i]!,
      }),
    );
  const walkE = walkSide('down');
  const sitE = [
    sitFrame(parts, geo, 0, false),
    sitFrame(parts, geo, 1, false),
    sitFrame(parts, geo, 0, true),
  ];
  const right = (frames: readonly SideLayer[][]) => frames.map(facingRight);
  const left = (frames: readonly SideLayer[][]) => frames.map((f) => facingLeft(parts, f));
  const sitMs = [900, 800, 100];

  // Holding a load overhead: arms up, breathing; carrying: the same arms on the walk.
  const holdS = [0, 1].map((sink) =>
    frontFrame(parts, geo, false, { ...still, arms: 'up', body: sink, head: sink, eyes: 'open' }),
  );
  const holdN = [0, 1].map((sink) =>
    frontFrame(parts, geo, true, { ...still, arms: 'up', body: sink, head: sink, eyes: 'open' }),
  );
  const holdE = [0, 1].map((sink) =>
    sideFrame(parts, geo, { ...sideStill, arms: 'up', body: sink, head: sink, blink: false }),
  );
  const holdMs = [900, 700];
  const carryE = walkSide('up');

  const result: Record<string, AnimationDef> = {
    idle_s: { frames: idleS, frameMs: idleMs },
    idle_n: { frames: idleN, frameMs: idleMs },
    idle_e: { frames: right(idleE), frameMs: idleMs },
    idle_w: { frames: left(idleE), frameMs: idleMs },
    walk_s: { frames: walk(false, 'down'), frameMs: WALK_FRAME_MS },
    walk_n: { frames: walk(true, 'down'), frameMs: WALK_FRAME_MS },
    walk_e: { frames: right(walkE), frameMs: WALK_FRAME_MS },
    walk_w: { frames: left(walkE), frameMs: WALK_FRAME_MS },
    sit_e: { frames: right(sitE), frameMs: sitMs },
    sit_w: { frames: left(sitE), frameMs: sitMs },
    hold_s: { frames: holdS, frameMs: holdMs },
    hold_n: { frames: holdN, frameMs: holdMs },
    hold_e: { frames: right(holdE), frameMs: holdMs },
    hold_w: { frames: left(holdE), frameMs: holdMs },
    carry_s: { frames: walk(false, 'up'), frameMs: WALK_FRAME_MS },
    carry_n: { frames: walk(true, 'up'), frameMs: WALK_FRAME_MS },
    carry_e: { frames: right(carryE), frameMs: WALK_FRAME_MS },
    carry_w: { frames: left(carryE), frameMs: WALK_FRAME_MS },
    ...actionAnimations(parts, geo),
    ...(scale === 'adult' ? craftAnimations(parts, geo) : {}),
    ...(scale === 'child' ? {} : buildAnimations(parts, geo)),
  };

  if (scale === 'child') {
    for (const dir of DIRECTIONS) {
      const stand = result[`idle_${dir}`]!.frames[0]!;
      const armsUp = result[`hold_${dir}`]!.frames[0]!;
      result[`play_${dir}`] = {
        frameMs: 140,
        frames: [stand, liftFrame(armsUp, 1), liftFrame(armsUp, 2), liftFrame(stand, 1)],
      };
    }
  }

  return result;
}

// ---- Elder proportions (step 2.4, GDD §4.3): stooped with walking staff. ----

export type SpriteStage = 'elder';

/** Row & column map for elders (22 px tall, stooped head shifted 1 px forward in profile). */
const ELDER_ROWS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22, 23,
] as const;

function elderFrame(frame: string, dir: Direction): string {
  const src = frame
    .trim()
    .split('\n')
    .map((r) => r.trim());
  const padTop = H - ELDER_ROWS.length;
  const empty = '.'.repeat(W);
  const out: string[] = [];
  for (let i = 0; i < padTop; i++) out.push(empty);
  for (const sy of ELDER_ROWS) {
    let line = src[sy] ?? empty;
    if (sy <= 9 && (dir === 'e' || dir === 'w')) {
      line = dir === 'e' ? `.${line.slice(0, W - 1)}` : `${line.slice(1)}.`;
    }
    out.push(line);
  }
  return out.join('\n');
}

/** Shift a frame upward by `dy` pixels (for a child's joyful play hop). */
function liftFrame(frame: string, dy: number): string {
  if (dy <= 0) return frame;
  const rows = frame.trim().split('\n');
  const empty = '.'.repeat(W);
  return [...rows.slice(dy), ...Array.from({ length: dy }, () => empty)].join('\n');
}

/** Draw a wooden walking staff (`t`/`T` = bark.1/bark.2) beside an elder on idle/walk frames. */
function addStaff(frame: string, dir: Direction): string {
  const rows = frame
    .trim()
    .split('\n')
    .map((r) => [...r]);
  const col = dir === 'w' ? 2 : 13;
  for (let y = 11; y <= 23; y++) {
    const row = rows[y];
    if (!row) continue;
    if (row[col] === '.') row[col] = y % 2 === 0 ? 'T' : 't';
  }
  return rows.map((r) => r.join('')).join('\n');
}

function directionOfAnim(name: string): Direction {
  const suffix = name.slice(-1);
  if (suffix === 'n' || suffix === 'e' || suffix === 'w') return suffix;
  return 's';
}

/**
 * Build every animation of an elder (50+, GDD §4.3) from adult `PersonParts`: slightly shorter,
 * stooped head in profile, and a wooden walking staff on idle/walk.
 */
export function stageAnimations(
  parts: PersonParts,
  _stage: SpriteStage,
): Record<string, AnimationDef> {
  const base = personAnimations(parts);
  const result: Record<string, AnimationDef> = {};
  for (const [name, anim] of Object.entries(base)) {
    const dir = directionOfAnim(name);
    const withStaff = name.startsWith('idle_') || name.startsWith('walk_');
    const frames = anim.frames.map((frame) => {
      const scaled = elderFrame(frame, dir);
      return withStaff ? addStaff(scaled, dir) : scaled;
    });
    result[name] = { ...anim, frames };
  }
  return result;
}

/** Keep only legend entries that appear in at least one frame of `animations`. */
export function usedLegend<T extends string>(
  legend: Readonly<Record<string, T>>,
  animations: Readonly<Record<string, AnimationDef>>,
): Record<string, T> {
  const seen = new Set<string>();
  for (const anim of Object.values(animations)) {
    for (const frame of anim.frames) {
      for (const ch of frame) seen.add(ch);
    }
  }
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(legend)) {
    if (seen.has(k)) out[k] = v;
  }
  return out;
}
