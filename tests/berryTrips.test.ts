/**
 * The criterion of step 1.11a in generated worlds: the near bushes run out, so people go for berries
 * farther and farther — within a year and from spring to autumn (a drawn world — tests/harvest.test.ts).
 * 160 worlds take minutes one after another, so threads share them.
 */
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import type { BerryTrips } from './berryTripsWorker.ts';

const WORLDS = 160;
const THREADS = 4;

function runThread(seeds: number[]): Promise<BerryTrips> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./berryTripsWorker.ts', import.meta.url), {
      workerData: seeds,
    });
    worker.on('message', resolve);
    worker.on('error', reject);
  });
}

describe('критерий: ближние кусты пустеют — за ягодами ходят всё дальше', () => {
  // Step 2.6 (agreed with the owner, ADR-040): 40 worlds instead of 20, the last trip of a year longer
  // than the first by a fifth. Stage 3 (agreed with the owner, 2026-12-22): both thresholds, ×1.2, stood
  // above the true mean — now a tenth and a twentieth: still red if bushes stop running out.
  // Step 3.2 (by the owner's rule for tests by chance): 160 worlds instead of 40, the thresholds are the
  // same. With nuts and berries stored by the board of needs people go for berries in autumn half as
  // often — 26–41 trips in 40 worlds, the mean is ±12 %, and worlds 1–40 gave ×1.03. Over the same 160
  // worlds autumn is ×1.22 of spring before the step and ×1.20 after it, the last trip ×1.16 of the first
  // and ×1.16.
  it('160 миров × 5 лет: последний поход года за ягодами дальше первого; осенью дальше, чем весной', async () => {
    const parts = await Promise.all(
      Array.from({ length: THREADS }, (_, thread) =>
        runThread(
          Array.from({ length: WORLDS }, (_, i) => i + 1).filter(
            (seed) => seed % THREADS === thread,
          ),
        ),
      ),
    );
    const sum = (of: (part: BerryTrips) => number) => parts.reduce((n, part) => n + of(part), 0);
    const mean = (season: string) =>
      sum(({ seasons }) => seasons[season]?.tiles ?? 0) /
      sum(({ seasons }) => seasons[season]?.trips ?? 0);
    const years = sum((part) => part.years);
    expect(years).toBeGreaterThan(160);
    // On average the last trip of a year is longer than the first by a tenth at least.
    expect(sum((part) => part.last) / years).toBeGreaterThan(
      1.1 * (sum((part) => part.first) / years),
    );
    expect(sum((part) => part.farther) / years).toBeGreaterThan(0.5);
    expect(mean('autumn')).toBeGreaterThan(1.05 * mean('spring'));
  }, 240_000);
});
