import { test } from 'vitest';
import assert from 'node:assert/strict';
import { CARS } from '../src/cars/cars';
import { drive, RUNS } from './driver';

// Split over several files because vitest runs files in parallel.
export function cruiseTests(part, parts) {
  for (const car of CARS.filter((_, i) => i % parts === part)) {
    test(`cruise is passable: ${car.id}`, () => {
      const runs = RUNS.map((seed) => drive(seed, false, 180, car));
      const crashed = runs.filter((s) => s.crashed);
      console.log(`${car.id}: ${crashed.length}/60 crashed, level reached ${Math.max(...runs.map((s) => s.level))}`);
      // The planner itself is not perfect; the braking test below is the hard guarantee.
      assert.ok(crashed.length <= 5);
    });
  }
}
