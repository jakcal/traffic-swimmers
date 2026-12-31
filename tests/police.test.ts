import { describe, expect, test } from 'vitest';
import { CARS } from '../src/cars/cars';
import type { Car } from '../src/cars/cars';
import { POLICE } from '../src/police/rules';
import type { Chaser } from '../src/police/types';
import { createSim, LANES, laneX, TUNE, TYPES } from '../src/sim';
import type { Sim, SimEvent, SimState, StartOptions } from '../src/sim';
import { fogAt, viewAhead, WANTED_BACK, worldForLevel } from '../src/world/rules';
import { chase, drive, rng } from './driver';

const DT = 1 / 60;
const LEVELS = [3, 7, 10, 13, 16, 40]; // every world, also a second time round

interface Logged { name: SimEvent[0]; data: SimEvent[1]; time: number }

function game(seed: number, start: StartOptions, car = CARS[1]!) {
  const events: { name: string; data: unknown; time: number }[] = [];
  const sim: Sim = createSim({
    random: rng(seed),
    onEvent: (name, data) => events.push({ name, data, time: sim?.state.time ?? 0 }),
  });
  sim.setCar(car, start);
  return { sim, s: sim.state, events };
}

function emptyRoad(s: SimState) {
  s.cars = [];
  s.frontier = -1e6;
}

/** Metres to the next car in a lane, 0 if one is next to the player. Written without the helper of the rules. */
function freeAhead(s: SimState, lane: number): number {
  let free = 999;
  for (const c of s.cars) {
    const reach = (TYPES[c.type].l + s.car.l) / 2;
    if (c.z > reach || (c.lane !== lane && Math.abs(c.x - laneX(lane)) > 2.1)) continue;
    free = Math.min(free, Math.max(0, -c.z - reach));
  }
  return free;
}

const chasing = (c: Chaser) => c.state !== 'wrecked' && c.state !== 'leaving';

interface Step { steer: number; gas: boolean; brake: boolean }

/** Repeats a run up to a push, sits still for 0.6 s, then brakes and perhaps swipes once. */
function afterPush(seed: number, car: Car, level: number, steps: Step[], swipe: number): boolean {
  const { sim, s } = game(seed, { level }, car);
  for (const { steer, gas, brake } of steps) {
    if (steer) sim.steer(steer);
    sim.input.gas = gas;
    sim.input.brake = brake;
    sim.step(DT);
  }
  const at = s.time;
  let swiped = false;
  while (!s.crashed && s.time < at + 5) {
    if (s.time > at + 0.6) {
      sim.input.brake = true;
      if (swipe && !swiped) sim.steer(swipe);
      swiped = true;
    }
    sim.step(DT);
  }
  return !s.crashed || s.police.bust === 1;
}

