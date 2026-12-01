import { describe, expect, it } from 'vitest';
import { DATA } from '../data/index.ts';
import {
  archive,
  chooseGround,
  closeness,
  type Deceased,
  findDeceased,
  graveToVisit,
  isPlot,
  makeGrave,
  plotsFor,
  visitFactor,
  yearsLived,
} from './burial.ts';
import { TICKS_PER_YEAR } from './calendar.ts';
import { emit } from './events.ts';
import { findPath } from './path.ts';
import { createWorld, type World } from './world.ts';

/** Keep villager `index` of the world in the archive as dead now (its body where it stands). */
function dieNow(world: World, index: number): Deceased {
  const villager = world.villagers.list[index]!;
  const event = emit(
    world,
    {
      type: 'villager_died',
      villager: villager.id,
      name: villager.name,
      sex: villager.sex,
      x: villager.x,
      y: villager.y,
      reason: 'old_age',
      age: 60,
      foodReachable: true,
      waterReachable: true,
      warmReachable: true,
    },
    { kind: 'rule', rule: 'age' },
  );
  archive(world, villager, 'old_age', event.id);
  world.villagers.list.splice(index, 1);
  return findDeceased(world, villager.id)!;
}

describe('погребение (шаг 2.8)', () => {
  it('место погребения — за пределами стоянки, на суше, до него можно дойти', () => {
    const { min, max } = DATA.balance.burial.groundTiles;
    for (let seed = 1; seed <= 20; seed++) {
      const world = createWorld(seed);
      const ground = chooseGround(world);
      expect(ground, `мир ${seed}`).not.toBe(null);
      const d = Math.hypot(ground!.x - world.camp.x, ground!.y - world.camp.y);
      expect(d, `мир ${seed}`).toBeGreaterThanOrEqual(min);
      expect(d, `мир ${seed}`).toBeLessThanOrEqual(max);
      const from = world.villagers.list[0]!;
      const way = findPath(world.map, world.objects, { x: from.x, y: from.y }, ground!);
      expect(way.ok, `мир ${seed}: до места погребения есть путь`).toBe(true);
    }
  });

  it('могилы — рядами, каждая на своём тайле, вне стоянки; на могилу — только одно тело', () => {
    const world = createWorld(3);
    const dead = dieNow(world, 0);
    const plots = plotsFor(world, dead, 12);
    expect(plots.length).toBe(12);
    const keys = new Set(plots.map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(plots.length);
    const step = DATA.balance.burial.plotStep;
    const ground = world.dead.ground!;
    for (const plot of plots) {
      expect(Math.abs((plot.x - ground.x) % step)).toBe(0);
      expect(Math.abs((plot.y - ground.y) % step)).toBe(0);
      expect(Math.hypot(plot.x - world.camp.x, plot.y - world.camp.y)).toBeGreaterThan(
        DATA.balance.burial.groundTiles.min - 1 - 1e-9,
      );
    }
    makeGrave(world, dead, plots[0]!.x, plots[0]!.y);
    expect(isPlot(world, plots[0]!.x, plots[0]!.y, dead)).toBe(false);
    expect(dead.rest.kind).toBe('buried');
  });

  it('архив хранит имя, годы, родню, характер и навыки; близкие — родня и друзья', () => {
    const world = createWorld(1);
    const [man, woman] = world.villagers.list;
    man!.spouse = woman!.id;
    woman!.spouse = man!.id;
    world.tick = 30 * TICKS_PER_YEAR;
    const name = man!.name;
    const dead = dieNow(world, 0);
    expect(dead.name).toBe(name);
    expect(dead.died).toBe(world.tick);
    expect(yearsLived(dead)).toBeGreaterThanOrEqual(48);
    expect(dead.spouse).toBe(woman!.id);
    expect(dead.character.traits.length).toBeGreaterThan(0);
    expect(dead.skills.foraging).toBeDefined();
    expect(dead.close).toEqual([woman!.id]);
    expect(closeness(woman!, dead)).toBe('kin');
  });

  it('к могиле тянет сильнее в первый год, потом горе стихает', () => {
    const world = createWorld(1);
    const [man, woman] = world.villagers.list;
    man!.spouse = woman!.id;
    woman!.spouse = man!.id;
    const dead = dieNow(world, 0);
    expect(graveToVisit(world, woman!)).toBe(null);
    makeGrave(world, dead, world.camp.x + 9, world.camp.y);
    const { visitKin, visitFloor, visitYears } = DATA.balance.burial;
    expect(visitFactor(world, woman!, dead)).toBeCloseTo(visitKin);
    world.tick += Math.round((1 + visitYears / 2) * TICKS_PER_YEAR);
    const half = visitFactor(world, woman!, dead);
    expect(half).toBeLessThan(visitKin);
    expect(half).toBeGreaterThan(visitKin * visitFloor);
    world.tick += 100 * TICKS_PER_YEAR;
    expect(visitFactor(world, woman!, dead)).toBeCloseTo(visitKin * visitFloor);
    expect(graveToVisit(world, woman!)?.dead).toBe(dead);
  });
});
