/**
 * Genetics (step 2.5, GDD §4.4) — the criteria of the step as statistics over thousands of
 * conceptions: the dominant-recessive model of hair and eyes (a red-haired child of dark-haired
 * parents only when both carry the hidden allele), skin as the mean of the parents ± a step,
 * talents (mother + father) / 2 ± 2 with 3 % mutations ±4, marks passed on in half the cases,
 * features acting on the chances of the family.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { LOOK_GENES } from '../data/tables.ts';
import { chanceOf, twinChance } from './family.ts';
import {
  firstGenome,
  type Genome,
  genomeOf,
  heredityFactor,
  hiddenOf,
  inheritGenome,
  lookOf,
  TALENTS,
  variantsOf,
} from './genetics.ts';
import { createRng } from './rng.ts';
import { createWorld } from './world.ts';

const CONCEPTIONS = 4000;

/** A genome with these two hair alleles (the rest plain). */
function hair(a: string, b: string): Genome {
  const genome = genomeOf();
  genome.looks.hair = [a, b];
  return genome;
}

/** Share of `CONCEPTIONS` children of the two for whom `test` holds. */
function shareOf(mother: Genome, father: Genome, test: (child: Genome) => boolean, seed = 1) {
  const rng = createRng(seed, 'test');
  let hits = 0;
  for (let i = 0; i < CONCEPTIONS; i++) {
    if (test(inheritGenome(rng, mother, father).genome)) hits += 1;
  }
  return hits / CONCEPTIONS;
}

const isRed = (genome: Genome) => lookOf(genome, 'hair').id === 'hair_red';
const skinIndex = (genome: Genome) => variantsOf('skin').indexOf(lookOf(genome, 'skin'));

describe('видимые признаки (GDD §4.4)', () => {
  it('у каждого признака варианты в таблице; волосы и глаза — по два аллеля, кожа — один', () => {
    for (const gene of LOOK_GENES) expect(variantsOf(gene).length, gene).toBeGreaterThanOrEqual(3);
    expect(variantsOf('skin')).toHaveLength(6);
    expect(variantsOf('hair').map((v) => v.name)).toEqual([
      'чёрные',
      'каштановые',
      'русые',
      'светлые',
      'рыжие',
    ]);
    expect(variantsOf('eyes')).toHaveLength(4);
    const genome = firstGenome(createRng(5, 'a'), createRng(5, 'b'));
    expect(genome.looks.hair).toHaveLength(2);
    expect(genome.looks.eyes).toHaveLength(2);
    expect(genome.looks.skin).toHaveLength(1);
  });

  it('виден сильный аллель, слабый скрыт', () => {
    const carrier = hair('hair_red', 'hair_black');
    expect(lookOf(carrier, 'hair').id).toBe('hair_black');
    expect(hiddenOf(carrier, 'hair')?.id).toBe('hair_red');
    expect(hiddenOf(hair('hair_red', 'hair_red'), 'hair')).toBeNull();
    expect(hiddenOf(carrier, 'skin')).toBeNull();
  });

  it('два тёмноволосых носителя рыжего: рыжих детей ≈ 1/4; если носитель один — ни одного', () => {
    const carrier = hair('hair_black', 'hair_red');
    const pure = hair('hair_black', 'hair_black');
    const both = shareOf(carrier, carrier, isRed);
    expect(both).toBeGreaterThan(0.22);
    expect(both).toBeLessThan(0.28);
    expect(shareOf(carrier, pure, isRed)).toBe(0);
    expect(shareOf(pure, carrier, isRed)).toBe(0);
    // Mendel's 1 : 2 : 1 — half the children carry it hidden.
    const hidden = shareOf(carrier, carrier, (child) => hiddenOf(child, 'hair')?.id === 'hair_red');
    expect(hidden).toBeGreaterThan(0.46);
    expect(hidden).toBeLessThan(0.54);
  });

  it('тысячи зачатий случайных пар: рыжий ребёнок у нерыжих родителей — только если оба несут аллель', () => {
    const rng = createRng(7, 'test');
    let surprises = 0;
    for (let i = 0; i < CONCEPTIONS; i++) {
      const mother = firstGenome(rng, rng);
      const father = firstGenome(rng, rng);
      const child = inheritGenome(rng, mother, father).genome;
      if (!isRed(child) || isRed(mother) || isRed(father)) continue;
      surprises += 1;
      expect(mother.looks.hair).toContain('hair_red');
      expect(father.looks.hair).toContain('hair_red');
      // Each allele of the child comes from its parent.
      expect(mother.looks.hair).toContain(child.looks.hair[0]);
      expect(father.looks.hair).toContain(child.looks.hair[1]);
    }
    // It does happen: the hidden allele surfaces.
    expect(surprises).toBeGreaterThan(20);
  });

  it('кожа — среднее родителей ± ступень: 20 % темнее, 20 % светлее, не дальше ступени от родителей', () => {
    const tan = genomeOf({ skin: 'skin_tan' });
    const same = shareOf(tan, tan, (child) => lookOf(child, 'skin').id === 'skin_tan');
    expect(same).toBeGreaterThan(0.56);
    expect(same).toBeLessThan(0.64);
    const pale = genomeOf({ skin: 'skin_pale' });
    const dark = genomeOf({ skin: 'skin_dark' });
    const rng = createRng(3, 'test');
    let sum = 0;
    for (let i = 0; i < CONCEPTIONS; i++) {
      const index = skinIndex(inheritGenome(rng, pale, dark).genome);
      expect(index).toBeGreaterThanOrEqual(1);
      expect(index).toBeLessThanOrEqual(4);
      sum += index;
    }
    // The mean of the parents — 2.5 of 0…5.
    expect(sum / CONCEPTIONS).toBeGreaterThan(2.4);
    expect(sum / CONCEPTIONS).toBeLessThan(2.6);
  });
});