test('chases are exciting, fair and end in every way', { timeout: 60_000 }, () => {
  const count: Record<string, number> = { wreck: 0, escaped: 0, busted: 0, crash: 0, roadblock: 0, nearMiss: 0, scrape: 0 };
  const stars = [0, 0, 0, 0];
  const lengths: number[] = [];
  let runs = 0, rams = 0, pushes = 0;
  for (const level of LEVELS) for (let seed = 1; seed <= 18; seed++) {
    const car = CARS[(seed + level) % CARS.length]!;
    const steps: Step[] = [];
    const pushedAt: number[] = [];
    const states = new Map<number, { state: string; since: number }>();
    let read = 0, lane = 1;

    function watch({ state: now, input }: Sim, log: Logged[]) {
      const { chasers, bust, heat, stars: wanted } = now.police;
      if (chasers.filter(chasing).length > 2) throw new Error('too many chasers');
      if (!(bust >= 0 && bust <= 1 && heat >= 0 && heat <= 1 && wanted >= 0 && wanted <= 3)) throw new Error('out of range');

      const steer = log.slice(read).find((e) => e.name === 'steer')?.data as number ?? 0;
      read = log.length;
      steps.push({ steer, gas: input.gas, brake: input.brake });
      if (now.lane !== lane + steer) {
        pushedAt.push(steps.length);
        const next = freeAhead(now, now.lane);
        if (next < (now.speed - TUNE.trafficSpeed) * 0.6) throw new Error(`pushed into traffic, seed ${seed} level ${level}`);
      }
      lane = now.lane;

      for (const c of chasers) {
        const last = states.get(c.id);
        if (last?.state === c.state) continue;
        states.set(c.id, { state: c.state, since: now.time });
        if (c.state !== 'ram') continue;
        rams++;
        if (last?.state !== 'aim' || now.time - last.since < 0.75) throw new Error('ram without warning');
        const to = now.lane - c.side;
        const occupied = to >= 0 && to < LANES && freeAhead(now, to) < 5;
        if (now.lane === c.lane && occupied) throw new Error('ram towards an occupied lane');
      }
    }

    const { s, events } = chase(seed, {
      car, level, style: seed % 3 ? 'fight' : 'hide', gas: seed % 6 === 1, watch,
    });

    runs++;
    for (const n of pushedAt) {
      pushes++;
      const safe = [0, -1, 1].some((swipe) => afterPush(seed, car, level, steps.slice(0, n), swipe));
      expect(safe, `way out after a push, seed ${seed}, level ${level}`).toBe(true);
    }
    let from = -1;
    for (const e of events) {
      if (e.name in count) count[e.name]!++;
      if (e.name === 'wanted') {
        stars[e.data as number]!++;
        if (e.data === 1) from = e.time;
      }
      if (from >= 0 && ['escaped', 'busted', 'crash'].includes(e.name)) {
        lengths.push(e.time - from);
        from = -1;
      }
    }
    expect(s.police.escapes).toBe(events.filter((e) => e.name === 'escaped').length);
    expect(s.police.wrecks).toBe(events.filter((e) => e.name === 'wreck').length);
    if (events.at(-1)?.name === 'busted') expect([s.crashed, s.police.bust]).toEqual([true, 1]);
  }
  lengths.sort((a, b) => a - b);
  const middle = lengths[lengths.length >> 1]!;
  console.log(`${runs} runs, ${lengths.length} chases, median ${middle.toFixed(0)} s, stars ${stars.slice(1)}, ${rams} rams, ${pushes} pushes`, count);
  expect(middle).toBeGreaterThan(8);
  expect(middle).toBeLessThan(40);
  expect(pushes).toBeGreaterThan(40);
  for (const n of [...stars.slice(1), count.wreck!, count.escaped!, count.busted!, count.scrape!, count.roadblock!]) expect(n).toBeGreaterThan(0);
  expect(count.crash! / runs).toBeLessThan(0.15);
  expect(count.busted! / lengths.length).toBeLessThan(0.1);
});

