/**
 * The rig of four-legged animals (step 3.7, GDD §10.5): a pose is a handful of numbers — where the
 * chest, the rump, the head and the hooves are — and the picture is made from them, like the limbs
 * of people (./rig.ts) and the crowns of trees (./foliage.ts). A walk or a gallop is a table of
 * poses, so every animal of a build has the same full set of animations.
 *
 * The body is painted from round volumes (chains of circles): every pixel knows which way its
 * surface looks, and the light from the upper left (docs/ART.md) picks one of three shades of the
 * coat. That is why the animal facing left is not a mirror of the one facing right: the geometry is
 * mirrored first, the light falls afterwards. Around the body goes a one-pixel outline; the thin
 * lower legs are drawn without one (a light and a dark column), or they would look like logs.
 *
 * Coordinates of a pose: x — forward (towards the head) from the anchor, y — up from the ground,
 * pixels. Pure functions on strings: sprite files call them at import; the grids are checked like
 * any others (src/art/sprite.ts).
 */
import { type Joint, segment } from './rig.ts';
import { type AnimationDef, TRANSPARENT } from './sprite.ts';

/** Symbols of the grids; a sprite's legend gives them colours (`COAT` below). */
export const ANIMAL_INK = {
  outline: 'o',
  /** The coat, dark → light. */
  coat: ['a', 'b', 'c'],
  /** The pale underside, the rump and the tail, dark → light. */
  pale: ['p', 'P'],
  eye: 'e',
  horn: ['h', 'H', 't'],
} as const;

interface Ball {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

type Material = 'coat' | 'pale';

/** Light from the upper left (screen coordinates: y down). */
const LIGHT = { x: -0.45, y: -0.89 } as const;

/** A canvas of symbols; world of a pose → pixels, facing right (dir 1) or left (−1). */
class Canvas {
  readonly width: number;
  readonly height: number;
  readonly dir: 1 | -1;
  readonly originX: number;
  readonly ground: number;
  readonly rows: string[][];

  constructor(width: number, height: number, dir: 1 | -1, originX: number, ground: number) {
    this.width = width;
    this.height = height;
    this.dir = dir;
    this.originX = originX;
    this.ground = ground;
    this.rows = Array.from({ length: height }, () => Array<string>(width).fill(TRANSPARENT));
  }

  /** Centre of a pose point in continuous pixel coordinates (pixel n covers n…n+1). */
  at(x: number, y: number): { x: number; y: number } {
    return { x: this.originX + this.dir * x, y: this.ground - y };
  }

  get(x: number, y: number): string {
    return this.rows[y]?.[x] ?? TRANSPARENT;
  }

  set(x: number, y: number, symbol: string): void {
    const row = this.rows[y];
    if (row && x >= 0 && x < this.width) row[x] = symbol;
  }

  /** One pixel at a pose point. */
  dot(x: number, y: number, symbol: string): void {
    const p = this.at(x, y);
    this.set(Math.floor(p.x), Math.floor(p.y), symbol);
  }

