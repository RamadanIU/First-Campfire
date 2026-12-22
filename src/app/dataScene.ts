import { PALETTE, toHex } from '../art/palette.ts';
import { SPRITES } from '../art/registry.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import { prepareTerrain, TERRAIN_LOOKS } from '../art/terrain.ts';
import { troddenGround } from '../art/trails.ts';
import { DATA } from '../data/index.ts';
import { type Field, formatIssue, formatNumber } from '../data/schema.ts';
import {
  type GameData,
  GENE_MODELS,
  type ObjectPlace,
  RESOURCE_CATEGORIES,
  type ResourceCategory,
  TABLES,
} from '../data/tables.ts';
import { createSpriteSheet, type SpriteSheet } from '../render/spriteSheet.ts';
import { createTerrainLayer } from '../render/terrainLayer.ts';
import { DAYS_PER_YEAR, TICKS_PER_SEASON, TICKS_PER_YEAR } from '../sim/calendar.ts';
import { namesOf } from '../sim/names.ts';
import { DATA_SCENE, FORMS, GENE_NAME, plural, SEASON_NAME, TALENT_NAME } from '../ui/texts.ts';
import { checkDataRefs } from './dataRefs.ts';
import type { Scene, SceneContext } from './scene.ts';

/**
 * Debug scene `data` (step 0.5): the data tables as the game loaded them — every resource with
 * its icon and numbers, every type of ground, every number of the balance with its meaning.
 * Nothing here is written by hand: a new record in data/resources.json appears on this page by
 * itself. References from the tables to sprites and looks of the ground are checked; broken
 * ones are listed in red (and go to the console, so the screenshot tool fails on them).
 *
 *   ?scene=data
 */

const SCALE = 3;
/** Resources are shown lying on a tile of grass, as they will lie in the world. */
const GROUND = 'grass';

const CATEGORY_TITLE: Record<ResourceCategory, string> = DATA_SCENE.categories;

/** «400 тиков», «2 года», «10 %», «×1,1». */
export function withUnit(value: number, unit: string | null): string {
  if (unit === null) return formatNumber(value);
  if (unit === '×') return `×${formatNumber(value)}`;
  const forms = DATA_SCENE.units[unit];
  return `${formatNumber(value)} ${forms ? plural(value, forms) : unit}`;
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );
}

// ── What the page shows (pure: tested without a browser) ──────────────────────────────────

export interface ResourceRow {
  readonly id: string;
  readonly name: string;
  readonly sprite: string;
  /** «2 рациона» for food, «10 шт.» for the rest. */
  readonly stack: string;
  /** «3 сут» or «не портится». */
  readonly spoils: string;
  readonly era: string;
}

export interface ResourceGroup {
  readonly category: ResourceCategory;
  readonly title: string;
  readonly rows: readonly ResourceRow[];
}

/** Resources grouped by category, in the order of the file. */
export function resourceGroups(data: GameData): ResourceGroup[] {
  return RESOURCE_CATEGORIES.map((category) => ({
    category,
    title: CATEGORY_TITLE[category],
    rows: data.resources.records
      .filter((resource) => resource.category === category)
      .map((resource) => ({
        id: resource.id,
        name: resource.name,
        sprite: resource.sprite,
        stack:
          category === 'food'
            ? `${resource.stack} ${plural(resource.stack, FORMS.ration)}`
            : DATA_SCENE.pieces(resource.stack),
        spoils:
          resource.spoilDays === null
            ? DATA_SCENE.spoilsNever
            : DATA_SCENE.spoilsDays(formatNumber(resource.spoilDays)),
        era: String(resource.era),
      })),
  })).filter((group) => group.rows.length > 0);
}

export interface TerrainRow {
  readonly id: string;
  readonly name: string;
  readonly look: string;
  readonly walkable: string;
  readonly speed: string;
  /** Ticks to cross one tile: walkTicksPerTile / speed. */
  readonly ticksPerTile: string;
}

