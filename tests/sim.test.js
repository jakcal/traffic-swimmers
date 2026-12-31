import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createSim, laneX, LANES, TYPES } from '../src/sim';
import { CARS } from '../src/cars/cars';
import { makeCar } from '../src/cars/models';
import { drive, rng, RUNS } from './driver';

test('braking in time always saves you, at any level', () => {
  let stops = 0;
  for (const car of CARS) for (const seed of RUNS.slice(0, 20)) {
    const sim = createSim({ random: rng(seed) });
    sim.setCar(car);
    const s = sim.state;
    s.distance = (seed % 10) * 2000; // levels 1 to 19
    while (s.time < 60) {
      const closing = s.speed - 20;
      const needed = (closing * closing) / (2 * 38) + closing * 0.1 + 12;
      const ahead = s.cars.some((c) => c.z < 0 && -c.z < needed &&
        (c.lane === s.lane || c.lane + c.signal === s.lane || Math.abs(c.x - s.x) < 2.2));
      if (ahead && !sim.input.brake) stops++;
      sim.input.brake = ahead;
      sim.step(1 / 60);
      assert.ok(!s.crashed, `${car.id} seed ${seed} at ${s.time.toFixed(1)} s`);
      // Change lane now and then, only when the next lane is empty nearby.
      const dir = s.lane < 2 ? 1 : -1;
      const open = s.cars.every((c) => Math.abs(c.z) > needed + 8 ||
        (Math.abs(c.x - laneX(s.lane + dir)) > 2.2 && c.lane + c.signal !== s.lane + dir && c.lane !== s.lane + dir));
      if (ahead && open) sim.steer(dir);
    }
  }
  console.log(`${stops} emergency brakes, no crash`);
});

test('it gets harder with distance', () => {
  const sim = createSim({ random: rng(3) });
  const s = sim.state;
  const sample = () => ({ speed: s.speed, cars: s.cars.length });
  const at = {};
  while (s.level < 13) {
    sim.step(1 / 60);
    s.crashed = false;
    const a = (at[s.level] ??= { speed: 0, cars: 0, n: 0 });
    const now = sample();
    a.speed += now.speed; a.cars += now.cars; a.n++;
  }
  for (const l of [1, 3, 6, 12]) console.log(`level ${l}: ${(at[l].speed / at[l].n * 3.6).toFixed(0)} km/h, ${(at[l].cars / at[l].n).toFixed(1)} cars in view`);
  assert.ok(at[12].speed / at[12].n > at[6].speed / at[6].n && at[6].speed / at[6].n > at[1].speed / at[1].n);
  assert.ok(at[12].cars / at[12].n > at[1].cars / at[1].n);
});

// Never lifting off the gas is meant to be deadly in the end, but not right away.
test('constant boost is risky but playable', () => {
  const times = RUNS.map((seed) => drive(seed, true, 180).time).sort((x, y) => x - y);
  console.log(`constant boost: median survival ${times[30].toFixed(0)} s`);
  assert.ok(times[30] > 30 && times[30] < 180);
});

test('doing nothing crashes', () => {
  for (let i = 0; i < 20; i++) {
    const sim = createSim({ random: rng(i) });
    while (!sim.state.crashed && sim.state.time < 60) sim.step(1 / 60);
    assert.ok(sim.state.crashed);
  }
});

test('traffic never overlaps other traffic', () => {
  const sim = createSim({ random: rng(5) });
  for (let i = 0; i < 60 * 120; i++) {
    sim.step(1 / 60);
    sim.state.crashed = false;
    const { cars } = sim.state;
    for (const a of cars) for (const b of cars) {
      if (a.id >= b.id) continue;
      assert.ok(
        Math.abs(a.x - b.x) > (TYPES[a.type].w + TYPES[b.type].w) / 2 ||
        Math.abs(a.z - b.z) > (TYPES[a.type].l + TYPES[b.type].l) / 2);
    }
  }
});

test('lanes stay in bounds, brake slows, gas speeds up', () => {
  const sim = createSim({ random: rng(1) });
  for (let i = 0; i < 9; i++) sim.steer(-1);
  assert.equal(sim.state.lane, 0);
  const run = (pedal) => {
    const g = createSim({ random: () => 0.99 });
    g.input[pedal] = true;
    for (let i = 0; i < 90; i++) { g.step(1 / 60); g.state.crashed = false; }
    return g.state.speed;
  };
  assert.ok(run('gas') > 40);
  assert.ok(run('brake') < 26);
});

test('models match their collision size', () => {
  for (const [type, size] of Object.entries({ ...TYPES, ...Object.fromEntries(CARS.map((c) => [c.id, c])) })) {
    const body = makeCar(type, '#ffffff', size).userData.chassis.children[0].geometry; // body + wheels
    body.computeBoundingBox();
    const { min, max } = body.boundingBox;
    assert.ok(Math.abs(max.x - min.x - size.w) < 0.25, `${type} width ${max.x - min.x}`);
    assert.ok(Math.abs(max.z - min.z - size.l) < 0.35, `${type} length ${max.z - min.z}`);
    assert.ok(![...body.attributes.position.array].some(Number.isNaN));
  }
});
