/**
 * A thread of tests/berryTrips.test.ts: the trips for berries of its worlds over five years — the
 * first and the last of every year, those of each season.
 */
import { parentPort, workerData } from 'node:worker_threads';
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

const all: BerryTrips = { years: 0, farther: 0, first: 0, last: 0, seasons: {} };
for (const seed of workerData as number[]) {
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
parentPort!.postMessage(all);
