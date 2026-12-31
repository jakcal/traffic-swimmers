// Lowers the resolution step by step while frames stay slow.
const WINDOW = 90; // frames
const SLOW_MS = 1000 / 48;
const STEP = 0.8;
const HICCUP_MS = 250; // the app was away, or something loaded

export interface Quality {
  readonly ratio: number;
  /** Give it every frame time. Returns true when `ratio` has changed. */
  sample(ms: number): boolean;
}

export function createQuality(max: number, min = Math.min(1, max)): Quality {
  let ratio = max;
  let frames = -WINDOW; // the first ones include uploads and warm-up
  let total = 0;
  let before = 0; // average before the first step down
  let done = false;

  function judge(average: number): boolean {
    if (average <= SLOW_MS) return false;
    if (ratio > min) {
      before ||= average;
      ratio = Math.max(min, ratio * STEP);
      return true;
    }
    // Lowest step and still slow: this is about the resolution only if that helped at all.
    // Phones saving power, for example, run at 30 fps whatever we draw.
    done = true;
    if (average < before * 0.9 || ratio === max) return false;
    ratio = max;
    return true;
  }

  return {
    get ratio() { return ratio; },
    sample(ms) {
      if (done || ms > HICCUP_MS) return false;
      if (frames++ < 0) return false;
      total += ms;
      if (frames < WINDOW) return false;
      const changed = judge(total / frames);
      frames = total = 0;
      return changed;
    },
  };
}
