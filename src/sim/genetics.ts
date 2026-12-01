/**
 * Genetics (step 2.5, GDD §4.4): what a villager is born with and passes on to its children.
 *
 *   - **Visible genes** — data/looks.json, by `LOOK_GENES` (src/data/tables.ts): skin, hair, eyes,
 *     height, build. Each is inherited by its model (`GENE_MODELS`):
 *       - `blend` (skin, height, build): one value, a variant of its scale; a child gets the mean of
 *         its parents (half a step — a coin up or down), then with `genetics.blendShift` % a step
 *         lower and with as much a step higher;
 *       - `dominance` (hair, eyes): two alleles, one from each parent by a coin; the one nearer the
 *         top of the file shows, the other is hidden — a red-haired child of dark-haired parents is
 *         born only when both carry the red allele (`tests/genetics.test.ts` checks it statistically).
 *   - **Talents** — Strength, Agility, Mind, Stamina, Charm (`TALENTS`, `genetics.talents`: 1…10):
 *     (mother + father) / 2 ± up to `genetics.talentSpread`; with `genetics.mutation` % the deviation
 *     is ± `genetics.mutationSpread` instead — a born strongman or genius (`gifted`, an event of the
 *     journal for the chronicle). Talents are the ceiling and speed of learning skills (GDD §4.4) —
 *     skills come later; for now they are only seen in the card.
 *   - **Marks and heritable features** — data/heredity.json: each passes from each parent who has
 *     it with `inherit` %; a child who got it from neither may still have it with `chance` %. Some
 *     already act (`affects`, `heredityFactor`): conception and twins (the mother's), childhood
 *     mortality (the child's own); the others wait for their systems (`waits`).
 *   - The first comers get random genes from the variants' weights (`firstGenome`), and the pair is
 *     made to differ in its visible genes.
 *
 * All draws are of the caller's stream (the world's `genetics`). Plain data, ids of the tables —
 * a save keeps them as they are (docs/ARCHITECTURE.md, rule 7).
 */
import { DATA } from '../data/index.ts';
import {
  GENE_MODELS,
  type HeredityEffect,
  LOOK_GENES,
  type LookGene,
  type LookVariant,
  TALENT_IDS,
  type TalentId,
} from '../data/tables.ts';
import { chance, intRange, nextFloat, type Rng, weightedIndex } from './rng.ts';

/** The five hidden talents (GDD §4.4), in the order of the card. */
/** The talents, in order (their list lives in ../data/tables.ts: data/skills.json refers to them). */
export const TALENTS = TALENT_IDS;
export type Talent = TalentId;

export interface Genome {
  /**
   * Visible genes by `LOOK_GENES`: ids of data/looks.json. A `blend` gene — one variant; a
   * `dominance` gene — two alleles, the mother's and the father's (the first comers' — at random).
   */
  looks: Record<LookGene, string[]>;
  /** Talents 1…10 (`genetics.talents`). */
  talents: Record<Talent, number>;
  /** Marks and heritable features it has, ids of data/heredity.json in the order of the file. */
  heredity: string[];
}

/** A child's genome and the talents that came of a mutation upwards (a strongman, a genius). */
export interface Inheritance {
  genome: Genome;
  gifted: Talent[];
}

const variantCache = new Map<LookGene, readonly LookVariant[]>();

/** Variants of a visible gene in the order of data/looks.json (a scale, or strongest first). */
export function variantsOf(gene: LookGene): readonly LookVariant[] {
  let variants = variantCache.get(gene);
  if (!variants) {
    variants = DATA.looks.records.filter((variant) => variant.gene === gene);
    variantCache.set(gene, variants);
  }
  return variants;
}

function indexOf(gene: LookGene, id: string): number {
  const index = variantsOf(gene).findIndex((variant) => variant.id === id);
  if (index < 0) throw new Error(`Нет варианта «${id}» признака ${gene} в data/looks.json`);
  return index;
}

/** The variant that shows: a blend gene's own; of two alleles — the stronger (higher in the file). */
export function lookOf(genome: Genome, gene: LookGene): LookVariant {
  const alleles = genome.looks[gene];
  let best = indexOf(gene, alleles[0]!);
  for (const allele of alleles.slice(1)) best = Math.min(best, indexOf(gene, allele));
  return variantsOf(gene)[best]!;
}

/** The allele it carries hidden (a `dominance` gene whose two alleles differ); null — none. */
export function hiddenOf(genome: Genome, gene: LookGene): LookVariant | null {
  if (GENE_MODELS[gene] !== 'dominance') return null;
  const shown = lookOf(genome, gene);
  const other = genome.looks[gene].find((allele) => allele !== shown.id);
  return other === undefined ? null : variantsOf(gene)[indexOf(gene, other)]!;
}

/** Does it have the mark or feature `id` of data/heredity.json? */
export function hasHeredity(genome: Genome, id: string): boolean {
  return genome.heredity.includes(id);
}

/** The product of the factors of its features that act on `effect` (1 — none of them). */
export function heredityFactor(genome: Genome, effect: HeredityEffect): number {
  let factor = 1;
  for (const id of genome.heredity) {
    const record = DATA.heredity.get(id);
    if (record.affects === effect) factor *= record.factor;
  }
  return factor;
}

function weightedVariant(rng: Rng, gene: LookGene): string {
  const variants = variantsOf(gene);
  return variants[
    weightedIndex(
      rng,
      variants.map((variant) => variant.weight),
    )
  ]!.id;
}

/**
 * Genes of one who came from outside (the first pair), unlike those of `others` (the card of step
 * 2.5: «random but different genes»): every gene from the variants' weights. The skin and the first
 * hair allele are drawn from `looksRng` — the two draws for looks the first comers always made of the
 * stream `villagers`, so their stories keep their course; the rest from `rng`, drawn again while
 * the visible genes would be the same as another's.
 */
