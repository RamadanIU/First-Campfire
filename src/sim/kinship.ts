/**
 * Kinship (step 2.9, GDD §4.4, §2.5): how closely two people are related, and the ban on marrying
 * close kin.
 *
 *   - The coefficient of kinship of two people — by their common ancestors up to `kinship.depth`
 *     generations back (GDD §4.4: 4 — great-great-grandparents): the sum over every two lines of
 *     descent that meet at a common ancestor and nowhere else of ½ to the power of the steps of
 *     both lines (Wright's path rule; the ancestor's own inbreeding is left out). One is an ancestor
 *     of the other — a line of no steps on its side. Full brother and sister — ½, half-siblings and
 *     uncle and niece — ¼, first cousins (двоюродные) — 1/8, second cousins (троюродные) — 1/32.
 *   - The ancestors are looked for among the living and among the dead (the archive, ./burial.ts):
 *     the dead great-grandparents still make kin.
 *   - The generation (`Villager.generation`): one who came from outside (the first pair, the
 *     wanderers — ./wanderers.ts) is the first; a child — one more than the elder of its parents.
 *   - The ban (GDD §2.5): from the generation `kinship.banGeneration` (the third — when there is a
 *     choice) a union of kin closer than second cousins (`kinship.banAbove`) is not made
 *     (./family.ts `canUnite`). Before it — «a mythological convention»: the children of the first
 *     pair have no one else, they may unite with each other. A child of close kin is born frail
 *     (`kinship.frailFeature`) with the chance of the parents' kinship × `kinship.frailFactor`
 *     (GDD §4.4: «if the ban is broken for isolation, the chance of weak health grows»).
 */
import { DATA } from '../data/index.ts';
import { findDeceased } from './burial.ts';
import { findVillager, type Villager } from './villagers.ts';
import type { World } from './world.ts';

/** Someone's parents by ids (null — unknown); the living and the dead have them. */
export type Parents = Pick<Villager, 'mother' | 'father'>;

/** Finds someone's parents by id; null — no one known by that id. */
export type ParentsLookup = (id: number) => Parents | null;

/** The parents of `id`, living or dead (the archive of the dead, ./burial.ts); null — unknown. */
export function parentsOf(world: World, id: number): Parents | null {
  return findVillager(world, id) ?? findDeceased(world, id) ?? null;
}

/**
 * The lines of descent from `id` up to `depth` generations back: each line — the ids from `id` to
 * one of its ancestors (`[id]` itself is the line of no steps). An ancestor reached by two ways
 * (kin married kin) has two lines.
 */
export function linesOf(lookup: ParentsLookup, id: number, depth: number): number[][] {
  const lines: number[][] = [[id]];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.length - 1 >= depth) continue;
    const person = lookup(line[line.length - 1]!);
    if (!person) continue;
    for (const parent of [person.mother, person.father]) {
      if (parent !== null) lines.push([...line, parent]);
    }
  }
  return lines;
}

/** Do the two lines meet only at their last id (the common ancestor)? */
function meetOnlyAtTop(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length - 1; i++) if (b.includes(a[i]!)) return false;
  for (let i = 0; i < b.length - 1; i++) if (a.includes(b[i]!)) return false;
  return true;
}

/**
 * The coefficient of kinship of `a` and `b` (0…1) by their common ancestors up to `depth`
 * generations back (see the comment at the top); 1 — the same person.
 */
export function kinshipBy(lookup: ParentsLookup, a: number, b: number, depth: number): number {
  if (a === b) return 1;
  const fromA = linesOf(lookup, a, depth);
  const fromB = linesOf(lookup, b, depth);
  let kinship = 0;
  for (const lineA of fromA) {
    const top = lineA[lineA.length - 1];
    for (const lineB of fromB) {
      if (lineB[lineB.length - 1] !== top || !meetOnlyAtTop(lineA, lineB)) continue;
      // Steps of both lines: at most 2 × depth — a whole power of ½, exact.
      kinship += 1 / (1 << (lineA.length - 1 + lineB.length - 1));
    }
  }
  return Math.min(1, kinship);
}

/** The coefficient of kinship of villagers (or the dead) `a` and `b` in the world (`kinship.depth`). */
export function kinshipOf(world: World, a: number, b: number): number {
  return kinshipBy((id) => parentsOf(world, id), a, b, DATA.balance.kinship.depth);
}

/** The generation of `id`, living or dead (1 — came from outside, or unknown). */
export function generationOf(world: World, id: number | null): number {
  if (id === null) return 1;
  return (findVillager(world, id) ?? findDeceased(world, id))?.generation ?? 1;
}

/** The generation of a child of `mother` and `father`: one more than the elder of them. */
export function childGeneration(world: World, mother: number, father: number): number {
  return Math.max(generationOf(world, mother), generationOf(world, father)) + 1;
}

/** Does the ban apply to a pair of these generations (GDD §2.5: from the third)? */
export function banApplies(a: Pick<Villager, 'generation'>, b: Pick<Villager, 'generation'>) {
  return Math.max(a.generation, b.generation) >= DATA.balance.kinship.banGeneration;
}

/** Is a kinship this close forbidden for marriage (closer than second cousins, GDD §4.4)? */
export function tooClose(kinship: number): boolean {
  return kinship > DATA.balance.kinship.banAbove;
}

/**
 * May the two not unite for their kinship (the ban, from the third generation)? The kinship is
 * counted only when the ban applies.
 */
export function forbidden(world: World, a: Villager, b: Villager): boolean {
  return banApplies(a, b) && tooClose(kinshipOf(world, a.id, b.id));
}

/** The chance (0…1) that a child of parents of kinship `kinship` is born frail (GDD §4.4). */
export function frailChance(kinship: number): number {
  return Math.min(1, Math.max(0, kinship * DATA.balance.kinship.frailFactor));
}
