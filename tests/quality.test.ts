import { expect, test } from 'vitest';
import { createQuality } from '../src/quality';

/** Runs `frames` frames whose length depends on the ratio; returns how often it changed. */
function run(q: ReturnType<typeof createQuality>, frames: number, ms: (ratio: number) => number): number {
  let changes = 0;
  for (let i = 0; i < frames; i++) if (q.sample(ms(q.ratio))) changes++;
  return changes;
}

test('stays sharp at 60 fps, whatever hiccups there are', () => {
  const q = createQuality(2);
  for (let i = 0; i < 20; i++) { run(q, 100, () => 16.7); q.sample(4000); }
  expect(q.ratio).toBe(2);
});

test('goes down only as far as needed', () => {
  const q = createQuality(2);
  run(q, 3000, (ratio) => 8 * ratio ** 2);
  expect(q.ratio).toBeLessThan(2);
  expect(q.ratio).toBeGreaterThan(1.4);
});

test('goes back to sharp and stops trying when resolution is not the cause', () => {
  const q = createQuality(2);
  run(q, 1000, () => 33.3);
  expect(q.ratio).toBe(2);
  expect(run(q, 2000, () => 33.3)).toBe(0);
});

test('keeps the lowest step if it helped but is still slow', () => {
  const q = createQuality(2);
  run(q, 2000, (ratio) => 15 + 12 * ratio);
  expect(q.ratio).toBe(1);
});

test('nothing to lower on a plain screen', () => {
  const q = createQuality(1);
  expect(run(q, 1000, () => 40)).toBe(0);
});
