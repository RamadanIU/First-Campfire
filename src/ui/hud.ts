/**
 * The observer's panel (step 1.6, GDD §1.3, §10.6, §11.4): the minimal interface for watching.
 *
 *   ┌ ☼ Год 2 · зима · день 2 из 3 ☁ −6°  👥 2 ─────────── ❚❚ ×1 ×2 ×5 ×20   Мир ▾ ┐
 *   │ События                                                           (menu «Мир») │
 *   │  ☠ Умерла женщина — голод                                                      │
 *   │                                                                                │
 *   │ (the card: portrait, name, age, doing and why, scales, family, memory) (debug) │
 *   └────────────────────────────────────────────────────────────────────────────────┘
 *
 * - The top bar: the date, an icon of the time of day, the weather and the temperature (step
 *   1.10), the population; the speed buttons (pause,
 *   ×1, ×2, ×5, ×20 — the keys Space and 1–4 do the same, src/app/controls.ts); «Мир» opens the
 *   menu of the world (how it is saved, «Save to file», «To the menu», the keys).
 * - The event feed (./feed.ts): the latest significant events; a click flies the camera to the
 *   place (or to the villager, while it lives).
 * - The card of the chosen villager (step 2.1, GDD §11.4): a portrait (its sprite, enlarged), the
 *   name, sex and age, where it comes from; what it does now and why (from its journal of
 *   decisions); five scales; the family — a click on a relative opens the relative's card; the last
 *   memories of its life. Of a dead villager — its name and what it died of.
 *
 * Everything stands at the edges: the middle of the screen stays the world's. `ui=0` shows none of
 * it (the scene does not create the panel). The panel only reads the world; what it changes is
 * the observer's: the speed, the camera, the choice.
 */
import { DATA } from '../data/index.ts';
import type { LookGene } from '../data/tables.ts';
import { type Deceased, findDeceased, yearsLived } from '../sim/burial.ts';
import { calendarAt, type DayPhase } from '../sim/calendar.ts';
import { findEvent } from '../sim/events.ts';
import { stageOf } from '../sim/family.ts';
import { hiddenOf, lookOf, TALENTS } from '../sim/genetics.ts';
import type { Decision } from '../sim/minds.ts';
import { moodOf } from '../sim/mood.ts';
import type { Tile } from '../sim/path.ts';
import { ageOf } from '../sim/profile.ts';
import { levelOf, skillOf } from '../sim/skills.ts';
import { acquaintancesOf } from '../sim/social.ts';
import { findVillager, type Villager } from '../sim/villagers.ts';
import { isStranger } from '../sim/wanderers.ts';
import { airTemperature, type WeatherKind } from '../sim/weather.ts';
import type { World } from '../sim/world.ts';
import { dateOf, shortDateOf } from './dates.ts';
import { createFeed, type FeedEntry } from './feed.ts';
import { createHistory, type HistorySource, personById } from './history.ts';
import type { MapLayer } from './mapLayers.ts';
import { createNeeds } from './needs.ts';
import {
  BEAST_TEXT,
  CARD,
  capitalize,
  doingOf,
  GENE_NAME,
  HISTORY,
  HUD,
  LAYERS,
  memoryText,
  NEEDS,
  SCALE_NAME,
  speedName,
  TALENT_NAME,
  temperatureText,
  traitName,
  whyOf,
} from './texts.ts';

/** The icon of each weather in the top bar (step 1.10); clear — none (the sun or moon says it). */
const WEATHER_ICON: Readonly<Record<WeatherKind, string | null>> = {
  clear: null,
  cloudy: 'hud_cloudy',
  rain: 'hud_rain',
  snow: 'hud_snow',
};

/** One whose card is shown: a living villager or one who died (step 2.8). */
type Person = Pick<
  Villager,
  | 'id'
  | 'sex'
  | 'born'
  | 'mother'
  | 'father'
  | 'spouse'
  | 'children'
  | 'genes'
  | 'character'
  | 'skills'
  | 'memories'
>;

/** How many acquaintances the card lists (the closest; step 2.2). */
const RELATIONS_SHOWN = 5;

/** The name of a resource for the words of the panel (data/resources.json). */
const resourceName = (id: string): string => DATA.resources.get(id).name;

/** The speeds of the buttons and their keys (src/app/controls.ts). */
const SPEED_BUTTONS = [
  { speed: 0, key: HUD.pauseKey },
  { speed: 1, key: '1' },
  { speed: 2, key: '2' },
  { speed: 5, key: '3' },
  { speed: 20, key: '4' },
] as const;

type ButtonSpeed = (typeof SPEED_BUTTONS)[number]['speed'];

/** Sprites of the icons (src/art/sprites/hud_*.ts, bubble_*.ts). */
const PHASE_ICON: Record<DayPhase, string> = {
  dawn: 'hud_dawn',
  day: 'hud_day',
  dusk: 'hud_dusk',
  night: 'hud_night',
};

