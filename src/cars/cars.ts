export type CarId =
  | 'gti' | 'm3e46' | 'm3gtr' | 'm4' | 'p911' | 'r34'
  | 'gtr' | 'supra' | 'rs6' | 'f40' | 'huracan' | 'g63';

/** Traffic shapes. Their collision sizes live in the sim. */
export type TrafficId = 'sedan' | 'van' | 'truck';

/** A player car. Its shape lives in models.ts under the same id. */
export interface Car {
  id: CarId;
  name: string;
  /** Default colour. */
  paint: string;
  /** Metres, also the hitbox. */
  w: number;
  l: number;
  /** Cruise speed multiplier. */
  top: number;
  /** Extra m/s on gas. */
  boost: number;
  /** m/s² */
  accel: number;
  /** Sideways m/s in a lane change. */
  grip: number;
}

export const CARS: readonly Car[] = [
  { id: 'gti', name: 'Golf GTI', paint: '#eceae4', w: 1.79, l: 4.28, top: 0.93, boost: 15, accel: 13, grip: 21 },
  { id: 'm3e46', name: 'BMW M3 E46', paint: '#1f86dc', w: 1.78, l: 4.49, top: 0.97, boost: 17, accel: 15, grip: 23 },
  { id: 'm3gtr', name: 'BMW M3 GTR E46', paint: '#c8cdd3', w: 1.9, l: 4.52, top: 1.05, boost: 22, accel: 19, grip: 25 },
  { id: 'm4', name: 'BMW M4', paint: '#ffd60a', w: 1.89, l: 4.79, top: 1, boost: 19, accel: 16, grip: 21 },
  { id: 'p911', name: 'Porsche 911 GT3', paint: '#c2185b', w: 1.85, l: 4.57, top: 1.02, boost: 19, accel: 17, grip: 25 },
  { id: 'r34', name: 'Nissan Skyline R34', paint: '#1d46c4', w: 1.79, l: 4.6, top: 0.99, boost: 20, accel: 17, grip: 22 },
  { id: 'gtr', name: 'Nissan GT-R R35', paint: '#5a2d91', w: 1.9, l: 4.71, top: 1.03, boost: 21, accel: 20, grip: 20 },
  { id: 'supra', name: 'Toyota Supra MK4', paint: '#ff6a13', w: 1.81, l: 4.52, top: 1.01, boost: 24, accel: 16, grip: 20 },
  { id: 'rs6', name: 'Audi RS6 Avant', paint: '#8b9196', w: 1.95, l: 4.99, top: 1, boost: 20, accel: 18, grip: 19 },
  { id: 'f40', name: 'Ferrari F40', paint: '#e0141c', w: 1.97, l: 4.36, top: 1.07, boost: 23, accel: 18, grip: 22 },
  { id: 'huracan', name: 'Lamborghini Huracán', paint: '#6fd02a', w: 1.93, l: 4.52, top: 1.08, boost: 24, accel: 19, grip: 23 },
  { id: 'g63', name: 'Mercedes G 63', paint: '#5b6b3f', w: 1.98, l: 4.87, top: 0.95, boost: 17, accel: 14, grip: 17 },
];
