import type { WorldId } from './rules';

/** Owns sky, fog, lights, reflections, road and scenery. */
export interface World {
  /** Blend to this world while driving. `instant` skips the blend (new run, menu). */
  setWorld(id: WorldId, instant?: boolean): void;
  /** playerX: metres from road centre, for effects that follow the car. */
  update(dt: number, speed: number, playerX: number): void;
}