export function terrainRows(data: GameData): TerrainRow[] {
  const walk = data.balance.movement.walkTicksPerTile;
  return data.terrain.records.map((terrain) => ({
    id: terrain.id,
    name: terrain.name,
    look: terrain.look,
    walkable: terrain.walkable ? DATA_SCENE.yes : DATA_SCENE.no,
    speed: terrain.speed === null ? DATA_SCENE.none : withUnit(terrain.speed, '×'),
    ticksPerTile:
      terrain.speed === null
        ? DATA_SCENE.none
        : withUnit(Math.round((walk / terrain.speed) * 10) / 10, DATA_SCENE.unitTicks),
  }));
}

export interface CoverRow {
  readonly id: string;
  readonly name: string;
  /** An id of COVER_LOOKS; null — the ground as it is. */
  readonly look: string | null;
  readonly place: string;
  readonly from: string;
  readonly speed: string;
  readonly wetSpeed: string;
}

/** The covers of trodden ground (step 3.6, GDD §6.1). */
export function coverRows(data: GameData): CoverRow[] {
  return data.covers.records.map((cover) => ({
    id: cover.id,
    name: cover.name,
    look: cover.look,
    place: DATA_SCENE.coverPlaces[cover.place],
    from: String(cover.from),
    speed: withUnit(cover.speed, '×'),
    wetSpeed: withUnit(cover.wetSpeed, '×'),
  }));
}

export interface ObjectRow {
  readonly id: string;
  readonly name: string;
  readonly sprite: string;
  readonly walkable: string;
  /** «ripe → empty»: the first one is where the object starts. */
  readonly states: string;
  /** «лес · 56» — where the map generator puts it and how often. */
  readonly place: string;
  /**
   * «Ягоды · 0,25 рациона за год → empty · весна, лето, осень · зреет весной» — food gathered from it,
   * its state once picked clean, the seasons of harvest and of ripening (step 1.11).
   */
  readonly harvest: string;
  /** «Ветки · до 3 · раз в 10 сут» — what falls from it (step 1.7). */
  readonly litter: string;
}

const PLACE_NAME: Readonly<Record<ObjectPlace, string>> = DATA_SCENE.places;

/** Objects of the map (data/objects.json), in the order of the file. */
export function objectRows(data: GameData): ObjectRow[] {
  return data.objects.records.map((def) => ({
    id: def.id,
    name: def.name,
    sprite: def.sprite,
    walkable: def.walkable ? DATA_SCENE.yes : DATA_SCENE.no,
    states: def.states.join(' → '),
    place:
      def.place === null ? DATA_SCENE.none : DATA_SCENE.weight(PLACE_NAME[def.place], def.weight),
    harvest:
      def.harvest === null
        ? DATA_SCENE.none
        : `${data.resources.get(def.harvest.food).name} · ${withUnit(def.harvest.rations, DATA_SCENE.unitRations)} ${DATA_SCENE.perYear} → ${def.harvest.empty} · ${def.harvest.seasons.map((season) => SEASON_NAME[season]).join(', ')} · ${DATA_SCENE.ripens(def.harvest.ripens)}`,
    litter:
      def.litter === null
        ? DATA_SCENE.none
        : DATA_SCENE.litter(
            data.resources.get(def.litter.resource).name,
            def.litter.max,
            formatNumber(def.litter.everyDays),
          ),
  }));
}

export interface BalanceRow {
  /** Path of the number in balance.json: `time.ticksPerDay`. */
  readonly key: string;
  readonly doc: string;
  readonly value: string;
}

export interface BalanceGroup {
  readonly title: string;
  readonly rows: readonly BalanceRow[];
}

/** One value of the balance as text; a nested object — its parts in one line. */
function describeValue(field: Field<unknown>, value: unknown): string {
  if (field.fields !== null && typeof value === 'object' && value !== null) {
    const parts = Object.entries(field.fields).map(([key, inner]) => {
      const text = describeValue(inner, (value as Record<string, unknown>)[key]);
      return inner.doc === null ? text : `${inner.doc.toLowerCase()} ${text}`;
    });
    return parts.join(' · ');
  }
  return typeof value === 'number' ? withUnit(value, field.unit) : String(value);
}

