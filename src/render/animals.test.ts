import { describe, expect, it } from 'vitest';
import { PALETTE, validateSwap } from '../art/palette.ts';
import { SPRITES } from '../art/registry.ts';
import { TILE_SIZE } from '../art/sprite.ts';
import { DATA } from '../data/index.ts';
import type { Animal, AnimalAction } from '../sim/animals.ts';
import { TICKS_PER_YEAR } from '../sim/calendar.ts';
import { createMap, setGround } from '../sim/map.ts';
import { animalPoses, animalSprite } from './animals.ts';
import { eyesOf, remainsPose } from './beasts.ts';
import { FEET } from './villagers.ts';

const byName = new Map(SPRITES.map((sprite) => [sprite.name, sprite]));
const VIEW = { x: 0, y: 0, width: 1024, height: 1024 };
const LAND: AnimalAction[] = ['stand', 'alert', 'graze', 'drink', 'lie', 'walk', 'run'];
const HUNTING: AnimalAction[] = ['stalk', 'attack', 'howl', 'eat'];
const NIGHT = 300;
const NOON = 140;

function animal(species: string, change: Partial<Animal> = {}): Animal {
  return {
    id: 1,
    species,
    sex: 'male',
    born: -5 * TICKS_PER_YEAR,
    dies: 100 * TICKS_PER_YEAR,
    group: 1,
    x: 10,
    y: 10,
    toX: 10,
    toY: 10,
    action: 'stand',
    since: 100,
    until: 110,
    facing: 'e',
    ...change,
  };
}

const map = createMap(32, 32, 16);
setGround(map, 20, 20, 'shallow_water');
setGround(map, 21, 20, 'deep_water');

const figure = (one: Animal, time: number, season: 'summer' | 'winter' = 'summer') =>
  animalPoses([one], map, time, season, VIEW).figures[0]!;

