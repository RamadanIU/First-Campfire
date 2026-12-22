/**
 * Life of the villagers (step 1.4): the system that makes needs fall and health suffer, and
 * writes to the journal when a need runs out and when someone dies (GDD §4.2, §4.3).
 *
 * Every tick, for every villager (./needs.ts — the arithmetic):
 *   - satiety, thirst and sleep fall (sleep comes back while asleep); a need that reaches zero is an event `need_ran_out` caused by the
 *     need itself — the villager starts to starve or to thirst;
 *   - warmth (step 1.10) follows the temperature felt on the villager's tile (./weather.ts `feltAt`);
 *   - hunger, thirst or cold at zero harms health (sleep at zero fells — ./villagers.ts), and health heals while nothing is at zero;
 *   - health falling below `life.nearDeathHealth` from hunger, thirst or cold is an event
 *     `villager_nearly_died` (step 2.1): the villager remembers it (./profile.ts);
 *   - an infant in arms (step 2.3, ./family.ts) is nursed — its needs are met, it is as warm as its
 *     carrier — and its carrier eats for two (`family.nursingRations`);
 *   - health at zero is death: an event `villager_died` with what it died of (`reason` — the need
 *     that ran out first, its event is the cause) and whether food and water could be reached from
 *     where it died; then the villager leaves the world.
 *
 * Runs before the villagers act (src/sim/world.ts, SYSTEMS): a villager acts on the needs of the
 * current tick, and the dead do not act.
 */

import { DATA } from '../data/index.ts';
import { mend } from './alarm.ts';
import { carryOut, feltBy, roofOver } from './building.ts';
import { archive, layDown } from './burial.ts';
import { type Cause, type DeathReason, emit } from './events.ts';
import { rationOf } from './family.ts';
import { hearthOf, isBurning, WOOD } from './fire.ts';
import { inPile } from './items.ts';
import { findSource, searchSeat } from './minds.ts';
import {
  type Deadly,
  FULL,
  fallPerTick,
  healPerTick,
  isDeadly,
  liveTick,
  NEEDS,
  ratesPerTick,
  sleepPerTick,
} from './needs.ts';
import { ageOf } from './profile.ts';
import { findVillager, isCarried, removeVillager, type Villager } from './villagers.ts';
import { feltAt, isRaining } from './weather.ts';
import type { System, World } from './world.ts';

/** What a need at zero kills by. */
const DEATH_BY: Record<Deadly, DeathReason> = { food: 'hunger', water: 'thirst', warmth: 'cold' };

/** The need among `empty` that ran out first (its event is older). */
function firstRanOut(villager: Villager, empty: readonly Deadly[]): Deadly {
  let first = empty[0]!;
  for (const need of empty) {
    if (villager.ranOut[need] < villager.ranOut[first]) first = need;
  }
  return first;
}

/**
 * Could `villager` warm itself (step 1.10): a place by the hearth in reach, and the fire burning or
 * ready to be lit (wood enough in the pile, no rain)?
 */
function canWarm(world: World, villager: Villager): boolean {
  if (!hearthOf(world)) return false;
  const lightable =
    isBurning(world) ||
    (!isRaining(world) && inPile(world, WOOD) >= DATA.balance.fire.kindleBranches);
  return lightable && searchSeat(world, villager) !== null;
}

function die(world: World, villager: Villager, empty: readonly Deadly[]): void {
  const need = firstRanOut(villager, empty);
  killVillager(world, villager, DEATH_BY[need], { kind: 'event', event: villager.ranOut[need] });
}

/**
 * The villager dies of `reason` (an event caused by `cause`) and leaves the world. The event says
 * whether food, water and warmth could be reached from where it died; an infant (step 2.3) reaches
 * nothing by itself. Step 2.8: the world keeps it in the archive of the dead (./burial.ts), its
 * body lies where it died; a body it was carrying is laid down there.
 */
export function killVillager(
  world: World,
  villager: Villager,
  reason: DeathReason,
  cause: Cause,
): void {
  carryOut(world, villager);
  const infant = isCarried(villager);
  const reachable = (what: 'food' | 'water') =>
    !infant && findSource(world, villager, what, { others: false, known: false }) !== null;
  if (villager.bearing !== null) layDown(world, villager);
  const event = emit(
    world,
    {
      type: 'villager_died',
      villager: villager.id,
      name: villager.name,
      sex: villager.sex,
      x: villager.x,
      y: villager.y,
      reason,
      age: ageOf(villager, world.tick),
      foodReachable: reachable('food'),
      waterReachable: reachable('water'),
      warmReachable: !infant && canWarm(world, villager),
    },
    cause,
  );
  archive(world, villager, reason, event.id);
  removeVillager(world, villager.id);
}

