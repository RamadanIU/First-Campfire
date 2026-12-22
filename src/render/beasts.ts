/**
 * Beasts of prey on the map (step 3.9, docs/ART.md, «Хищники»): their eyes burning in the dark and
 * what is left of a killed animal. Pure functions of the poses and the state; only read the world.
 *
 *   - Eyes: every frame of a beast has its eyes in the symbol `glow` (../art/animals.ts); at night,
 *     out of the circle of light, they are lit again over the darkness — a hot core and a halo. They
 *     are drawn after the light of the time of day, like fireflies: the body sinks into the dark, the
 *     eyes stay. A blink puts them out, a head turned away hides them.
 *   - Remains (`predators.remains`): the animal lies on its side where it fell (`dead_*`).
 */
import { ANIMAL_INK } from '../art/animals.ts';
import { PALETTE, type Rgb } from '../art/palette.ts';
import { SPRITES } from '../art/registry.ts';
import type { SeasonId } from '../art/seasons.ts';
import { frameAt, TILE_SIZE } from '../art/sprite.ts';
import { DATA } from '../data/index.ts';
import type { Remains } from '../sim/predators.ts';
import { type AnimalPose, winterCoat } from './animals.ts';
import { DEPTH_AHEAD, FEET } from './villagers.ts';

export interface Eye {
  readonly x: number;
  readonly y: number;
}

/** Sprites with burning eyes: those of the predators. */
const BEASTS: ReadonlySet<string> = new Set(
  DATA.animals.records
    .filter((species) => species.predator !== null)
    .flatMap(({ sprites }) => [sprites.male, sprites.female, sprites.young]),
);
const DEFS = new Map(SPRITES.filter(({ name }) => BEASTS.has(name)).map((def) => [def.name, def]));
/** Eyes of a frame from its sprite's anchor, px: found once per frame. */
const found = new Map<string, readonly Eye[]>();

function eyesInFrame(sprite: string, animation: string, frame: number): readonly Eye[] {
  const key = `${sprite}/${animation}/${frame}`;
  let eyes = found.get(key);
  if (!eyes) {
    const def = DEFS.get(sprite)!;
    const rows = def.animations[animation]!.frames[frame]!.trim().split('\n');
    const at: Eye[] = [];
    rows.forEach((row, y) => {
      [...row.trim()].forEach((symbol, x) => {
        if (symbol === ANIMAL_INK.glow) at.push({ x: x - def.anchor.x, y: y - def.anchor.y });
      });
    });
    eyes = at;
    found.set(key, eyes);
  }
  return eyes;
}

/** Where the eyes of an animal are at presentation time `timeMs`, world px; none — not a beast. */
export function eyesOf(pose: AnimalPose, timeMs: number): Eye[] {
  const animation = DEFS.get(pose.sprite)?.animations[pose.animation];
  if (!animation) return [];
  const count = animation.frames.length;
  const { frameMs } = animation;
  const durations = animation.frames.map((_, i) =>
    typeof frameMs === 'number' ? frameMs : (frameMs?.[i] ?? 100),
  );
  const frame = pose.frame ?? (count > 1 ? frameAt(durations, timeMs + pose.phase) : 0);
  return eyesInFrame(pose.sprite, pose.animation, frame).map((eye) => ({
    x: pose.x + eye.x,
    y: pose.y - pose.lift + eye.y,
  }));
}

const color = (shade: number): Rgb => PALETTE.ramps.get('fire')![shade]!;
const css = ([r, g, b]: Rgb, alpha: number) => `rgba(${r},${g},${b},${alpha})`;
const HALO = color(1);
const RIM = color(2);
const CORE = color(3);

/** Light the eyes of the beasts at `dark` 0…1 (how dark it is) over the view at (`viewX`, `viewY`). */
export function drawEyes(
  ctx: CanvasRenderingContext2D,
  poses: readonly AnimalPose[],
  viewX: number,
  viewY: number,
  timeMs: number,
  dark: number,
): void {
  if (dark <= 0) return;
  for (const pose of poses) {
    for (const eye of eyesOf(pose, timeMs)) {
      const x = eye.x - viewX;
      const y = eye.y - viewY;
      ctx.fillStyle = css(HALO, 0.16 * dark);
      ctx.fillRect(x - 2, y - 1, 5, 3);
      ctx.fillRect(x - 1, y - 2, 3, 5);
      ctx.fillStyle = css(RIM, 0.55 * dark);
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillStyle = css(CORE, dark);
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** How a killed animal lies on the ground. */
export function remainsPose(remains: Remains, season: SeasonId) {
  const { sprites } = DATA.animals.get(remains.species);
  const sprite = remains.young
    ? sprites.young
    : remains.sex === 'male'
      ? sprites.male
      : sprites.female;
  const y = remains.y * TILE_SIZE + FEET.y;
  return {
    sprite,
    swap: season === 'winter' ? winterCoat(sprite) : undefined,
    animation: `dead_${remains.facing}`,
    x: remains.x * TILE_SIZE + FEET.x,
    y,
    depth: y + DEPTH_AHEAD - 1,
  };
}
