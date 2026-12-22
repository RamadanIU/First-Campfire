import { describe, expect, it } from 'vitest';
import { SPRITES } from '../art/registry.ts';
import { DATA } from '../data/index.ts';
import type { Building } from '../sim/building.ts';
import { placeObject } from '../sim/objects.ts';
import { createWorld, type World } from '../sim/world.ts';
import {
  buildingLook,
  buildingPoses,
  FALL_TICKS,
  fallingTrees,
  hidesSleeper,
  roofBubbles,
} from './buildings.ts';

const framesOf = (sprite: string, animation: string) =>
  SPRITES.find((s) => s.name === sprite)!.animations[animation]!.frames.length;

/** A building of `def` in `world` at the given stage, its door north of the camp. */
function building(world: World, def: string, fields: Partial<Building> = {}): Building {
  const made: Building = {
    ...{
      id: world.buildings.nextId++,
      def,
      x: world.camp.x,
      y: world.camp.y - 6,
      stage: 'marking',
    },
    ...{ work: 0, stock: {}, laid: {}, planned: 0, finished: 0, builders: [], event: 0 },
    ...fields,
  };
  world.buildings.list.push(made);
  return made;
}

describe('постройки на карте (шаг 3.3)', () => {
  it('каждая стадия нарисована: от первого удара до последнего кадра; готовая зимой — в снегу', () => {
    const world = createWorld(1);
    for (const def of DATA.buildings.records) {
      const one = building(world, def.id);
      // Nothing is there until someone sets to it.
      expect(buildingLook(one, 'summer', framesOf)).toBeNull();
      for (const stage of def.stages) {
        one.stage = stage.id as Building['stage'];
        const frames = framesOf(def.sprite, stage.id);
        one.work = 1;
        expect(buildingLook(one, 'summer', framesOf)).toEqual({ animation: stage.id, frame: 0 });
        one.work = stage.work;
        expect(buildingLook(one, 'summer', framesOf)).toEqual({
          animation: stage.id,
          frame: frames - 1,
        });
      }
      one.stage = 'materials';
      one.work = 0;
      expect(buildingLook(one, 'summer', framesOf)?.animation).toBe('clearing');
      one.stage = 'done';
      expect(buildingLook(one, 'autumn', framesOf)?.animation).toBe('idle');
      expect(buildingLook(one, 'winter', framesOf)?.animation).toBe('snow');
    }
  });

  it('принесённое лежит двумя кучами по бокам участка и растёт; у готового шалаша куч нет', () => {
    const world = createWorld(1);
    const hut = building(world, 'hut', { stage: 'materials', stock: { poles: 3 } });
    const heaps = () =>
      buildingPoses(world, 'summer', framesOf).filter((pose) => pose.sprite !== 'hut');
    const [few] = heaps();
    expect(heaps()).toHaveLength(1);
    hut.stock = { poles: 12, boughs: 20 };
    const [left, right] = heaps();
    expect(left!.x).toBeLessThan(hut.x * 16);
    expect(right!.x).toBeGreaterThan(hut.x * 16 + 16);
    expect(left!.animation).not.toBe(few!.animation);
    hut.stage = 'done';
    expect(heaps()).toEqual([]);
  });

  it('дерево под топором вздрагивает, потом валится прочь от рубщика', () => {
    const world = createWorld(1);
    const [man] = world.villagers.list;
    const tree = placeObject(world.map, world.objects, 'oak_young', man!.x - 1, man!.y - 6);
    man!.action = { kind: 'fell', object: tree.id, resource: 'poles', until: 100 };
    const at = (now: number) => fallingTrees(world, now).get(tree.id)!;
    expect(at(60).animation).toBe('shake');
    expect(at(100 - FALL_TICKS + 1)).toMatchObject({ animation: 'fall_left', frame: 0 });
    expect(at(99.9)).toMatchObject({ animation: 'fall_left', frame: 5 });
    man!.x = tree.x - 1;
    expect(at(99.9).animation).toBe('fall');
  });

  it('спящего в шалаше не видно — над крышей плывёт «сон»; под навесом он на виду', () => {
    const world = createWorld(1);
    const [man] = world.villagers.list;
    const hut = building(world, 'hut', { stage: 'done' });
    const shed = building(world, 'lean_to', { stage: 'done' });
    expect(hidesSleeper(world, man!)).toBe(false);
    man!.action = { kind: 'sleep', fainted: false };
    man!.inside = hut.id;
    expect(hidesSleeper(world, man!)).toBe(true);
    expect(roofBubbles(world, () => 44)).toHaveLength(1);
    man!.inside = shed.id;
    expect(hidesSleeper(world, man!)).toBe(false);
    expect(roofBubbles(world, () => 44)).toEqual([]);
  });
});
