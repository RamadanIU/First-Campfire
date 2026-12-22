/**
 * Old age, death, burial and mourning (step 2.8, GDD §4.3):
 *
 *   - One who dies is kept in the archive of the dead; its body lies where it died till a grown-up
 *     carries it to the burial ground outside the camp, its close ones (kin and friends) gather,
 *     and a grave with a stone stands there, keeping its name and years of life.
 *   - Its close ones come to the grave now and then.
 *   - A body is never lost: while carried, its bearer holds it; laid down, it lies on a tile.
 *   - A world without its dead keeps its history: no ground chosen, nothing archived.
 */
import { describe, expect, it } from 'vitest';
import { buriedAt, findDeceased, yearsLived } from '../src/sim/burial.ts';
import { TICKS_PER_SEASON, TICKS_PER_YEAR, TIME } from '../src/sim/calendar.ts';
import { isAdult } from '../src/sim/family.ts';
import { killVillager } from '../src/sim/life.ts';
import { objectAt } from '../src/sim/objects.ts';
import { recallTick } from '../src/sim/profile.ts';
import { findVillager } from '../src/sim/villagers.ts';
import { createWorld, runTicks, stepWorld, type World } from '../src/sim/world.ts';

const DAY = TIME.ticksPerDay;

/** What is wrong with the bodies of the world now: none lost, bearers and bodies agree. */
function bodyRules(world: World): string[] {
  const broken: string[] = [];
  for (const dead of world.dead.list) {
    const { rest } = dead;
    if (rest.kind === 'carried' || rest.kind === 'burying') {
      const bearer = findVillager(world, rest.by);
      if (bearer?.bearing !== dead.id) broken.push(`${dead.name}: несёт ${rest.by}, а он не несёт`);
    }
    if (rest.kind === 'buried') {
      const grave = objectAt(world.map, world.objects, rest.x, rest.y);
      if (grave?.def !== 'grave' || grave.id !== rest.grave)
        broken.push(`${dead.name}: нет могилы`);
    }
  }
  for (const villager of world.villagers.list) {
    if (villager.bearing === null) continue;
    const rest = findDeceased(world, villager.bearing)?.rest;
    if (!rest || (rest.kind !== 'carried' && rest.kind !== 'burying') || rest.by !== villager.id) {
      broken.push(`${villager.name} несёт ${villager.bearing}, а тело не у него`);
    }
  }
  return broken;
}

/** The first of the first pair alive with grown-up kin around — the one to die in the test. */
function victimOf(world: World) {
  return world.villagers.list.find(
    (villager) =>
      // Step 2.9: of the first pair (came at the creation), not a wanderer (no parents either).
      villager.came === 0 &&
      world.villagers.list.filter((other) => other !== villager && isAdult(world, other)).length >=
        2,
  );
}

