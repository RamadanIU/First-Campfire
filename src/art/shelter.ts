/**
 * Shelters that grow as they are built (step 3.3, GDD §6.3): pegs and a cord on the grass, a cleared
 * patch, a frame of poles, courses of boughs laid from the ground up, the finished thing. Every
 * stage of a building is an animation of one sprite (`marking`, `clearing`, `frame`, `covering` —
 * its frames are the steps of the work, src/render/buildings.ts picks one by the share done —
 * and `idle`, `snow`: finished), drawn by the same few strokes, so a pole put up in one frame stands
 * on the same pixels in the next.
 *
 * The hut (`hutFrames`) is a cone of poles round an ellipse on the ground; the lean-to
 * (`leanToFrames`) — a roof on two forked posts, open towards the viewer. Light from the upper left,
 * pure functions of numbers: the same picture everywhere.
 */
import { noise } from './foliage.ts';
import { type Joint, segment } from './rig.ts';
import { TRANSPARENT } from './sprite.ts';

/** What the characters of the frames are: the legend of both sprites. */
export const SHELTER_LEGEND = {
  o: 'bark.0',
  B: 'bark.1',
  C: 'bark.2',
  D: 'bark.3',
  n: 'ink.0',
  // Leafy boughs (recoloured by the seasons), dry grass and hides over them, a cord.
  0: 'leaf.0',
  1: 'leaf.1',
  2: 'leaf.2',
  3: 'leaf.3',
  4: 'leaf.4',
  h: 'hide.0',
  i: 'hide.1',
  j: 'hide.2',
  s: 'sand.1',
  // The cleared earth.
  x: 'dirt.0',
  y: 'dirt.1',
  w: 'dirt.2',
  // Snow on the roof.
  t: 'bone.1',
  T: 'bone.2',
} as const;

/** A picture being drawn. */
class Sheet {
  readonly rows: string[][];
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.rows = Array.from({ length: height }, () => Array<string>(width).fill(TRANSPARENT));
  }
  at(x: number, y: number): string {
    return this.rows[y]?.[x] ?? TRANSPARENT;
  }
  put(x: number, y: number, symbol: string): void {
    const row = this.rows[y];
    if (row && x >= 0 && x < this.width) row[x] = symbol;
  }
  toString(): string {
    return this.rows.map((row) => row.join('')).join('\n');
  }
}

const joint = (x: number, y: number): Joint => ({ x: Math.round(x), y: Math.round(y) });

/** A pole two pixels thick, lit on the left (or from above, if it lies flat), dark on the other side. */
function pole(sheet: Sheet, from: Joint, to: Joint, far = false): void {
  const flat = Math.abs(to.x - from.x) > Math.abs(to.y - from.y);
  const [light, dark, edge] = far ? ['B', 'o', 'o'] : ['D', 'C', 'o'];
  const line = segment(from, to);
  for (const { x, y } of line) {
    if (flat) sheet.put(x, y + 2, edge);
    else sheet.put(x + 2, y, edge);
  }
  for (const { x, y } of line) {
    sheet.put(x, y, light);
    if (flat) sheet.put(x, y + 1, dark);
    else sheet.put(x + 1, y, dark);
  }
}

/** The patch of a building on the ground: an ellipse. */
interface Patch {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}

function rim(patch: Patch, angle: number): Joint {
  return joint(patch.cx + patch.rx * Math.cos(angle), patch.cy + patch.ry * Math.sin(angle));
}

/** Bare trampled earth: the share `done` of the patch, from the middle outwards, its edge ragged. */
function earth(sheet: Sheet, patch: Patch, done: number): void {
  const { cx, cy, rx, ry } = patch;
  for (let y = 0; y < sheet.height; y++) {
    for (let x = 0; x < sheet.width; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const edge = 0.94 + 0.16 * (noise(3, x >> 1, y) - 0.5);
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far > edge) continue;
      // Not cleared yet: in patches, so the work reads as going on over the whole place.
      if (done < 1 && noise(11, x >> 2, y >> 1) * 0.55 + far * 0.45 > done) continue;
      const grain = noise(5, x >> 1, y);
      sheet.put(x, y, far > edge - 0.12 ? 'x' : grain < 0.16 ? 'x' : grain > 0.86 ? 'w' : 'y');
    }
  }
}

const PEGS = 8;