describe('скрытые задатки (GDD §4.4)', () => {
  it('(отец + мать) / 2 ± 2; с шансом 3 % — мутация ±4; всегда 1…10', () => {
    const { talentSpread, mutation, mutationSpread, talents } = DATA.balance.genetics;
    expect([talentSpread, mutation, mutationSpread]).toEqual([2, 3, 4]);
    const mother = genomeOf();
    const father = genomeOf();
    for (const talent of TALENTS) {
      mother.talents[talent] = 4;
      father.talents[talent] = 6;
    }
    const rng = createRng(11, 'test');
    let mutated = 0;
    let gifted = 0;
    let all = 0;
    for (let i = 0; i < CONCEPTIONS; i++) {
      const child = inheritGenome(rng, mother, father);
      for (const talent of TALENTS) {
        const value = child.genome.talents[talent];
        all += 1;
        expect(value).toBeGreaterThanOrEqual(talents.min);
        expect(value).toBeLessThanOrEqual(talents.max);
        if (Math.abs(value - 5) > talentSpread) {
          mutated += 1;
          expect(Math.abs(value - 5)).toBe(mutationSpread);
        }
      }
      gifted += child.gifted.length;
    }
    // A mutation ±4 that a ±2 deviation could not give: 3 % of draws.
    expect(mutated / all).toBeGreaterThan(0.022);
    expect(mutated / all).toBeLessThan(0.038);
    // Half of them upwards: a born strongman or genius.
    expect(gifted / all).toBeGreaterThan(0.01);
    expect(gifted / all).toBeLessThan(0.02);
  });

  it('у пришедших со стороны — в пределах firstTalents', () => {
    const { min, max } = DATA.balance.genetics.firstTalents;
    for (let seed = 1; seed <= 200; seed++) {
      const genome = firstGenome(createRng(seed, 'g'), createRng(seed, 'v'));
      for (const talent of TALENTS) {
        expect(genome.talents[talent]).toBeGreaterThanOrEqual(min);
        expect(genome.talents[talent]).toBeLessThanOrEqual(max);
      }
    }
  });
});

describe('приметы и наследственные особенности (GDD §4.4)', () => {
  it('примета переходит от родителя в половине случаев (плюс редкое появление само по себе)', () => {
    const marked = genomeOf();
    marked.heredity = ['freckles'];
    const share = shareOf(marked, genomeOf(), (child) => child.heredity.includes('freckles'));
    // 50 % + 50 % × 5 % ≈ 52.5 %.
    expect(share).toBeGreaterThan(0.49);
    expect(share).toBeLessThan(0.56);
    const none = shareOf(genomeOf(), genomeOf(), (child) => child.heredity.includes('freckles'));
    expect(none).toBeGreaterThan(0.03);
    expect(none).toBeLessThan(0.07);
  });

  it('у каждой записи — шансы GDD: приметы 2–5 % и 50 %, особенности 30–50 %', () => {
    for (const record of DATA.heredity.records) {
      if (record.kind === 'mark') {
        expect(record.chance, record.id).toBeGreaterThanOrEqual(2);
        expect(record.chance, record.id).toBeLessThanOrEqual(5);
        expect(record.inherit, record.id).toBe(50);
      } else {
        expect(record.inherit, record.id).toBeGreaterThanOrEqual(30);
        expect(record.inherit, record.id).toBeLessThanOrEqual(50);
      }
    }
  });

  it('действующие особенности: близнецовость и плодовитость матери, крепкое здоровье и слабые лёгкие ребёнка', () => {
    const plain = genomeOf();
    expect(heredityFactor(plain, 'twins')).toBe(1);
    const special = genomeOf();
    special.heredity = ['hardy', 'twinning', 'fertile'];
    expect(heredityFactor(special, 'twins')).toBe(3);
    expect(heredityFactor(special, 'conception')).toBe(1.25);
    expect(heredityFactor(special, 'child_death')).toBe(0.5);
    special.heredity = ['weak_lungs'];
    expect(heredityFactor(special, 'child_death')).toBe(1.5);

    const world = createWorld(1);
    const woman = world.villagers.list.find((v) => v.sex === 'female')!;
    woman.genes = genomeOf();
    const usual = chanceOf(world, woman);
    expect(twinChance(woman)).toBeCloseTo(DATA.balance.family.twins / 100);
    woman.genes.heredity = ['twinning', 'fertile'];
    expect(chanceOf(world, woman)).toBeCloseTo(Math.min(1, usual * 1.25));
    expect(twinChance(woman)).toBeCloseTo((3 * DATA.balance.family.twins) / 100);
  });
});

describe('первая пара', () => {
  it('случайные, но разные гены — у каждого зерна свои', () => {
    const looks = new Set<string>();
    for (let seed = 1; seed <= 100; seed++) {
      const [man, woman] = createWorld(seed).villagers.list.map((v) => v.genes);
      expect(JSON.stringify(man!.looks), `зерно ${seed}`).not.toBe(JSON.stringify(woman!.looks));
      looks.add(JSON.stringify([man, woman]));
    }
    expect(looks.size).toBe(100);
    // One seed — one history.
    expect(createWorld(9).villagers.list[1]!.genes).toEqual(
      createWorld(9).villagers.list[1]!.genes,
    );
  });
});
