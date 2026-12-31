import { test } from 'vitest';
import assert from 'node:assert/strict';
import { CARS } from '../src/cars/cars';
import { LEVELS_PER_WORLD, WORLDS } from '../src/world/rules';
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

    // First and second visit to every world, each time through the whole world.
    test(`every world is passable: ${car.id}`, () => {
      const lap = WORLDS.length * LEVELS_PER_WORLD;
      const crashes = WORLDS.map((world) => RUNS.slice(0, 16).filter((seed) =>
        drive(seed + 100, false, 60, car, world.fromLevel + (seed % 2) * lap).crashed).length);
      console.log(`${car.id}: crashes of 16 per world ${crashes}`);
      assert.ok(crashes.every((n) => n <= 2));
    });
  }
}