  /** A chain of circles as one round volume, shaded by the light; `lift` makes it lighter or darker. */
  volume(chain: readonly Ball[], material: Material, lift = 0): void {
    const balls = chain.map((ball) => ({ ...this.at(ball.x, ball.y), r: ball.r }));
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        // The surface of the nearest link of the chain: depth inside it and which way it looks.
        let best = Number.POSITIVE_INFINITY;
        let nx = 0;
        let ny = 0;
        for (let i = 0; i < balls.length; i++) {
          const a = balls[i]!;
          const b = balls[Math.min(i + 1, balls.length - 1)]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const length = dx * dx + dy * dy;
          const t =
            length === 0
              ? 0
              : Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / length));
          const r = a.r + (b.r - a.r) * t;
          const ox = px - (a.x + dx * t);
          const oy = py - (a.y + dy * t);
          const d = Math.sqrt(ox * ox + oy * oy) / r;
          if (d < best) {
            best = d;
            nx = ox / r;
            ny = oy / r;
          }
        }
        if (best > 1) continue;
        const light = nx * LIGHT.x + ny * LIGHT.y + lift;
        if (material === 'coat') {
          const [dark, base, bright] = ANIMAL_INK.coat;
          this.set(x, y, light > 0.42 ? bright : light > -0.42 ? base : dark);
        } else {
          this.set(x, y, ANIMAL_INK.pale[light > -0.1 ? 1 : 0]);
        }
      }
    }
  }

  /** A line of pixels through pose points. */
  line(points: readonly Joint[], symbol: string): void {
    for (let i = 0; i + 1 < points.length; i++) {
      const a = this.at(points[i]!.x, points[i]!.y);
      const b = this.at(points[i + 1]!.x, points[i + 1]!.y);
      for (const p of segment(
        { x: Math.floor(a.x), y: Math.floor(a.y) },
        { x: Math.floor(b.x), y: Math.floor(b.y) },
      )) {
        this.set(p.x, p.y, symbol);
      }
    }
  }

  /** The outline of everything drawn so far: empty pixels beside it, corners left open. */
  outline(): void {
    const filled = (x: number, y: number) => this.get(x, y) !== TRANSPARENT;
    const ring: Joint[] = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (filled(x, y)) continue;
        if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) {
          ring.push({ x, y });
        }
      }
    }
    for (const p of ring) this.set(p.x, p.y, ANIMAL_INK.outline);
  }

  toString(): string {
    return this.rows.map((row) => row.join('')).join('\n');
  }
}

/** The build of an animal: sizes in pixels, the same in every pose. */
export interface Build {
  readonly width: number;
  readonly height: number;
  /** The anchor: between the feet, x from the left edge facing right (facing left — mirrored). */
  readonly anchorX: number;
  /** Half the distance between the shoulders and the hips. */
  readonly body: number;
  /** Radii of the chest, the belly, the rump. */
  readonly chest: number;
  readonly belly: number;
  readonly rump: number;
  /** Radii of the neck at the shoulders and at the head; how long it is. */
  readonly neck: readonly [number, number];
  readonly neckLength: number;
  readonly head: number;
  readonly muzzle: number;
  readonly ear: number;
  /** Height of the shoulders over the ground (the middle of the chest). */
  readonly leg: number;
  /** Antlers: beams as pose points from the crown of the head, forward and up; null — none. */
  readonly antlers: readonly (readonly Joint[])[] | null;
  /** Pale spots of a fawn. */
  readonly spots: boolean;
  /** A mane under the neck (a stag). */
  readonly mane: boolean;
}

/** One leg of a pose: where its hoof is, relative to the hip, and how high over the ground. */
interface Hoof {
  readonly x: number;
  readonly lift: number;
}

export interface Pose {
  /** How far the whole body is lower (negative — in the air), pixels. */
  readonly sink: number;
  /** The neck: angle from the horizon, degrees (90 — straight up, −50 — grazing). */
  readonly neck: number;
  /** How far the muzzle points down, degrees below the horizon. */
  readonly nod: number;
  /** Hooves: near front, far front, near hind, far hind. */
  readonly hooves: readonly [Hoof, Hoof, Hoof, Hoof];
  /** The chest is this much higher than the rump. */
  readonly tilt?: number;
  /** Ears laid back (running) or one flicked. */
  readonly ears?: 'up' | 'back' | 'flick';
  readonly tail?: 'down' | 'up' | 'side';
  readonly blink?: boolean;
  /** Lying with the legs folded. */
  readonly lying?: boolean;
}

const RAD = Math.PI / 180;
/** Neck and head of an animal standing at ease. */
const UP = { neck: 62, nod: 18 } as const;