describe('старость, смерть, погребение, траур (шаг 2.8)', () => {
  it('появляется первая могила, близкие провожают и приходят к ней', () => {
    for (const seed of [1, 2, 3]) {
      const world = createWorld(seed);
      // At the start of summer of year 21: the people are fed (step 2.9: with wanderers the camp is
      // bigger, and on the first dawn of spring its hungry go far for food — eating comes first).
      runTicks(world, 20 * TICKS_PER_YEAR + TICKS_PER_SEASON);
      // Old age has not come yet: the first pair is under 45.
      expect(
        world.dead.list.every((dead) => dead.reason !== 'old_age'),
        `мир ${seed}`,
      ).toBe(true);
      const victim = victimOf(world);
      expect(victim, `мир ${seed}: есть кому хоронить`).toBeDefined();
      const graves = world.objects.list.filter((object) => object.def === 'grave').length;
      killVillager(world, victim!, 'old_age', { kind: 'rule', rule: 'age' });
      // A death within a tick is remembered by the system `memories` (here — outside one).
      recallTick(world);
      const dead = findDeceased(world, victim!.id)!;
      // The survivors remember the loss.
      for (const kin of world.villagers.list.filter((v) => v.spouse === dead.id)) {
        expect(kin.memories.some((m) => m.kind === 'loss' && m.villager === dead.id)).toBe(true);
      }
      expect(dead.name).toBe(victim!.name);
      expect(dead.rest.kind).toBe('lying');
      expect(dead.close.length, `мир ${seed}: у умершего есть близкие`).toBeGreaterThan(0);
      // Within a few days it is carried away and buried.
      for (let tick = 0; tick < 6 * DAY && dead.rest.kind !== 'buried'; tick++) {
        stepWorld(world);
        expect(bodyRules(world), `мир ${seed}, тик ${world.tick}`).toEqual([]);
      }
      expect(dead.rest.kind, `мир ${seed}: погребён за 6 суток`).toBe('buried');
      if (dead.rest.kind !== 'buried') continue;
      const { x, y } = dead.rest;
      // The grave: a new object with a stone, outside the camp; it keeps who lies there.
      expect(objectAt(world.map, world.objects, x, y)?.def).toBe('grave');
      // Step 2.9: with wanderers the camp is bigger — others who died lately may be buried meanwhile.
      expect(
        world.objects.list.filter((object) => object.def === 'grave').length,
      ).toBeGreaterThanOrEqual(graves + 1);
      expect(Math.hypot(x - world.camp.x, y - world.camp.y)).toBeGreaterThan(4);
      expect(buriedAt(world, x, y)).toBe(dead);
      expect(yearsLived(dead)).toBeGreaterThanOrEqual(30);
      const burial = world.events.list.find(
        (event) => event.type === 'villager_buried' && event.villager === dead.id,
      );
      if (burial?.type !== 'villager_buried') throw new Error('нет события погребения');
      expect(burial.cause).toEqual({ kind: 'event', event: dead.event });
      expect(dead.close).toContain(burial.mourners[0]);
      for (const mourner of burial.mourners) expect(dead.close).toContain(mourner);
      expect(burial.mourners.length, `мир ${seed}: близкие пришли проводить`).toBeGreaterThan(0);
      // Within a year the close ones come to the grave.
      runTicks(world, TICKS_PER_YEAR);
      const visits = world.events.list.filter(
        (event) => event.type === 'grave_visited' && event.dead === dead.id,
      );
      expect(visits.length, `мир ${seed}: к могиле приходят`).toBeGreaterThan(0);
      for (const visit of visits) {
        if (visit.type === 'grave_visited') expect(dead.close).toContain(visit.villager);
      }
    }
  }, 120_000);

  it('тело не теряется: бросивший ношу кладёт тело на свой тайл, его поднимают снова', () => {
    // World 3: the plot is far enough for the bearer to be called off on the way (in worlds 8 — step
    // 3.9 — and 2 — step 3.3 — it is there within the 40 ticks).
    const world = createWorld(3);
    runTicks(world, 20 * TICKS_PER_YEAR);
    const victim = victimOf(world)!;
    killVillager(world, victim, 'cold', { kind: 'rule', rule: 'age' });
    const dead = findDeceased(world, victim.id)!;
    // Carried away: then its bearer is called off (a pressing need) — the body is laid down.
    for (let tick = 0; tick < 3 * DAY && dead.rest.kind !== 'carried'; tick++) stepWorld(world);
    expect(dead.rest.kind).toBe('carried');
    if (dead.rest.kind !== 'carried') return;
    const bearer = findVillager(world, dead.rest.by)!;
    bearer.needs.water = 0;
    bearer.thought = world.tick - 100;
    const carried = () => dead.rest.kind === 'carried';
    for (let tick = 0; tick < 40 && carried(); tick++) stepWorld(world);
    expect(dead.rest.kind).toBe('lying');
    expect(bearer.bearing).toBe(null);
    const buried = () => dead.rest.kind === 'buried';
    for (let tick = 0; tick < 8 * DAY && !buried(); tick++) {
      stepWorld(world);
      expect(bodyRules(world)).toEqual([]);
    }
    expect(dead.rest.kind).toBe('buried');
  }, 60_000);

  it('мир без умерших не тронут: нет ни архива, ни места погребения', () => {
    const world = createWorld(1);
    runTicks(world, 2 * TICKS_PER_YEAR);
    expect(world.dead.list).toEqual([]);
    expect(world.dead.ground).toBe(null);
    expect(world.villagers.list.every((villager) => villager.bearing === null)).toBe(true);
  });
});