/** Pegs round the patch: `count` of them driven in; the cord between them. */
function pegs(sheet: Sheet, patch: Patch, count: number): void {
  const places = Array.from({ length: PEGS }, (_, i) =>
    rim(patch, Math.PI * 1.25 + (2 * Math.PI * i) / PEGS),
  );
  const cord = (a: Joint, b: Joint) => {
    for (const [i, { x, y }] of segment(joint(a.x, a.y - 4), joint(b.x, b.y - 4)).entries()) {
      const sag = i > 2 && i < 40 ? 1 : 0;
      sheet.put(x, y + sag, i % 4 === 3 ? 'i' : 's');
    }
  };
  for (let i = 0; i + 1 < count; i++) cord(places[i]!, places[i + 1]!);
  if (count >= PEGS) cord(places[PEGS - 1]!, places[0]!);
  for (const { x, y } of places.slice(0, count).sort((a, b) => a.y - b.y)) {
    for (let up = 0; up <= 6; up++) {
      sheet.put(x, y - up, up === 6 ? 's' : 'D');
      sheet.put(x + 1, y - up, up === 6 ? 'j' : 'B');
      sheet.put(x + 2, y - up, 'o');
    }
    sheet.put(x, y + 1, 'o');
    sheet.put(x + 1, y + 1, 'o');
    sheet.put(x, y - 7, 'o');
    sheet.put(x + 1, y - 7, 'o');
  }
}

/** The colour of a course of the thatch: `light` 0…1; green boughs among dry grass. */
function thatch(seed: number, row: number, column: number, light: number): string {
  const kind = noise(seed, row, column >> 1);
  const leafy = kind < 0.5;
  const level = Math.max(0, Math.min(3, Math.floor(light * 4)));
  return leafy ? ['0', '1', '2', '3'][level]! : ['h', 'i', 'j', 's'][level]!;
}

// ── The hut: a cone ───────────────────────────────────────────────────────────────────────────

export const HUT = { width: 56, height: 58, anchor: { x: 27, y: 55 } } as const;
const HUT_PATCH: Patch = { cx: 27, cy: 45, rx: 24, ry: 10 };
const APEX = { x: 27, y: 9 };
/** The angles of the twelve poles (0 — to the right, a quarter — towards the viewer): far ones first. */
const RAFTERS: readonly number[] = [
  // The first three stand by themselves, the next fill the gaps.
  1.0, 0.0, 1.52, 0.37, 0.63, 0.2, 0.8, 1.26, 1.74, 0.1, 0.9, 0.28,
].map((turn) => turn * Math.PI);
const COURSES = 7;

/** The end of a pole past the crossing: the thin ends stick out, each its own way. */
function tipOf(angle: number): Joint {
  const foot = rim(HUT_PATCH, angle);
  const over = 0.17 + 0.07 * noise(9, Math.round(angle * 10));
  return joint(APEX.x + (APEX.x - foot.x) * over * 1.7, APEX.y + (APEX.y - foot.y) * over);
}

function rafter(sheet: Sheet, angle: number): void {
  const far = Math.sin(angle) < -0.2;
  if (Math.abs(Math.cos(angle)) > 0.35) pole(sheet, joint(APEX.x, APEX.y), tipOf(angle), far);
  pole(sheet, rim(HUT_PATCH, angle), joint(APEX.x, APEX.y - 1), far);
}

/** The first `count` poles of the hut, the far ones behind; `tied` — bound at the crossing, with hoops. */
function hutFrame(sheet: Sheet, count: number, tied: boolean): void {
  const standing = RAFTERS.slice(0, count);
  const order = [...standing].sort((a, b) => Math.sin(a) - Math.sin(b));
  for (const angle of order) rafter(sheet, angle);
  if (count >= 3) {
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -2; dx <= 3; dx++) {
        sheet.put(APEX.x + dx, APEX.y + dy, dy === 2 ? 'h' : (dx + dy) % 3 === 0 ? 'i' : 'j');
      }
    }
  }
  if (!tied) return;
  for (const up of [0.3, 0.6]) {
    for (let step = 0; step <= 60; step++) {
      const u = -1 + step / 30;
      if (Math.abs(u) < DOOR && up < 0.5) continue;
      const { x, y } = slope(u, up);
      sheet.put(x, y, 'C');
      sheet.put(x, y + 1, 'o');
    }
  }
}

/** Half the width of the doorway at the ground, in shares of the half-width of the hut. */
const DOOR = 0.3;
/** How high the doorway goes, share of the height. */
const DOOR_TOP = 0.52;

/** A point of the near side of the cone: `u` −1…1 across, `up` 0…1 from the ground to the apex. */
function slope(u: number, up: number): Joint {
  const { cx, cy, rx, ry } = HUT_PATCH;
  const front = cy + ry * Math.sqrt(Math.max(0, 1 - u * u));
  return joint(cx + rx * u * (1 - up), front + (APEX.y + 2 - front) * up);
}

