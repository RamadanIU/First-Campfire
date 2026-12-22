/** A thread of tests/teaching.test.ts: the seeds asked for, one pair of histories after another. */
import { parentPort, workerData } from 'node:worker_threads';
import { taughtPair } from './teaching.ts';

for (const seed of workerData as number[])
  parentPort!.postMessage({ seed, pair: taughtPair(seed) });
