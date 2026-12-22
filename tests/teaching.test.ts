/**
 * The criterion of step 2.7: a child who grew up beside masters outgrows the same child with no one
 * to learn from (tests/teaching.ts). Twelve pairs of histories take minutes one after another, so
 * two threads share the worlds.
 */
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import type { TaughtPair } from './teaching.ts';

const SEEDS = 16;

function runThread(seeds: number[]): Promise<TaughtPair[]> {
  return new Promise((resolve, reject) => {
    const pairs: TaughtPair[] = [];
    const worker = new Worker(new URL('./teachingWorker.ts', import.meta.url), {
      workerData: seeds,
    });
    worker.on('message', (message: { pair: TaughtPair | null }) => {
      if (message.pair) pairs.push(message.pair);
    });
    worker.on('error', reject);
    worker.on('exit', () => resolve(pairs));
  });
}

describe('критерий: ребёнок, росший рядом с умелым родителем, к 15 годам превосходит сироту', () => {
  // Stage 3 (agreed with the owner, 2026-12-22): 12 worlds, ahead in 10 at least, instead of all of 4.
  // A child of masters may grow a dreamer and work less (world 1: 31.5 against 31.8); over 40 worlds
  // the taught one is ahead in 31 pairs of 32, 53.6 against 46.0 on the average.
  it('12 миров: сын или дочь мастеров к 15 годам собирает лучше такого же ребёнка, которому не у кого учиться', async () => {
    const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
    const halves = await Promise.all([
      runThread(seeds.filter((seed) => seed % 2 === 1)),
      runThread(seeds.filter((seed) => seed % 2 === 0)),
    ]);
    // The first twelve worlds that have a pair to compare.
    const pairs = halves
      .flat()
      .sort((a, b) => a.seed - b.seed)
      .slice(0, 12);
    const lines = pairs
      .map((p) => `мир ${p.seed}: ${p.taught.toFixed(1)} против ${p.orphan.toFixed(1)}`)
      .join('; ');
    for (const pair of pairs) expect(pair.broken, `мир ${pair.seed}`).toEqual([]);
    expect(pairs.length, lines).toBe(12);
    expect(pairs.filter((p) => p.taught > p.orphan).length, lines).toBeGreaterThanOrEqual(10);
    // Ahead almost everywhere (above) and well ahead on the whole, not by a hair: measured on step
    // 2.7 — 47 against 37 on the average (×1.27); the threshold — a sixth more.
    const sum = (of: (pair: TaughtPair) => number) => pairs.reduce((total, p) => total + of(p), 0);
    expect(
      sum((p) => p.taught),
      lines,
    ).toBeGreaterThan(1.15 * sum((p) => p.orphan));
  }, 240_000);
});
