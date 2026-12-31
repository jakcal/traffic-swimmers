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
  setWorld(id: WorldId): void;
  readonly muted: boolean;
  toggleMute(): void;
}
