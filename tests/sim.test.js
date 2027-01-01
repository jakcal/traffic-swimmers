import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createSim, laneX, LANES, TUNE, TYPES } from '../src/sim';
import { fogAt, viewAhead, worldForLevel, WORLDS } from '../src/world/rules';
import { CARS } from '../src/cars/cars';
import { makeCar } from '../src/cars/models';
import { drive, rng, RUNS } from './driver';

test('braking in time always saves you, at any level', () => {
  let stops = 0;
  const seen = new Map(WORLDS.map((w) => [w.id, 0]));
  for (const car of CARS) for (const seed of RUNS.slice(0, 20)) {
    const sim = createSim({ random: rng(seed) });
    sim.setCar(car);
    const s = sim.state;
    s.distance = (seed % 10) * 2000; // levels 1 to 19
    while (s.time < 60) {
      const closing = s.speed - 20;
      const needed = (closing * closing) / (2 * 38) + closing * 0.1 + 12;
      // Fog and storms never hide the stretch needed to stop, with 0.6 s to react.
      const world = worldForLevel(s.level);
      const view = viewAhead(fogAt(world, s.storm));
      assert.ok(needed + closing * 0.5 + (car.l + TYPES.truck.l) / 2 < view, `${world.id} hides traffic`);
      const ahead = s.cars.some((c) => c.z < 0 && -c.z < needed &&
        (c.lane === s.lane || c.lane + c.signal === s.lane || Math.abs(c.x - s.x) < 2.2));
      if (ahead && !sim.input.brake) { stops++; seen.set(world.id, seen.get(world.id) + 1); }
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
  console.log(`${stops} emergency brakes, no crash`, Object.fromEntries(seen));
  for (const [id, n] of seen) assert.ok(n > 100, `${id} is hardly tested`);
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

test.each([1, 4, 7, 10, 13, 16, 40])('traffic never overlaps other traffic, from level %i', (level) => {
  const sim = createSim({ random: rng(5) });
  sim.reset({ level });
  for (let i = 0; i < 60 * 120; i++) {
    sim.step(1 / 60);
    sim.state.crashed = false;
    const cars = sim.state.cars.filter((c) => !c.thrown); // nitro throws them through the air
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

test('braking earns no points and no levels', () => {
  const sim = createSim({ random: rng(6) });
  sim.input.brake = true;
  while (sim.state.time < 120) sim.step(1 / 60);
  assert.ok(!sim.state.crashed);
  assert.ok(sim.state.driven > 2000);
  assert.deepEqual([sim.state.distance, sim.state.level, sim.state.score], [0, 1, 0]);
});

test('late lane changes earn more and more, until the combo runs out', () => {
  const points = [];
  const sim = createSim({
    random: rng(1),
    onEvent: (name, data) => { if (name === 'nearMiss') points.push(data.points); },
  });
  const s = sim.state;
  /** Leaves the lane of a car `ahead` metres away and drives past it. */
  const pass = (ahead) => {
    s.cars = [{
      id: 1, type: 'sedan', paint: 0, lane: s.lane, x: laneX(s.lane), z: -ahead,
      swerveAt: null, signal: 0, signalLeft: 0, passed: false,
    }];
    s.frontier = -1e6; // no other traffic
    sim.steer(s.lane === 1 ? 1 : -1);
    while (s.cars.length) sim.step(1 / 60);
    assert.ok(!s.crashed);
  };
  const wait = (seconds) => { for (const end = s.time + seconds; s.time < end;) sim.step(1 / 60); };

  pass(40); // in good time, so no points
  assert.deepEqual(points, []);
  for (let i = 0; i < 12; i++) pass(14);
  assert.deepEqual(points, [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 500, 500]);
  assert.equal(s.combo, 12);
  wait(TUNE.comboSeconds);
  assert.equal(s.combo, 0);
  pass(14);
  assert.equal(points.at(-1), 50);
});

test('a run can start at any world', () => {
  const sim = createSim({ random: rng(2) });
  const s = sim.state;
  for (const level of [1, 4, 13, 31]) {
    sim.reset({ level });
    assert.deepEqual([s.level, s.distance, s.driven, s.score], [level, (level - 1) * TUNE.levelMetres, 0, 0]);
    const levels = [];
    while (s.driven < 1005) {
      sim.step(1 / 60);
      s.crashed = false;
      if (levels.at(-1) !== s.level) levels.push(s.level);
    }
    assert.deepEqual(levels, [level, level + 1]);
    assert.ok(Math.abs(s.distance - s.driven - (level - 1) * TUNE.levelMetres) < 1e-6);
  }
  sim.reset();
  assert.equal(s.level, 1);
});

test('starting late is as hard as driving there', () => {
  const cruiseAt = (setup) => {
    const sim = createSim({ random: rng(4) });
    setup(sim);
    for (let i = 0; i < 300; i++) { sim.step(1 / 60); sim.state.crashed = false; }
    return sim.state.speed;
  };
  const started = cruiseAt((sim) => sim.reset({ level: 13 }));
  const driven = cruiseAt((sim) => { sim.state.distance = 12000; });
  assert.ok(Math.abs(started - driven) < 0.01);
  assert.ok(started > cruiseAt((sim) => sim.reset({ level: 10 })) + 0.5);
  assert.ok(started < cruiseAt((sim) => sim.reset({ level: 28 })) - 0.5);
});

test('worlds change the driving', () => {
  const drivenIn = (level) => {
    const sim = createSim({ random: rng(8) });
    sim.reset({ level });
    const seen = new Map();
    for (let i = 0; i < 60 * 30; i++) {
      sim.step(1 / 60);
      sim.state.crashed = false;
      for (const c of sim.state.cars) seen.set(c.id, c.type);
    }
    const trucks = [...seen.values()].filter((t) => t === 'truck').length;
    return { perKm: (seen.size / sim.state.driven) * 1000, trucks: trucks / seen.size };
  };
  const [coast, city, desert] = [16, 19, 22].map(drivenIn);
  assert.ok(city.perKm > coast.perKm * 1.05);
  assert.ok(desert.trucks > coast.trucks * 2);

  const laneChange = (level) => {
    const sim = createSim({ random: rng(1) });
    sim.reset({ level });
    sim.state.cars = [];
    sim.steer(1);
    while (Math.abs(sim.state.x - laneX(2)) > 0.15) sim.step(1 / 240);
    return sim.state.time;
  };
  const [dry, wet, icy] = [1, 10, 13].map(laneChange);
  assert.ok(wet > dry * 1.2 && icy > wet * 1.15 && icy < 0.7);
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