describe('roadblock', () => {
  test('announced early, and reached from every lane on full gas in every world', () => {
    let earliest = 999, farthest = 0, storms = 0;
    for (const level of [3, 4, 7, 8, 10, 13, 14, 22, 28, 29, 43]) for (const car of CARS) for (let lane = 0; lane < LANES; lane++) {
      const { sim, s, events } = game(level * 10 + lane, { level }, car);
      if (worldForLevel(level).storm) s.distance += worldForLevel(level).storm!.spans[0]![0] + 300 - ((level - 1) % 3) * 1000;
      const keep = () => { s.police.stars = 3; s.police.heat = 0.5; s.police.bust = 0; };
      // The rows before the roadblock are ordinary traffic, so here they do not count.
      const ghost = () => { keep(); s.cars = s.cars.filter((c) => c.z < -14); };
      sim.input.gas = true;
      s.speed = 90;
      for (let i = 0; i < 60 * 20 && !s.police.roadblock; i++) { ghost(); sim.step(DT); }
      const block = s.police.roadblock!;
      const told = s.time;
      expect(events.at(-1)).toMatchObject({ name: 'roadblock', data: block.openLane });
      while (s.cars.some((c) => c.z > block.z)) { ghost(); sim.step(DT); }
      s.lane = lane;
      s.x = laneX(lane);
      s.police.chasers = [];
      storms = Math.max(storms, s.storm);
      let wait = 0.7;
      while (block.z < 10 && !s.crashed) {
        keep();
        if ((wait -= DT) <= 0 && s.lane !== block.openLane) { sim.steer(Math.sign(block.openLane - s.lane)); wait = 0.12; }
        sim.step(DT);
      }
      expect(s.crashed, `${car.id} level ${level} lane ${lane}`).toBe(false);
      earliest = Math.min(earliest, s.time - told);
      farthest = Math.max(farthest, s.speed);
    }
    console.log(`roadblock announced at least ${earliest.toFixed(1)} s ahead, up to ${(farthest * 3.6).toFixed(0)} km/h, storm ${storms.toFixed(1)}`);
    expect(earliest).toBeGreaterThan(4);
    expect(storms).toBeGreaterThan(0.9);
  });

  test('braking when it comes in sight is enough, also in fog and storms', () => {
    for (const level of [3, 7, 10, 13, 22, 28, 40]) for (const car of CARS) {
      const { sim, s, events } = game(level, { level }, car);
      if (worldForLevel(level).storm) s.distance += worldForLevel(level).storm!.spans[0]![0] + 300;
      s.speed = 75;
      emptyRoad(s);
      sim.step(DT);
      s.police.stars = 3;
      s.police.roadblock = { id: 1, z: -300, openLane: s.lane ? 0 : 3 };
      const view = viewAhead(fogAt(worldForLevel(s.level), s.storm)) - WANTED_BACK;
      let seen = -1;
      for (const end = s.time + 9; s.time < end;) {
        if (seen < 0 && s.police.roadblock!.z > -view) seen = s.time;
        sim.input.brake = seen >= 0 && s.time > seen + 0.6;
        s.police.chasers = [];
        sim.step(DT);
      }
      expect(events.some((e) => e.name === 'crash'), `${car.id} level ${level}`).toBe(false);
    }
  });

  test('waiting in the open lane is not busted, but crawling there is', () => {
    for (const brake of [false, true]) for (let seed = 0; seed < 40; seed++) {
      const { sim, s, events } = game(seed, { level: 3 + (seed % 30) }, CARS[seed % CARS.length]!);
      emptyRoad(s);
      s.police.stars = 3;
      const keep = () => { s.police.heat = 0.5; s.police.bust = 0; };
      while (s.time < 8 && !s.crashed) { keep(); sim.step(DT); }
      expect(s.police.chasers).toHaveLength(2);
      s.police.roadblock = { id: 99, z: -330, openLane: seed % LANES };
      let wait = 0.5;
      while (s.police.roadblock && !s.crashed) {
        s.police.heat = 0.5;
        const { openLane } = s.police.roadblock;
        if ((wait -= DT) <= 0 && s.lane !== openLane) { sim.steer(Math.sign(openLane - s.lane)); wait = 0.25; }
        sim.input.brake = brake;
        sim.step(DT);
      }
      if (brake) expect(events.at(-1)?.name, `seed ${seed}`).toBe('busted');
      else expect([s.crashed, s.police.bust], `seed ${seed}`).toEqual([false, 0]);
    }
  });

  test('closed lanes end the run', () => {
    const { sim, s, events } = game(1, { level: 4 });
    emptyRoad(s);
    s.police.roadblock = { id: 1, z: -60, openLane: 3 };
    while (!s.crashed && s.time < 9) sim.step(DT);
    expect(events.at(-1)?.name).toBe('crash');
  });
});

