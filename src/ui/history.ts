/**
 * The window of the kin's history (step 2.10, GDD §11.4): three tabs —
 *
 * - **Летопись** — the chronicle (./chronicle.ts): entries by year, the oldest first; a filter by
 *   importance (everything / notable / epochal); milestones in gold; a click on an entry flies the
 *   camera to its place and opens the card of whom it is about.
 * - **Древо** — the family tree (./tree.ts): portraits, names, years of life; the dead are pale; a
 *   click opens the card; a lens lights up where the chosen one's hair or eyes came from, or its kin
 *   (and with whom a union is forbidden).
 * - **Население** — the people at the end of every year, a line with a tooltip per year.
 *
 * It stands to the right of the feed and the card (they stay visible); on a phone — over everything.
 * The window only reads the world; what it changes is the observer's: the choice, the camera.
 */
import type { ChronicleLevel } from '../data/tables.ts';
import { findDeceased } from '../sim/burial.ts';
import { calendarAt } from '../sim/calendar.ts';
import { lookOf } from '../sim/genetics.ts';
import { banApplies, kinshipOf, tooClose } from '../sim/kinship.ts';
import type { Tile } from '../sim/path.ts';
import { findVillager } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';
import { type ChronicleEntry, createChronicle, entriesFrom } from './chronicle.ts';
import { shortDateOf } from './dates.ts';
import { HISTORY_TABS, type HistoryTab, TREE_LENSES, type TreeLens } from './historyTabs.ts';
import { HISTORY } from './texts.ts';
import { inheritanceOf, layoutTree, peopleOf, type TreeLayout, yearOfTick } from './tree.ts';

export interface HistorySource {
  world: World;
  selected(): number | null;
  select(id: number | null): void;
  flyToTile(tile: Tile): void;
  /** A portrait canvas of a living or dead person (as the card's). */
  portrait(id: number): HTMLCanvasElement | null;
  /** The CSS colour of a palette ramp's middle shade (a hair colour chip); null — none. */
  rampColor(ramp: string): string | null;
  /** Open at the start on this tab (`history=`); null — closed. */
  tab: HistoryTab | null;
  /** The chronicle's filter (`level=`) and the tree's lens (`lens=`) at the start. */
  level: ChronicleLevel;
  lens: TreeLens;
}

export interface HistoryWindow {
  readonly element: HTMLElement;
  /** Open on a tab, or close (null). */
  show(tab: HistoryTab | null): void;
  readonly open: boolean;
  update(): void;
}

type Child = Node | string;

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

const SVG = 'http://www.w3.org/2000/svg';

/** Sizes of the tree, CSS pixels. */
const NODE_W = 100;
const NODE_H = 116;
const PLACE = 112;
const ROW_H = 142;
const PAD = 12;

/** Eye colours for the lens chips (no palette ramp: eyes are a pixel or two on the sprite). */
const EYE_COLOR: Readonly<Record<string, string>> = {
  eyes_brown: '#7a4a2a',
  eyes_green: '#5f9a46',
  eyes_grey: '#9aa0a8',
  eyes_blue: '#5b8fe0',
};

