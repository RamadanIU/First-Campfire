/**
 * The family tree (step 2.10, GDD §11.4): every one who ever lived in the world — the living and
 * the dead (the archive, src/sim/burial.ts) — laid out in rows, parents above children.
 *
 * It is a forest rather than a tree: the first pair and every wanderer are roots without parents
 * (step 2.9). Rows:
 * - one born here is a row below the lower of its parents;
 * - a root who joined someone born here (spouse or the other parent of a child) stands in that
 *   one's row, beside it;
 * - any other root (the first pair, wanderers who found each other or no one) stands in the row of
 *   its age-mates: the row whose born-here people were born nearest to it.
 * Within a row: units — one born here with the roots who joined it — under the middle of its
 * parents, siblings in order of birth; roots without kin here at the end, in order of coming.
 *
 * Pure: the window (./history.ts) draws what this returns. Columns and rows are in units of a
 * place for one person.
 */
import type { Deceased } from '../sim/burial.ts';
import { TICKS_PER_YEAR } from '../sim/calendar.ts';
import { lookOf } from '../sim/genetics.ts';
import type { Villager } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';

/** One in the tree: a living villager or one who died. */
export type TreePerson = (Villager | Deceased) & { alive: boolean };

export interface TreeNode {
  person: TreePerson;
  row: number;
  /** Column of its place (fractional: a unit sits under the middle of the parents). */
  col: number;
}

/** A mother and a father with their children in the tree. */
export interface TreeFamily {
  mother: number | null;
  father: number | null;
  children: number[];
}

export interface TreeLayout {
  nodes: TreeNode[];
  byId: ReadonlyMap<number, TreeNode>;
  families: TreeFamily[];
  /** Pairs without children shown together (spouses). */
  couples: [number, number][];
  rows: number;
  /** Columns: the widest row's right edge. */
  cols: number;
}

/** Everyone of the world: the dead first (in order of death), then the living. */
export function peopleOf(world: World): TreePerson[] {
  return [
    ...world.dead.list.map((dead) => ({ ...dead, alive: false })),
    ...world.villagers.list.map((villager) => ({ ...villager, alive: true })),
  ];
}

/** Gap between units of a row, in places. */
const UNIT_GAP = 0.25;

/** When one came into the world of the camp: born here — its birth, a root — its coming. */
function entryOf(person: TreePerson): number {
  return person.mother !== null || person.father !== null ? person.born : (person.came ?? 0);
}

