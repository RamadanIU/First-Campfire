import { PALETTE, toHex } from '../art/palette.ts';
import { SPRITES } from '../art/registry.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import { prepareTerrain, TERRAIN_LOOKS, terrainGrid } from '../art/terrain.ts';
import { type CameraLayout, drawPicture, pixelScale } from '../render/camera.ts';
import { createScenery, type Placement } from '../render/scenery.ts';
import { createSpriteSheet } from '../render/spriteSheet.ts';
import { createTerrainLayer } from '../render/terrainLayer.ts';
import { STYLESHEET } from '../ui/texts.ts';
import { PRESENTATION_FPS, type Scene, type SceneContext } from './scene.ts';

/**
 * Debug scene `stylesheet` (step 0.4): the style reference of epoch 0 (ADR-004). A small camp
 * by a river, put together by hand from the game's sprites — every type of ground with its
 * transitions, the forest, a glade, the camp, two people. Everything else is drawn to match it.
 *
 *   ?scene=stylesheet            the whole picture at the largest whole scale that fits
 *   &zoom=2 | &zoom=4            a zoom step (0.5, 1, 2, 4 — as the camera of the world, src/render/
 *                                camera.ts); if the picture does not fit, the camp is centred
 *   &frame=N                     a fixed moment (screenshots); &ui=0 — no caption
 *
 * Nothing here is simulated: the woman's walk to the river is a presentation loop.
 */

/** The map, 30×22 tiles: g grass, d dirt, s sand, w shallow water, D deep water. */
export const MAP = [
  'gggggggggggggggggsswDDDwgggggg',
  'gggggggggggggggggswwDDwwgggggg',
  'ggggggggggggggggsswDDDwggggggg',
  'gggggggggggggggsswDDDwwggggggg',
  'gggggggggggggggsswDDDwgggggggg',
  'gggggggggggggggswwDDwwgggggggg',
  'ggggggggggggggsswDDDwwgggggggg',
  'ggggggggdddddgsswDDDwwgggggggg',
  'gggggggdddddddsswDDDwwgggggggg',
  'gggggggddddddddswwDDwwgggggggg',
  'ggggggggdddddggsswDDDwgggggggg',
  'gggggggggggggggsswDDDwwggggggg',
  'ggggggggggggggggsswDDDwggggggg',
  'gggggggggggggggggswwDDwwgggggg',
  'gggggggggggggggggsswDDDwgggggg',
  'ggggggggggggggggggsswDDDwggggg',
  'gggggggggggggggggggswwDDwwgggg',
  'gggggggggggggggggggsswDDDwgggg',
  'ggggggggggggggggggggswDDDwwggg',
  'ggggggggggggggggggggsswDDDwggg',
  'gggggggggggggggggggggswDDDwggg',
  'gggggggggggggggggggggswwDDwwgg',
];
export const GROUND: Record<string, string> = {
  g: 'grass',
  d: 'dirt',
  s: 'sand',
  w: 'shallow_water',
  D: 'deep_water',
};
const WIDTH = MAP[0]!.length * TILE_SIZE;
const HEIGHT = MAP.length * TILE_SIZE;
/** Where the ×4 close-up looks when the picture does not fit: the campfire. */
const FOCUS = { x: 168, y: 140 };

