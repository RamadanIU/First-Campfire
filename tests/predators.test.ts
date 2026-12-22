/**
 * Predators and people (step 3.9, ADR-055, GDD §9.2, §4.2, §2.5): a starving wolf pack comes to the camp
 * on a winter night and never steps into the light of the campfire; the fire is out — it attacks; fed
 * wolves keep off people. The villagers answer by character: the brave with a spear goes to face the
 * beasts, the coward runs to the fire, a mother sees to her child. Wounds slow one down and heal.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/data/index.ts';
import { hurt, isReacting, reactionOf, safetyAt } from '../src/sim/alarm.ts';
import {
  type Animal,
  addAnimal,
  addGroup,
  countAnimals,
  createAnimals,
} from '../src/sim/animals.ts';
import { bookTask } from '../src/sim/board.ts';
import { PHASE_START, TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import { isBurning, lightFire } from '../src/sim/fire.ts';
import { giveGear } from '../src/sim/gear.ts';
import { FULL } from '../src/sim/needs.ts';
import {
  createPredators,
  isLit,
  lightDistance,
  sendToCamp,
  settlePacks,
} from '../src/sim/predators.ts';
import { addNewborn, placeVillager, type Villager } from '../src/sim/villagers.ts';
import { stepWorld, type World } from '../src/sim/world.ts';
import { brokenRules, meadow, worldOn } from './scenario.ts';

const DAY = TIME.ticksPerDay;
const WOLF = DATA.animals.get('wolf');
/** Dusk of the second day of the third winter. */
const WINTER_DUSK = 2 * TICKS_PER_YEAR + 10 * DAY + PHASE_START.dusk + 20;

interface SceneOptions {
  /** Is the campfire burning? */
  readonly fire: boolean;
  readonly tick?: number;
  /** Where the pack is at first, from the camp. */
  readonly from?: number;
  readonly wolves?: number;
  /** The map; a meadow by default. */
  readonly rows?: readonly string[];
}

/** A meadow, the pair at the campfire, no animals but a starving pack. */
function scene({ fire, tick = WINTER_DUSK, from = 14, wolves = 4, rows }: SceneOptions) {
  const world = worldOn(rows ?? meadow(48, 48));
  world.tick = tick;
  world.animals = createAnimals();
  world.predators = createPredators();
  const { camp } = world;
  const [man, woman] = world.villagers.list as [Villager, Villager];
  placeVillager(world, man, camp.x + 1, camp.y);
  placeVillager(world, woman, camp.x - 1, camp.y);
  for (const person of [man, woman]) {
    person.character.traits = [];
    person.health = FULL;
  }
  if (fire) {
    man.load = { id: 0, resource: 'branches', count: 1, spoils: 0 };
    lightFire(world, man);
    man.load = null;
  }
  const group = addGroup(world, 'wolf', camp.x + from, camp.y);
  const beasts = Array.from({ length: wolves }, (_, i) => {
    const wolf = addAnimal(
      world,
      group,
      camp.x + from + i,
      camp.y + (i % 2),
      tick - 4 * TICKS_PER_YEAR,
    );
    wolf.dies = tick + 100 * TICKS_PER_YEAR;
    return wolf;
  });
  settlePacks(world);
  const pack = world.predators.packs[0]!;
  pack.food = 0;
  return { world, man, woman, beasts, pack };
}

/** Time goes on; the people neither hunger, nor thirst, nor freeze, and the fire (if lit) has wood. */
function run(world: World, ticks: number, each?: () => void): void {
  for (let i = 0; i < ticks; i++) {
    for (const person of world.villagers.list) {
      Object.assign(person.needs, { food: FULL, water: FULL, warmth: FULL, social: FULL });
    }
    if (isBurning(world)) world.fire.fuel = 5;
    stepWorld(world);
    each?.();
  }
}

const events = (world: World, type: string) => world.events.list.filter((e) => e.type === type);
const nearest = (world: World, beasts: readonly Animal[]) =>
  Math.min(...beasts.map((beast) => lightDistance(world, beast.toX, beast.toY)));

function trait(villager: Villager, id: 'brave' | 'cowardly'): void {
  villager.character.traits = [{ id, tick: 0, cause: 'inborn' } as never];
}

/** A child of the pair, `years` old, on a tile. */
function childOf(world: World, mother: Villager, years: number, x: number, y: number): Villager {
  const child = addNewborn(
    world,
    'male',
    mother,
    mother.genes,
    { traits: [], forming: 0 },
    {
      ...{ name: 'Малыш', birthplace: { x, y }, spouse: null, children: [], memories: [] },
      ...{ born: world.tick - years * TICKS_PER_YEAR, mother: mother.id, father: 1 },
      ...{ generation: 2, came: null },
    },
  );
  child.carrier = null;
  child.action = { kind: 'idle', until: 0 };
  placeVillager(world, child, x, y);
  return child;
}

