// Which world belongs to which level, and how it changes the driving.
// Pure data: shared by the rules (sim), the visuals and the sound.
export type WorldId = 'coast' | 'city' | 'desert' | 'mountain' | 'snow';

export const LEVEL_METRES = 1000;
export const LEVELS_PER_WORLD = 3;
/** Metres from the gameplay camera to the player's car. */
export const CAMERA_BACK = 11;
/** And this much further back while wanted. */
export const WANTED_BACK = 2.5;

/** Fog, in metres from the camera: clear up to `near`, solid from `far`. */
export interface FogRange {
  near: number;
  far: number;
}

export interface WorldRules {
  id: WorldId;
  name: string;
  /** First level that plays in this world. */
  fromLevel: number;
  /** Multiplies the car's sideways speed in a lane change. */
  grip: number;
  /** Above 1: fuller rows, closer together. */
  density: number;
  /** Shares of all traffic; the rest are sedans. */
  trucks: number;
  vans: number;
  fog: FogRange;
  /** Weather that shortens the view for a while. */
  storm?: {
    fog: FogRange;
    /** Start and end, in metres since entering the world. */
    spans: readonly (readonly [number, number])[];
  };
}

export const WORLDS: readonly WorldRules[] = [
  {
    id: 'coast', name: 'Sunset Coast', fromLevel: 1,
    grip: 1, density: 1, trucks: 0.14, vans: 0.18, fog: { near: 70, far: 240 },
  },
  {
    id: 'city', name: 'Neon City', fromLevel: 4,
    grip: 1, density: 1.3, trucks: 0.08, vans: 0.22, fog: { near: 60, far: 230 },
  },
  {
    id: 'desert', name: 'Desert Highway', fromLevel: 7,
    grip: 1, density: 1, trucks: 0.42, vans: 0.12, fog: { near: 90, far: 260 },
    storm: { fog: { near: 24, far: 146 }, spans: [[450, 1250], [1800, 2600]] },
  },
  {
    id: 'mountain', name: 'Mountain Rain', fromLevel: 10,
    grip: 0.78, density: 1, trucks: 0.2, vans: 0.2, fog: { near: 40, far: 200 },
  },
  {
    id: 'snow', name: 'Snow Pass', fromLevel: 13,
    grip: 0.62, density: 1.15, trucks: 0.28, vans: 0.24, fog: { near: 46, far: 200 },
    storm: { fog: { near: 26, far: 150 }, spans: [[1100, 1900]] },
  },
];

/** After the last world they start over, every LEVELS_PER_WORLD levels. */
export function worldForLevel(level: number): WorldRules {
  const visit = Math.floor((Math.max(1, level) - 1) / LEVELS_PER_WORLD);
  return WORLDS[visit % WORLDS.length]!;
}

export const levelAt = (metres: number): number => 1 + Math.floor(metres / LEVEL_METRES);

const STORM_RAMP = 220; // metres to build up and to die down

/** Storm strength from 0 to 1 at a position on the level scale. */
export function stormAt(metres: number): number {
  const spans = worldForLevel(levelAt(metres)).storm?.spans ?? [];
  const inWorld = metres % (LEVELS_PER_WORLD * LEVEL_METRES);
  let strength = 0;
  for (const [from, to] of spans) {
    strength = Math.max(strength, Math.min(1, (inWorld - from) / STORM_RAMP, (to - inWorld) / STORM_RAMP));
  }
  return strength * strength * (3 - 2 * strength);
}

export function fogAt(world: WorldRules, storm: number): FogRange {
  const bad = world.storm?.fog ?? world.fog;
  return {
    near: world.fog.near + (bad.near - world.fog.near) * storm,
    far: world.fog.far + (bad.far - world.fog.far) * storm,
  };
}

/** Metres ahead of the player where a car still keeps 30% of its contrast. */
export function viewAhead({ near, far }: FogRange): number {
  return near + (far - near) * 0.63 - CAMERA_BACK;
}
