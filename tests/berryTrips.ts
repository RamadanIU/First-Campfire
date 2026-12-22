/**
 * Trips for berries of worlds `from`…`to` over five years (tests/harvest.test.ts): the first and the
 * last of every year, those of each season. A process of its own, so that many worlds are counted at
 * the same time: `node tests/berryTrips.ts 1 40` prints one line of JSON.
 */
import { calendarAt, TICKS_PER_YEAR } from '../src/sim/calendar.ts';
import { createWorld } from '../src/sim/world.ts';
import { runCollecting } from './scenario.ts';

export interface BerryTrips {
  /** Years with two trips and more: their number, those with the last trip longer than the first. */
  years: number;
  farther: number;
  /** Sums of the first and of the last trips of those years, tiles. */
  first: number;
  last: number;
  /** By season: how many trips, the sum of their length. */
  seasons: Record<string, { trips: number; tiles: number }>;
}

const [from, to] = process.argv.slice(2).map(Number) as [number, number];
const all: BerryTrips = { years: 0, farther: 0, first: 0, last: 0, seasons: {} };
for (let seed = from; seed <= to; seed++) {
  const world = createWorld(seed);
  const perYear = new Map<number, number[]>();
  // Step 2.10: meals of old years are folded into the journal's digest — collect them as they come.
  for (const event of runCollecting(world, 5 * TICKS_PER_YEAR)) {
    if (event.type !== 'food_found' || event.food !== 'berries') continue;
    const { year, season } = calendarAt(event.tick);
    all.seasons[season] ??= { trips: 0, tiles: 0 };
    all.seasons[season].trips += 1;
    all.seasons[season].tiles += event.distance;
    perYear.set(year, [...(perYear.get(year) ?? []), event.distance]);
  }
  for (const trips of perYear.values()) {
    if (trips.length < 2) continue;
    all.years += 1;
    all.first += trips[0]!;
    all.last += trips.at(-1)!;
    if (trips.at(-1)! > trips[0]!) all.farther += 1;
  }
}
console.log(JSON.stringify(all));