export interface AnimalRow {
  readonly id: string;
  readonly name: string;
  /** A male, a female, a young one. */
  readonly sprites: readonly string[];
  readonly habitat: string;
  readonly group: string;
  readonly limit: string;
  readonly young: string;
  readonly years: string;
  readonly pace: string;
  readonly shy: string;
}

/** Species of wild animals (step 3.7). */
export function animalRows(data: GameData): AnimalRow[] {
  const span = (min: number, max: number) =>
    min === max ? formatNumber(min) : `${formatNumber(min)}–${formatNumber(max)}`;
  return data.animals.records.map((kind) => {
    const { group, young, years, pace, shy, sprites } = kind;
    const seasons = young.seasons.map((season) => SEASON_NAME[season]).join(', ');
    return {
      id: kind.id,
      name: kind.name,
      sprites: [sprites.male, sprites.female, sprites.young],
      habitat: DATA_SCENE.habitats[kind.habitat],
      group: span(group.min, group.max),
      limit: DATA_SCENE.animalLimit(formatNumber(kind.tilesEach)),
      young:
        young.seasons.length === 0
          ? DATA_SCENE.none
          : `${seasons} · ${young.chance} % · ${span(young.min, young.max)}`,
      years: DATA_SCENE.animalYears(formatNumber(years.adult), span(years.lifeMin, years.lifeMax)),
      pace: `${formatNumber(pace.walk)} / ${formatNumber(pace.run)}`,
      shy:
        kind.predator !== null
          ? DATA_SCENE.predator(
              kind.predator.hunts.map((id) => data.animals.get(id).name),
              formatNumber(kind.predator.avoids),
            )
          : shy.flee === 0
            ? DATA_SCENE.none
            : DATA_SCENE.animalShy(formatNumber(shy.flee), formatNumber(shy.camp)),
    };
  });
}

/** Every number of balance.json with its meaning, by section; documented by the schema. */
export function balanceGroups(data: GameData): BalanceGroup[] {
  const sections = TABLES.balance.schema.fields!;
  return Object.entries(sections).map(([section, schema]) => {
    const values = data.balance[section as keyof GameData['balance']] as Record<string, unknown>;
    return {
      title: schema.doc ?? section,
      rows: Object.entries(schema.fields!).map(([key, field]) => ({
        key: `${section}.${key}`,
        doc: field.doc ?? key,
        value: describeValue(field, values[key]),
      })),
    };
  });
}

// ── The page ───────────────────────────────────────────────────────────────────────────────

export interface LookRow {
  id: string;
  name: string;
  /** The gene as the player calls it: «волосы». */
  gene: string;
  /** Place on its scale or among the alleles: «1 из 5». */
  order: string;
  weight: string;
  ramp: string;
  /** The middle colour of its ramp, `#rrggbb`; null — not drawn yet. */
  color: string | null;
}

/** Variants of the visible genes (data/looks.json), in the order of the file. */
export function lookRows(data: GameData): LookRow[] {
  return data.looks.records.map((variant) => {
    const same = data.looks.records.filter((other) => other.gene === variant.gene);
    const total = same.reduce((sum, other) => sum + other.weight, 0);
    const ramp = variant.ramp === null ? null : PALETTE.ramps.get(variant.ramp);
    const middle = ramp?.[Math.floor(ramp.length / 2)];
    return {
      id: variant.id,
      name: variant.name,
      gene: `${GENE_NAME[variant.gene]} · ${DATA_SCENE.geneModels[GENE_MODELS[variant.gene]]}`,
      order: DATA_SCENE.lookOrder(same.indexOf(variant) + 1, same.length),
      weight: total > 0 ? `${Math.round((variant.weight / total) * 100)} %` : '—',
      ramp: variant.ramp ?? '—',
      color: middle ? toHex(middle) : null,
    };
  });
}

export interface HeredityRow {
  id: string;
  name: string;
  kind: string;
  chance: string;
  inherit: string;
  affects: string;
  waits: string;
}