export function firstGenome(rng: Rng, looksRng: Rng, others: readonly Genome[] = []): Genome {
  const skin = weightedVariant(looksRng, 'skin');
  const hair = weightedVariant(looksRng, 'hair');
  const draw = (): Genome => {
    const looks = {} as Record<LookGene, string[]>;
    for (const gene of LOOK_GENES) {
      if (gene === 'skin') looks[gene] = [skin];
      else if (gene === 'hair') looks[gene] = [hair, weightedVariant(rng, gene)];
      else {
        looks[gene] =
          GENE_MODELS[gene] === 'blend'
            ? [weightedVariant(rng, gene)]
            : [weightedVariant(rng, gene), weightedVariant(rng, gene)];
      }
    }
    const { min, max } = DATA.balance.genetics.firstTalents;
    const talents = {} as Record<Talent, number>;
    for (const talent of TALENTS) talents[talent] = intRange(rng, min, max);
    const heredity = DATA.heredity.records
      .filter((record) => chance(rng, record.chance / 100))
      .map((record) => record.id);
    return { looks, talents, heredity };
  };
  const same = (a: Genome, b: Genome) =>
    LOOK_GENES.every((gene) => a.looks[gene].join() === b.looks[gene].join());
  let genome = draw();
  // A few tries; with hundreds of combinations one is all but always enough.
  for (let i = 0; i < 20 && others.some((other) => same(genome, other)); i++) genome = draw();
  return genome;
}

/** Half a step of a mean goes up or down by a coin: 2.5 → 2 or 3. */
function meanOf(rng: Rng, a: number, b: number): number {
  const sum = a + b;
  return sum % 2 === 0 ? sum / 2 : (sum - 1) / 2 + intRange(rng, 0, 1);
}

function blendChild(rng: Rng, gene: LookGene, mother: string, father: string): string {
  const variants = variantsOf(gene);
  let index = meanOf(rng, indexOf(gene, mother), indexOf(gene, father));
  const shift = DATA.balance.genetics.blendShift / 100;
  const roll = nextFloat(rng);
  if (roll < shift) index -= 1;
  else if (roll < 2 * shift) index += 1;
  return variants[Math.max(0, Math.min(variants.length - 1, index))]!.id;
}

function talentChild(rng: Rng, mother: number, father: number): { value: number; up: boolean } {
  const { talents, talentSpread, mutation, mutationSpread } = DATA.balance.genetics;
  const base = meanOf(rng, mother, father);
  const mutated = chance(rng, mutation / 100);
  const deviation = mutated
    ? intRange(rng, 0, 1) === 1
      ? mutationSpread
      : -mutationSpread
    : intRange(rng, -talentSpread, talentSpread);
  const value = Math.max(talents.min, Math.min(talents.max, base + deviation));
  return { value, up: mutated && deviation > 0 && value > Math.max(mother, father) };
}

/**
 * A child's genes from its mother's and father's (GDD §4.4). Which hair allele each parent passes
 * is a coin of `coins` — a birth's two draws for looks of the stream `family` before step 2.5, so
 * the family's story keeps its course; every other draw is of `rng`.
 */
export function inheritGenome(
  rng: Rng,
  mother: Genome,
  father: Genome,
  coins: Rng = rng,
): Inheritance {
  const looks = {} as Record<LookGene, string[]>;
  for (const gene of LOOK_GENES) {
    const [m, f] = [mother.looks[gene], father.looks[gene]];
    const coin = gene === 'hair' ? coins : rng;
    looks[gene] =
      GENE_MODELS[gene] === 'blend'
        ? [blendChild(rng, gene, m[0]!, f[0]!)]
        : [m[intRange(coin, 0, m.length - 1)]!, f[intRange(coin, 0, f.length - 1)]!];
  }
  const talents = {} as Record<Talent, number>;
  const gifted: Talent[] = [];
  for (const talent of TALENTS) {
    const child = talentChild(rng, mother.talents[talent], father.talents[talent]);
    talents[talent] = child.value;
    if (child.up) gifted.push(talent);
  }
  const heredity: string[] = [];
  for (const record of DATA.heredity.records) {
    const p = record.inherit / 100;
    const fromMother = hasHeredity(mother, record.id) && chance(rng, p);
    const fromFather = hasHeredity(father, record.id) && chance(rng, p);
    if (fromMother || fromFather || chance(rng, record.chance / 100)) heredity.push(record.id);
  }
  return { genome: { looks, talents, heredity }, gifted };
}

/**
 * A plain genome showing the given variants (tests, debug scenes): each visible gene — the given
 * variant (both alleles), else the sprite's own colours (`skin_light`, `hair_brown`) or the middle
 * of its list; talents in the middle of the scale; no marks or features.
 */
export function genomeOf(shown: Partial<Record<LookGene, string>> = {}): Genome {
  const own: Partial<Record<LookGene, string>> = { skin: 'skin_light', hair: 'hair_brown' };
  const looks = {} as Record<LookGene, string[]>;
  for (const gene of LOOK_GENES) {
    const variants = variantsOf(gene);
    const id = shown[gene] ?? own[gene] ?? variants[Math.floor(variants.length / 2)]!.id;
    looks[gene] = GENE_MODELS[gene] === 'blend' ? [id] : [id, id];
  }
  const { min, max } = DATA.balance.genetics.talents;
  const middle = Math.floor((min + max) / 2);
  const talents = {} as Record<Talent, number>;
  for (const talent of TALENTS) talents[talent] = middle;
  return { looks, talents, heredity: [] };
}