describe('критерий: голодная стая зимней ночью', () => {
  it('подходит к стоянке, кружит у границы света и не входит в него; к рассвету уходит', () => {
    const { world, beasts, pack } = scene({ fire: true });
    sendToCamp(world, pack, beasts[0]!);
    let closest = Number.POSITIVE_INFINITY;
    let prowled = 0;
    run(world, DAY - (WINTER_DUSK % DAY) + 60, () => {
      closest = Math.min(closest, nearest(world, beasts));
      if (pack.mode === 'prowl') prowled += 1;
      for (const beast of beasts) {
        expect(isLit(world, beast.toX, beast.toY), `волк в свете, тик ${world.tick}`).toBe(false);
      }
    });
    // It was at the very edge of the light, for a while.
    expect(closest).toBeLessThan(DATA.balance.predators.lightTiles + 1.5);
    expect(prowled).toBeGreaterThan(40);
    expect(events(world, 'beasts_came')).toHaveLength(1);
    expect(events(world, 'villager_mauled')).toHaveLength(0);
    expect(['leave', 'den', 'roam']).toContain(pack.mode);
    expect(world.villagers.list).toHaveLength(2);
  });

  it('костёр погас — нападает: у раненого рана, причина — приход стаи', () => {
    let wounded = 0;
    for (const wolves of [3, 5]) {
      const { world, beasts, pack } = scene({ fire: false, wolves });
      sendToCamp(world, pack, beasts[0]!);
      const modes = new Set<string>();
      run(world, 160, () => modes.add(pack.mode));
      expect(modes).toContain('raid');
      const [came] = events(world, 'beasts_came');
      expect(came).toMatchObject({ species: 'wolf', lit: false, villager: 0, count: wolves });
      for (const blow of events(world, 'villager_mauled')) {
        expect(blow.cause).toEqual({ kind: 'event', event: came!.id });
        wounded += 1;
        const who = world.villagers.list.find(
          (one) => 'villager' in blow && one.id === blow.villager,
        );
        if (who) expect(who.memories.some((one) => one.kind === 'mauled')).toBe(true);
      }
    }
    expect(wounded).toBeGreaterThan(0);
  });

  it('голодная сама приходит зимой за несколько ночей, а сытая — никогда и держится от людей поодаль', () => {
    const DAYS = 3;
    const start = 3 * TICKS_PER_YEAR - 3 * DAY;
    let visits = 0;
    for (const food of [0, 90]) {
      for (let nth = 0; nth < 3; nth++) {
        const { world, beasts, pack } = scene({ fire: true, tick: start, from: 20 - nth });
        let near = Number.POSITIVE_INFINITY;
        run(world, DAYS * DAY - 1, () => {
          pack.food = food;
          near = Math.min(near, nearest(world, beasts));
        });
        const came = events(world, 'beasts_came').length;
        if (food === 0) visits += came;
        else {
          expect(came).toBe(0);
          expect(near).toBeGreaterThan(WOLF.predator!.avoids);
        }
      }
    }
    expect(visits).toBeGreaterThan(0);
  });
});

