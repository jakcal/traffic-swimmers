import type { PoliceState } from '../police/types';
import type { WorldId } from '../world/rules';

/** Everything the sound engine needs to know about one frame. */
export interface AudioFrame {
  mode: 'menu' | 'play' | 'crash' | 'over' | 'paused';
  carId: string;
  speed: number; // m/s
  gas: boolean;
  brake: boolean;
  combo: number;
  playerX: number;
  /** Player is at z = 0, traffic ahead has negative z. */
  traffic: readonly { id: number; type: string; x: number; z: number }[];
  /** Drives the sirens, the ram hit and the tension in the music. */
  police: PoliceState;
}

export interface GameAudio {
  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock(): void;
  update(frame: AudioFrame, dt: number): void;
  steer(): void;
  /** side: -1 the car passed on the left, 1 on the right */
  nearMiss(combo: number, side: number): void;
  level(level: number): void;
  crash(): void;
  /** A nitro canister was picked up. */
  nitro(): void;
  /** A car was knocked away, x metres to the right of the player. */
  smash(x: number): void;
  /** A star was won. */
  wanted(stars: number): void;
  /** side: -1 the roadblock leaves an open lane to the left of the player, 1 to the right, 0 straight ahead */
  roadblock(side: number): void;
  /** x: metres to the right of the player, z: metres behind */
  wreck(x: number, z: number): void;
  escaped(): void;
  /** The run ended without a crash, so call this and not crash(). */
  busted(): void;
  /** side: -1 left rail, 1 right rail */
  scrape(side: number): void;
  setWorld(id: WorldId): void;
  readonly muted: boolean;
  toggleMute(): void;
}