describe('животные на карте (шаг 3.7)', () => {
  it('у каждого вида есть спрайт и анимация на каждое действие, кадр не выходит за её пределы', () => {
    for (const { id, habitat, predator } of DATA.animals.records) {
      if (habitat !== 'land') continue;
      for (const sex of ['male', 'female'] as const) {
        for (const born of [0, -5 * TICKS_PER_YEAR]) {
          for (const action of predator ? [...LAND, ...HUNTING] : LAND) {
            for (const facing of ['e', 'w'] as const) {
              for (const time of [NOON, NOON + 3.5, NOON + 9.9, NIGHT]) {
                const toX = action === 'walk' || action === 'run' ? 11 : 10;
                const one = animal(id, { sex, born, action, facing, toX, since: NOON, until: 150 });
                const pose = figure(one, time);
                const animation = byName.get(pose.sprite)?.animations[pose.animation];
                expect(animation, `${pose.sprite} ${pose.animation}`).toBeDefined();
                if (pose.frame !== null) {
                  expect(pose.frame).toBeGreaterThanOrEqual(0);
                  expect(pose.frame).toBeLessThan(animation!.frames.length);
                }
              }
            }
          }
        }
      }
    }
  });

  it('олень — с рогами, олениха и подросток — без, до года — оленёнок в пятнах', () => {
    const stag = animal('deer');
    expect(animalSprite(stag, 0)).toBe('deer_stag');
    expect(animalSprite({ ...stag, sex: 'female' }, 0)).toBe('deer_doe');
    expect(animalSprite({ ...stag, born: 0 }, 10)).toBe('deer_fawn');
    expect(animalSprite({ ...stag, born: 0 }, TICKS_PER_YEAR + 10)).toBe('deer_doe');
  });

  it('идёт плавно от тайла к тайлу; заяц в прыжке отрывается от земли, а тень остаётся', () => {
    const walker = animal('deer', { action: 'walk', toX: 11 });
    const from = figure(walker, 100).x;
    expect(figure(walker, 105).x - from).toBe(TILE_SIZE / 2);
    expect(figure(walker, 110).x - from).toBe(TILE_SIZE);
    expect(figure(walker, 95).x).toBe(from);
    const hare = animal('hare', { action: 'run', toX: 11 });
    expect(figure(hare, 100).lift).toBe(0);
    expect(figure(hare, 105).lift).toBeGreaterThan(2);
    expect(figure(hare, 105).y).toBe(figure(hare, 100).y);
  });

  it('зимой шубы другие, и такие цвета есть в палитре; ночью лежащий спит', () => {
    for (const species of ['deer', 'hare']) {
      expect(figure(animal(species), 0, 'summer').swap).toBeUndefined();
      const swap = figure(animal(species), 0, 'winter').swap!;
      expect(validateSwap(PALETTE, swap)).toEqual([]);
      expect(byName.get(animalSprite(animal(species), 0))!.variants!.winter).toEqual(swap);
    }
    const lying = animal('deer', { action: 'lie' });
    expect(figure(lying, NOON).animation).toBe('lie_e');
    expect(figure(lying, NIGHT).animation).toBe('sleep_e');
  });

  it('у зверя в каждом кадре видны глаза, если голова не отвёрнута; у добычи глаза не горят', () => {
    for (const { id, predator, habitat } of DATA.animals.records) {
      if (habitat !== 'land') continue;
      for (const action of ['stand', 'alert', 'stalk'] as const) {
        for (const facing of ['e', 'w'] as const) {
          const pose = figure(animal(id, { action, facing }), NIGHT);
          const eyes = eyesOf(pose, 0);
          if (!predator) {
            expect(eyes, id).toEqual([]);
            continue;
          }
          expect(eyes.length, `${id} ${pose.animation}`).toBeGreaterThan(0);
          // On the side the beast looks to, above its feet.
          for (const eye of eyes) {
            expect(Math.sign(eye.x - pose.x)).toBe(facing === 'e' ? 1 : -1);
            expect(eye.y).toBeLessThan(pose.y);
          }
        }
      }
    }
  });

  it('медведь идёт шагом, а не прыжками зайца', () => {
    const walker = animal('bear', { action: 'walk', toX: 11 });
    expect(figure(walker, 105).lift).toBe(0);
    const hare = animal('hare', { action: 'walk', toX: 11 });
    expect(figure(hare, 105).lift).toBeGreaterThan(0);
  });

  it('то, что осталось от добычи, лежит на боку — своим спрайтом, зимой в зимней шубе', () => {
    const rest = { species: 'deer', sex: 'male', young: false, facing: 'w', x: 3, y: 4, tick: 0 };
    const stag = remainsPose(rest as Parameters<typeof remainsPose>[0], 'winter');
    expect(stag.sprite).toBe('deer_stag');
    expect(stag.swap).toBeDefined();
    for (const id of ['deer', 'hare']) {
      for (const young of [true, false]) {
        const one = { ...rest, species: id, young } as Parameters<typeof remainsPose>[0];
        const pose = remainsPose(one, 'summer');
        expect(byName.get(pose.sprite)!.animations[pose.animation], pose.sprite).toBeDefined();
      }
    }
  });

  it('рыба: тень под водой — на мелком чёткая, в глубине едва видна; всплеск — по кадру на такт', () => {
    const at = (x: number) => animal('fish', { x, toX: x, y: 20, toY: 20 });
    const shallow = animalPoses([at(20)], map, 0, 'summer', VIEW);
    expect(shallow.figures).toEqual([]);
    expect(shallow.marks[0]!.animation).toBe('swim_e');
    expect(animalPoses([at(21)], map, 0, 'summer', VIEW).marks[0]!.animation).toBe('deep_e');
    for (const facing of ['e', 'w', 'n', 's'] as const) {
      const [mark] = animalPoses([{ ...at(20), facing }], map, 0, 'summer', VIEW).marks;
      expect(byName.get(mark!.sprite)!.animations[mark!.animation]).toBeDefined();
    }
    const leap = { ...at(20), action: 'leap' as const, since: 100, until: 108 };
    const frames = Array.from({ length: 8 }, (_, i) => figure(leap, 100 + i).frame);
    expect(frames).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(byName.get('fish_leap')!.animations.leap_e!.frames).toHaveLength(8);
  });

  it('пьющий олень пускает круги по воде у морды; невидимых не рисуем', () => {
    const drinker = animal('deer', { action: 'drink', facing: 'w' });
    const { figures, marks } = animalPoses([drinker], map, NOON, 'summer', VIEW);
    expect(marks[0]!.x).toBeLessThan(figures[0]!.x - TILE_SIZE);
    expect(byName.get(marks[0]!.sprite)!.animations[marks[0]!.animation]).toBeDefined();
    expect(figures[0]!.x).toBe(10 * TILE_SIZE + FEET.x);
    const away = { x: 800, y: 800, width: 100, height: 100 };
    expect(animalPoses([drinker], map, NOON, 'summer', away)).toEqual({ figures: [], marks: [] });
  });
});