/** Everything that stands still. Trees get different phases so they do not sway in step. */
export const STILL: Placement[] = [
  // Forest in the north-west.
  { sprite: 'tree', x: 26, y: 46, phase: 0 },
  { sprite: 'tree', x: 70, y: 34, phase: 900 },
  { sprite: 'birch', x: 106, y: 44, phase: 300 },
  { sprite: 'tree', x: 44, y: 92, phase: 1500 },
  { sprite: 'tree_young', x: 88, y: 80, phase: 600 },
  { sprite: 'birch', x: 12, y: 128, phase: 1200 },
  { sprite: 'tree', x: 150, y: 40, phase: 400 },
  { sprite: 'tree_young', x: 196, y: 56, phase: 1100 },
  { sprite: 'stump', x: 126, y: 94 },
  { sprite: 'branches', x: 146, y: 102 },
  // Berry bushes at the edge of the forest.
  { sprite: 'berry_bush', x: 58, y: 150, animation: 'ripe' },
  { sprite: 'berry_bush', x: 82, y: 166, animation: 'ripe' },
  { sprite: 'berry_bush', x: 42, y: 178, animation: 'empty' },
  { sprite: 'berry_bush', x: 92, y: 198, animation: 'ripe' },
  // Winter food (step 1.10): a hazel with nuts, roots — one patch whole, one dug.
  { sprite: 'hazel', x: 26, y: 166, animation: 'nuts' },
  { sprite: 'roots_patch', x: 70, y: 218, animation: 'whole' },
  { sprite: 'roots_patch', x: 126, y: 214, animation: 'dug' },
  // The south-west.
  { sprite: 'tree', x: 30, y: 240, phase: 700 },
  { sprite: 'tree_young', x: 14, y: 196, phase: 200 },
  { sprite: 'birch', x: 62, y: 286, phase: 1700 },
  { sprite: 'tree', x: 112, y: 286, phase: 1300 },
  { sprite: 'tree_young', x: 170, y: 282, phase: 500 },
  { sprite: 'tree', x: 262, y: 232, phase: 1600 },
  { sprite: 'berry_bush', x: 214, y: 262, animation: 'empty' },
  { sprite: 'tree_young', x: 232, y: 44, phase: 900 },
  // The camp.
  { sprite: 'lean_to', x: 128, y: 130 },
  { sprite: 'bed', x: 98, y: 136 },
  // Asleep (step 1.5): a man on the bed, a woman on the bare ground by the lean-to.
  { sprite: 'man_asleep', x: 98, y: 137, swap: { hair_brown: 'hair_chestnut' } },
  { sprite: 'bubble_sleep', x: 92, y: 126, over: true },
  {
    sprite: 'woman_asleep',
    x: 104,
    y: 116,
    swap: { skin_light: 'skin_olive', hair_brown: 'hair_blond' },
    phase: 400,
  },
  { sprite: 'bubble_sleep', x: 98, y: 105, over: true, phase: 300 },
  { sprite: 'branch_pile', x: 198, y: 136 },
  // Carrying branches to the pile (step 1.7): a bundle held up over the head in raised hands.
  {
    sprite: 'man',
    x: 176,
    y: 116,
    animation: 'hold_e',
    swap: { skin_light: 'skin_brown', hair_brown: 'hair_red' },
    phase: 500,
  },
  { sprite: 'carry_bundle', x: 176, y: 96, over: true },
  { sprite: 'campfire', x: 168, y: 154, animation: 'burning' },
  // The workshop on the ground (step 3.1): one knaps an axe, one weaves a basket, one sharpens a
  // stake; two with their things — baskets on the back, a spear and an axe in the hand, a knife.
  { sprite: 'workshop', x: 176, y: 200 },
  { sprite: 'man', x: 154, y: 202, animation: 'knap_e' },
  { sprite: 'craft_knap', x: 154, y: 202, animation: 'e', over: true },
  { sprite: 'woman', x: 198, y: 204, animation: 'weave_w', swap: { hair_brown: 'hair_chestnut' } },
  { sprite: 'craft_weave', x: 198, y: 204, animation: 'w', over: true },
  { sprite: 'man', x: 176, y: 188, animation: 'weave_s', swap: { hair_brown: 'hair_black' } },
  { sprite: 'craft_whittle', x: 176, y: 188, animation: 's', over: true },
  { sprite: 'man', x: 222, y: 208, animation: 'idle_e', swap: { hair_brown: 'hair_red' } },
  { sprite: 'worn_basket', x: 222, y: 208, animation: 'e', over: true },
  { sprite: 'held_spear', x: 222, y: 201, animation: 'e', over: true },
  { sprite: 'woman', x: 146, y: 236, animation: 'idle_n' },
  { sprite: 'worn_basket', x: 146, y: 236, animation: 'n', over: true },
  { sprite: 'bandage', x: 146, y: 214, animation: 'n', over: true },
  { sprite: 'held_axe', x: 151, y: 229, animation: 'e', over: true },
  { sprite: 'man', x: 166, y: 236, animation: 'idle_s', swap: { hair_brown: 'hair_blond' } },
  { sprite: 'held_knife', x: 160, y: 229, animation: 'w', over: true },
  // The river banks.
  { sprite: 'stone', x: 238, y: 104 },
  { sprite: 'stone', x: 318, y: 282 },
  { sprite: 'stone', x: 382, y: 120 },
  // The far bank.
  { sprite: 'tree', x: 430, y: 50, phase: 200 },
  { sprite: 'tree_young', x: 470, y: 98, phase: 800 },
  { sprite: 'birch', x: 420, y: 156, phase: 1400 },
  { sprite: 'tree', x: 462, y: 206, phase: 1000 },
  { sprite: 'tree_young', x: 402, y: 236, phase: 300 },
  { sprite: 'birch', x: 452, y: 286, phase: 600 },
  { sprite: 'berry_bush', x: 432, y: 258, animation: 'ripe' },
  // The family (step 2.3), on the far bank — out of the ×4 close-up: a woman with child, and a
  // mother with an infant in a sling on her chest.
  {
    sprite: 'woman_pregnant',
    x: 440,
    y: 182,
    animation: 'idle_w',
    swap: { hair_brown: 'hair_chestnut' },
    phase: 200,
  },
  // Growing up (step 2.4), on the far bank — out of the ×4 close-up: child, teen, elder.
  {
    sprite: 'boy',
    x: 422,
    y: 196,
    animation: 'play_s',
    swap: { hair_brown: 'hair_red' },
    phase: 100,
  },
  {
    sprite: 'girl',
    x: 438,
    y: 204,
    animation: 'idle_s',
    swap: { skin_light: 'skin_tan' },
    phase: 300,
  },
  { sprite: 'teen_boy', x: 452, y: 180, animation: 'idle_w', phase: 400 },
  {
    sprite: 'teen_girl',
    x: 416,
    y: 174,
    animation: 'idle_e',
    swap: { hair_brown: 'hair_blond' },
    phase: 500,
  },
  {
    sprite: 'boy_asleep',
    x: 428,
    y: 120,
    swap: { hair_brown: 'hair_red' },
    phase: 150,
  },
  {
    sprite: 'girl_asleep',
    x: 454,
    y: 126,
    swap: { skin_light: 'skin_tan' },
    phase: 350,
  },
  {
    sprite: 'teen_boy_asleep',
    x: 432,
    y: 140,
    phase: 550,
  },
  {
    sprite: 'teen_girl_asleep',
    x: 458,
    y: 146,
    swap: { hair_brown: 'hair_blond' },
    phase: 750,
  },
  {
    sprite: 'elder_man',
    x: 460,
    y: 244,
    animation: 'idle_w',
    swap: { hair_brown: 'bone' },
    phase: 250,
  },
  {
    sprite: 'elder_woman',
    x: 414,
    y: 254,
    animation: 'idle_e',
    swap: { hair_brown: 'bone' },
    phase: 600,
  },
  {
    sprite: 'woman',
    x: 404,
    y: 200,
    animation: 'idle_s',
    swap: { skin_light: 'skin_pale', hair_brown: 'hair_blond' },
    phase: 700,
  },
  { sprite: 'infant', x: 404, y: 193, animation: 'sling_s', over: true },
  // The dead (step 2.8), on the far bank — out of the ×4 close-up: an old grave grown over, a fresh
  // one, and two bodies in their shrouds waiting to be buried (a grown one and a child).
  { sprite: 'grave', x: 476, y: 168, animation: 'old' },
  { sprite: 'grave', x: 476, y: 190, animation: 'fresh' },
  { sprite: 'shroud', x: 474, y: 212 },
  { sprite: 'shroud_small', x: 478, y: 226 },
  // Wild animals (step 3.7) — out of the ×4 close-up: a stag, a doe and a fawn on the glade in the
  // north-east, a hare in the south-west, fish in the river.
  // Beasts of prey (step 3.9): a wolf and its cub steal along the edge of the forest in the south, a
  // bear stands on the glade beside it.
  { sprite: 'wolf', x: 84, y: 262, animation: 'stalk_e', phase: 0 },
  { sprite: 'wolf_cub', x: 46, y: 272, animation: 'stand_e', phase: 700 },
  { sprite: 'bear', x: 200, y: 284, animation: 'stand_w', phase: 400 },
  { sprite: 'deer_stag', x: 400, y: 92, animation: 'stand_w', phase: 0 },
  { sprite: 'deer_doe', x: 392, y: 66, animation: 'graze_e', phase: 600 },
  { sprite: 'deer_fawn', x: 420, y: 62, animation: 'stand_w', phase: 1200 },
  { sprite: 'hare', x: 140, y: 260, animation: 'graze_w', phase: 300 },
  { sprite: 'fish_shadow', x: 312, y: 70, animation: 'deep_s', over: true },
  { sprite: 'fish_shadow', x: 292, y: 126, animation: 'deep_n', over: true, phase: 300 },
  { sprite: 'fish_leap', x: 306, y: 204, animation: 'leap_e', over: true },
  // Building (step 3.3), along the southern edge — out of the ×4 close-up: a lean-to; a hut going up
  // between its heaps, one lashes the frame, one lays a bough, one brings more; a young tree falls.
  { sprite: 'shed', x: 34, y: 346 },
  { sprite: 'poles_pile', x: 92, y: 346 },
  { sprite: 'hut', x: 132, y: 346, animation: 'covering' },
  { sprite: 'boughs_pile', x: 174, y: 346 },
  { sprite: 'woman', x: 98, y: 330, animation: 'build_e', swap: { hair_brown: 'hair_red' } },
  { sprite: 'man', x: 168, y: 332, animation: 'build_w', swap: { hair_brown: 'hair_black' } },
  { sprite: 'build_bough', x: 168, y: 332, animation: 'w', over: true },
  { sprite: 'man', x: 204, y: 346, animation: 'carry_w', swap: { hair_brown: 'hair_chestnut' } },
  { sprite: 'carry_poles', x: 204, y: 326, over: true },
  { sprite: 'woman', x: 212, y: 318, animation: 'carry_w', swap: { hair_brown: 'hair_blond' } },
  { sprite: 'carry_boughs', x: 212, y: 298, over: true },
  { sprite: 'tree_falling', x: 268, y: 344, animation: 'shake' },
  { sprite: 'man', x: 252, y: 346, animation: 'chop_e' },
  { sprite: 'build_axe', x: 252, y: 346, animation: 'e', over: true },
  { sprite: 'hut', x: 456, y: 346 },
  // Flowers and tall grass on the glades.
  { sprite: 'flowers', x: 206, y: 222 },
  { sprite: 'flowers', x: 150, y: 214 },
  { sprite: 'flowers', x: 60, y: 118 },
  { sprite: 'flowers', x: 436, y: 214 },
  { sprite: 'flowers', x: 246, y: 30 },
  { sprite: 'grass_tuft', x: 226, y: 182, phase: 300 },
  { sprite: 'grass_tuft', x: 120, y: 232, phase: 900 },
  { sprite: 'grass_tuft', x: 182, y: 96, phase: 0 },
  { sprite: 'grass_tuft', x: 410, y: 40, phase: 500 },
  { sprite: 'grass_tuft', x: 446, y: 122, phase: 1200 },
  { sprite: 'grass_tuft', x: 20, y: 62, phase: 700 },
  { sprite: 'grass_tuft', x: 250, y: 250, phase: 200 },
];