/**
 * An infant in arms (step 2.3) is nursed: fed, given drink, it sleeps and wants nothing; it is as
 * warm as its carrier. Health only heals. Without a carrier it lives like anyone — and, unable to
 * walk, does not live long.
 */
function nurse(villager: Villager, carrier: Villager): void {
  const { needs } = villager;
  for (const need of NEEDS) needs[need] = FULL;
  needs.warmth = carrier.needs.warmth;
  villager.health = Math.min(FULL, villager.health + healPerTick());
  for (const need of NEEDS) villager.ranOut[need] = 0;
}

/**
 * A carrier eats for two (step 2.3): satiety falls faster by `family.nursingRations` of an adult's
 * for each infant it carries — but never to zero by this alone (the clock takes it there).
 */
function feedInfants(villager: Villager, infants: number): void {
  if (infants === 0) return;
  const extra = fallPerTick('food') * DATA.balance.family.nursingRations * infants;
  if (villager.needs.food > extra * 2) villager.needs.food -= extra;
}

/** Did health just fall below `life.nearDeathHealth` (step 2.1)? */
function nearlyDied(before: number, after: number): boolean {
  const line = DATA.balance.life.nearDeathHealth;
  return before >= line && after < line;
}

/** The villager nearly died of the need among `empty` that ran out first (step 2.1). */
function nearDeath(world: World, villager: Villager, empty: readonly Deadly[]): void {
  const need = firstRanOut(villager, empty);
  emit(
    world,
    {
      type: 'villager_nearly_died',
      villager: villager.id,
      sex: villager.sex,
      x: villager.x,
      y: villager.y,
      need,
    },
    { kind: 'event', event: villager.ranOut[need] },
  );
}

export const lifeSystem: System = {
  id: 'life',
  step(world) {
    // Infants in arms by their carriers (step 2.3).
    const nursing = new Map<number, number>();
    for (const villager of world.villagers.list) {
      if (isCarried(villager) && villager.carrier !== null) {
        nursing.set(villager.carrier, (nursing.get(villager.carrier) ?? 0) + 1);
      }
    }
    const rates = ratesPerTick();
    // A copy: the dead leave the list.
    for (const villager of [...world.villagers.list]) {
      const carrier =
        isCarried(villager) && villager.carrier !== null
          ? findVillager(world, villager.carrier)
          : undefined;
      if (carrier) {
        nurse(villager, carrier);
        continue;
      }
      feedInfants(villager, nursing.get(villager.id) ?? 0);
      const asleep = villager.action.kind === 'sleep';
      const roof = roofOver(world, villager);
      const felt = roof ? feltBy(world, villager) : feltAt(world, villager.x, villager.y);
      const before = villager.health;
      const { ranOut, empty, health } = liveTick(
        villager.needs,
        villager.health,
        asleep,
        felt,
        rationOf(villager, world.tick),
        roof ? { ...rates, sleep: sleepPerTick(roof.bed) } : rates,
      );
      // An infant left alone (step 2.3) longs for no company yet: only its body's needs fall.
      if (isCarried(villager)) {
        villager.needs.social = FULL;
        villager.needs.leisure = FULL;
      }
      villager.health = health;
      // Step 3.9: a wound closes slowly and holds health down.
      mend(villager);
      // Nothing is at zero: whatever had run out is over (step 3.2: written only when it was so).
      if (empty.length === 0) {
        const last = villager.ranOut;
        if (last.food || last.water || last.sleep || last.warmth || last.social || last.leisure) {
          for (const need of NEEDS) last[need] = 0;
        }
        continue;
      }
      for (const need of NEEDS) if (villager.needs[need] > 0) villager.ranOut[need] = 0;
      for (const need of ranOut) {
        const event = emit(
          world,
          { type: 'need_ran_out', villager: villager.id, need },
          { kind: 'need', villager: villager.id, need },
        );
        villager.ranOut[need] = event.id;
      }
      const deadly = empty.filter(isDeadly);
      if (health <= 0 && deadly.length > 0) die(world, villager, deadly);
      else if (deadly.length > 0 && nearlyDied(before, health)) nearDeath(world, villager, deadly);
    }
  },
};
