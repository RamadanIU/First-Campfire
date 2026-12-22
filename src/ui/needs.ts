/**
 * The window «Нужды поселения» (step 3.2, GDD §2.3): what the settlement lacks, how urgent it is and
 * why, who is at work on it; below — what everyone is busy with and for whose sake. It stands at the
 * right of the map, so the work itself is seen beside it; on a phone — over everything. A click on
 * a name chooses the villager and flies the camera to it. The window only reads the world.
 */
import { DATA } from '../data/index.ts';
import { findVillager, type Villager } from '../sim/villagers.ts';
import type { World } from '../sim/world.ts';
import { busyList, type NeedView, needsView } from './needsView.ts';
import { doingOf, NEEDS } from './texts.ts';

export interface NeedsSource {
  world: World;
  /** Choose a villager and fly the camera to it. */
  goTo(id: number): void;
  icon(name: string, scale: number): HTMLCanvasElement;
  portrait(villager: Villager): HTMLCanvasElement;
  /** Open at the start (`needs=1`). */
  open: boolean;
}

export interface NeedsWindow {
  readonly element: HTMLElement;
  readonly open: boolean;
  show(open: boolean): void;
  update(): void;
}

type Child = Node | string;

function h(tag: string, className: string, ...children: Child[]): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

/** At ×20 people change what they do many times a second: the page is drawn no oftener than this. */
const REDRAW_MS = 250;

const resourceName = (id: string): string => DATA.resources.get(id).name;

export function createNeeds(source: NeedsSource): NeedsWindow {
  const { world } = source;
  const summary = h('p', 'needs-summary');
  const list = h('ol', 'needs-list');
  const quiet = h('p', 'needs-quiet');
  const people = h('ul', 'needs-people');
  const close = h('button', 'needs-close', '×') as HTMLButtonElement;
  close.type = 'button';
  close.title = NEEDS.close;
  close.setAttribute('aria-label', NEEDS.close);
  const element = h(
    'section',
    'needs',
    h('div', 'needs-head', h('h2', 'needs-title', NEEDS.title), close),
    h('div', 'needs-body', summary, list, quiet, h('h3', 'needs-subtitle', NEEDS.people), people),
  );
  element.setAttribute('aria-label', NEEDS.title);
  let shown = '';
  let drawnAt = Number.NEGATIVE_INFINITY;

  const show = (open: boolean) => {
    element.hidden = !open;
    drawnAt = Number.NEGATIVE_INFINITY;
    if (open) update();
  };
  close.addEventListener('click', () => show(false));

  // The rows are drawn anew as the world goes on: a click counts by whom it began and ended on, not
  // by the button (it may have been replaced meanwhile). Enter and Space on a button — `detail` 0.
  const whom = (event: Event): number => {
    const target = event.target instanceof Element ? event.target.closest('button') : null;
    return Number(target?.dataset.villager ?? 0);
  };
  let pressed = 0;
  element.addEventListener('pointerdown', (event) => {
    pressed = whom(event);
  });
  element.addEventListener('pointerup', (event) => {
    const id = whom(event);
    if (id !== 0 && id === pressed && findVillager(world, id)) source.goTo(id);
    pressed = 0;
  });
  element.addEventListener('click', (event) => {
    const id = whom(event);
    if (event.detail === 0 && id !== 0) source.goTo(id);
  });

  const goTo = (className: string, villager: Villager, ...children: Child[]) => {
    const control = h('button', className, ...children) as HTMLButtonElement;
    control.type = 'button';
    control.title = NEEDS.goTo(villager.name);
    control.dataset.villager = String(villager.id);
    return control;
  };

  const needRow = (need: NeedView): HTMLElement => {
    const { name, why, icon, unit, shows } = DATA.board.get(need.id);
    const text = h('div', 'needs-text', h('div', 'needs-row-head', h('b', '', name)));
    text.firstElementChild!.append(
      h('span', `needs-urgency needs-${need.urgency}`, NEEDS.urgency[need.urgency]),
    );
    text.append(h('div', 'needs-count', NEEDS.count(need, unit, shows)));
    if (shows === 'stock') {
      const have = h('i', 'needs-have');
      have.style.width = `${(100 * need.have) / need.want}%`;
      const coming = h('i', 'needs-coming');
      coming.style.width = `${(100 * need.coming) / need.want}%`;
      text.append(h('div', 'needs-bar', have, coming));
    }
    if (need.blocked) text.append(h('div', 'needs-blocked', NEEDS.blocked[need.blocked]));
    text.append(
      h('div', 'needs-why', `${NEEDS.why}: ${why}. ${NEEDS.voices(need.voices, need.people)}`),
    );
    if (need.workers.length > 0) {
      const workers = h('div', 'needs-workers', `${NEEDS.workers}: `);
      for (const id of need.workers) {
        const villager = findVillager(world, id)!;
        workers.append(goTo('needs-worker', villager, villager.name));
      }
      text.append(workers);
    }
    const row = h('li', 'needs-row', h('span', 'needs-icon', source.icon(icon, 3)), text);
    row.dataset.need = need.id;
    return row;
  };

  const faceOf = (villager: Villager) => {
    const face = source.portrait(villager);
    face.classList.add('needs-face');
    return face;
  };

  const personRow = (villager: Villager): HTMLElement => {
    const { task } = villager;
    return h(
      'li',
      '',
      goTo(
        `needs-person${task ? ' at-work' : ''}`,
        villager,
        h('span', 'needs-portrait', faceOf(villager)),
        h(
          'span',
          'needs-person-text',
          h('b', '', villager.name),
          h('span', '', doingOf(villager, resourceName)),
          h(
            'small',
            'needs-sake',
            task ? NEEDS.forNeed(DATA.board.get(task.need).short) : NEEDS.own(villager),
          ),
        ),
      ),
    );
  };

  /** All that is on the page now: it is drawn anew only when this changes. */
  function update(): void {
    const now = performance.now();
    if (element.hidden || now - drawnAt < REDRAW_MS) return;
    drawnAt = now;
    const needs = needsView(world);
    const busy = busyList(world);
    const key = JSON.stringify([
      needs,
      busy.map((v) => [v.id, v.name, v.task?.need, v.plan.activity, doingOf(v, resourceName)]),
    ]);
    if (key === shown) return;
    shown = key;
    const open = needs.filter(({ urgency }) => urgency !== 'met' && urgency !== 'idle');
    const named = (urgency: NeedView['urgency']) =>
      needs.filter((need) => need.urgency === urgency).map(({ id }) => DATA.board.get(id).short);
    summary.textContent = NEEDS.summary(open.length, busy.filter(({ task }) => task).length);
    list.replaceChildren(...open.map(needRow));
    quiet.textContent = NEEDS.quiet(named('met'), named('idle'));
    quiet.hidden = quiet.textContent === '';
    people.replaceChildren(...busy.map(personRow));
  }

  show(source.open);
  return {
    element,
    get open() {
      return !element.hidden;
    },
    show,
    update,
  };
}
