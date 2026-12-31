// What the police rules expose to the visuals and the sound.

export interface Chaser {
  id: number;
  x: number;
  /** Player is at z = 0; chasers come from behind, so z is mostly positive. */
  z: number;
  lane: number;
  /** aim: shown clearly before every ram, so the player can react. */
  state: 'chase' | 'aim' | 'ram' | 'wrecked' | 'leaving';
  /** Side of the player it is ramming towards: -1 left, 1 right, 0 none. */
  side: number;
}

export interface Roadblock {
  id: number;
  z: number;
  openLane: number;
}

export interface PoliceState {
  /** 0 = not wanted, 1 to 3 = chased. */
  stars: number;
  /** 0 to 1: progress towards the next star. */
  heat: number;
  /** 0 to 1: the run ends as busted at 1. */
  bust: number;
  chasers: Chaser[];
  roadblock: Roadblock | null;
  /** Totals of this run. */
  wrecks: number;
  escapes: number;
}

/** Extra events on top of the existing SimEvent union. */
export type PoliceEvent =
  | [name: 'wanted', stars: number]
  | [name: 'wreck', data: { points: number; x: number; z: number }]
  | [name: 'escaped', data: { points: number }]
  | [name: 'roadblock', openLane: number]
  | [name: 'busted', data: null]
  /** Swiped towards the rail while already in the outside lane. */
  | [name: 'scrape', side: number];
