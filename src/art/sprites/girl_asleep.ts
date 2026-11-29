import { composeFrame, defineSprite } from '../sprite.ts';

/*
 * A girl of 3–7 years asleep on the ground (18×10): curled on her side, head to the left, eyes
 * closed peacefully, soft hair resting behind her head on the ground (clean chin), hide tunic
 * rising a pixel on the inhale, little bare feet out at the right.
 */

const HEAD = `
  ..ooooo..
  .oJJjjho.
  oJJjjjhho
  ojjKKKKko
  ojooKooko
  ojhsKKkso
  ojhKKkso.
  .ojhhooo.
  ..oooo...
`;
const BODY = `
  .oooooo....
  oGGGGgfo...
  oGGggggfo..
  oGgggggffo.
  ogfgfgfoKo.
  offffffoKko
  ooooooooooo
`;
const W = 18;
const H = 10;
const exhale = composeFrame(W, H, [
  { grid: BODY, x: 7, y: 3 },
  { grid: HEAD, y: 1 },
]);
const inhale = composeFrame(W, H, [
  { grid: BODY, x: 7, y: 3 },
  { grid: BODY, x: 7, y: 2 },
  { grid: HEAD, y: 1 },
]);

export default defineSprite({
  name: 'girl_asleep',
  title: 'Девочка спит',
  kind: 'character',
  width: W,
  height: H,
  anchor: { x: 9, y: 9 },
  legend: {
    o: 'ink.0',
    h: 'hair_brown.0',
    j: 'hair_brown.1',
    J: 'hair_brown.2',
    s: 'skin_light.0',
    k: 'skin_light.1',
    K: 'skin_light.2',
    f: 'hide.0',
    g: 'hide.1',
    G: 'hide.2',
  },
  animations: {
    idle: { frames: [exhale, inhale], frameMs: [1100, 900] },
  },
  shadow: { width: 16, height: 3, x: 1, y: -1 },
  variants: {
    skin_pale: { skin_light: 'skin_pale' },
    skin_tan: { skin_light: 'skin_tan' },
    skin_olive: { skin_light: 'skin_olive' },
    skin_brown: { skin_light: 'skin_brown' },
    skin_dark: { skin_light: 'skin_dark' },
    hair_black: { hair_brown: 'hair_black' },
    hair_chestnut: { hair_brown: 'hair_chestnut' },
    hair_red: { hair_brown: 'hair_red' },
    hair_blond: { hair_brown: 'hair_blond' },
  },
});