describe('braking', () => {
  /** Wanted on an empty road; `pedal` decides when to brake. */
  function wanted(seed: number, stars: number, pedal: (t: number) => boolean, seconds = 40, act: (sim: Sim) => void = () => {}) {
    const g = game(seed, { level: 3 + (seed % 20) });
    emptyRoad(g.s);
    for (const end = g.s.time + 4; g.s.time < end;) g.sim.step(DT);
    g.s.police.stars = stars;
    g.s.police.heat = 0.5;
    const from = g.s.time;
    let worst = 0;
    while (!g.s.crashed && g.s.time < from + seconds) {
      g.sim.input.brake = pedal(g.s.time - from);
      act(g.sim);
      g.sim.step(DT);
      worst = Math.max(worst, g.s.police.bust);
    }
    return { ...g, worst, took: g.s.time - from };
  }

  test.each([
    ['holding the brake', () => true],
    ['letting go for a moment', (t: number) => t % 1.5 < 1.1],
  ])('%s while wanted ends in busted', (_, pedal) => {
    for (let seed = 0; seed < 20; seed++) {
      const { events, took } = wanted(seed, 1 + (seed % 3), pedal);
      expect(events.at(-1)?.name).toBe('busted');
      expect(took).toBeGreaterThan(4);
      expect(took).toBeLessThan(25);
    }
  });

  /** Changes lane every 1.8 s. */
  function weave() {
    let next = 0, dir = 1;
    return (sim: Sim) => {
      const now = sim.state;
      if (now.time < next) return;
      next = now.time + 1.8;
      if (now.lane === 0) dir = 1;
      if (now.lane === LANES - 1) dir = -1;
      sim.steer(dir);
    };
  }

  test('short braking with one chaser never gets close to busted', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { worst } = wanted(seed, 1, (t) => t % 5 < 1.6);
      expect(worst).toBeLessThan(0.3);
    }
  });

  test.each([1, 2, 3])('short braking and changing lanes is not busted with %i stars', (stars) => {
    for (let seed = 0; seed < 20; seed++) {
      const { s } = wanted(seed, stars, (t) => t % 5 < 1.6, 40, weave());
      expect(s.crashed, `seed ${seed}`).toBe(false);
    }
  });

  test('one short brake does not cost the run with two chasers, even without changing lanes', () => {
    for (let seed = 0; seed < 20; seed++) for (const at of [1, 3, 5]) {
      const { s } = wanted(seed, 2, (t) => t > at && t < at + 1);
      expect(s.crashed, `seed ${seed}, brake at ${at} s`).toBe(false);
      expect(s.police.escapes).toBe(1);
    }
  });

  test('changing lanes shakes off two chasers', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { s } = wanted(seed, 2, () => false, 40, weave());
      expect(s.crashed).toBe(false);
      expect(s.police.escapes).toBe(1);
    }
  });

  test('without stars nobody is busted', () => {
    const { sim, s } = game(6, { level: 5 });
    sim.input.brake = true;
    while (s.time < 60) sim.step(DT);
    expect([s.crashed, s.police.bust, s.police.stars]).toEqual([false, 0, 0]);
  });
});

test('no police before level 3', () => {
  for (let seed = 0; seed < 20; seed++) {
    const { events } = chase(seed, { level: 1, seconds: 40, gas: true });
    const early = events.slice(0, events.findIndex((e: Logged) => e.name === 'level' && e.data === 3) + 1 || undefined);
    expect(early.some((e: Logged) => e.name === 'nearMiss')).toBe(true);
    expect(early.some((e) => e.name === 'wanted')).toBe(false);
  }
});

test('a chaser that follows into traffic is wrecked and pays', () => {
  const { sim, s, events } = game(1, { level: 4 });
  emptyRoad(s);
  s.police.heat = 1;
  while (!s.police.chasers.some((c) => c.z < 8)) sim.step(DT);
  const { score } = s;
  s.cars = [{
    id: 1, type: 'sedan', paint: 0, lane: s.lane, x: laneX(s.lane), z: -11,
    swerveAt: null, signal: 0, signalLeft: 0, passed: false,
  }];
  sim.steer(1);
  for (let i = 0; i < 60; i++) sim.step(DT);
  expect(events.map((e) => e.name)).toEqual(['wanted', 'steer', 'nearMiss', 'wreck']);
  expect(s.score - score).toBeGreaterThan(POLICE.wreckPoints);
  expect(s.police.wrecks).toBe(1);
  // Enough calm afterwards, and the star is gone.
  while (s.police.stars) sim.step(DT);
  expect(events.at(-1)).toMatchObject({ name: 'escaped' });
});

