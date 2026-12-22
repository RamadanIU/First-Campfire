import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import { workTicks } from './family.ts';
import { buryGear, giveGear, hasGear, toolSpeed, wearGear } from './gear.ts';
import type { Villager } from './villagers.ts';
import { createWorld, type World } from './world.ts';

function worker(activity: Villager['plan']['activity']): { world: World; man: Villager } {
  const world = createWorld(1);
  const man = world.villagers.list[0]!;
  man.plan = { ...man.plan, activity };
  return { world, man };
}

describe('вещи жителя (шаг 3.1)', () => {
  it('рубило и нож ускоряют свои занятия в 1,3 раза: дело короче, чужие занятия — как были', () => {
    const { world, man } = worker('haul');
    const bare = workTicks(world, man, 1000);
    giveGear(man, 'hand_axe');
    expect(toolSpeed(man, 'haul')).toBe(1.3);
    expect(toolSpeed(man, 'store')).toBe(1);
    expect(bare / workTicks(world, man, 1000)).toBeCloseTo(1.3, 1);
    giveGear(man, 'stone_knife');
    expect(toolSpeed(man, 'store')).toBe(1.3);
    // Two tools for one work are not 1.3 × 1.3.
    expect(toolSpeed(man, 'supply')).toBe(1.3);
  });

  it('вещи лежат в порядке таблицы, в каком бы порядке их ни дали', () => {
    const { man } = worker('haul');
    for (const id of ['stake_spear', 'bast_basket', 'hand_axe']) giveGear(man, id);
    expect(man.gear.map((thing) => thing.resource)).toEqual([
      'hand_axe',
      'bast_basket',
      'stake_spear',
    ]);
  });

  it('износ — счётчик использований: только в своём деле; кончился — вещи нет, есть событие', () => {
    const { world, man } = worker('haul');
    giveGear(man, 'hand_axe');
    giveGear(man, 'bast_basket');
    const { uses } = DATA.gear.get('hand_axe');
    wearGear(world, man, 'carry');
    expect(man.gear.map((thing) => thing.left)).toEqual([
      uses,
      DATA.gear.get('bast_basket').uses - 1,
    ]);
    man.plan = { ...man.plan, activity: 'talk' };
    wearGear(world, man, 'work');
    expect(man.gear[0]!.left).toBe(uses);
    man.plan = { ...man.plan, activity: 'haul' };
    for (let i = 0; i < uses - 1; i++) wearGear(world, man, 'work');
    expect(hasGear(man, 'hand_axe')).toBe(true);
    wearGear(world, man, 'work');
    expect(hasGear(man, 'hand_axe')).toBe(false);
    expect(world.items.worn).toBe(1);
    expect(world.events.list.at(-1)).toMatchObject({ type: 'gear_worn', item: 'hand_axe' });
  });

  it('с умершим хоронят его вещи: их больше нет, счёт сходится', () => {
    const { world, man } = worker('haul');
    giveGear(man, 'hand_axe');
    giveGear(man, 'bast_basket');
    buryGear(world, man);
    expect(man.gear).toEqual([]);
    expect(world.items.worn).toBe(2);
  });
});

describe('таблицы изделий (data/recipes.json, gear.json, materials.json, abilities.json)', () => {
  it('у каждой вещи есть рецепт, у каждого сырья — откуда взять, умение известно с начала', () => {
    const world = createWorld(1);
    for (const gear of DATA.gear.records) {
      expect(
        DATA.recipes.records.some((recipe) => recipe.product === gear.id),
        gear.id,
      ).toBe(true);
    }
    for (const recipe of DATA.recipes.records) {
      for (const need of recipe.needs) expect(DATA.materials.has(need.resource)).toBe(true);
      expect(world.crafts.abilities).toContain(recipe.ability);
    }
  });
});