/** Is a point of the near side in the doorway: a tall triangle in the middle? */
function inDoor(u: number, up: number): boolean {
  return up < DOOR_TOP && Math.abs(u) * (1 - up) < DOOR * (1 - up / DOOR_TOP) ** 0.8;
}

/** The boughs laid up to the share `done` of the height, course over course, the lower edge ragged. */
function hutCover(sheet: Sheet, done: number, snow: boolean): void {
  const solid = Array.from({ length: sheet.height }, () => Array<boolean>(sheet.width).fill(false));
  for (let i = 0; i <= 260; i++) {
    const up = (i / 260) * 0.97;
    for (let k = -130; k <= 130; k++) {
      const u = k / 130;
      const { x, y } = slope(u, up);
      const column = Math.floor((u + 1) * 26);
      const ragged = (noise(21, column, 7) - 0.5) * 0.07;
      if (up + ragged > done) continue;
      if (inDoor(u, up)) continue;
      const place = (up + ragged) * COURSES;
      const course = Math.floor(place);
      const within = place - course;
      // Under the eave of the course above it is dark; the hanging tips below catch the light.
      const round = 0.56 - 0.36 * u - 0.1 * up;
      const eave = within > 0.7 ? -0.42 : within < 0.3 ? 0.2 : 0;
      const straw = (noise(33, course, column, Math.floor(within * 3)) - 0.5) * 0.4;
      let symbol = thatch(41, course, column + course * 3, round + eave + straw);
      if (snow && within < 0.72 && noise(51, course, column >> 1) < 0.86 - 0.5 * Math.max(0, u)) {
        symbol = u > 0.35 || within < 0.14 ? 't' : 'T';
      }
      sheet.put(x, y, symbol);
      if (solid[y]) solid[y]![x] = true;
    }
  }
  // The dark outline of the thatch, where it meets the air and the ground.
  const isIn = (x: number, y: number) => solid[y]?.[x] === true;
  for (let y = 0; y < sheet.height; y++) {
    for (let x = 0; x < sheet.width; x++) {
      if (isIn(x, y)) continue;
      const beside = isIn(x - 1, y) || isIn(x + 1, y) || isIn(x, y - 1);
      if (beside && (sheet.at(x, y) === TRANSPARENT || isIn(x, y - 1))) sheet.put(x, y, 'o');
    }
  }
}

/** The doorway of the covered hut: darkness, bedding on the floor, two poles for jambs. */
function doorway(sheet: Sheet, done: number): void {
  for (let i = 0; i <= 200; i++) {
    const up = (i / 200) * DOOR_TOP;
    if (up > done) break;
    for (let k = -80; k <= 80; k++) {
      const u = (k / 80) * DOOR * 1.6;
      if (!inDoor(u, up)) continue;
      const { x, y } = slope(u, up);
      const floor = up < 0.1;
      sheet.put(x, y, floor ? (noise(61, x, y) < 0.4 ? 'j' : 'i') : up < 0.15 ? 'h' : 'n');
    }
  }
  const top = slope(0, Math.min(DOOR_TOP, done));
  for (const side of [-1, 1]) {
    const foot = slope(side * DOOR * 0.98, 0);
    const from = joint(foot.x - (side > 0 ? 0 : 1), foot.y);
    const reach = Math.min(1, done / DOOR_TOP);
    const to = joint(from.x + (top.x - from.x) * reach, from.y + (top.y - from.y));
    pole(sheet, from, to);
  }
}

/** The thin ends of the poles over the finished roof, bound with a strip of hide. */
function crest(sheet: Sheet): void {
  for (const angle of [1.0, 0.0, 0.8, 0.28, 0.63].map((turn) => turn * Math.PI)) {
    pole(sheet, joint(APEX.x, APEX.y + 2), tipOf(angle));
  }
  for (let dx = -2; dx <= 3; dx++) {
    sheet.put(APEX.x + dx, APEX.y + 1, 'j');
    sheet.put(APEX.x + dx, APEX.y + 2, dx % 2 === 0 ? 'i' : 'j');
    sheet.put(APEX.x + dx, APEX.y + 3, 'h');
  }
}

type Stages = Readonly<
  Record<'marking' | 'clearing' | 'frame' | 'covering' | 'idle' | 'snow', readonly string[]>
>;