describe('критерий: жители с разными чертами отвечают по-разному', () => {
  it('храбрый с копьём идёт навстречу, трусливый бежит к огню', () => {
    const { world, man, woman, beasts, pack } = scene({ fire: true });
    trait(man, 'brave');
    giveGear(man, 'stake_spear');
    trait(woman, 'cowardly');
    expect(reactionOf(world, man)).toBe('defend');
    expect(reactionOf(world, woman)).toBe('hide');
    placeVillager(world, woman, world.camp.x - 6, world.camp.y);
    sendToCamp(world, pack, beasts[0]!);
    const did = { man: new Set<string>(), woman: new Set<string>() };
    let guarded = false;
    let cowered = false;
    run(world, 140, () => {
      did.man.add(man.plan.activity);
      did.woman.add(woman.plan.activity);
      const { x, y } = world.camp;
      if (man.action.kind === 'guard') {
        guarded = true;
        // Between the fire and the beasts, facing them (they came from the east).
        expect(man.x).toBeGreaterThanOrEqual(x);
      }
      if (woman.action.kind === 'cower') {
        cowered = true;
        expect(Math.max(Math.abs(woman.x - x), Math.abs(woman.y - y))).toBeLessThanOrEqual(3);
      }
    });
    expect(did.man).toContain('defend');
    expect(did.man).not.toContain('hide');
    expect(did.woman).toContain('hide');
    expect(did.woman).not.toContain('defend');
    expect(guarded).toBe(true);
    expect(cowered).toBe(true);
  });

  it('без черт и без копья прячутся; копьё придаёт смелости, но не трусу и не раненому', () => {
    const { world, man } = scene({ fire: true });
    expect(reactionOf(world, man)).toBe('hide');
    giveGear(man, 'stake_spear');
    expect(reactionOf(world, man)).toBe('defend');
    trait(man, 'cowardly');
    expect(reactionOf(world, man)).toBe('hide');
    trait(man, 'brave');
    man.health = 30;
    expect(reactionOf(world, man)).toBe('hide');
  });

  it('мать идёт к своему ребёнку, а сам он бежит к огню', () => {
    const { world, woman, beasts, pack } = scene({ fire: true });
    trait(woman, 'brave');
    const { camp } = world;
    const child = childOf(world, woman, 5, camp.x, camp.y + 7);
    expect(reactionOf(world, woman)).toBe('shield');
    expect(reactionOf(world, child)).toBe('hide');
    sendToCamp(world, pack, beasts[0]!);
    const seen = new Set<string>();
    run(world, 140, () => {
      seen.add(`мать ${woman.plan.activity}`);
      seen.add(`ребёнок ${child.plan.activity}`);
    });
    expect(seen).toContain('мать shield');
    expect(seen).toContain('ребёнок hide');
    expect(isLit(world, child.x, child.y)).toBe(true);
    expect(child.health).toBe(FULL);
  });

  it('удар копьём прогоняет стаю, а иногда убивает волка; копьё тратится, охотник учится', () => {
    const { world, man, beasts, pack } = scene({ fire: false, wolves: 3 });
    trait(man, 'brave');
    giveGear(man, 'stake_spear');
    man.skills.hunting!.value = 100;
    const before = man.gear[0]!.left;
    sendToCamp(world, pack, beasts[0]!);
    run(world, 160);
    const [struck] = events(world, 'beast_struck');
    expect(struck).toMatchObject({ villager: man.id, species: 'wolf' });
    expect(struck!.cause).toEqual({ kind: 'decision', villager: man.id, activity: 'defend' });
    expect(man.gear[0]?.left ?? 0).toBeLessThan(before);
    expect(man.memories.some((memory) => memory.kind === 'slayer')).toBe(true);
    const killed = events(world, 'beast_struck').filter((e) => 'killed' in e && e.killed).length;
    expect(countAnimals(world, 'wolf')).toBe(3 - killed);
  });
});

describe('раны, смерть и безопасность', () => {
  it('рана убавляет здоровье и прыть, помнится, а за несколько дней затягивается', () => {
    const { world, man } = scene({ fire: true, from: 22 });
    world.animals = createAnimals();
    world.predators = createPredators();
    hurt(world, man, 30, WOLF, 0);
    expect(man.health).toBe(70);
    expect(man.wound).toMatchObject({ species: 'wolf', points: 30 });
    run(world, 2 * DAY);
    expect(man.wound).not.toBeNull();
    expect(man.health).toBeLessThan(FULL);
    run(world, 5 * DAY);
    expect(man.wound).toBeNull();
    expect(man.health).toBe(FULL);
  });

  it('оберег первых поколений: из смертельных ударов примерно половина не смертельна; причина смерти — удар', () => {
    let spared = 0;
    const N = 60;
    // One stream of chance for all the scenes.
    const stream = scene({ fire: true }).world.rng.predators;
    for (let i = 0; i < N; i++) {
      const { world, man } = scene({ fire: true });
      world.rng.predators = stream;
      man.health = 10;
      hurt(world, man, 40, WOLF, 0);
      if (world.villagers.list.includes(man)) {
        spared += 1;
        expect(man.health).toBeGreaterThan(0);
        continue;
      }
      const [died] = events(world, 'villager_died');
      const [blow] = events(world, 'villager_mauled');
      expect(died).toMatchObject({ reason: 'wolf', cause: { kind: 'event', event: blow!.id } });
    }
    expect(spared / N).toBeGreaterThan(0.25);
    expect(spared / N).toBeLessThan(0.75);
  });

  it('у огня и рядом с людьми безопасно, одному в темноте — тревожно, рядом со зверем — страшно', () => {
    const { world, man, woman, beasts } = scene({ fire: true, tick: WINTER_DUSK + 60 });
    const { camp } = world;
    const together = safetyAt(world, man, []);
    placeVillager(world, woman, camp.x - 20, camp.y);
    const alone = safetyAt(world, man, []);
    const dark = safetyAt(world, woman, []);
    placeVillager(world, woman, beasts[0]!.x - 2, beasts[0]!.y);
    const beside = safetyAt(world, woman, beasts);
    expect(together).toBeGreaterThan(90);
    expect(together).toBeGreaterThanOrEqual(alone);
    expect(alone).toBeGreaterThan(dark);
    expect(dark).toBeGreaterThan(beside);
    expect(beside).toBeLessThan(DATA.balance.danger.safety.scared);
  });
});

