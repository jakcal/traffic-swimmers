import type { TrafficType } from '../sim';
import type { WorldId } from './rules';

/** What the world needs to know about one frame. The sim state fits as it is. */
export interface WorldFrame {
  /** For lights, reflections and spray. Player at z = 0, traffic ahead has negative z. */
  cars: readonly { readonly type: TrafficType; readonly x: number; readonly z: number }[];
  /** Storm strength from 0 to 1. */
  storm: number;
}

/** Owns sky, fog, lights, reflections, road, scenery and weather. */
export interface World {
  /** Blend to this world while driving. `instant` skips the blend (new run, menu). */
  setWorld(id: WorldId, instant?: boolean): void;
  /** playerX: metres from road centre, for effects that follow the car. */
  update(dt: number, speed: number, playerX: number, frame?: WorldFrame): void;
}
