import { describe, expect, it } from 'vitest';
import { TICKS_PER_YEAR } from '../sim/calendar.ts';
import { genomeOf } from '../sim/genetics.ts';
import type { Sex } from '../sim/villagers.ts';
import { createWorld, runTicks } from '../sim/world.ts';
import { inheritanceOf, layoutTree, peopleOf, type TreeLayout, type TreePerson } from './tree.ts';

const Y = TICKS_PER_YEAR;

/** A person of a made-up kin: only what the tree reads. */
function person(
  id: number,
  sex: Sex,
  born: number,
  options: Partial<Pick<TreePerson, 'mother' | 'father' | 'spouse' | 'came' | 'genes'>> = {},
): TreePerson {
  const mother = options.mother ?? null;
  const father = options.father ?? null;
  return {
    id,
    name: `n${id}`,
    sex,
    born,
    mother,
    father,
    spouse: options.spouse ?? null,
    children: [],
    came: options.came !== undefined ? options.came : mother === null ? 0 : null,
    generation: 1,
    genes: options.genes ?? genomeOf(),
    alive: true,
  } as unknown as TreePerson;
}

/** No two in a row stand closer than one place. */
function overlaps(layout: TreeLayout): string[] {
  const problems: string[] = [];
  for (let row = 0; row < layout.rows; row++) {
    const cols = layout.nodes
      .filter((n) => n.row === row)
      .map((n) => n.col)
      .sort((a, b) => a - b);
    for (let i = 1; i < cols.length; i++) {
      if (cols[i]! - cols[i - 1]! < 1 - 1e-9)
        problems.push(`ряд ${row}: ${cols[i - 1]} и ${cols[i]}`);
    }
  }
  return problems;
}

describe('родословное древо (шаг 2.10)', () => {
  it('первая пара наверху, дети ниже родителей, пришлый супруг — рядом в ряду своей половины', () => {
    const people = [
      person(1, 'male', -20 * Y, { spouse: 2 }),
      person(2, 'female', -19 * Y, { spouse: 1 }),
      person(3, 'male', 2 * Y, { mother: 2, father: 1, spouse: 5 }),
      person(4, 'female', 4 * Y, { mother: 2, father: 1 }),
      // A wanderer who came in year 15 and married the son.
      person(5, 'female', -3 * Y, { came: 15 * Y, spouse: 3 }),
      person(6, 'female', 22 * Y, { mother: 5, father: 3 }),
      // A wanderer who found no one: in the row of her age-mates (the children of the first pair).
      person(7, 'female', 3 * Y, { came: 20 * Y }),
    ];
    const layout = layoutTree(people);
    const row = (id: number) => layout.byId.get(id)!.row;
    const col = (id: number) => layout.byId.get(id)!.col;
    expect([row(1), row(2)]).toEqual([0, 0]);
    expect([row(3), row(4), row(5), row(7)]).toEqual([1, 1, 1, 1]);
    expect(row(6)).toBe(2);
    expect(Math.abs(col(5) - col(3))).toBe(1);
    expect(layout.rows).toBe(3);
    expect(overlaps(layout)).toEqual([]);
    // Families: the first pair with two children; the son and the wanderer with one.
    expect(layout.families).toEqual([
      { mother: 2, father: 1, children: [3, 4] },
      { mother: 5, father: 3, children: [6] },
    ]);
    // Children stand under their parents: the middle of the first pair's children near theirs.
    const middle = (col(3) + col(4)) / 2;
    expect(Math.abs(middle - (col(1) + col(2)) / 2)).toBeLessThanOrEqual(1);
  });

  it('откуда цвет волос: вверх по родителям, у кого есть этот аллель — виден или скрыт', () => {
    const red = genomeOf({ hair: 'hair_red' });
    const carrier = { ...genomeOf({ hair: 'hair_black' }) };
    carrier.looks = { ...carrier.looks, hair: ['hair_black', 'hair_red'] };
    const people = [
      person(1, 'male', -20 * Y, { genes: red }),
      person(2, 'female', -20 * Y, { genes: genomeOf({ hair: 'hair_blond' }) }),
      person(3, 'male', 2 * Y, { mother: 2, father: 1, genes: carrier }),
      person(4, 'female', 2 * Y, { genes: carrier, came: 10 * Y }),
      person(5, 'female', 25 * Y, { mother: 4, father: 3, genes: red }),
    ];
    const layout = layoutTree(people);
    const found = inheritanceOf(layout, 5, 'hair_red', 'hair');
    expect(Object.fromEntries(found)).toEqual({ 3: 'hidden', 4: 'hidden', 1: 'shown' });
  });

  it('мир 2 на 14 лет: все в древе, ряды по родству, никто не наезжает', () => {
    const world = createWorld(2);
    runTicks(world, 14 * Y);
    const people = peopleOf(world);
    expect(people).toHaveLength(world.villagers.list.length + world.dead.list.length);
    const layout = layoutTree(people);
    expect(layout.nodes).toHaveLength(people.length);
    expect(overlaps(layout)).toEqual([]);
    for (const node of layout.nodes) {
      for (const parent of [node.person.mother, node.person.father]) {
        if (parent === null) continue;
        expect(layout.byId.get(parent)!.row, node.person.name).toBeLessThan(node.row);
      }
    }
    expect(layout.rows).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