function drawAnimal(build: Build, pose: Pose, dir: 1 | -1): string {
  const originX = dir === 1 ? build.anchorX : build.width - build.anchorX;
  const c = new Canvas(build.width, build.height, dir, originX, build.height - 1);
  const [coatDark, coatBase] = ANIMAL_INK.coat;
  const tilt = pose.tilt ?? 0;
  const height = pose.lying ? build.belly + 1 : build.leg - pose.sink;
  const chest = { x: build.body, y: height + tilt / 2, r: build.chest };
  const rump = { x: -build.body, y: height + 0.4 - tilt / 2, r: build.rump };
  const belly = { x: -0.5, y: height - 0.2, r: build.belly };

  /** A leg from the hip to its hoof: a thigh of volume, a thin shin (see the header). */
  const leg = (hoof: Hoof, front: boolean, far: boolean) => {
    const hip = front
      ? { x: chest.x + (far ? 1.2 : 0.2), y: chest.y - build.chest * 0.35 }
      : { x: rump.x + (far ? 1.2 : -0.2), y: rump.y - build.rump * 0.2 };
    const end = { x: hip.x + hoof.x, y: hoof.lift };
    const length = hip.y - end.y;
    // The knee of a front leg bends forward, the hock of a hind one — back.
    const bend = front ? hoof.lift * 0.45 : -1.1 - hoof.lift * 0.35;
    const knee = { x: hip.x + hoof.x * 0.45 + bend, y: end.y + length * 0.46 };
    return { hip, knee, end };
  };
  const [nearFront, farFront, nearHind, farHind] = pose.hooves;
  const legs = pose.lying
    ? []
    : [
        { ...leg(farFront, true, true), far: true, front: true },
        { ...leg(farHind, false, true), far: true, front: false },
        { ...leg(nearFront, true, false), far: false, front: true },
        { ...leg(nearHind, false, false), far: false, front: false },
      ];
  const thick = build.leg > 9 ? 1.35 : 0.9;

  // Far thighs first, then the body over them.
  for (const l of legs) {
    if (!l.far) continue;
    c.volume(
      [
        { ...l.hip, r: thick + 0.5 },
        { ...l.knee, r: thick * 0.7 },
      ],
      'coat',
      -0.9,
    );
  }
  const neckAngle = pose.neck * RAD;
  const nape = { x: chest.x + build.chest * 0.35, y: chest.y + build.chest * 0.35 };
  // Reaching down to the grass the neck stretches.
  const neckLength = build.neckLength * (pose.neck < 0 ? 1.24 : 1);
  const poll = {
    x: nape.x + Math.cos(neckAngle) * neckLength,
    y: nape.y + Math.sin(neckAngle) * neckLength,
  };
  const nod = pose.nod * RAD;
  const reach = build.head * 2.1;
  const nose = { x: poll.x + Math.cos(nod) * reach, y: poll.y - Math.sin(nod) * reach };

  c.volume([rump, belly, chest], 'coat');
  // The pale belly shows under the coat between the legs.
  if (!pose.lying) {
    for (let x = -build.body + 3.4; x <= build.body - 3; x += 0.5) {
      c.dot(x, height - build.belly + 0.6, ANIMAL_INK.pale[0]);
    }
  }
  c.volume(
    [
      { ...nape, r: build.neck[0] },
      { ...poll, r: build.neck[1] },
    ],
    'coat',
  );
  if (build.mane) {
    // A dark mane hangs under a stag's neck.
    c.volume(
      [
        { x: nape.x + 1.1, y: nape.y - 1.4, r: build.neck[0] * 0.62 },
        { x: (nape.x + poll.x) / 2 + 1, y: (nape.y + poll.y) / 2 - 1.2, r: build.neck[1] * 0.75 },
      ],
      'coat',
      -0.8,
    );
  }
  for (const l of legs) {
    if (l.far) continue;
    const r = l.front ? thick + 0.5 : thick + 1.1;
    c.volume(
      [
        { ...l.hip, r },
        { ...l.knee, r: thick * 0.65 },
      ],
      'coat',
      l.front ? -0.1 : 0.05,
    );
  }
  if (pose.lying) {
    // Folded legs: a front one under the chest, a hind one along the belly.
    c.volume(
      [
        { x: chest.x - 0.5, y: 1.6, r: 1.1 },
        { x: chest.x + 4, y: 1.3, r: 0.9 },
      ],
      'coat',
      -0.2,
    );
    c.volume(
      [
        { x: rump.x + 0.5, y: 2.6, r: thick + 1.2 },
        { x: rump.x + 5, y: 1.4, r: 1 },
      ],
      'coat',
      -0.1,
    );
  }
  // The rump: a pale patch and the tail.
  c.volume([{ x: rump.x - build.rump * 0.72, y: rump.y + 0.2, r: build.rump * 0.42 }], 'pale');
  const tailLength = Math.max(1.5, build.rump * 0.55);
  const tail =
    pose.tail === 'up'
      ? { x: rump.x - build.rump - 0.8, y: rump.y + build.rump * 0.7 + tailLength }
      : pose.tail === 'side'
        ? { x: rump.x - build.rump - tailLength, y: rump.y + 0.4 }
        : { x: rump.x - build.rump - 0.3, y: rump.y - tailLength * 0.6 };
  c.volume(
    [
      { x: rump.x - build.rump + 0.2, y: rump.y + build.rump * 0.4, r: 1 },
      { ...tail, r: 0.8 },
    ],
    'pale',
  );

  c.volume(
    [
      { ...poll, r: build.head },
      { ...nose, r: build.muzzle },
    ],
    'coat',
    0.12,
  );
  // Directions on the head: along the muzzle and up from it.
  const up = { x: Math.sin(nod), y: Math.cos(nod) };
  const along = { x: Math.cos(nod), y: -Math.sin(nod) };
  const onHead = (forward: number, high: number) => ({
    x: poll.x + along.x * forward + up.x * high,
    y: poll.y + along.y * forward + up.y * high,
  });
  // The ear: a leaf leaning back — up, flicked aside or laid along the neck.
  const root = onHead(-build.head * 0.5, build.head * 0.65);
  const lean = { up: [-0.8, 0.6], flick: [-1, 0.1], back: [-0.98, 0.2] } as const;
  const [leanX, leanY] = lean[pose.ears ?? 'up'];
  c.volume(
    [
      { ...root, r: 0.8 },
      { x: root.x + leanX * build.ear * 0.55, y: root.y + leanY * build.ear * 0.55, r: 1.1 },
      { x: root.x + leanX * build.ear, y: root.y + leanY * build.ear, r: 0.55 },
    ],
    'coat',
    -0.15,
  );
  c.outline();

  // Shins and hooves: a light column and a dark one, no outline.
  const shin = (l: (typeof legs)[number]) => {
    const light = l.far ? coatDark : coatBase;
    const points = [
      { x: l.knee.x, y: l.knee.y },
      { x: l.end.x, y: l.end.y },
    ];
    const shift = dir === 1 ? 1 : -1; // the dark column is on the right of the screen
    c.line(
      points.map((p) => ({ x: p.x + shift, y: p.y })),
      ANIMAL_INK.outline,
    );
    c.line(points, light);
    c.dot(l.end.x, l.end.y, ANIMAL_INK.outline);
  };
  for (const l of legs) if (l.far) shin(l);
  for (const l of legs) if (!l.far) shin(l);

  // The face: the eye, the dark nose, the pale chin.
  if (!pose.blink) {
    const eye = onHead(build.head * 0.55, build.head * 0.25);
    c.dot(eye.x, eye.y, ANIMAL_INK.eye);
  }
  const snout = onHead(reach + build.muzzle * 0.55, build.muzzle * 0.2);
  c.dot(snout.x, snout.y, ANIMAL_INK.eye);
  const chin = onHead(reach * 0.75, -build.muzzle * 0.65);
  c.dot(chin.x, chin.y, ANIMAL_INK.pale[1]);
  if (build.spots) {
    for (const [x, y] of [
      [-0.75, 0.55],
      [-0.2, 0.2],
      [0.25, 0.6],
      [-0.5, -0.1],
      [0.6, 0.1],
    ] as const) {
      c.dot(x * build.body, height + y * build.belly, ANIMAL_INK.pale[1]);
    }
  }
  if (build.antlers) {
    const crown = onHead(-build.head * 0.1, build.head * 1.05);
    const [dark, light, tip] = ANIMAL_INK.horn;
    // The antlers are drawn for a raised head and turn with it.
    const turn = (UP.nod - pose.nod) * RAD;
    const at = (p: Joint, ahead: number) => ({
      x: crown.x + ahead + p.x * Math.cos(turn) - p.y * Math.sin(turn),
      y: crown.y + p.x * Math.sin(turn) + p.y * Math.cos(turn),
    });
    // The far antler — darker, a little ahead; the near one over it, with pale tips.
    for (const beam of build.antlers)
      c.line(
        beam.map((p) => at(p, 2.2)),
        dark,
      );
    for (const beam of build.antlers)
      c.line(
        beam.map((p) => at(p, 0)),
        light,
      );
    for (const beam of build.antlers) {
      const end = at(beam[beam.length - 1]!, 0);
      c.dot(end.x, end.y, tip);
    }
  }
  return c.toString();
}