const drawn = (width: number, height: number, draw: (sheet: Sheet) => void): string => {
  const sheet = new Sheet(width, height);
  draw(sheet);
  return sheet.toString();
};

export function hutFrames(): Stages {
  const { width, height } = HUT;
  const picture = (draw: (sheet: Sheet) => void) => drawn(width, height, draw);
  const cover = (done: number, snow = false) =>
    picture((sheet) => {
      earth(sheet, HUT_PATCH, 1);
      hutFrame(sheet, RAFTERS.length, true);
      if (done > 0) hutCover(sheet, done, snow);
      if (done > 0) doorway(sheet, done);
      if (done >= 1) crest(sheet);
    });
  return {
    marking: [2, 4, 6, PEGS].map((count) => picture((sheet) => pegs(sheet, HUT_PATCH, count))),
    clearing: [0.3, 0.5, 0.75, 1].map((done) =>
      picture((sheet) => {
        earth(sheet, HUT_PATCH, done);
        pegs(sheet, HUT_PATCH, PEGS);
      }),
    ),
    frame: [
      ...[1, 3, 5, 8, 12].map((count) =>
        picture((sheet) => {
          earth(sheet, HUT_PATCH, 1);
          hutFrame(sheet, count, false);
        }),
      ),
      cover(0),
    ],
    covering: [0.16, 0.3, 0.45, 0.6, 0.76, 0.9].map((done) => cover(done)),
    idle: [cover(1)],
    snow: [cover(1, true)],
  };
}

// ── The lean-to: a roof on two posts, open to the viewer ───────────────────────────────────────

export const LEAN_TO = { width: 54, height: 46, anchor: { x: 27, y: 43 } } as const;
const SHED_PATCH: Patch = { cx: 27, cy: 35, rx: 23, ry: 8 };
/** The ridge: the near, high edge of the roof; the back edge lies on the ground behind. */
const RIDGE = { left: 4, right: 49, y: 14 };
const BACK = { left: 9, right: 45, y: 31 };
const POST_FOOT = 40;
const SHED_POLES = 7;

/** A point under the roof: `across` 0…1, `down` 0 — the ridge … 1 — the ground at the back. */
function underside(across: number, down: number): Joint {
  const left = RIDGE.left + (BACK.left - RIDGE.left) * down;
  const right = RIDGE.right + (BACK.right - RIDGE.right) * down;
  return joint(left + (right - left) * across, RIDGE.y + (BACK.y - RIDGE.y) * down);
}

function post(sheet: Sheet, x: number): void {
  pole(sheet, joint(x, POST_FOOT), joint(x, RIDGE.y + 1));
  // The fork the ridge lies in.
  pole(sheet, joint(x, RIDGE.y + 2), joint(x - 2, RIDGE.y - 4));
  pole(sheet, joint(x + 1, RIDGE.y + 2), joint(x + 3, RIDGE.y - 4));
}

/** The frame: two posts, the ridge, then the slanting poles, `count` things in all. */
function shedFrame(sheet: Sheet, count: number): void {
  for (let i = 0; i < Math.min(SHED_POLES, count - 3); i++) {
    const across = (i + 0.5) / SHED_POLES;
    pole(sheet, underside(across, 1), underside(across, -0.12), true);
  }
  if (count >= 1) post(sheet, RIDGE.left + 2);
  if (count >= 2) post(sheet, RIDGE.right - 4);
  if (count >= 3) pole(sheet, joint(RIDGE.left - 2, RIDGE.y), joint(RIDGE.right + 1, RIDGE.y));
}

/** The boughs from below: laid from the ground at the back up to the ridge (`done`), then the eave. */
function shedCover(sheet: Sheet, done: number, snow: boolean): void {
  for (let i = 0; i <= 120; i++) {
    const down = 1 - i / 120;
    if (1 - down > done) break;
    for (let k = 0; k <= 160; k++) {
      const across = k / 160;
      const { x, y } = underside(across, down);
      const rib = Math.abs((across * SHED_POLES) % 1) - 0.5;
      const straw = noise(71, x >> 1, y >> 1);
      sheet.put(x, y, Math.abs(rib) < 0.1 ? 'B' : straw < 0.3 ? 'h' : straw < 0.62 ? '0' : 'o');
    }
  }
  if (done < 1) return;
  // The roof seen from above over the ridge: two courses of boughs, the tips of the lower hanging.
  for (let x = RIDGE.left - 3; x <= RIDGE.right + 2; x++) {
    const hang = 3 + Math.floor(noise(81, x >> 1) * 3);
    const top = RIDGE.y - 10 - (noise(83, x >> 2) < 0.5 ? 1 : 0);
    const bottom = RIDGE.y + hang;
    const seam = RIDGE.y - 4 + (noise(87, x >> 1) < 0.5 ? 1 : 0);
    for (let y = top; y <= bottom; y++) {
      const course = y < seam ? 0 : 1;
      const low = course === 0 ? (y - top) / (seam - top) : (y - seam) / (bottom - seam);
      const side = 0.12 - 0.3 * ((x - RIDGE.left) / (RIDGE.right - RIDGE.left));
      const light = 0.86 - 0.42 * low + side + (noise(85, x, y >> 1) - 0.5) * 0.4;
      let symbol = thatch(91, course, x + course * 3, y === seam ? 0.1 : light);
      if (snow && low < (course === 0 ? 0.75 : 0.5)) symbol = low < 0.3 ? 'T' : 't';
      sheet.put(x, y, y === top || y === bottom ? 'o' : symbol);
    }
  }
}