/** Marks and heritable features (data/heredity.json), in the order of the file. */
export function heredityRows(data: GameData): HeredityRow[] {
  return data.heredity.records.map((record) => ({
    id: record.id,
    name: record.name,
    kind: DATA_SCENE.heredityKinds[record.kind],
    chance: `${record.chance} %`,
    inherit: `${record.inherit} %`,
    affects:
      record.affects === 'none'
        ? '—'
        : `${DATA_SCENE.heredityEffects[record.affects]} ×${formatNumber(record.factor)}`,
    waits: record.waits ?? DATA_SCENE.heredityActs,
  }));
}

export interface SkillRow {
  id: string;
  name: string;
  talent: string;
  physical: string;
  activities: string;
  hint: string;
  waits: string;
}

/** Skills (data/skills.json, step 2.7), in the order of the file. */
export function skillRows(data: GameData): SkillRow[] {
  return data.skills.records.map((record) => ({
    id: record.id,
    name: record.name,
    talent: TALENT_NAME[record.talent],
    physical: DATA_SCENE.skillPhysical(record.physical),
    activities:
      record.activities.length === 0
        ? '—'
        : record.activities.map((on) => DATA_SCENE.traitTargets[on]).join(', '),
    hint: record.hint,
    waits: record.waits ?? DATA_SCENE.heredityActs,
  }));
}

export interface ThingRow {
  id: string;
  name: string;
  needs: string;
  work: string;
  helps: string;
  uses: string;
  ability: string;
}

/** Things people make (data/recipes.json) and what they help with (data/gear.json, step 3.1). */
export function thingRows(data: GameData): ThingRow[] {
  return data.recipes.records.map((recipe) => {
    const gear = data.gear.records.find((record) => record.id === recipe.product);
    const works = (gear?.activities ?? []).map((on) => DATA_SCENE.traitTargets[on]).join(', ');
    return {
      id: recipe.id,
      name: data.resources.get(recipe.product).name,
      needs: recipe.needs
        .map(({ resource, count }) => DATA_SCENE.need(data.resources.get(resource).name, count))
        .join(' + '),
      work: withUnit(recipe.work, DATA_SCENE.unitTicks),
      helps:
        gear === undefined
          ? DATA_SCENE.none
          : gear.carry > 1
            ? DATA_SCENE.thingCarry(formatNumber(gear.carry), works)
            : gear.speed > 1
              ? DATA_SCENE.thingSpeed(formatNumber(gear.speed), works)
              : DATA_SCENE.none,
      uses: gear === undefined ? DATA_SCENE.none : String(gear.uses),
      ability: data.abilities.get(recipe.ability).name,
    };
  });
}

export interface NeedRow {
  id: string;
  name: string;
  why: string;
  work: string;
  worth: string;
}

/** The needs of the settlement (data/board.json, step 3.2): what answers them and how much it is worth. */
export function needRows(data: GameData): NeedRow[] {
  return data.board.records.map(({ id, name, why, work, worth }) => ({
    id,
    name,
    why,
    work: work.map(({ activity }) => DATA_SCENE.traitTargets[activity]).join(', '),
    worth: `${formatNumber(worth.least)}…${formatNumber(worth.most)}`,
  }));
}

export interface TraitRow {
  id: string;
  name: string;
  group: string;
  opposite: string;
  weight: string;
  formedBy: string;
  effects: string;
  waits: string;
}

/** Traits of character (data/traits.json, step 2.6), in the order of the file. */
export function traitRows(data: GameData): TraitRow[] {
  return data.traits.records.map((record) => {
    const effects = record.effects.map(
      (effect) => `${DATA_SCENE.traitTargets[effect.on]} ×${formatNumber(effect.factor)}`,
    );
    if (record.harmony !== 0) {
      const sign = record.harmony > 0 ? '+' : '−';
      effects.push(DATA_SCENE.traitHarmony(`${sign}${formatNumber(Math.abs(record.harmony))}`));
    }
    return {
      id: record.id,
      name: `${record.name} / ${record.nameF}`,
      group: DATA_SCENE.traitGroups[record.group],
      opposite: record.opposite === null ? '—' : data.traits.get(record.opposite).name,
      weight: String(record.weight),
      formedBy:
        record.formedBy.length === 0
          ? '—'
          : record.formedBy.map((event) => DATA_SCENE.traitEvents[event]).join(', '),
      effects: effects.length === 0 ? '—' : `${effects.join(', ')} — ${record.hint}`,
      waits: record.waits ?? DATA_SCENE.heredityActs,
    };
  });
}