/** The bubble of a need that ran out (the feed): longing for company (step 2.2) — the speech bubble, boredom — flowers (a stroll). */
const RAN_OUT_ICON = {
  food: 'bubble_food',
  water: 'bubble_water',
  sleep: 'bubble_sleep',
  warmth: 'bubble_cold',
  social: 'bubble_talk',
  leisure: 'flowers',
} as const;

/** The bubble of a need that nearly killed (step 2.1). */
/** The scales of the card: the needs, safety (step 3.9), health. */
const SCALES = [
  'food',
  'water',
  'sleep',
  'warmth',
  'social',
  'leisure',
  'safety',
  'health',
] as const;

const NEED_ICON = { food: 'bubble_food', water: 'bubble_water', warmth: 'bubble_cold' } as const;

function feedIcon(entry: FeedEntry, world: World): string {
  switch (entry.type) {
    case 'villager_arrived':
    case 'wanderers_seen':
      return 'hud_people';
    case 'villager_died':
      return 'hud_death';
    case 'villager_fainted':
      return 'bubble_sleep';
    case 'villager_nearly_died': {
      const event = findEvent(world, entry.id);
      if (event?.type !== 'villager_nearly_died') return 'hud_death';
      return NEED_ICON[event.need];
    }
    case 'fire_lit':
      return 'hud_fire';
    case 'fire_out':
      return 'hud_fire_out';
    // Step 2.3: the family.
    case 'villagers_united':
    case 'villager_conceived':
      return 'bubble_heart';
    case 'villager_born':
      return 'infant';
    // Step 2.6: a quarrel; a trait of character formed.
    case 'villagers_talked':
      return 'bubble_angry';
    case 'trait_formed':
      return 'hud_people';
    // Step 2.7: a skill's new level.
    case 'skill_level': {
      const event = findEvent(world, entry.id);
      return event?.type === 'skill_level' && event.skill === 'crafting' ? 'hand_axe' : 'berries';
    }
    // Step 3.1: the first thing of its kind made in the kin.
    case 'item_crafted': {
      const event = findEvent(world, entry.id);
      return event?.type === 'item_crafted' ? DATA.resources.get(event.item).sprite : 'hand_axe';
    }
    // Step 3.3: a roof over the head.
    case 'building_begun':
    case 'building_finished':
      return 'poles';
    // Step 3.7: a species is gone from the land, or strays came again.
    case 'animals_came':
    case 'animals_gone':
      return 'hare';
    // Step 3.9: beasts — burning eyes; a wound; a beast struck.
    case 'beasts_came':
    case 'villager_mauled':
      return 'bubble_fear';
    case 'beast_struck':
      return 'stake_spear';
    // Step 2.8: a burial — the grave.
    case 'villager_buried':
      return 'grave';
    default: {
      const event = findEvent(world, entry.id);
      if (event?.type !== 'need_ran_out') return 'bubble_food';
      return RAN_OUT_ICON[event.need];
    }
  }
}

/** What the panel reads and what it may change — the observer's things only. */
export interface HudSource {
  world: World;
  /** The game speed (src/app/loop.ts). */
  loop: {
    readonly speed: number;
    readonly lagging: boolean;
    setSpeed(speed: ButtonSpeed): void;
    togglePause(): void;
  };
  /** The chosen villager (null — none) and choosing. */
  selected(): number | null;
  select(id: number | null): void;
  /** Fly the camera to a tile (marking the place) or to a living villager. */
  flyToTile(tile: Tile): void;
  flyToVillager(id: number): boolean;
  /** A canvas with the sprite `name` drawn at ×`scale` (crisp: the canvas is exactly its size). */
  icon(name: string, scale: number): HTMLCanvasElement;
  /**
   * A canvas with the villager's portrait: its own sprite and colours, head and shoulders, enlarged;
   * of one who died (step 2.8) — as it was at its death.
   */
  portrait(person: Villager | Deceased): HTMLCanvasElement;
  /** The menu «Мир» is open at the start (`menu=1`). */
  menuOpen: boolean;
  /** The CSS colour of a palette ramp (hair chips of the family tree, step 2.10). */
  rampColor(ramp: string): string | null;
  /** The layer of the map shown (step 3.6), hiding it, the CSS colours of its steps. */
  layer: {
    shown(): MapLayer | null;
    hide(): void;
    colors(layer: MapLayer): readonly string[];
  };
  /** The window of history at the start (step 2.10): tab, the chronicle's filter, the tree's lens. */
  history: Pick<HistorySource, 'tab' | 'level' | 'lens'>;
  /** The window «Нужды поселения» is open at the start (step 3.2). */
  needsOpen: boolean;
}

export interface Hud {
  /** The body of the menu «Мир»: the scene puts the panel of the world here. */
  readonly menu: HTMLElement;
  /** A box at the bottom right for the debug lines (`debug=`). */
  readonly debug: HTMLElement;
  /** Show the world as it is now: called every frame, touches the page only where it changed. */
  update(): void;
}