const REST: Pose['hooves'] = [
  { x: 0, lift: 0 },
  { x: 1.3, lift: 0 },
  { x: 0, lift: 0 },
  { x: 1.3, lift: 0 },
];

/** … and with the muzzle in the grass. */
const DOWN = { neck: -56, nod: 50 } as const;

/** How many frames the walk and the gallop have; the renderer picks them by the way gone. */
export const ANIMAL_WALK_FRAMES = 8;
export const ANIMAL_RUN_FRAMES = 6;

/** A walking hoof at `phase` 0…1 of the step: three quarters on the ground going back, then a swing. */
function walkHoof(phase: number, stride: number, lift: number): Hoof {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.65) return { x: stride * (0.5 - p / 0.65), lift: 0 };
  const t = (p - 0.65) / 0.35;
  return { x: stride * (t - 0.5), lift: lift * 4 * t * (1 - t) };
}

type Frame = Pose;

/**
 * The gallop: gathered under the body → pushing off → flying stretched out → landing on the front
 * legs. Six key poses; `s` — the scale of the reach (the build's leg).
 */
function gallop(s: number): Frame[] {
  const h = (x: number, lift: number): Hoof => ({ x: x * s, lift: lift * s });
  return [
    // Hind legs under the belly, front ones folded: about to spring.
    {
      sink: 0.5,
      neck: 50,
      nod: 12,
      tilt: 1,
      ears: 'back',
      tail: 'up',
      hooves: [h(0.1, 0.42), h(0.25, 0.34), h(0.4, 0), h(0.52, 0.02)],
    },
    {
      sink: -0.8,
      neck: 46,
      nod: 10,
      tilt: 2,
      ears: 'back',
      tail: 'up',
      hooves: [h(0.42, 0.4), h(0.55, 0.32), h(-0.15, 0), h(0.05, 0)],
    },
    // Stretched out in the air.
    {
      sink: -2.4,
      neck: 40,
      nod: 8,
      tilt: 1,
      ears: 'back',
      tail: 'up',
      hooves: [h(0.62, 0.32), h(0.72, 0.4), h(-0.62, 0.22), h(-0.5, 0.3)],
    },
    {
      sink: -2,
      neck: 38,
      nod: 10,
      tilt: -1,
      ears: 'back',
      tail: 'up',
      hooves: [h(0.55, 0.14), h(0.66, 0.24), h(-0.6, 0.36), h(-0.48, 0.44)],
    },
    // Landing on the front legs, the hind ones swing in.
    {
      sink: -0.4,
      neck: 42,
      nod: 14,
      tilt: -2,
      ears: 'back',
      tail: 'up',
      hooves: [h(0.12, 0), h(0.4, 0), h(-0.32, 0.44), h(-0.18, 0.5)],
    },
    {
      sink: 0.4,
      neck: 48,
      nod: 14,
      tilt: -1,
      ears: 'back',
      tail: 'up',
      hooves: [h(-0.4, 0.08), h(-0.2, 0), h(0.12, 0.3), h(0.26, 0.36)],
    },
  ];
}

