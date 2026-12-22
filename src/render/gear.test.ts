import { describe, expect, it } from 'vitest';
import { SPRITES } from '../art/registry.ts';
import { DATA } from '../data/index.ts';
import type { Facing, Villager } from '../sim/villagers.ts';
import { craftPose, inBasket, overlaysOf, toolInHand, type Wearing } from './gear.ts';

type Dressed = Pick<Villager, 'gear' | 'load' | 'plan' | 'action' | 'wound'>;

function dressed(things: readonly string[], fields: Partial<Dressed> = {}): Dressed {
  return {
    gear: things.map((resource) => ({ resource, left: 1 })),
    load: null,
    plan: { activity: 'rest', utility: 0, since: 0, steps: [] },
    action: { kind: 'idle', until: 0 },
    wound: null,
    ...fields,
  };
}
const at = (facing: Facing, fields: Partial<Wearing> = {}): Wearing => ({
  ...{ pose: 'idle', facing, x: 100, y: 200, frame: null, elder: false, top: 24, sling: false },
  ...fields,
});
const FACINGS: readonly Facing[] = ['n', 'e', 's', 'w'];
const names = (list: readonly { sprite: string }[]) => list.map((o) => o.sprite);
const load = (resource: string) => ({ id: 1, resource, count: 1, spoils: 0 });

describe('вещи на жителе (шаг 3.1)', () => {
  it('корзина — на спине: со спины и сбоку поверх фигуры, спереди — за плечами, лямки на груди', () => {
    const man = dressed(['bast_basket']);
    for (const facing of ['n', 'e', 'w'] as const) {
      expect(overlaysOf(man, at(facing)).under).toEqual([]);
      expect(names(overlaysOf(man, at(facing)).over)).toEqual(['worn_basket']);
    }
    const front = overlaysOf(man, at('s'));
    expect(front.under.map((o) => o.animation)).toEqual(['s_behind']);
    expect(front.over.map((o) => o.animation)).toEqual(['s']);
    // An infant's sling is on the chest: no straps over it.
    expect(overlaysOf(man, at('s', { sling: true })).over).toEqual([]);
    expect(overlaysOf(man, at('n', { pose: 'crouch' })).over[0]!.y).toBeGreaterThan(200);
    expect(overlaysOf(man, at('n', { pose: 'sit' })).over).toEqual([]);
  });

  it('ноша в корзине видна над её краем; вязанку веток корзина не прячет — она над головой', () => {
    const berries = dressed(['bast_basket'], { load: load('berries') });
    expect(inBasket(berries)).toBe(true);
    expect(names(overlaysOf(berries, at('e')).over)).toEqual(['berries', 'worn_basket']);
    expect(inBasket(dressed(['bast_basket'], { load: load('branches') }))).toBe(false);
    expect(inBasket(dressed(['hand_axe'], { load: load('berries') }))).toBe(false);
  });

  it('в руке — орудие своего дела, а без дела — самое заметное; руки заняты — не видно', () => {
    const all = ['hand_axe', 'stone_knife', 'stake_spear'];
    const plan = (activity: 'haul' | 'store') => ({
      plan: { activity, utility: 0, since: 0, steps: [] },
    });
    expect(toolInHand(dressed([]))).toBeNull();
    expect(toolInHand(dressed(all))).toBe('held_spear');
    expect(toolInHand(dressed(all, plan('haul')))).toBe('held_axe');
    expect(toolInHand(dressed(all, plan('store')))).toBe('held_knife');
    expect(names(overlaysOf(dressed(all), at('e')).over)).toEqual(['held_spear']);
    expect(overlaysOf(dressed(all), at('e', { pose: 'hold' })).over).toEqual([]);
    // It swings with the hand.
    const xs = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (frame) => overlaysOf(dressed(all), at('e', { pose: 'walk', frame })).over[0]!.x,
    );
    expect(new Set(xs).size).toBeGreaterThan(2);
  });

  it('перед зверем копьё наперевес, удар — вместе с руками; без копья в руках ничего (шаг 3.9)', () => {
    const byName = new Map(SPRITES.map((sprite) => [sprite.name, sprite]));
    for (const pose of ['guard', 'strike'] as const) {
      for (const facing of FACINGS) {
        const { over } = overlaysOf(dressed(['stake_spear']), at(facing, { pose }));
        expect(names(over)).toEqual(['held_spear']);
        expect(over[0]!.animation).toBe(`${pose}_${facing}`);
        expect(byName.get('held_spear')!.animations[over[0]!.animation]).toBeDefined();
        expect(overlaysOf(dressed([]), at(facing, { pose })).over).toEqual([]);
      }
    }
  });

  it('у раненого голова перевязана, пока рана не затянется (шаг 3.9)', () => {
    const wound = { points: 20, species: 'wolf', tick: 0, event: 1, seen: 0 };
    for (const facing of FACINGS) {
      const { over } = overlaysOf(dressed([], { wound }), at(facing));
      expect(names(over)).toEqual(['bandage']);
      // On the head, not over it and not on the shoulders.
      expect(over[0]!.y).toBeGreaterThanOrEqual(200 - 24);
      expect(over[0]!.y).toBeLessThan(200 - 24 + 8);
    }
    expect(overlaysOf(dressed([]), at('s')).over).toEqual([]);
  });

  it('влево — зеркально вправо: рука и корзина на том же расстоянии от середины', () => {
    const all = dressed(['bast_basket', 'hand_axe'], { load: load('nuts') });
    const right = overlaysOf(all, at('e', { pose: 'walk', frame: 0 })).over;
    const left = overlaysOf(all, at('w', { pose: 'walk', frame: 0 })).over;
    // The middle of a 16 px wide figure is between columns 7 and 8.
    expect(left.at(-1)!.x - 100).toBe(-1 - (right.at(-1)!.x - 100));
    expect(left[0]!.x - 100).toBe(-(right[0]!.x - 100));
  });

  it('у каждого изделия — своя работа под руками, в такт позе; со спины видны только локти', () => {
    for (const { id, motion } of DATA.recipes.records) {
      const maker = dressed([], { action: { kind: 'craft', recipe: id, until: 9 } });
      const pose = craftPose(id);
      const man = SPRITES.find((sprite) => sprite.name === 'man')!;
      for (const facing of ['e', 'w', 's'] as const) {
        const [work] = overlaysOf(maker, at(facing, { pose })).over;
        expect(work).toMatchObject({ sprite: `craft_${motion}`, animation: facing, frame: null });
        const props = SPRITES.find((sprite) => sprite.name === work!.sprite)!;
        expect(props.animations[facing]!.frameMs).toEqual(
          man.animations[`${pose}_${facing}`]!.frameMs,
        );
        expect(props.animations[facing]!.frames).toHaveLength(
          man.animations[`${pose}_${facing}`]!.frames.length,
        );
      }
      expect(overlaysOf(maker, at('n', { pose })).over).toEqual([]);
    }
  });

  it('у всех накладок есть спрайты с такими анимациями', () => {
    const all = ['bast_basket', 'hand_axe', 'stone_knife', 'stake_spear'];
    for (const things of [all, all.slice(0, 2), all.slice(0, 3).filter((t) => t !== 'hand_axe')]) {
      for (const facing of FACINGS) {
        for (const elder of [false, true]) {
          const { under, over } = overlaysOf(dressed(things), at(facing, { elder }));
          for (const { sprite, animation } of [...under, ...over]) {
            const def = SPRITES.find((s) => s.name === sprite);
            expect(def?.animations[animation], `${sprite} ${animation}`).toBeDefined();
          }
        }
      }
    }
  });
});
