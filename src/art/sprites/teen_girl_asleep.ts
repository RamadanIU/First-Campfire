import { composeFrame, defineSprite } from '../sprite.ts';

/*
 * A teenage girl of 8–14 years asleep on the ground (20×11): lying on her side, head to the left,
 * long hair spread behind her head, closed eyes, clean chin, hide dress and bare feet.
 */

const HEAD = `
  ..ooooo...
  .oJJjjoo..
  oJJjjjjho.
  ojjhKKKKo.
  ojhooKooko
  ojhsKKkkso
  ojhKKkkso.
  .ojjhoooo.
  ..oooo....
`;
const BODY = `
  .ooooooo....
  oGGGGggfo...
  oGGgggggfo..
  oGggggggffo.
  ogfgfgffoKko
  offfffffoKko
  oooooooooooo
`;
const W = 20;
const H = 11;
const exhale = composeFrame(W, H, [
  { grid: BODY, x: 8, y: 4 },
  { grid: HEAD, y: 2 },
]);
const inhale = composeFrame(W, H, [
  { grid: BODY, x: 8, y: 4 },
  { grid: BODY, x: 8, y: 3 },
  { grid: HEAD, y: 2 },
]);

export default defineSprite({
  name: 'teen_girl_asleep',
  title: 'Подросток (девочка) спит',
  kind: 'character',
  width: W,
  height: H,
  anchor: { x: 10, y: 10 },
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
  shadow: { width: 18, height: 3, x: 1, y: -1 },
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
