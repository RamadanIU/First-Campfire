import { describe, expect, it } from 'vitest';
import { meadow, worldOn } from '../../tests/scenario.ts';
import { DATA } from '../data/index.ts';
import { BLOCKED, countNeeds, needOf } from '../sim/board.ts';
import { lay } from '../sim/items.ts';
import { createWorld, runTicks, stepWorld } from '../sim/world.ts';
import { busyList, needsView } from './needsView.ts';
import { describeCause, genitive, NEEDS } from './texts.ts';

describe('окно «Нужды поселения»: что показано', () => {
  it('срочное сверху, закрытое — внизу; все нужды доски на месте', () => {
    const world = createWorld(6);
    runTicks(world, 4000);
    const view = needsView(world);
    expect(view.map(({ id }) => id).sort()).toEqual(DATA.board.records.map(({ id }) => id).sort());
    const order = ['urgent', 'needed', 'later', 'waits', 'met', 'idle'];
    const ranks = view.map(({ urgency }) => order.indexOf(urgency));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('дров нет — срочно; орехи весной — ждёт; куча полна — хватает', () => {
    const world = worldOn(meadow(40, 24));
    const { camp } = world;
    world.items.made += lay(world, 'branches', 10, 20, 4, world.items.nextId++);
    countNeeds(world);
    const of = (id: string) => needsView(world).find((need) => need.id === id)!;
    expect(of('firewood')).toMatchObject({ urgency: 'urgent', have: 0, voices: 2, people: 2 });
    expect(of('food_store')).toMatchObject({ urgency: 'waits', blocked: 'season' });
    expect(of('winter_wood').urgency).toBe('idle');
    for (const dx of [0, 1, 2]) {
      const id = world.items.nextId++;
      world.items.made += lay(world, 'branches', 10, camp.x + dx, camp.y + 2, id);
    }
    countNeeds(world);
    expect(of('firewood').urgency).toBe('met');
  });

  it('кто за общим делом — первым и назван у своей нужды', () => {
    const world = createWorld(2);
    for (let tick = 0; tick < 4800; tick++) {
      stepWorld(world);
      const worker = world.villagers.list.find(({ task }) => task);
      if (!worker) continue;
      expect(busyList(world)[0]!.task).not.toBeNull();
      const need = needsView(world).find(({ id }) => id === worker.task!.need)!;
      expect(need.workers).toContain(worker.id);
      expect(need.coming).toBeLessThanOrEqual(Math.max(0, need.want - need.have));
      expect(needOf(world, need.id).id).toBe(need.id);
      return;
    }
    throw new Error('за год никто не взялся за дело');
  });
});

describe('слова окна «Нужды поселения»', () => {
  it('число и родительный падеж', () => {
    const { unit } = DATA.board.get('firewood');
    expect([1, 2, 11, 13, 21].map((n) => genitive(n, unit))).toEqual([
      'ветки',
      'веток',
      'веток',
      'веток',
      'ветки',
    ]);
    expect(NEEDS.count({ have: 3, want: 13, coming: 10 }, unit, 'stock')).toBe(
      'Есть 3 из 13 веток, ещё 10 на подходе',
    );
    expect(
      NEEDS.count({ have: 0, want: 3, coming: 1 }, DATA.board.get('scattered').unit, 'left'),
    ).toBe('Лежит на земле: 3 вещи, за 1 уже идут');
  });

  it('жалобы, итог, помехи — понятными словами', () => {
    expect(NEEDS.voices(3, 3)).toBe('Просят все');
    expect(NEEDS.voices(1, 5)).toBe('Просит 1 из 5');
    expect(NEEDS.summary(0, 0)).toBe('Всего хватает — можно и отдохнуть.');
    expect(NEEDS.summary(2, 1)).toMatch(/^2 нужды не закрыты, за общим делом 1 человек\./);
    expect(NEEDS.quiet(['дрова'], [])).toBe('Хватает: дрова.');
    expect(Object.keys(NEEDS.blocked).sort()).toEqual([...BLOCKED].sort());
    expect(NEEDS.task('дрова на зиму', 3, 13, 2)).toBe(
      'Ради чего: дрова на зиму — было 3 из 13, просили 2 человека',
    );
  });

  it('причина события называет нужду', () => {
    expect(
      describeCause(
        { kind: 'decision', villager: 2, activity: 'craft', need: 'tools' },
        null,
        (id) => DATA.board.get(id).short,
      ),
    ).toContain('(нужда «орудия и корзины для всех»)');
  });
});