/** Dry grass strewn under the roof: the beds. */
function bedding(sheet: Sheet): void {
  for (let y = BACK.y; y <= BACK.y + 7; y++) {
    for (let x = BACK.left - 1; x <= BACK.right + 1; x++) {
      const straw = noise(95, x >> 1, y);
      if (y === BACK.y + 7 && straw < 0.5) continue;
      sheet.put(x, y, straw < 0.25 ? 'i' : straw < 0.7 ? 'j' : 's');
    }
  }
}

export function leanToFrames(): Stages {
  const { width, height } = LEAN_TO;
  const picture = (draw: (sheet: Sheet) => void) => drawn(width, height, draw);
  const things = SHED_POLES + 3;
  const cover = (done: number, snow = false) =>
    picture((sheet) => {
      earth(sheet, SHED_PATCH, 1);
      if (done >= 1) bedding(sheet);
      shedFrame(sheet, things);
      if (done > 0) shedCover(sheet, done, snow);
      if (done > 0) {
        post(sheet, RIDGE.left + 2);
        post(sheet, RIDGE.right - 4);
        pole(sheet, joint(RIDGE.left - 2, RIDGE.y), joint(RIDGE.right + 1, RIDGE.y));
      }
      if (done >= 1) shedCover(sheet, done, snow);
      if (done >= 1) {
        // The posts stand in front of the dark under the roof.
        for (const x of [RIDGE.left + 2, RIDGE.right - 4]) {
          pole(sheet, joint(x, POST_FOOT), joint(x, RIDGE.y + 5));
        }
      }
    });
  return {
    marking: [2, 4, 6, PEGS].map((count) => picture((sheet) => pegs(sheet, SHED_PATCH, count))),
    clearing: [0.3, 0.5, 0.75, 1].map((done) =>
      picture((sheet) => {
        earth(sheet, SHED_PATCH, done);
        pegs(sheet, SHED_PATCH, PEGS);
      }),
    ),
    frame: [1, 2, 3, 5, 7, things].map((count) =>
      picture((sheet) => {
        earth(sheet, SHED_PATCH, 1);
        shedFrame(sheet, count);
      }),
    ),
    covering: [0.2, 0.4, 0.6, 0.8, 0.95].map((done) => cover(done)),
    idle: [cover(1)],
    snow: [cover(1, true)],
  };
}

// ── What they are built of ─────────────────────────────────────────────────────────────────────

/** A heap of poles lying one on another, `layers` high (the heap on the plot), seen from the side. */
export function polesHeap(width: number, height: number, layers: number): string {
  return drawn(width, height, (sheet) => {
    for (let layer = 0; layer < layers; layer++) {
      const y = height - 4 - layer * 2;
      const shift = Math.floor(noise(105, layer) * 5) + (layer >> 1);
      const slant = layer % 3 === 1 ? 1 : 0;
      const end = width - 6 - (layer >> 1) + Math.floor(noise(107, layer) * 4);
      pole(sheet, joint(shift, y + slant), joint(end, y));
      // The cut end shows the light wood.
      sheet.put(shift, y + slant, 's');
      sheet.put(shift, y + slant + 1, 'j');
    }
  });
}

/** The animations of a shelter's sprite. */
export function shelterAnimations(stages: Stages) {
  const frameMs = 600;
  return {
    idle: { frames: stages.idle },
    snow: { frames: stages.snow },
    marking: { frames: stages.marking, frameMs },
    clearing: { frames: stages.clearing, frameMs },
    frame: { frames: stages.frame, frameMs },
    covering: { frames: stages.covering, frameMs },
  };
}