type Child = Node | string;

/** Element with a class and children (text is set as text, never as HTML). */
function h(tag: string, className: string, ...children: Child[]): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

function button(className: string, title: string, ...children: Child[]): HTMLButtonElement {
  const element = h('button', className, ...children) as HTMLButtonElement;
  element.type = 'button';
  element.title = title;
  return element;
}

/** Set text only if it changed (the page is touched only when something is new). */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export function createHud(ui: HTMLElement, source: HudSource): Hud {
  const { world, loop } = source;

  // ── The top bar ──
  const phaseIcon = h('span', 'hud-icon');
  const date = h('span', 'hud-bar-date');
  // The weather and the temperature of the air (step 1.10): an icon under clouds, rain, snow.
  const weatherIcon = h('span', 'hud-icon hud-weather-icon');
  const temperature = h('span', 'hud-temperature');
  const weather = h('div', 'hud-weather', weatherIcon, temperature);
  const when = h('div', 'hud-when', phaseIcon, date, weather);
  const peopleCount = h('span', 'hud-count');
  const people = h('div', 'hud-people', source.icon('hud_people', 2), peopleCount);

  const speedButtons = new Map<number, HTMLButtonElement>();
  const speeds = h('div', 'hud-speeds');
  speeds.setAttribute('role', 'group');
  speeds.setAttribute('aria-label', HUD.speedLabel);
  for (const { speed, key } of SPEED_BUTTONS) {
    const label = speed === 0 ? h('span', 'hud-pause-glyph') : speedName(speed);
    const control = button('hud-speed-button', HUD.speedTitle(speed, key), label);
    control.dataset.speed = String(speed);
    if (speed === 0) control.setAttribute('aria-label', speedName(0));
    control.addEventListener('click', () => {
      if (speed === 0) loop.togglePause();
      else loop.setSpeed(speed);
    });
    speedButtons.set(speed, control);
    speeds.append(control);
  }
  const lagging = h('span', 'hud-lagging', HUD.lagging);
  lagging.title = HUD.laggingTitle;
  lagging.hidden = true;

  // Step 2.10: the window of the kin's history — the chronicle, the tree, the population.
  const historyButton = button('hud-history-button', HISTORY.buttonTitle, HISTORY.button);
  const menuButton = button('hud-menu-button', HUD.menuTitle, HUD.menu);
  menuButton.setAttribute('aria-haspopup', 'true');
  // Step 3.2: the window of the needs of the settlement — the board and who is busy with what.
  const needsButton = button('hud-needs-button', NEEDS.buttonTitle, NEEDS.button);
  const controls = h(
    'div',
    'hud-controls',
    speeds,
    lagging,
    needsButton,
    historyButton,
    menuButton,
  );
  const bar = h('div', 'hud-bar', when, people, controls);

  const menu = h('div', 'hud-menu world-panel');
  menu.hidden = !source.menuOpen;
  const syncMenu = () => {
    menuButton.setAttribute('aria-expanded', String(!menu.hidden));
    menuButton.classList.toggle('open', !menu.hidden);
  };
  menuButton.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    syncMenu();
  });
  syncMenu();

  // ── The event feed ──
  const feed = createFeed();
  const feedList = h('ol', 'hud-feed-list');
  feedList.title = HUD.feedHint;
  const feedTitle = button('hud-feed-title', HUD.feedToggle, HUD.feedTitle);
  feedTitle.setAttribute('aria-expanded', 'true');
  feedTitle.addEventListener('click', () => {
    feedList.hidden = !feedList.hidden;
    feedTitle.setAttribute('aria-expanded', String(!feedList.hidden));
  });
  const feedBox = h('section', 'hud-feed', feedTitle, feedList);
  let feedShown = false;

  const renderFeed = (fresh: boolean) => {
    const rows = feed.entries.map((entry, index) => {
      const line = button(
        'hud-event',
        HUD.feedHint,
        h('span', 'hud-event-icon', source.icon(feedIcon(entry, world), 2)),
        h(
          'span',
          'hud-event-text',
          h('span', '', entry.text),
          h('small', 'hud-event-date', shortDateOf(entry.tick)),
        ),
      );
      line.dataset.event = String(entry.id);
      line.addEventListener('click', () => {
        if (entry.place) source.flyToTile(entry.place);
        else if (!source.flyToVillager(entry.villager)) {
          // Dead since: to the place of its death.
          const died = world.events.list.findLast(
            (e) => e.type === 'villager_died' && e.villager === entry.villager,
          );
          if (died?.type === 'villager_died') source.flyToTile({ x: died.x, y: died.y });
        }
      });
      const item = h('li', fresh && index === 0 ? 'fresh' : '', line);
      return item;
    });
    if (rows.length === 0) feedList.replaceChildren(h('li', 'hud-feed-empty', HUD.feedEmpty));
    else feedList.replaceChildren(...rows);
  };

  // ── The card of the chosen villager (step 2.1) ──
  const portrait = h('div', 'hud-card-portrait');
  const cardTitle = h('div', 'hud-card-title');
  const cardWho = h('div', 'hud-card-who');
  const cardOrigin = h('div', 'hud-card-origin');
  const close = button('hud-card-close', HUD.close, '×');
  close.addEventListener('click', () => source.select(null));
  const cardDoing = h('div', 'hud-card-doing');
  // Step 3.9: a wound from a beast, while it heals.
  const cardWound = h('div', 'hud-card-wound');
  const cardWhy = h('div', 'hud-card-why');
  // Step 3.2: the need of the settlement it works for.
  const cardTask = h('div', 'hud-card-why hud-card-task');
  const scales = SCALES.map((key) => {
    const fill = h('i', 'hud-scale-fill');
    const value = h('span', 'hud-scale-value');
    const row = h(
      'div',
      `hud-scale hud-scale-${key}`,
      h('span', 'hud-scale-name', SCALE_NAME[key]),
      h('span', 'hud-scale-bar', fill),
      value,
    );
    return { key, row, fill, value };
  });
  // Step 2.7: the mood — a scale like the needs', and what colours it.
  const moodFill = h('i', 'hud-scale-fill');
  const moodValue = h('span', 'hud-scale-value');
  const moodRow = h(
    'div',
    'hud-scale hud-scale-mood',
    h('span', 'hud-scale-name', SCALE_NAME.mood),
    h('span', 'hud-scale-bar', moodFill),
    moodValue,
  );
  const moodWhy = h('div', 'hud-card-mood');
  const cardScales = h(
    'div',
    'hud-card-scales',
    ...scales.map((scale) => scale.row),
    moodRow,
    moodWhy,
  );
  const familyRows = h('dl', 'hud-card-family');
  const cardFamily = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.family),
    familyRows,
  );
  const relationRows = h('dl', 'hud-card-family hud-card-relations');
  const cardRelations = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.relations),
    relationRows,
  );
  const traitRows = h('dl', 'hud-card-family hud-card-traits');
  const cardTraits = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.character),
    traitRows,
  );
  const skillRows = h('dl', 'hud-card-family hud-card-skills');
  const cardSkills = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.skills),
    skillRows,
  );
  const thingRows = h('div', 'hud-card-things');
  const cardThings = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.things),
    thingRows,
  );
  const geneRows = h('dl', 'hud-card-family hud-card-genes');
  const cardGenes = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.heredity),
    geneRows,
  );
  const memoryList = h('ol', 'hud-card-memory');
  const cardMemory = h(
    'section',
    'hud-card-section',
    h('h3', 'hud-card-heading', CARD.memory),
    memoryList,
  );
  const cardLiving = h(
    'div',
    'hud-card-living',
    cardDoing,
    cardWound,
    cardWhy,
    cardTask,
    cardScales,
    cardThings,
    cardFamily,
    cardTraits,
    cardSkills,
    cardGenes,
    cardRelations,
    cardMemory,
  );
  const card = h(
    'section',
    'hud-card',
    h(
      'div',
      'hud-card-head',
      portrait,
      h('div', 'hud-card-id', cardTitle, cardWho, cardOrigin),
      close,
    ),
    cardLiving,
  );
  card.hidden = true;

  const debug = h('div', 'hud-debug world-panel');
  debug.hidden = true;

  const history = createHistory({
    world,
    selected: source.selected,
    select: source.select,
    flyToTile: source.flyToTile,
    portrait: (id) => {
      const person = personById(world, id);
      return person ? source.portrait(person) : null;
    },
    rampColor: source.rampColor,
    ...source.history,
  });
  const needs = createNeeds({
    world,
    goTo: (id) => {
      source.select(id);
      source.flyToVillager(id);
    },
    icon: source.icon,
    portrait: source.portrait,
    open: source.needsOpen && !history.open,
  });
  const syncHistory = () => {
    historyButton.classList.toggle('open', history.open);
    historyButton.setAttribute('aria-expanded', String(history.open));
    needsButton.classList.toggle('open', needs.open);
    needsButton.setAttribute('aria-expanded', String(needs.open));
  };
  // The two windows take the same place: one at a time.
  historyButton.addEventListener('click', () => {
    needs.show(false);
    history.show(history.open ? null : 'chronicle');
    syncHistory();
  });
  needsButton.addEventListener('click', () => {
    history.show(null);
    needs.show(!needs.open);
    syncHistory();
  });
  history.element.querySelector('.history-close')?.addEventListener('click', syncHistory);
  needs.element.querySelector('.needs-close')?.addEventListener('click', syncHistory);
  syncHistory();

  // The legend of the layer of the map (step 3.6): its name, its steps, «×».
  const legend = h('div', 'hud-layer world-panel');
  legend.hidden = true;
  let shownLayer: MapLayer | null = null;
  const updateLayer = () => {
    const layer = source.layer.shown();
    if (layer === shownLayer) return;
    shownLayer = layer;
    legend.hidden = layer === null;
    if (layer === null) return;
    const words = LAYERS[layer];
    const close = button('hud-layer-close', HUD.close, '×');
    close.addEventListener('click', () => source.layer.hide());
    const steps = source.layer.colors(layer).map((color, step) => {
      const chip = h('i', 'hud-layer-chip');
      chip.style.background = color;
      return h('li', '', chip, words.steps[step]!);
    });
    legend.replaceChildren(
      h('div', 'hud-layer-head', h('b', '', capitalize(words.name)), close),
      h('div', 'hud-layer-note', words.note),
      h('ul', 'hud-layer-steps', ...steps),
    );
  };

  const root = h(
    'div',
    'observer',
    bar,
    menu,
    feedBox,
    card,
    needs.element,
    history.element,
    legend,
    debug,
  );
  // A button clicked with the mouse or a finger does not keep the focus: Space must stay the
  // pause key (src/app/controls.ts), not «press the last button again».
  root.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('button') : null;
    if (target && event.detail > 0) target.blur();
  });
  ui.append(root);

  // ── Every frame ──
  let shownTick = -1;
  let shownPhase: DayPhase | null = null;
  let shownWeather: WeatherKind | null = null;
  const weatherIcons = new Map<WeatherKind, HTMLCanvasElement>();
  let shownSpeed = -1;
  const phaseIcons = new Map<DayPhase, HTMLCanvasElement>();
  /** A relative's name: of the living, or of the dead from the archive (step 2.8); null — unknown. */
  const nameOf = (id: number): { name: string; alive: boolean } | null => {
    const living = findVillager(world, id);
    if (living) return { name: living.name, alive: true };
    const dead = findDeceased(world, id);
    return dead ? { name: dead.name, alive: false } : null;
  };

  /** A relative in the card: a button that opens its card (and flies the camera to it). */
  const kinButton = (id: number) => {
    const kin = nameOf(id);
    const name = kin?.name ?? HUD.cardTitle(undefined, id);
    const control = button('hud-kin', CARD.kinTitle(name), CARD.kin(name, kin?.alive ?? false));
    control.dataset.villager = String(id);
    control.addEventListener('click', () => {
      source.select(id);
      source.flyToVillager(id);
    });
    return control;
  };
  const familyRow = (label: string, ...value: Child[]) =>
    [h('dt', '', label), h('dd', '', ...value)] as const;
  const kinList = (ids: readonly number[]): Child[] => {
    if (ids.length === 0) return [CARD.none];
    return ids.flatMap((id, index) => (index === 0 ? [kinButton(id)] : [', ', kinButton(id)]));
  };

  /** What the family and memory rows were built from: rebuilt only when it changes. */
  let shownId: number | null = null;
  let shownFamily = '';
  let shownMemory = '';
  let shownRelations = '';
  let shownPortrait = '';
  let shownGenes: number | null = null;
  let shownTraits = '';
  let shownThings = '';
  let shownSkills = '';
  let shownMood = '';

  const showFamily = (villager: Person, tick: number) => {
    const grownUp = ageOf(villager, tick) >= DATA.balance.life.adultAge;
    const key = JSON.stringify([
      grownUp,
      villager.mother,
      villager.father,
      villager.spouse,
      villager.children,
      [villager.mother, villager.father, villager.spouse, ...villager.children].map(
        (id) => id !== null && findVillager(world, id) !== undefined,
      ),
    ]);
    if (key === shownFamily) return;
    shownFamily = key;
    const parent = (id: number | null, unknown: string) =>
      id === null ? [unknown] : [kinButton(id)];
    familyRows.replaceChildren(
      ...familyRow(CARD.mother, ...parent(villager.mother, CARD.unknownMother)),
      ...familyRow(CARD.father, ...parent(villager.father, CARD.unknownFather)),
      // A child (step 2.3) has no spouse and children yet: the rows wait till it grows up.
      ...(grownUp
        ? [
            ...familyRow(
              CARD.spouse(villager.sex),
              ...(villager.spouse === null ? [CARD.none] : [kinButton(villager.spouse)]),
            ),
            ...familyRow(CARD.children, ...kinList(villager.children)),
          ]
        : []),
    );
  };

  /** Relations (step 2.2): the closest acquaintances first, a word and the number. */
  const showRelations = (villager: Villager) => {
    const known = acquaintancesOf(world, villager.id);
    const shown = known.slice(0, RELATIONS_SHOWN);
    // Step 2.9: a newcomer and the people of the camp are strangers to each other at first.
    const stranger = (id: number) => {
      const other = findVillager(world, id);
      return (
        isStranger(villager, world.tick) || (other !== undefined && isStranger(other, world.tick))
      );
    };
    const key = JSON.stringify([
      known.length,
      shown.map((r) => [r.id, Math.round(r.value), stranger(r.id)]),
    ]);
    if (key === shownRelations) return;
    shownRelations = key;
    if (known.length === 0) {
      relationRows.replaceChildren(
        h('dd', 'hud-card-empty hud-card-wide', CARD.relationsEmpty(villager.sex)),
      );
      return;
    }
    const rows: HTMLElement[] = shown.flatMap((relation) => [
      h('dt', '', kinButton(relation.id)),
      h('dd', '', CARD.relation(relation.value, stranger(relation.id))),
    ]);
    if (known.length > shown.length) {
      rows.push(
        h('dd', 'hud-card-empty hud-card-wide', CARD.relationsMore(known.length - shown.length)),
      );
    }
    relationRows.replaceChildren(...rows);
  };

  /** Genes (step 2.5): they never change — built once per villager. */
  const showGenes = (villager: Person) => {
    if (shownGenes === villager.id) return;
    shownGenes = villager.id;
    const { genes } = villager;
    const named = (gene: LookGene) => [GENE_NAME[gene], lookOf(genes, gene).name] as const;
    const hidden = (['hair', 'eyes'] as const).flatMap((gene) => {
      const allele = hiddenOf(genes, gene);
      return allele ? [[GENE_NAME[gene], allele.name] as const] : [];
    });
    const heredity = (kind: 'mark' | 'feature') => {
      const names = genes.heredity
        .map((id) => DATA.heredity.get(id))
        .filter((record) => record.kind === kind)
        .map((record) => record.name);
      return names.length === 0 ? CARD.none : names.join(', ');
    };
    geneRows.replaceChildren(
      ...familyRow(CARD.looks, CARD.lookList([named('skin'), named('hair'), named('eyes')])),
      ...(hidden.length > 0 ? familyRow(CARD.carries, CARD.lookList(hidden)) : []),
      ...familyRow(CARD.figure, CARD.lookList([named('height'), named('build')])),
      ...familyRow(CARD.marks, heredity('mark')),
      ...familyRow(CARD.features, heredity('feature')),
      ...familyRow(
        CARD.talents,
        CARD.talentList(TALENTS.map((talent) => [TALENT_NAME[talent], genes.talents[talent]])),
      ),
    );
  };

  /** Character (step 2.6): rebuilt when a trait forms. */
  const showTraits = (villager: Person) => {
    const { traits, forming } = villager.character;
    const key = `${villager.id}:${traits.length}:${forming}`;
    if (key === shownTraits) return;
    shownTraits = key;
    const rows = traits.flatMap((trait) => {
      const record = DATA.traits.get(trait.id);
      const origin = CARD.traitOrigin(trait.origin, trait.from, villager.sex);
      return familyRow(
        traitName(record, villager.sex),
        CARD.traitLine(origin, record.waits === null ? record.hint : CARD.traitWaits),
      );
    });
    if (forming > 0) rows.push(...familyRow(CARD.formingTitle, CARD.forming(forming)));
    if (rows.length === 0) rows.push(...familyRow(CARD.none, ''));
    traitRows.replaceChildren(...rows);
  };

  /** Things of its own (step 3.1): the icon, the name and how long it will serve; a child's — none. */
  const showThings = (villager: Villager) => {
    const rows = villager.gear.map((thing) => {
      const { name, sprite } = DATA.resources.get(thing.resource);
      return { name, sprite, wear: CARD.wear(thing.left / DATA.gear.get(thing.resource).uses) };
    });
    const stage = stageOf(villager, world.tick);
    cardThings.hidden = rows.length === 0 && stage !== 'adult' && stage !== 'elder';
    const key = JSON.stringify(rows);
    if (key === shownThings) return;
    shownThings = key;
    if (rows.length === 0) {
      thingRows.replaceChildren(h('p', 'hud-card-thing-none', CARD.thingsEmpty));
      return;
    }
    thingRows.replaceChildren(
      ...rows.map(({ name, sprite, wear }) =>
        h(
          'div',
          'hud-card-thing',
          h('span', 'hud-card-thing-icon', source.icon(sprite, 2)),
          h('span', 'hud-card-thing-name', name),
          h('span', 'hud-card-thing-wear', wear),
        ),
      ),
    );
  };

  /**
   * Skills (step 2.7): those practised now, and any other it has; the level of mastery and whom it
   * learns from (if one taught it within a day).
   */
  const showSkills = (villager: Person) => {
    const day = DATA.balance.time.ticksPerDay;
    const rows = DATA.skills.records
      .filter((record) => record.activities.length > 0 || skillOf(villager, record.id) >= 1)
      .map((record) => {
        const state = villager.skills[record.id]!;
        const teacher =
          state.teacher !== 0 && world.tick - state.last <= day
            ? findVillager(world, state.teacher)
            : undefined;
        return {
          record,
          value: Math.floor(state.value),
          level: levelOf(state.value),
          teacher,
        };
      });
    const key = JSON.stringify(rows.map((r) => [r.record.id, r.value, r.teacher?.id ?? 0]));
    if (key === shownSkills) return;
    shownSkills = key;
    skillRows.replaceChildren(
      ...rows.flatMap(({ record, value, level, teacher }) => {
        const line = CARD.skillLine(value, level, villager.sex);
        if (!teacher) return familyRow(record.name, line);
        const kin =
          teacher.id === villager.mother
            ? 'mother'
            : teacher.id === villager.father
              ? 'father'
              : null;
        return familyRow(record.name, `${line} · ${CARD.learnsFrom(kin, teacher.name)}`);
      }),
    );
  };

  /** The mood (step 2.7): its scale and the memories and traits that colour it. */
  const showMood = (villager: Villager) => {
    const mood = moodOf(villager, world.tick);
    const value = Math.round(mood.value);
    const width = `${value}%`;
    if (moodFill.style.width !== width) moodFill.style.width = width;
    setText(moodValue, String(value));
    moodRow.classList.toggle('low', value <= 25);
    const nouns = villager.character.traits
      .map((trait) => DATA.traits.get(trait.id))
      .filter((record) => record.effects.some((effect) => effect.on === 'mood'))
      .map((record) => record.noun);
    const key = JSON.stringify([
      CARD.moodWord(mood.value),
      Math.round(mood.fear),
      mood.parts.map((part) => part.memory.event),
      nouns,
    ]);
    if (key === shownMood) return;
    shownMood = key;
    const parts = [
      CARD.moodWord(mood.value),
      ...(mood.fear < 0 ? [CARD.moodPart(CARD.fear(villager.sex), mood.fear)] : []),
      ...mood.parts.map((part) =>
        CARD.moodPart(memoryText(part.memory, villager.sex, villager), part.points),
      ),
      ...(nouns.length > 0 ? [CARD.moodTraits(nouns)] : []),
    ];
    setText(moodWhy, parts.join(' · '));
  };

  const showMemory = (villager: Person) => {
    const last = villager.memories.at(-1);
    const key = `${villager.memories.length}:${last?.event ?? 0}:${last?.tick ?? 0}`;
    if (key === shownMemory) return;
    shownMemory = key;
    if (villager.memories.length === 0) {
      memoryList.replaceChildren(
        h('li', 'hud-memory hud-card-empty', CARD.memoryEmpty(villager.sex)),
      );
      return;
    }
    // The newest first.
    memoryList.replaceChildren(
      ...villager.memories
        .toReversed()
        .map((memory) =>
          h(
            'li',
            'hud-memory',
            h('span', '', memoryText(memory, villager.sex, villager)),
            h('small', 'hud-card-date', shortDateOf(memory.tick)),
          ),
        ),
    );
  };

  const updateCard = () => {
    const id = source.selected();
    card.hidden = id === null;
    if (id === null) {
      shownId = null;
      return;
    }
    if (id !== shownId) {
      shownId = id;
      shownFamily = '';
      shownMemory = '';
      shownRelations = '';
      shownPortrait = '';
      shownGenes = null;
      shownTraits = '';
      shownThings = '';
      shownSkills = '';
      shownMood = '';
    }
    const villager = findVillager(world, id);
    if (!villager) {
      const dead = findDeceased(world, id);
      if (dead) {
        showDead(dead);
        return;
      }
      setText(cardTitle, HUD.cardTitle(undefined, id));
      setText(cardWho, '');
      setText(cardOrigin, '');
      portrait.hidden = true;
      cardLiving.hidden = true;
      return;
    }
    showLiving(true);
    portrait.classList.remove('hud-card-portrait-dead');
    cardLiving.hidden = false;
    portrait.hidden = false;
    const stage = stageOf(villager, world.tick);
    const look = `${villager.id}:${villager.sex}:${stage}`;
    if (look !== shownPortrait) {
      shownPortrait = look;
      const canvas = source.portrait(villager);
      canvas.title = CARD.portrait(villager.name);
      portrait.replaceChildren(canvas);
    }
    setText(cardTitle, villager.name);
    const years = ageOf(villager, world.tick);
    // Step 2.3: a child — «девочка, меньше года»; a woman with child — said so.
    const who =
      stage === 'infant' || stage === 'child'
        ? CARD.child(villager.sex, years)
        : stage === 'teen'
          ? CARD.teen(villager.sex, years)
          : stage === 'elder'
            ? CARD.elder(villager.sex, years)
            : CARD.who(villager.sex, years);
    setText(cardWho, villager.pregnancy ? `${who} · ${CARD.expecting}` : who);
    setText(
      cardOrigin,
      CARD.origin(
        villager.sex,
        villager.came,
        shortDateOf(villager.came ?? Math.max(0, villager.born)),
        villager.generation,
      ),
    );
    setText(cardDoing, `${CARD.now}: ${doingOf(villager, resourceName)}`);
    const decision: Decision | undefined = villager.log.at(-1);
    const night = calendarAt(world.tick).phase === 'night';
    setText(cardWhy, `${CARD.why}: ${whyOf(villager, decision, night)}`);
    const { wound } = villager;
    cardWound.hidden = wound === null;
    if (wound) {
      const days = (wound.points / 10) * DATA.balance.danger.woundDays;
      setText(cardWound, BEAST_TEXT.wound(wound.species, days));
    }
    const { task } = villager;
    cardTask.hidden = task === null;
    if (task) {
      const { short } = DATA.board.get(task.need);
      setText(cardTask, NEEDS.task(short, task.have, task.want, task.voices));
    }
    for (const scale of scales) {
      const value = Math.round(
        scale.key === 'health' || scale.key === 'safety'
          ? villager[scale.key]
          : villager.needs[scale.key],
      );
      const width = `${Math.max(0, Math.min(100, value))}%`;
      if (scale.fill.style.width !== width) scale.fill.style.width = width;
      setText(scale.value, String(value));
      scale.row.classList.toggle('low', value <= 20);
    }
    showFamily(villager, world.tick);
    showRelations(villager);
    showMood(villager);
    showTraits(villager);
    showThings(villager);
    showSkills(villager);
    showGenes(villager);
    showMemory(villager);
  };

  /** Rows of the card that only the living have: doing, why, the scales, relations. */
  const showLiving = (living: boolean) => {
    for (const part of [cardWhy, cardScales, cardRelations]) part.hidden = !living;
    if (!living) cardWound.hidden = true;
    if (!living) cardTask.hidden = true;
  };

  /**
   * The card of one who died (step 2.8): its portrait as it was, the years of its life and of what it
   * died, where its body is; its family, character, skills, heredity and memory as they were.
   */
  const showDead = (dead: Deceased) => {
    showLiving(false);
    cardLiving.hidden = false;
    portrait.hidden = false;
    const look = `dead:${dead.id}`;
    if (look !== shownPortrait) {
      shownPortrait = look;
      const canvas = source.portrait(dead);
      canvas.title = CARD.portrait(dead.name);
      portrait.replaceChildren(canvas);
      portrait.classList.add('hud-card-portrait-dead');
    }
    setText(cardTitle, HUD.deadTitle(dead.name));
    setText(cardWho, CARD.deadWho(dead.sex, yearsLived(dead), dead.reason));
    const born = dead.born < 0 ? null : calendarAt(dead.born).year;
    setText(cardOrigin, capitalize(CARD.lifeYears(born, calendarAt(dead.died).year)));
    setText(cardDoing, CARD.rest(dead.rest.kind));
    showFamily(dead, dead.died);
    showTraits(dead);
    // Its things went into the grave with it (step 3.1).
    cardThings.hidden = true;
    showSkills(dead);
    showGenes(dead);
    showMemory(dead);
  };

  return {
    menu,
    debug,
    update() {
      if (world.tick !== shownTick) {
        shownTick = world.tick;
        setText(date, capitalize(dateOf(world.tick)));
        const phase = calendarAt(world.tick).phase;
        if (phase !== shownPhase) {
          shownPhase = phase;
          let icon = phaseIcons.get(phase);
          if (!icon) {
            icon = source.icon(PHASE_ICON[phase], 2);
            phaseIcons.set(phase, icon);
          }
          phaseIcon.replaceChildren(icon);
          when.title = HUD.phaseTitle(phase);
        }
        const kind = world.weather.kind;
        if (kind !== shownWeather) {
          shownWeather = kind;
          const name = WEATHER_ICON[kind];
          let icon = name ? weatherIcons.get(kind) : undefined;
          if (name && !icon) {
            icon = source.icon(name, 2);
            weatherIcons.set(kind, icon);
          }
          if (icon) weatherIcon.replaceChildren(icon);
          else weatherIcon.replaceChildren();
          weatherIcon.hidden = !icon;
        }
        const degrees = airTemperature(world);
        setText(temperature, temperatureText(degrees));
        weather.title = HUD.weatherTitle(kind, degrees);
        const population = world.villagers.list.length;
        setText(peopleCount, HUD.population(population));
        people.title = HUD.populationTitle(population);
        if (feed.update(world) || !feedShown) {
          renderFeed(feedShown);
          feedShown = true;
        }
      }
      if (loop.speed !== shownSpeed) {
        shownSpeed = loop.speed;
        for (const [speed, control] of speedButtons) {
          const active = speed === loop.speed;
          control.classList.toggle('active', active);
          control.setAttribute('aria-pressed', String(active));
        }
      }
      lagging.hidden = !(loop.lagging && loop.speed !== 0);
      updateCard();
      updateLayer();
      history.update();
      needs.update();
    },
  };
}
