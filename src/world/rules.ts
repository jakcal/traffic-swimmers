// Which world belongs to which level, and how it changes the driving.
// Pure data: shared by the rules (sim), the visuals and the sound.
export type WorldId = 'coast' | 'city' | 'desert' | 'mountain' | 'snow';

export interface WorldRules {
  id: WorldId;
  name: string;
  /** First level that plays in this world. */
  fromLevel: number;
}

export const WORLDS: readonly WorldRules[] = [{ id: 'coast', name: 'Sunset Coast', fromLevel: 1 }];

export function worldForLevel(level: number): WorldRules {
  return WORLDS.findLast((w) => level >= w.fromLevel) ?? WORLDS[0]!;
}