export const MAN: Placement = { sprite: 'man', x: 148, y: 152, animation: 'idle_e' };
export const MAN_THINKS: Placement = { sprite: 'bubble_food', x: 151, y: 126, over: true };
/** The woman: dark hair, tanned skin — the palette swaps of the same sprite. */
const WOMAN_LOOK = { skin_light: 'skin_tan', hair_brown: 'hair_black' } as const;

/** The woman's errand, ms: to the river (thirsty) — drinks — back — rests by the fire. */
const ERRAND = { go: 1500, drink: 2000, back: 1500, rest: 2000 };
export const ERRAND_MS = ERRAND.go + ERRAND.drink + ERRAND.back + ERRAND.rest;
const CAMP_X = 192;
const RIVER_X = 252;
const PATH_Y = 158;

/** Where the woman is and what she does at presentation time `timeMs`. */
export function womanAt(timeMs: number): Placement[] {
  const t = ((timeMs % ERRAND_MS) + ERRAND_MS) % ERRAND_MS;
  const base = { sprite: 'woman', swap: WOMAN_LOOK, y: PATH_Y } as const;
  if (t < ERRAND.go) {
    const x = Math.round(CAMP_X + ((RIVER_X - CAMP_X) * t) / ERRAND.go);
    return [
      { ...base, x, animation: 'walk_e' },
      { sprite: 'bubble_water', x: x + 3, y: PATH_Y - 26, over: true },
    ];
  }
  if (t < ERRAND.go + ERRAND.drink) return [{ ...base, x: RIVER_X, animation: 'idle_e' }];
  const back = t - ERRAND.go - ERRAND.drink;
  if (back < ERRAND.back) {
    const x = Math.round(RIVER_X - ((RIVER_X - CAMP_X) * back) / ERRAND.back);
    return [{ ...base, x, animation: 'walk_w' }];
  }
  return [{ ...base, x: CAMP_X, animation: 'idle_w' }];
}