describe('тревога и доска нужд (шаг 3.2)', () => {
  // The alarm finds him at the middle of a step or between two: at every shift of the clock.
  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    'зверь рядом: дело с доски брошено сразу — бронь снята, ноша на земле (сдвиг %i)',
    (shift) => {
      const { world, man, beasts, pack } = scene({
        fire: true,
        tick: WINTER_DUSK + shift,
        from: 11,
      });
      const { camp } = world;
      // Far from the light, on the way to the pile with an armful — a task of the board.
      placeVillager(world, man, camp.x + 9, camp.y);
      man.plan = { activity: 'haul', utility: 0.4, since: world.tick, steps: ['put_down'] };
      man.action = {
        kind: 'walk',
        purpose: 'carry',
        goal: { x: camp.x + 2, y: camp.y },
        path: Array.from({ length: 7 }, (_, i) => ({ x: camp.x + 8 - i, y: camp.y })),
        waited: 0,
        source: null,
      };
      man.load = { id: world.items.nextId++, resource: 'branches', count: 2, spoils: 0 };
      // Two in hand and the one the scene lit the fire with.
      world.items.made += 3;
      bookTask(world, man, {
        ...{ need: 'firewood', since: world.tick, count: 2, resource: 'branches', own: false },
        ...{ have: 0, want: 10, voices: 1 },
      });
      expect(brokenRules(world)).toEqual([]);
      sendToCamp(world, pack, beasts[0]!);
      let reacted = 0;
      run(world, 200, () => {
        if (isReacting(man)) reacted += 1;
        if (isReacting(man)) expect(man).toMatchObject({ task: null, load: null });
        expect(brokenRules(world)).toEqual([]);
      });
      expect(reacted).toBeGreaterThan(0);
      expect(world.board.dropped.firewood).toBe(1);
    },
  );

  it('проход к огню занят человеком: бегущий не сжимается в темноте, а бежит, и его пропускают', () => {
    const wall = `${'.'.repeat(30)}TTTTTT${'.'.repeat(12)}`;
    const rows = Array.from({ length: 48 }, (_, y) => (y === 24 ? '.'.repeat(48) : wall));
    const { world, man, woman, beasts, pack } = scene({ fire: true, from: 20, rows });
    expect(world.camp).toMatchObject({ y: 24 });
    trait(man, 'cowardly');
    placeVillager(world, man, 37, 24);
    // She stands in the passage: there is no way round her.
    placeVillager(world, woman, 32, 24);
    woman.action = { kind: 'idle', until: Number.MAX_SAFE_INTEGER };
    sendToCamp(world, pack, beasts[0]!);
    let fled = 0;
    let huddled = 0;
    run(world, 150, () => {
      if (man.plan.activity !== 'hide') return;
      fled += 1;
      if (man.action.kind === 'cower' && man.x > 30) huddled += 1;
    });
    expect(fled).toBeGreaterThan(0);
    expect(huddled).toBe(0);
    expect(man.x).toBeLessThan(30);
    expect(man.health).toBeGreaterThan(0);
  });
});

describe('жизнь стаи', () => {
  it('голодная волчья стая загоняет оленя и сыта, а последних не трогает', () => {
    const { world, beasts, pack } = scene({ fire: true, tick: TICKS_PER_YEAR + 5, from: 18 });
    pack.den = { x: world.camp.x + 18, y: world.camp.y + 8 };
    for (const [x, y] of [
      [0, 19],
      [-18, 0],
      [0, -19],
    ] as const) {
      const herd = addGroup(world, 'deer', world.camp.x + x, world.camp.y + y);
      for (let i = 0; i < 6; i++) {
        const deer = addAnimal(
          world,
          herd,
          herd.x + i - 3,
          herd.y,
          world.tick - 4 * TICKS_PER_YEAR,
        );
        deer.dies = world.tick + 100 * TICKS_PER_YEAR;
      }
    }
    let fed = 0;
    for (let day = 0; day < 40 && fed === 0; day++) {
      run(world, DAY, () => {
        if (pack.mode === 'feast') fed += 1;
      });
    }
    expect(fed).toBeGreaterThan(0);
    expect(countAnimals(world, 'deer')).toBeGreaterThan(0);
    expect(world.animals.tally.deer!.eaten).toBeGreaterThan(0);
    expect(beasts.length).toBe(4);
  });
});
