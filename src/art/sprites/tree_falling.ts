import { defineSprite, parseGrid, TRANSPARENT } from '../sprite.ts';
import young from './tree_young.ts';

/*
 * A young tree cut down (step 3.3): the frames of its fall to the right (`fall_left` — to the left) — the picture of `tree_young`
 * turned about the foot of its trunk, further and further, till it lies on the ground. `shake` — it
 * shudders under the axe. The renderer picks the frame by the time left (src/render/buildings.ts).
 */

const W = 72;
const H = 46;
const FOOT = { x: 34, y: 37 };

/** The picture turned by `angle` (radians, clockwise) about the foot. */
function turned(angle: number): string {
  const rows = parseGrid(young.animations.idle!.frames[0]!);
  const { anchor } = young;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const out: string[] = [];
  for (let y = 0; y < H; y++) {
    let line = '';
    for (let x = 0; x < W; x++) {
      const dx = x - FOOT.x;
      const dy = y - FOOT.y;
      const sx = Math.round(dx * cos + dy * sin) + anchor.x;
      const sy = Math.round(-dx * sin + dy * cos) + anchor.y;
      line += rows[sy]?.[sx] ?? TRANSPARENT;
    }
    out.push(line);
  }
  return out.join('\n');
}

const rad = (degrees: number) => (degrees * Math.PI) / 180;

export default defineSprite({
  name: 'tree_falling',
  title: 'Молодое дерево падает',
  kind: 'object',
  width: W,
  height: H,
  anchor: FOOT,
  legend: young.legend,
  animations: {
    fall: { frames: [4, 12, 26, 46, 70, 84].map((angle) => turned(rad(angle))), frameMs: 200 },
    fall_left: {
      frames: [4, 12, 26, 46, 70, 84].map((angle) => turned(rad(-angle))),
      frameMs: 200,
    },
    shake: { frames: [0, 3].map((angle) => turned(rad(angle))), frameMs: 100 },
  },
  shadow: { width: 16, height: 5, x: 1 },
});