/** A small square of a colour. */
function swatch(color: string): HTMLElement {
  const element = document.createElement('span');
  element.className = 'swatch';
  element.style.cssText = `display:inline-block;width:20px;height:20px;background:${color};border:1px solid #0004`;
  return element;
}

function tileCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE * SCALE;
  canvas.height = TILE_SIZE * SCALE;
  return canvas;
}

/** A resource as it lies on a tile of grass. */
function itemIcon(sheet: SpriteSheet, sprite: string): HTMLCanvasElement {
  const canvas = tileCanvas();
  const ctx = canvas.getContext('2d')!;
  sheet.draw(ctx, GROUND, 0, 0, { scale: SCALE, frame: 0 });
  const def = SPRITES.find((s) => s.name === sprite);
  if (def) {
    const left = Math.floor((TILE_SIZE - def.width) / 2);
    const top = Math.floor((TILE_SIZE - def.height) / 2);
    sheet.draw(ctx, sprite, (left + def.anchor.x) * SCALE, (top + def.anchor.y) * SCALE, {
      scale: SCALE,
      frame: 0,
    });
  }
  return canvas;
}

/** A tile of a look of the ground. */
function groundTile(sheet: SpriteSheet, look: string): HTMLCanvasElement {
  const canvas = tileCanvas();
  const tile = TERRAIN_LOOKS.find((l) => l.id === look)?.tiles[0];
  if (tile) sheet.draw(canvas.getContext('2d')!, tile, 0, 0, { scale: SCALE, frame: 0 });
  return canvas;
}

/** Trodden ground as it is on the map (step 3.6): a bend of it across the grass. */
function coverPicture(look: string | null): HTMLCanvasElement {
  const art = prepareTerrain(TERRAIN_LOOKS, SPRITES, PALETTE);
  const [width, height] = [5, 2];
  const bend = (x: number, y: number) => (y === (x < 3 ? 1 : 0) ? look : null);
  const layer = createTerrainLayer(
    art,
    () => 'grass',
    width,
    height,
    { x: 0, y: 0 },
    troddenGround(bend),
  );
  const canvas = document.createElement('canvas');
  canvas.width = width * TILE_SIZE * 2;
  canvas.height = height * TILE_SIZE * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(layer.canvasAt(0), 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** An object of the map standing on grass, at a smaller scale (a tree is two tiles tall). */
function objectPicture(sheet: SpriteSheet, sprite: string, animation: string): HTMLCanvasElement {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = 2 * TILE_SIZE * scale;
  canvas.height = 3 * TILE_SIZE * scale;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 2; x++) {
      sheet.draw(ctx, GROUND, x * TILE_SIZE * scale, y * TILE_SIZE * scale, { scale, frame: 0 });
    }
  }
  if (sheet.has(sprite)) {
    const entry = sheet.entry(sprite);
    const x = TILE_SIZE * scale;
    const y = (3 * TILE_SIZE - 3) * scale;
    sheet.drawShadow(ctx, sprite, x, y, { scale });
    sheet.draw(ctx, sprite, x, y, {
      scale,
      frame: 0,
      animation: entry.animations.has(animation) ? animation : entry.defaultAnimation,
    });
  }
  return canvas;
}

/** The looks of a species in a row on the grass (fish — on the water): a male, a female, a young one. */
function animalPicture(sheet: SpriteSheet, row: AnimalRow, water: boolean): HTMLCanvasElement {
  const scale = 2;
  const shown = [...new Set(row.sprites)].filter((sprite) => sheet.has(sprite));
  const tiles = 3 * shown.length;
  const canvas = document.createElement('canvas');
  canvas.width = tiles * TILE_SIZE * scale;
  canvas.height = 3 * TILE_SIZE * scale;
  const ctx = canvas.getContext('2d')!;
  const ground = water ? 'water_shallow' : GROUND;
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < tiles; x++) {
      sheet.draw(ctx, ground, x * TILE_SIZE * scale, y * TILE_SIZE * scale, { scale, frame: 0 });
    }
  }
  shown.forEach((sprite, i) => {
    const x = (3 * i + 1.5) * TILE_SIZE * scale;
    const y = (water ? 1.5 : 2.8) * TILE_SIZE * scale;
    sheet.drawShadow(ctx, sprite, x, y, { scale });
    sheet.draw(ctx, sprite, x, y, { scale, frame: 0 });
  });
  return canvas;
}