/** The animations of an animal of this build, facing right (`_e`) and left (`_w`). */
export function animalAnimations(build: Build): Record<string, AnimationDef> {
  const stride = build.leg * 0.62;
  const lift = build.leg * 0.2;
  const walk: Frame[] = Array.from({ length: ANIMAL_WALK_FRAMES }, (_, i) => {
    const p = i / ANIMAL_WALK_FRAMES;
    return {
      sink: i % 4 === 1 ? 0.6 : 0,
      neck: 54 + (i % 4 < 2 ? 0 : 5),
      nod: 20,
      tail: 'down',
      hooves: [
        walkHoof(p, stride, lift),
        walkHoof(p + 0.5, stride, lift),
        walkHoof(p + 0.25, stride, lift),
        walkHoof(p + 0.75, stride, lift),
      ],
    };
  });
  const stand: Frame = { sink: 0, ...UP, hooves: REST };
  const graze: Frame = {
    sink: 0,
    ...DOWN,
    hooves: [{ x: 1.4, lift: 0 }, { x: -1, lift: 0 }, REST[2], REST[3]],
  };
  const low: Frame = { sink: 0, neck: 58, nod: 22, hooves: REST, lying: true };
  const asleep: Frame = { ...low, neck: 12, nod: 40, blink: true, ears: 'back' };

  const frames = (poses: readonly Frame[], frameMs: number | number[]) => ({ poses, frameMs });
  const set: Record<string, { poses: readonly Frame[]; frameMs: number | number[] }> = {
    // Standing: looks, flicks an ear, wags its tail, blinks.
    stand: frames(
      [
        stand,
        { ...stand, ears: 'flick' },
        stand,
        { ...stand, tail: 'side' },
        { ...stand, blink: true },
      ],
      [1400, 200, 1100, 200, 100],
    ),
    // Alert: the neck straight up, frozen, the ears high.
    alert: frames(
      [
        { ...stand, neck: 74, nod: 6 },
        { ...stand, neck: 74, nod: 6, ears: 'flick' },
      ],
      [1300, 200],
    ),
    walk: frames(walk, 100),
    run: frames(gallop(build.leg), 100),
    // Grazing: plucks (the muzzle down and up), chews, flicks an ear.
    graze: frames(
      [
        graze,
        { ...graze, neck: -52, nod: 44 },
        graze,
        { ...graze, neck: -54, nod: 52, tail: 'side' },
        { ...graze, neck: -36, nod: 40, ears: 'flick' },
        { ...graze, neck: -36, nod: 44 },
      ],
      [400, 200, 300, 200, 300, 500],
    ),
    // Drinking: the muzzle at the water, small laps.
    drink: frames(
      [
        { ...graze, neck: -59, nod: 52 },
        { ...graze, neck: -56, nod: 48 },
        { ...graze, neck: -59, nod: 52, ears: 'flick' },
        { ...graze, neck: -56, nod: 48 },
      ],
      [400, 300, 400, 300],
    ),
    lie: frames(
      [low, { ...low, ears: 'flick' }, low, { ...low, blink: true }],
      [1800, 200, 1200, 100],
    ),
    sleep: frames([asleep, { ...asleep, neck: 14 }], [1100, 1100]),
  };
  const result: Record<string, AnimationDef> = {};
  for (const [name, { poses, frameMs }] of Object.entries(set)) {
    for (const [side, dir] of [
      ['e', 1],
      ['w', -1],
    ] as const) {
      result[`${name}_${side}`] = {
        frames: poses.map((pose) => drawAnimal(build, pose, dir)),
        frameMs,
      };
    }
  }
  return result;
}
