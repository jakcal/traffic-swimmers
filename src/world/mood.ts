// The colours and numbers of a Look, ready to be mixed every frame without allocating.
import * as THREE from 'three';
import type { Look } from './looks';

type KeysOf<T> = { [K in keyof Look]: Look[K] extends T ? K : never }[keyof Look];
export type ColorKey = KeysOf<string>;
export type NumberKey = KeysOf<number>;

export class Mood {
  readonly color = {} as Record<ColorKey, THREE.Color>;
  readonly value = {} as Record<NumberKey, number>;

  constructor(look: Look) {
    for (const [key, v] of Object.entries(look) as [keyof Look, string | number][]) {
      if (typeof v === 'string') this.color[key as ColorKey] = new THREE.Color(v);
      else this.value[key as NumberKey] = v;
    }
  }

  mix(a: Mood, b: Mood, t: number) {
    for (const key in a.color) {
      const k = key as ColorKey;
      this.color[k].lerpColors(a.color[k], b.color[k], t);
    }
    for (const key in a.value) {
      const k = key as NumberKey;
      this.value[k] = a.value[k] + (b.value[k] - a.value[k]) * t;
    }
  }

  /** Sky colour at an angle above the horizon, in degrees. */
  sky(elevation: number, out: THREE.Color): THREE.Color {
    const { fog, skyMid, skyTop } = this.color;
    const { haze } = this.value;
    const low = smooth((elevation - haze) / 9);
    const high = smooth((elevation - haze - 5) / 18);
    return out.lerpColors(fog, skyMid, low).lerp(skyTop, high);
  }
}

export function smooth(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return t * t * (3 - 2 * t);
}