export function layoutTree(people: readonly TreePerson[]): TreeLayout {
  const byId = new Map(people.map((person) => [person.id, person]));
  const isNative = (p: TreePerson) =>
    (p.mother !== null && byId.has(p.mother)) || (p.father !== null && byId.has(p.father));
  const order = [...people].sort((a, b) => entryOf(a) - entryOf(b) || a.id - b.id);

  // Partners of each one: spouse and the other parents of its children (in order of the children).
  const partners = new Map<number, number[]>();
  const link = (a: number | null, b: number | null) => {
    if (a === null || b === null || !byId.has(a) || !byId.has(b) || a === b) return;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const list = partners.get(x) ?? [];
      if (!list.includes(y)) list.push(y);
      partners.set(x, list);
    }
  };
  const familyKey = (m: number | null, f: number | null) => `${m ?? '-'}/${f ?? '-'}`;
  const families = new Map<string, TreeFamily>();
  for (const person of [...people].sort((a, b) => a.born - b.born || a.id - b.id)) {
    if (!isNative(person)) continue;
    const mother = person.mother !== null && byId.has(person.mother) ? person.mother : null;
    const father = person.father !== null && byId.has(person.father) ? person.father : null;
    link(mother, father);
    const key = familyKey(mother, father);
    const family = families.get(key) ?? { mother, father, children: [] };
    family.children.push(person.id);
    families.set(key, family);
  }
  for (const person of people) link(person.id, person.spouse);

  // ── Rows ──
  const rows = new Map<number, number>();
  const nativeRows = () => {
    for (const person of order) {
      if (!isNative(person)) continue;
      const parentRows = [person.mother, person.father]
        .filter((id): id is number => id !== null && byId.has(id))
        .map((id) => rows.get(id) ?? 0);
      rows.set(person.id, Math.max(...parentRows) + 1);
    }
  };
  // Age-mates: the row whose born-here people were born nearest (roots of the first pair: row 0).
  const cohortRow = (person: TreePerson): number => {
    const born = new Map<number, number[]>();
    for (const other of people) {
      if (!isNative(other)) continue;
      const row = rows.get(other.id)!;
      born.set(row, [...(born.get(row) ?? []), other.born]);
    }
    let best = 0;
    let nearest = Number.POSITIVE_INFINITY;
    // Row 0 — the first comers: born about a generation before the first children.
    const first = people.filter((p) => !isNative(p) && p.came === 0);
    const rowBirths = new Map<number, number>();
    if (first.length > 0) rowBirths.set(0, Math.min(...first.map((p) => p.born)));
    for (const [row, list] of born) {
      rowBirths.set(row, list.reduce((a, b) => a + b, 0) / list.length);
    }
    for (const [row, mean] of rowBirths) {
      const distance = Math.abs(person.born - mean);
      if (distance < nearest || (distance === nearest && row < best)) {
        nearest = distance;
        best = row;
      }
    }
    return best;
  };
  for (const person of order) if (!isNative(person)) rows.set(person.id, 0);
  for (let pass = 0; pass < 4; pass++) {
    nativeRows();
    for (const person of order) {
      if (isNative(person)) continue;
      const native = (partners.get(person.id) ?? []).find((id) => isNative(byId.get(id)!));
      const row =
        person.came === 0 ? 0 : native !== undefined ? rows.get(native)! : cohortRow(person);
      rows.set(person.id, row);
    }
  }
  nativeRows();
  // A root whose partner is another root: the later one stands in the earlier one's row.
  for (const person of order) {
    if (isNative(person) || person.came === 0) continue;
    const native = (partners.get(person.id) ?? []).find((id) => isNative(byId.get(id)!));
    if (native !== undefined) continue;
    const root = (partners.get(person.id) ?? []).find(
      (id) => entryOf(byId.get(id)!) < entryOf(person),
    );
    if (root !== undefined) rows.set(person.id, rows.get(root)!);
  }
  nativeRows();

  // ── Columns ──
  const col = new Map<number, number>();
  const rowCount = Math.max(0, ...rows.values()) + 1;
  let cols = 0;
  const placed = new Set<number>();
  for (let row = 0; row < rowCount; row++) {
    const inRow = order.filter((person) => rows.get(person.id) === row);
    interface Unit {
      ids: number[];
      want: number;
      tie: number;
    }
    const units: Unit[] = [];
    // One born here and the roots who joined it.
    for (const person of inRow) {
      if (!isNative(person)) continue;
      const ids = [person.id];
      for (const partner of partners.get(person.id) ?? []) {
        const other = byId.get(partner)!;
        if (isNative(other) || placed.has(partner) || rows.get(partner) !== row) continue;
        ids.push(partner);
        placed.add(partner);
      }
      const parentCols = [person.mother, person.father]
        .filter((id): id is number => id !== null && col.has(id))
        .map((id) => col.get(id)!);
      const want =
        parentCols.length === 0 ? 0 : parentCols.reduce((a, b) => a + b, 0) / parentCols.length;
      units.push({ ids, want, tie: person.born });
      placed.add(person.id);
    }
    // Roots left: together with their root partners, in order of coming.
    for (const person of inRow) {
      if (placed.has(person.id)) continue;
      const ids = [person.id];
      placed.add(person.id);
      for (const partner of partners.get(person.id) ?? []) {
        if (placed.has(partner) || rows.get(partner) !== row) continue;
        ids.push(partner);
        placed.add(partner);
      }
      units.push({ ids, want: Number.POSITIVE_INFINITY, tie: entryOf(person) });
    }
    units.sort((a, b) => a.want - b.want || a.tie - b.tie);
    let cursor = 0;
    for (const unit of units) {
      const width = unit.ids.length;
      const start = Number.isFinite(unit.want)
        ? Math.max(cursor, unit.want - (width - 1) / 2)
        : cursor;
      unit.ids.forEach((id, i) => {
        col.set(id, start + i);
      });
      cursor = start + width + UNIT_GAP;
    }
    cols = Math.max(cols, cursor - UNIT_GAP);
  }

  const nodes = order.map((person) => ({
    person: byId.get(person.id)!,
    row: rows.get(person.id)!,
    col: col.get(person.id)!,
  }));
  const nodeById = new Map(nodes.map((node) => [node.person.id, node]));
  const withChildren = new Set([...families.values()].map((f) => familyKey(f.mother, f.father)));
  const couples: [number, number][] = [];
  for (const person of people) {
    const spouse = person.spouse;
    if (spouse === null || !byId.has(spouse) || person.id > spouse) continue;
    const [mother, father] = person.sex === 'female' ? [person.id, spouse] : [spouse, person.id];
    if (!withChildren.has(familyKey(mother, father))) couples.push([person.id, spouse]);
  }
  return {
    nodes,
    byId: nodeById,
    families: [...families.values()],
    couples,
    rows: rowCount,
    cols: Math.max(cols, 1),
  };
}

/** Whole years of the world of a tick: the year it falls in; before the creation — null. */
export function yearOfTick(tick: number): number | null {
  return tick < 0 ? null : Math.floor(tick / TICKS_PER_YEAR) + 1;
}

/**
 * Where the selected one's visible look of `gene` came from (the lens of the tree, GDD §11.4: «от
 * кого у этой девочки рыжие волосы»): it and every ancestor through whom the allele came — up from
 * a child to each parent that has the allele. `shown` — the ancestor shows it, otherwise carries it.
 */
export function inheritanceOf(
  layout: TreeLayout,
  id: number,
  allele: string,
  gene: 'hair' | 'eyes',
): Map<number, 'shown' | 'hidden'> {
  const found = new Map<number, 'shown' | 'hidden'>();
  const visit = (current: number) => {
    const node = layout.byId.get(current);
    if (!node) return;
    for (const parent of [node.person.mother, node.person.father]) {
      if (parent === null || found.has(parent)) continue;
      const of = layout.byId.get(parent);
      if (!of?.person.genes.looks[gene].includes(allele)) continue;
      found.set(parent, lookOf(of.person.genes, gene).id === allele ? 'shown' : 'hidden');
      visit(parent);
    }
  };
  visit(id);
  return found;
}