function cell(tag: 'td' | 'th', content: string | Node, className = ''): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (typeof content === 'string') element.textContent = content;
  else element.append(content);
  return element;
}

/** A name for the player with its id under it. */
function named(name: string, id: string): HTMLElement {
  const element = document.createElement('span');
  element.className = 'named';
  const title = document.createElement('b');
  title.textContent = name;
  const code = document.createElement('small');
  code.textContent = id;
  element.append(title, code);
  return element;
}

/** A table; `classes` — a CSS class per column (`id` for identifiers, `picture` for canvases). */
function table(
  headers: readonly string[],
  rows: readonly (readonly (string | Node)[])[],
  classes: readonly string[] = [],
): HTMLElement {
  const element = document.createElement('table');
  element.className = 'data-table';
  const head = document.createElement('tr');
  for (const header of headers) head.append(cell('th', header, 'head'));
  element.createTHead().append(head);
  const body = element.createTBody();
  for (const row of rows) {
    const tr = document.createElement('tr');
    tr.append(...row.map((content, index) => cell('td', content, classes[index] ?? '')));
    body.append(tr);
  }
  return element;
}

export function createDataScene({ canvas, ui, params }: SceneContext): Scene {
  const refProblems = checkDataRefs(DATA).map(formatIssue);
  for (const problem of refProblems) console.error(problem);
  const sheet = createSpriteSheet(SPRITES, PALETTE);
  const known = new Set(SPRITES.map((s) => s.name));

  const root = document.createElement('div');
  root.className = `gallery data${params.ui ? '' : ' bare'}`;
  root.style.background = toHex(PALETTE.ramps.get('ui')![0]!);

  const groups = resourceGroups(DATA);
  const terrain = terrainRows(DATA);
  const objects = objectRows(DATA);
  const balance = balanceGroups(DATA);
  const numbers = balance.reduce((n, group) => n + group.rows.length, 0);
  root.innerHTML = `<header class="gallery-head"><h1>${DATA_SCENE.title}</h1><p>${DATA_SCENE.intro(Object.keys(TABLES).length, DATA.resources.records.length, terrain.length, objects.length, numbers, refProblems.length === 0)}</p></header>`;

  if (refProblems.length > 0) {
    const box = document.createElement('div');
    box.className = 'problems';
    box.textContent = DATA_SCENE.brokenRefs(refProblems.length, refProblems.join('\n'));
    root.append(box);
  }

  // Resources.
  const resources = document.createElement('section');
  resources.innerHTML = `<h2>${DATA_SCENE.resources(TABLES.resources.file)}</h2><p class="meta">${DATA_SCENE.resourcesMeta}</p>`;
  const columns = document.createElement('div');
  columns.className = 'data-columns';
  for (const group of groups) {
    const block = document.createElement('div');
    block.innerHTML = `<h3>${escapeHtml(group.title)} · ${group.rows.length}</h3>`;
    block.append(
      table(
        DATA_SCENE.resourceHeads,
        group.rows.map((row) => [
          known.has(row.sprite) ? itemIcon(sheet, row.sprite) : '?',
          named(row.name, `${row.id} · ${row.era}`),
          row.stack,
          row.spoils,
        ]),
        ['picture', 'name', 'number', 'number'],
      ),
    );
    columns.append(block);
  }
  resources.append(columns);
  root.append(resources);

  // Ground.
  const ground = document.createElement('section');
  ground.innerHTML = `<h2>${DATA_SCENE.ground(TABLES.terrain.file)}</h2><p class="meta">${DATA_SCENE.groundMeta(withUnit(DATA.balance.movement.walkTicksPerTile, DATA_SCENE.unitTicks))}</p>`;
  ground.append(
    table(
      DATA_SCENE.groundHeads,
      terrain.map((row) => [
        groundTile(sheet, row.look),
        named(row.name, row.id),
        row.walkable,
        row.speed,
        row.ticksPerTile,
        row.look,
      ]),
      ['picture', 'name', '', 'number', 'number', 'id'],
    ),
  );
  root.append(ground);

  // Trodden ground (step 3.6).
  const trodden = document.createElement('section');
  trodden.innerHTML = `<h2>${DATA_SCENE.covers(TABLES.covers.file)}</h2><p class="meta">${DATA_SCENE.coversMeta}</p>`;
  trodden.append(
    table(
      DATA_SCENE.coverHeads,
      coverRows(DATA).map((row) => [
        coverPicture(row.look),
        named(row.name, row.id),
        row.place,
        row.from,
        row.speed,
        row.wetSpeed,
      ]),
      ['picture', 'name', '', 'number', 'number', 'number'],
    ),
  );
  root.append(trodden);

  // Objects of the map.
  const things = document.createElement('section');
  things.innerHTML = `<h2>${DATA_SCENE.objects(TABLES.objects.file)}</h2><p class="meta">${DATA_SCENE.objectsMeta}</p>`;
  things.append(
    table(
      DATA_SCENE.objectHeads,
      objects.map((row) => [
        objectPicture(sheet, row.sprite, row.states.split(' → ')[0]!),
        named(row.name, row.id),
        row.walkable,
        row.states,
        row.place,
        row.harvest,
        row.litter,
        row.sprite,
      ]),
      ['picture', 'name', '', 'id', '', '', '', 'id'],
    ),
  );
  root.append(things);

  // Wild animals (step 3.7).
  const animals = document.createElement('section');
  animals.innerHTML = `<h2>${DATA_SCENE.animals(TABLES.animals.file)}</h2><p class="meta">${DATA_SCENE.animalsMeta}</p>`;
  animals.append(
    table(
      DATA_SCENE.animalHeads,
      animalRows(DATA).map((row) => [
        animalPicture(sheet, row, DATA.animals.get(row.id).habitat === 'water'),
        named(row.name, row.id),
        row.habitat,
        row.group,
        row.limit,
        row.young,
        row.years,
        row.pace,
        row.shy,
      ]),
      ['picture', 'name', '', 'number', '', '', '', 'number', ''],
    ),
  );
  root.append(animals);

  // Names (step 2.1).
  const names = document.createElement('section');
  names.innerHTML = `<h2>${DATA_SCENE.names(TABLES.names.file)}</h2><p class="meta">${DATA_SCENE.namesMeta}</p>`;
  names.append(
    table(
      DATA_SCENE.nameHeads,
      DATA.names.records.map((set) => [
        named(set.name, set.id),
        set.roots.join(' · '),
        set.male.map((ending) => `-${ending}`).join(' · '),
        set.female.map((ending) => `-${ending}`).join(' · '),
        set.skip.join(', '),
        DATA_SCENE.nameCount(namesOf(set, 'male').length, namesOf(set, 'female').length),
      ]),
      ['name'],
    ),
  );
  root.append(names);

  // Visible genes (step 2.5).
  const looks = document.createElement('section');
  looks.innerHTML = `<h2>${DATA_SCENE.looks(TABLES.looks.file)}</h2><p class="meta">${DATA_SCENE.looksMeta}</p>`;
  looks.append(
    table(
      DATA_SCENE.lookHeads,
      lookRows(DATA).map((row) => [
        row.color === null ? '' : swatch(row.color),
        named(row.name, row.id),
        row.gene,
        row.order,
        row.weight,
        row.ramp,
      ]),
      ['picture', 'name', '', 'number', 'number', 'id'],
    ),
  );
  root.append(looks);

  // Marks and heritable features (step 2.5).
  const heredity = document.createElement('section');
  heredity.innerHTML = `<h2>${DATA_SCENE.heredity(TABLES.heredity.file)}</h2><p class="meta">${DATA_SCENE.heredityMeta}</p>`;
  heredity.append(
    table(
      DATA_SCENE.heredityHeads,
      heredityRows(DATA).map((row) => [
        named(row.name, row.id),
        row.kind,
        row.chance,
        row.inherit,
        row.affects,
        row.waits,
      ]),
      ['name', '', 'number', 'number', '', ''],
    ),
  );
  root.append(heredity);

  // Traits of character (step 2.6).
  const traits = document.createElement('section');
  traits.innerHTML = `<h2>${DATA_SCENE.traits(TABLES.traits.file)}</h2><p class="meta">${DATA_SCENE.traitsMeta}</p>`;
  traits.append(
    table(
      DATA_SCENE.traitHeads,
      traitRows(DATA).map((row) => [
        named(row.name, row.id),
        row.group,
        row.opposite,
        row.weight,
        row.formedBy,
        row.effects,
        row.waits,
      ]),
      ['name', '', '', 'number', '', '', ''],
    ),
  );
  root.append(traits);

  // Skills (step 2.7).
  const skills = document.createElement('section');
  skills.innerHTML = `<h2>${DATA_SCENE.skills(TABLES.skills.file)}</h2><p class="meta">${DATA_SCENE.skillsMeta}</p>`;
  skills.append(
    table(
      DATA_SCENE.skillHeads,
      skillRows(DATA).map((row) => [
        named(row.name, row.id),
        row.talent,
        row.physical,
        row.activities,
        row.hint,
        row.waits,
      ]),
      ['name', '', '', '', '', ''],
    ),
  );
  root.append(skills);

  // Things people make (step 3.1).
  const made = document.createElement('section');
  made.innerHTML = `<h2>${DATA_SCENE.made(`${TABLES.recipes.file}, ${TABLES.gear.file}`)}</h2><p class="meta">${DATA_SCENE.madeMeta}</p>`;
  made.append(
    table(
      DATA_SCENE.madeHeads,
      thingRows(DATA).map((row) => [
        named(row.name, row.id),
        row.needs,
        row.work,
        row.helps,
        row.uses,
        row.ability,
      ]),
      ['name', '', 'number', '', 'number', ''],
    ),
  );
  root.append(made);

  // The needs of the settlement (step 3.2).
  const needs = document.createElement('section');
  needs.innerHTML = `<h2>${DATA_SCENE.needs(TABLES.board.file)}</h2><p class="meta">${DATA_SCENE.needsMeta}</p>`;
  needs.append(
    table(
      DATA_SCENE.needsHeads,
      needRows(DATA).map((row) => [named(row.name, row.id), row.why, row.work, row.worth]),
      ['name', '', '', 'number'],
    ),
  );
  root.append(needs);

  // Balance.
  const numbersSection = document.createElement('section');
  numbersSection.innerHTML = `<h2>${DATA_SCENE.balance(TABLES.balance.file)}</h2><p class="meta">${DATA_SCENE.balanceMeta(withUnit(TICKS_PER_SEASON, DATA_SCENE.unitTicks), withUnit(TICKS_PER_YEAR, DATA_SCENE.unitTicks), DAYS_PER_YEAR, formatNumber(TICKS_PER_YEAR / DATA.balance.time.ticksPerSecond / 60))}</p>`;
  const balanceColumns = document.createElement('div');
  balanceColumns.className = 'data-columns';
  for (const group of balance) {
    const block = document.createElement('div');
    block.innerHTML = `<h3>${escapeHtml(group.title)}</h3>`;
    block.append(
      table(
        DATA_SCENE.balanceHeads,
        group.rows.map((row) => [row.doc, row.value, row.key]),
        ['', '', 'id'],
      ),
    );
    balanceColumns.append(block);
  }
  numbersSection.append(balanceColumns);
  root.append(numbersSection);

  const howTo = document.createElement('p');
  howTo.className = 'meta how-to';
  howTo.textContent = DATA_SCENE.howTo;
  root.append(howTo);
  ui.replaceChildren(root);

  return {
    resize(width, height) {
      canvas.width = width;
      canvas.height = height;
    },
    render() {
      // Static page: everything is drawn once, when the scene is created.
    },
  };
}