describe('rail scrape', () => {
  test('costs speed and the combo, once per swipe, and springs back', () => {
    for (const car of CARS) for (const dir of [-1, 1]) {
      const { sim, s, events } = game(1, { level: 1 }, car);
      emptyRoad(s);
      for (let i = 0; i < 3; i++) sim.steer(dir);
      expect(events.some((e) => e.name === 'scrape')).toBe(false); // still on its way to the lane
      for (let i = 0; i < 180; i++) sim.step(DT);
      s.combo = 4;
      s.comboLeft = 2;
      const { speed, x } = s;
      for (let i = 0; i < 12; i++) { sim.steer(dir); sim.step(DT); }
      expect(events.filter((e) => e.name === 'scrape')).toEqual([expect.objectContaining({ data: dir })]);
      expect(s.speed).toBeLessThan(speed * 0.87);
      expect(s.combo).toBe(0);
      let reach = 0;
      for (let i = 0; i < 48; i++) { sim.step(DT); reach = Math.max(reach, Math.abs(s.x)); }
      expect(Math.abs(s.x - x)).toBeLessThan(0.1);
      expect(reach).toBeLessThanOrEqual(TUNE.railX - car.w / 2 + 1e-9);
      sim.steer(dir);
      expect(events.filter((e) => e.name === 'scrape')).toHaveLength(2);
      expect(s.crashed).toBe(false);
    }
  });

  test('is 15% at once, but never below the speed of the traffic', () => {
    const { sim, s } = game(1, { level: 1 });
    emptyRoad(s);
    for (let i = 0; i < 4; i++) sim.steer(-1);
    for (let i = 0; i < 180; i++) sim.step(DT);
    const { speed } = s;
    sim.steer(-1);
    expect(s.speed).toBeCloseTo(speed * 0.85);
    sim.input.brake = true;
    for (let i = 0; i < 120; i++) sim.step(DT);
    sim.steer(-1);
    expect(s.speed).toBe(TUNE.brakeSpeed);
  });
});

test('scraping along the rail at the speed of the traffic earns nothing', () => {
  for (const every of [0.1, 0.3, 0.62, 0.7]) for (let seed = 0; seed < 12; seed++) {
    const { sim, s } = game(seed, { level: 1 + seed }, CARS[seed]!);
    sim.input.brake = true;
    while (s.time < 1) sim.step(DT);
    sim.steer(-1);
    while (s.time < 2) sim.step(DT);
    sim.input.brake = false;
    const { distance, score } = s;
    let wait = 0;
    while (!s.crashed && s.time < 120) {
      if ((wait -= DT) <= 0) { sim.steer(-1); wait = every; }
      sim.step(DT);
    }
    expect([s.distance, s.score], `every ${every} s, seed ${seed}`).toEqual([distance, score]);
  }
});

test('the same random numbers give the same run, also after a reset', () => {
  const run = (sim: Sim, log: string[], set: () => void) => {
    log.length = 0;
    set();
    sim.reset({ level: 9 });
    const human = rng(77);
    while (!sim.state.crashed && sim.state.time < 60) {
      if (human() < 0.03) sim.steer(human() < 0.5 ? -1 : 1);
      if (human() < 0.02) sim.input.gas = !sim.input.gas;
      if (sim.state.time > 1 && sim.state.time < 1.1) sim.state.police.stars = 3;
      sim.step(DT);
      if (sim.state.time < 50) sim.state.crashed = false;
      const { x, speed, score, police } = sim.state;
      log.push([x, speed, score, police.heat, police.bust, ...police.chasers.map((c) => c.z)].join());
    }
    return log.join('\n');
  };
  let random = rng(5);
  const log: string[] = [];
  const sim = createSim({ random: () => random() });
  const set = () => { random = rng(5); };
  const first = run(sim, log, set);
  expect(run(sim, log, set)).toBe(first);
  expect(run(createSim({ random: () => random() }), log, set)).toBe(first);
  expect(first.length).toBeGreaterThan(1000);
});

test('a careful driver without police tricks still gets through a chase', () => {
  let ended = 0;
  for (let seed = 1; seed <= 30; seed++) if (drive(seed, false, 90, CARS[seed % 12], 3 + (seed % 15)).crashed) ended++;
  expect(ended).toBeLessThanOrEqual(3);
});
