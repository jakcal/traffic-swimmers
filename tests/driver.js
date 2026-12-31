import { createSim, laneX, LANES, TYPES } from '../src/sim';
import { CARS } from '../src/cars/cars';

export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Driver that plans a route through the traffic it can see, using only
// information a player has (positions and blinkers, not planned swerves).
export function drive(seed, gas, seconds, car = CARS[1]) {
  const sim = createSim({ random: rng(seed) });
  sim.setCar(car);
  const s = sim.state;
  sim.input.gas = gas;
  let wait = 0;
  while (!s.crashed && s.time < seconds) {
    if ((wait -= 1 / 60) <= 0) {
      const { dir, far } = plan(s);
      sim.input.brake = !gas && far < VIEW; // no route in sight: slow down
      if (dir) sim.steer(dir);
      wait = dir ? 0.2 : 0.05;
    }
    sim.step(1 / 60);
  }
  return s;
}

const CELL = 2;
export const VIEW = 75; // cells
function plan(s) {
  const blocked = Array.from({ length: LANES }, () => new Uint8Array(VIEW + 1));
  for (const c of s.cars) {
    const reach = (TYPES[c.type].l + s.car.l) / 2 + 0.5;
    for (let l = 0; l < LANES; l++) {
      const target = c.signalLeft > 0 ? c.lane + c.signal : c.lane;
      if (Math.abs(c.x - laneX(l)) > 2 && target !== l) continue;
      for (let i = Math.max(0, Math.floor((-c.z - reach) / CELL)); i <= (-c.z + reach) / CELL && i <= VIEW; i++) {
        blocked[l][i] = 1;
      }
    }
  }
  const shift = Math.max(1, Math.ceil(((s.speed - 20) * 0.22) / CELL)); // cells used by one lane change
  const clear = (l, from, to) => {
    for (let i = from; i <= Math.min(to, VIEW); i++) if (blocked[l][i]) return false;
    return true;
  };
  // Fewest lane changes to reach the end of view (or get as far as possible).
  const memo = new Array(LANES * (VIEW + 1));
  const best = (l, i) => {
    if (i >= VIEW) return { far: VIEW, cost: 0, dir: 0 };
    const key = l * (VIEW + 1) + i;
    if (memo[key]) return memo[key];
    let top = { far: i, cost: 0, dir: 0 };
    const consider = (r, cost, dir) => {
      if (r.far > top.far || (r.far === top.far && r.cost + cost < top.cost)) {
        top = { far: r.far, cost: r.cost + cost, dir };
      }
    };
    for (const d of [-1, 1]) {
      const n = l + d;
      if (n < 0 || n >= LANES) continue;
      if (clear(l, i + 1, i + shift) && clear(n, i, i + shift)) consider(best(n, i + shift), 1, d);
    }
    // Considered last, so on a tie the driver moves early instead of waiting.
    if (clear(l, i + 1, i + 1)) consider(best(l, i + 1), 0, 0);
    memo[key] = top;
    return top;
  };
  return best(s.lane, 0);
}

export const RUNS = Array.from({ length: 60 }, (_, i) => i + 1);
