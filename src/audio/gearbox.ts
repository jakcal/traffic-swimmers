// Pure rules that turn road speed into gears, revs and loop volumes. Revs are a share of redline.

/** Speed in m/s at redline, per gear. */
export const GEAR_TOPS = [22, 32, 43, 56, 73, 104] as const;
/** Revs at which the engine loops were rendered, see scripts/render-audio.mjs. */
export const REV_POINTS = [0.3, 0.45, 0.67, 0.98] as const;
export const MIN_REV = 0.22;

const SHIFT_SECONDS = 0.13;
const MIN_GAP = 0.4; // between two shifts

export type Shift = 'up' | 'down' | null;

export const revsIn = (gear: number, speed: number): number => speed / (GEAR_TOPS[gear] ?? GEAR_TOPS[0]);

/** Highest useful gear for calm driving. */
export function cruisingGear(speed: number): number {
  const gear = GEAR_TOPS.findIndex((top) => speed / top < 0.72);
  return gear < 0 ? GEAR_TOPS.length - 1 : gear;
}

/** Volume of each loop at these revs. The two neighbours share equal power. */
export function loopWeights(revs: number): number[] {
  const weights = REV_POINTS.map(() => 0);
  const last = REV_POINTS.length - 1;
  const above = REV_POINTS.findIndex((p) => p > revs);
  if (above === 0) weights[0] = 1;
  else if (above < 0) weights[last] = 1;
  else {
    const low = REV_POINTS[above - 1]!;
    const high = REV_POINTS[above]!;
    const angle = (Math.log(revs / low) / Math.log(high / low)) * (Math.PI / 2);
    weights[above - 1] = Math.cos(angle);
    weights[above] = Math.sin(angle);
  }
  return weights;
}

export interface Gearbox {
  readonly gear: number;
  readonly revs: number;
  /** True for the moment the clutch is open. */
  readonly shifting: boolean;
  /** Speed is climbing with the gas down. */
  readonly pushing: boolean;
  step(speed: number, gas: boolean, dt: number): Shift;
  reset(speed: number): void;
}

export function createGearbox(startSpeed = 0): Gearbox {
  let gear = cruisingGear(startSpeed);
  let revs = Math.max(MIN_REV, revsIn(gear, startSpeed));
  let lastSpeed = startSpeed;
  let accel = 0;
  let sinceShift = MIN_GAP;
  let pushing = false;

  function choose(speed: number, gas: boolean): Shift {
    if (sinceShift < MIN_GAP) return null;
    const now = revsIn(gear, speed);
    // At a steady speed the engine settles in a higher gear, so it does not scream forever.
    const upAt = pushing ? 0.97 : gas ? 0.82 : 0.72;
    if (now > upAt && gear < GEAR_TOPS.length - 1) return 'up';
    if (gear === 0) return null;
    const lower = revsIn(gear - 1, speed);
    if (pushing ? lower < 0.88 : now < 0.42 && lower < 0.7) return 'down';
    return null;
  }

  return {
    get gear() { return gear; },
    get revs() { return revs; },
    get shifting() { return sinceShift < SHIFT_SECONDS; },
    get pushing() { return pushing; },
    step(speed, gas, dt) {
      if (dt <= 0) return null;
      accel += ((speed - lastSpeed) / dt - accel) * (1 - Math.exp(-dt / 0.12));
      lastSpeed = speed;
      pushing = gas && accel > 3;
      sinceShift += dt;
      const shift = choose(speed, gas);
      if (shift) {
        gear += shift === 'up' ? 1 : -1;
        sinceShift = 0;
      }
      const target = Math.min(1.02, Math.max(MIN_REV, revsIn(gear, speed)));
      revs += (target - revs) * (1 - Math.exp(-dt / 0.045));
      return shift;
    },
    reset(speed) {
      gear = cruisingGear(speed);
      revs = Math.max(MIN_REV, revsIn(gear, speed));
      lastSpeed = speed;
      accel = 0;
      sinceShift = MIN_GAP;
      pushing = false;
    },
  };
}