export function createHistory(source: HistorySource): HistoryWindow {
  const { world } = source;
  const chronicle = createChronicle();
  let tab: HistoryTab | null = source.tab;
  let level: ChronicleLevel = source.level;
  let lens: TreeLens = source.lens;

  // ── The frame: title, tabs, close ──
  const tabButtons = new Map<HistoryTab, HTMLButtonElement>();
  const tabs = h('div', 'history-tabs');
  tabs.setAttribute('role', 'tablist');
  for (const id of HISTORY_TABS) {
    const control = button('history-tab', HISTORY.tabs[id], HISTORY.tabs[id]);
    control.setAttribute('role', 'tab');
    control.dataset.tab = id;
    control.addEventListener('click', () => show(id));
    tabButtons.set(id, control);
    tabs.append(control);
  }
  const close = button('history-close', HISTORY.close, '×');
  close.addEventListener('click', () => show(null));
  const head = h('div', 'history-head', h('h2', 'history-title', HISTORY.title), tabs, close);

  // ── The chronicle ──
  const levelButtons = new Map<ChronicleLevel, HTMLButtonElement>();
  const filter = h('div', 'history-filter', h('span', 'history-label', HISTORY.filterLabel));
  for (const id of ['daily', 'notable', 'epochal'] as const) {
    const control = button('history-chip', HISTORY.filterTitle[id], HISTORY.filter[id]);
    control.dataset.level = id;
    control.addEventListener('click', () => {
      level = id;
      chronicleKey = '';
    });
    levelButtons.set(id, control);
    filter.append(control);
  }
  const chronicleCount = h('span', 'history-count');
  filter.append(chronicleCount);
  const chronicleList = h('ol', 'history-chronicle');
  const chroniclePane = h('div', 'history-pane', filter, chronicleList);
  let chronicleKey = '';

  const entryRow = (entry: ChronicleEntry) => {
    const line = button(
      `history-entry history-${entry.level}${entry.milestone ? ' history-milestone' : ''}`,
      HISTORY.entryHint,
      h('span', 'history-entry-text', entry.text),
      h(
        'small',
        'history-entry-date',
        entry.milestone
          ? `${HISTORY.milestone} · ${shortDateOf(entry.tick)}`
          : shortDateOf(entry.tick),
      ),
    );
    line.dataset.event = String(entry.id);
    line.addEventListener('click', () => {
      if (entry.place) source.flyToTile(entry.place);
      if (entry.villager !== 0) source.select(entry.villager);
    });
    return h('li', '', line);
  };
  const renderChronicle = () => {
    const key = `${level}:${chronicle.entries.length}`;
    if (key === chronicleKey) return;
    const stick =
      chronicleKey === '' ||
      chronicleList.scrollTop + chronicleList.clientHeight >= chronicleList.scrollHeight - 8;
    chronicleKey = key;
    for (const [id, control] of levelButtons) {
      control.classList.toggle('active', id === level);
      control.setAttribute('aria-pressed', String(id === level));
    }
    const shown = entriesFrom(chronicle.entries, level);
    chronicleCount.textContent = HISTORY.entries(shown.length);
    if (shown.length === 0) {
      chronicleList.replaceChildren(h('li', 'history-empty', HISTORY.empty));
      return;
    }
    const rows: HTMLElement[] = [];
    let year = 0;
    for (const entry of shown) {
      const of = calendarAt(entry.tick).year;
      if (of !== year) {
        year = of;
        rows.push(h('li', 'history-year', HISTORY.year(year)));
      }
      rows.push(entryRow(entry));
    }
    chronicleList.replaceChildren(...rows);
    // The newest at the bottom: keep it in view (unless the observer scrolled up to read).
    if (stick) chronicleList.scrollTop = chronicleList.scrollHeight;
  };

  // ── The tree ──
  const lensButtons = new Map<TreeLens, HTMLButtonElement>();
  const lensRow = h('div', 'history-filter', h('span', 'history-label', HISTORY.lensLabel));
  for (const id of TREE_LENSES) {
    const control = button('history-chip', HISTORY.lensTitle[id], HISTORY.lens[id]);
    control.dataset.lens = id;
    control.addEventListener('click', () => {
      lens = id;
      lensKey = '';
    });
    lensButtons.set(id, control);
    lensRow.append(control);
  }
  const treeStats = h('span', 'history-count');
  lensRow.append(treeStats);
  const treeNote = h('div', 'history-note', HISTORY.treeHint);
  const treeCanvas = h('div', 'tree-canvas');
  const treeScroll = h('div', 'tree-scroll', treeCanvas);
  const treePane = h('div', 'history-pane', lensRow, treeNote, treeScroll);
  let treeKey = '';
  let lensKey = '';
  let layout: TreeLayout | null = null;
  let scrolledTo: number | null = null;
  const nodeElements = new Map<
    number,
    { box: HTMLElement; note: HTMLElement; chip: HTMLElement }
  >();

  const x = (col: number) => PAD + col * PLACE;
  const y = (row: number) => PAD + row * ROW_H;

  const buildTree = () => {
    const people = peopleOf(world);
    const key = people.map((p) => `${p.id}${p.alive ? '' : '†'}`).join(',');
    if (key === treeKey) return;
    treeKey = key;
    lensKey = '';
    layout = layoutTree(people);
    const width = x(layout.cols) + PAD;
    const height = y(layout.rows) - (ROW_H - NODE_H) + PAD;
    treeCanvas.style.width = `${width}px`;
    treeCanvas.style.height = `${height}px`;
    const lines = document.createElementNS(SVG, 'svg');
    lines.setAttribute('class', 'tree-lines');
    lines.setAttribute('width', String(width));
    lines.setAttribute('height', String(height));
    const path = (d: string, className = 'tree-line') => {
      const element = document.createElementNS(SVG, 'path');
      element.setAttribute('d', d);
      element.setAttribute('class', className);
      lines.append(element);
    };
    const center = (id: number) => x(layout!.byId.get(id)!.col) + NODE_W / 2;
    layout.families.forEach((family, index) => {
      const parents = [family.mother, family.father].filter(
        (id): id is number => id !== null && layout!.byId.has(id),
      );
      const parentRow = Math.max(...parents.map((id) => layout!.byId.get(id)!.row));
      const bus = y(parentRow) + NODE_H + 8 + (index % 3) * 5;
      const xs = parents.map(center);
      for (const id of parents) {
        const node = layout!.byId.get(id)!;
        path(`M${center(id)} ${y(node.row) + NODE_H} V${bus}`);
      }
      if (xs.length === 2) path(`M${Math.min(...xs)} ${bus} H${Math.max(...xs)}`);
      const middle = xs.reduce((a, b) => a + b, 0) / xs.length;
      const childRow = Math.min(...family.children.map((id) => layout!.byId.get(id)!.row));
      const drop = y(childRow) - 12 - (index % 3) * 4;
      const childXs = family.children.map(center);
      path(`M${middle} ${bus} V${drop}`);
      path(`M${Math.min(middle, ...childXs)} ${drop} H${Math.max(middle, ...childXs)}`);
      for (const id of family.children) {
        path(`M${center(id)} ${drop} V${y(layout!.byId.get(id)!.row)}`);
      }
    });
    for (const [a, b] of layout.couples) {
      const na = layout.byId.get(a)!;
      const nb = layout.byId.get(b)!;
      const level = Math.max(y(na.row), y(nb.row)) + NODE_H / 2;
      path(`M${center(a)} ${level} H${center(b)}`, 'tree-line tree-couple');
    }
    nodeElements.clear();
    const boxes = layout.nodes.map((node) => {
      const { person } = node;
      const portrait = source.portrait(person.id);
      const born = person.born < 0 ? null : yearOfTick(person.born);
      const died = 'died' in person ? yearOfTick(person.died as number) : null;
      const note = h('span', 'tree-node-note');
      const chip = h('i', 'tree-chip');
      const origin =
        person.mother === null && person.father === null
          ? person.came === 0
            ? HISTORY.founder
            : HISTORY.came(person.sex)
          : HISTORY.generation(person.generation);
      const box = button(
        `tree-node tree-${person.sex}${person.alive ? '' : ' tree-dead'}`,
        `${person.name} · ${HISTORY.lifeTitle(person.sex, born, died)} · ${origin}`,
        h('span', 'tree-portrait', ...(portrait ? [portrait] : [])),
        h('span', 'tree-node-name', chip, person.name),
        h('span', 'tree-node-years', HISTORY.lifeYears(born, died)),
        note,
      );
      box.dataset.villager = String(person.id);
      box.style.left = `${x(node.col)}px`;
      box.style.top = `${y(node.row)}px`;
      box.addEventListener('click', () => source.select(person.id));
      nodeElements.set(person.id, { box, note, chip });
      return box;
    });
    treeCanvas.replaceChildren(lines, ...boxes);
    const alive = people.filter((p) => p.alive).length;
    const generations = Math.max(...people.map((p) => p.generation));
    treeStats.textContent = HISTORY.stats(people.length, alive, generations);
  };

  /** The lens: light up from the chosen one (or say how to choose). */
  const lightTree = () => {
    if (!layout) return;
    const chosen = source.selected();
    const key = `${lens}:${chosen}:${treeKey}`;
    if (key === lensKey) return;
    lensKey = key;
    for (const [id, control] of lensButtons) {
      control.classList.toggle('active', id === lens);
      control.setAttribute('aria-pressed', String(id === lens));
    }
    const node = chosen === null ? undefined : layout.byId.get(chosen);
    // The chosen one in view (a tree of many generations is wider than the window).
    if (node && chosen !== scrolledTo) {
      scrolledTo = chosen;
      treeScroll.scrollLeft = Math.max(0, x(node.col) + NODE_W / 2 - treeScroll.clientWidth / 2);
      // Down only as far as needed: the rows of its ancestors stay above it.
      treeScroll.scrollTop = Math.max(0, y(node.row) + NODE_H + PAD - treeScroll.clientHeight);
    }
    for (const [id, element] of nodeElements) {
      element.box.classList.remove('lens-self', 'lens-on', 'lens-hidden', 'lens-dim', 'lens-ban');
      element.box.classList.toggle('chosen', id === chosen);
      element.note.textContent = '';
      element.chip.hidden = true;
    }
    if (lens === 'none') {
      treeNote.textContent = HISTORY.treeHint;
      return;
    }
    // Chips of the look on every one.
    if (lens === 'hair' || lens === 'eyes') {
      for (const [id, element] of nodeElements) {
        const variant = lookOf(layout.byId.get(id)!.person.genes, lens);
        const color =
          lens === 'hair' && variant.ramp !== null
            ? source.rampColor(variant.ramp)
            : (EYE_COLOR[variant.id] ?? null);
        element.chip.hidden = color === null;
        if (color !== null) element.chip.style.background = color;
        element.chip.title = variant.name;
      }
    }
    if (!node) {
      treeNote.textContent = HISTORY.lensPick;
      return;
    }
    treeNote.textContent = HISTORY.lensOf(node.person.name);
    const self = nodeElements.get(node.person.id)!;
    self.box.classList.add('lens-self');
    self.note.textContent = HISTORY.self;
    if (lens === 'hair' || lens === 'eyes') {
      const variant = lookOf(node.person.genes, lens);
      self.note.textContent = HISTORY.shows(variant.name);
      const found = inheritanceOf(layout, node.person.id, variant.id, lens);
      for (const [id, element] of nodeElements) {
        if (id === node.person.id) continue;
        const how = found.get(id);
        if (how === undefined) element.box.classList.add('lens-dim');
        else {
          element.box.classList.add(how === 'shown' ? 'lens-on' : 'lens-hidden');
          element.note.textContent =
            how === 'shown' ? HISTORY.shows(variant.name) : HISTORY.carries(variant.name);
        }
      }
      return;
    }
    // Kin: the coefficient of kinship, and a forbidden union (from the third generation).
    for (const [id, element] of nodeElements) {
      if (id === node.person.id) continue;
      const other = layout.byId.get(id)!.person;
      const kinship = kinshipOf(world, node.person.id, id);
      if (kinship <= 0) {
        element.box.classList.add('lens-dim');
        continue;
      }
      element.box.classList.add('lens-on');
      const words = [HISTORY.kinship(Math.round(kinship * 1000) / 10)];
      const both = other.alive && node.person.alive;
      if (
        both &&
        other.sex !== node.person.sex &&
        banApplies(node.person, other) &&
        tooClose(kinship)
      ) {
        element.box.classList.add('lens-ban');
        words.push(HISTORY.forbidden);
      }
      element.note.textContent = words.join(' · ');
    }
  };

  // ── The population ──
  const chart = document.createElement('canvas');
  chart.className = 'history-chart';
  const tooltip = h('div', 'history-tooltip');
  tooltip.hidden = true;
  const summary = h('div', 'history-note');
  const chartBox = h('div', 'history-chart-box', chart, tooltip);
  const populationPane = h(
    'div',
    'history-pane',
    h('div', 'history-chart-title', HISTORY.chartTitle),
    summary,
    chartBox,
  );
  let chartKey = '';
  /** Where the plot is (CSS px) — the hover finds the year under the pointer. */
  let plot = { left: 0, top: 0, width: 0, height: 0, years: 0, most: 1 };

  const drawChart = () => {
    const years = chronicle.years;
    const width = Math.max(240, chartBox.clientWidth);
    const height = Math.max(180, chartBox.clientHeight);
    const key = `${width}x${height}:${years.length}:${years.at(-1)?.people}:${years.at(-1)?.born}:${years.at(-1)?.died}`;
    if (key === chartKey) return;
    chartKey = key;
    const ratio = window.devicePixelRatio || 1;
    chart.width = Math.round(width * ratio);
    chart.height = Math.round(height * ratio);
    chart.style.width = `${width}px`;
    chart.style.height = `${height}px`;
    const ctx = chart.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const most = Math.max(1, ...years.map((y) => y.people));
    // Headroom over the highest value: its label stays inside.
    const top = Math.ceil((most + 1) / 5) * 5;
    plot = {
      left: 34,
      top: 10,
      width: width - 34 - 12,
      height: height - 10 - 26,
      years: years.length,
      most: top,
    };
    const px = (i: number) =>
      plot.left + (years.length <= 1 ? 0 : (i / (years.length - 1)) * plot.width);
    const py = (n: number) => plot.top + plot.height - (n / top) * plot.height;
    // Grid and axes: recessive.
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#b6b9c2';
    ctx.strokeStyle = 'rgba(240, 233, 214, 0.12)';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let n = 0; n <= top; n += top <= 20 ? 5 : 10) {
      const yy = Math.round(py(n)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plot.left, yy);
      ctx.lineTo(plot.left + plot.width, yy);
      ctx.stroke();
      ctx.fillText(String(n), plot.left - 6, yy);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const step = years.length > 60 ? 20 : years.length > 24 ? 10 : 5;
    for (const year of years) {
      if (year.year !== 1 && year.year % step !== 0) continue;
      ctx.fillText(String(year.year), px(year.year - 1), plot.top + plot.height + 6);
    }
    if (years.length === 0) return;
    // The area and the line of the people.
    ctx.beginPath();
    ctx.moveTo(px(0), py(0));
    years.forEach((year, i) => {
      ctx.lineTo(px(i), py(year.people));
    });
    ctx.lineTo(px(years.length - 1), py(0));
    ctx.closePath();
    ctx.fillStyle = 'rgba(249, 170, 60, 0.16)';
    ctx.fill();
    ctx.beginPath();
    years.forEach((year, i) => {
      if (i === 0) ctx.moveTo(px(i), py(year.people));
      else ctx.lineTo(px(i), py(year.people));
    });
    ctx.strokeStyle = '#f9aa3c';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // The last value labelled.
    const last = years.at(-1)!;
    ctx.fillStyle = '#f0e9d6';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(String(last.people), px(years.length - 1) - 2, py(last.people) - 4);
    const peak = years.reduce((a, b) => (b.people > a.people ? b : a));
    summary.textContent = HISTORY.chartSummary(
      last.people,
      peak.people,
      peak.year,
      years.reduce((n, y) => n + y.born, 0),
      years.reduce((n, y) => n + y.died, 0),
    );
  };
  chartBox.addEventListener('pointermove', (event) => {
    const years = chronicle.years;
    if (years.length === 0) return;
    const rect = chart.getBoundingClientRect();
    const at = (event.clientX - rect.left - plot.left) / Math.max(1, plot.width);
    const i = Math.max(0, Math.min(years.length - 1, Math.round(at * (years.length - 1))));
    const year = years[i]!;
    tooltip.hidden = false;
    tooltip.replaceChildren(
      h('b', '', HISTORY.year(year.year)),
      h('div', '', `${HISTORY.chartPeople}: ${year.people}`),
      h(
        'div',
        '',
        `${HISTORY.chartBorn}: ${year.born} · ${HISTORY.chartDied}: ${year.died} · ${HISTORY.chartCame}: ${year.came}`,
      ),
    );
    const left = plot.left + (years.length <= 1 ? 0 : (i / (years.length - 1)) * plot.width);
    tooltip.style.left = `${Math.min(left + 10, rect.width - 190)}px`;
    tooltip.style.top = `${plot.top}px`;
  });
  chartBox.addEventListener('pointerleave', () => {
    tooltip.hidden = true;
  });

  const panes: Record<HistoryTab, HTMLElement> = {
    chronicle: chroniclePane,
    tree: treePane,
    population: populationPane,
  };
  const body = h('div', 'history-body', chroniclePane, treePane, populationPane);
  const element = h('section', 'history', head, body);
  element.setAttribute('aria-label', HISTORY.title);

  function show(next: HistoryTab | null): void {
    tab = next;
    element.hidden = tab === null;
    for (const id of HISTORY_TABS) {
      panes[id].hidden = id !== tab;
      const control = tabButtons.get(id)!;
      control.classList.toggle('active', id === tab);
      control.setAttribute('aria-selected', String(id === tab));
    }
    chartKey = '';
  }
  show(tab);

  return {
    element,
    show,
    get open() {
      return tab !== null;
    },
    update() {
      chronicle.update(world);
      if (tab === 'chronicle') renderChronicle();
      else if (tab === 'tree') {
        buildTree();
        lightTree();
      } else if (tab === 'population') drawChart();
    },
  };
}

/** A person of the world by id: the living or the dead (for the portraits of the tree). */
export function personById(world: World, id: number) {
  return findVillager(world, id) ?? findDeceased(world, id);
}