export function createStylesheetScene({ canvas, ui, params }: SceneContext): Scene {
  const screen = canvas.getContext('2d')!;
  const sheet = createSpriteSheet(SPRITES, PALETTE);
  const art = prepareTerrain(TERRAIN_LOOKS, SPRITES, PALETTE);
  const ground = createTerrainLayer(
    art,
    terrainGrid(MAP.map((row) => [...row].map((c) => GROUND[c]!))),
    MAP[0]!.length,
    MAP.length,
  );
  ground.composeAll();
  // One pixel larger than the picture: ×0.5 samples the middle of every second pixel (drawPicture).
  const buffer = document.createElement('canvas');
  buffer.width = WIDTH + 1;
  buffer.height = HEIGHT + 1;
  const ctx = buffer.getContext('2d')!;
  const scenery = createScenery(sheet, WIDTH, HEIGHT);
  const background = toHex(PALETTE.ramps.get('ui')![0]!);

  let layout: CameraLayout = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    view: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
  };
  let caption: HTMLElement | null = null;

  return {
    resize(width, height, pixelRatio) {
      canvas.width = width;
      canvas.height = height;
      const fits = Math.max(1, Math.min(4, Math.floor(Math.min(width / WIDTH, height / HEIGHT))));
      const scale = params.zoom === null ? fits : pixelScale(params.zoom, pixelRatio);
      // Centre the picture; if it is larger than the window, centre the camp instead.
      const centre = (screenSize: number, worldSize: number, focus: number) =>
        worldSize * scale <= screenSize
          ? Math.floor((screenSize - worldSize * scale) / 2)
          : Math.round(
              Math.min(0, Math.max(screenSize - worldSize * scale, screenSize / 2 - focus * scale)),
            );
      layout = {
        scale,
        offsetX: centre(width, WIDTH, FOCUS.x),
        offsetY: centre(height, HEIGHT, FOCUS.y),
        view: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
      };
      if (params.ui) {
        caption ??= ui.appendChild(document.createElement('div'));
        caption.className = 'scene-caption';
        caption.textContent = STYLESHEET.caption(params.zoom ?? scale);
      }
    },
    render(frame) {
      const timeMs = (frame * 1000) / PRESENTATION_FPS;
      scenery.draw(
        ctx,
        ground.canvasAt(timeMs),
        [...STILL, MAN, MAN_THINKS, ...womanAt(timeMs)],
        timeMs,
      );
      screen.fillStyle = background;
      screen.fillRect(0, 0, canvas.width, canvas.height);
      drawPicture(screen, buffer, layout);
    },
  };
}
