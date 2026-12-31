// Colours, light and weather of every world. Pure data; the stage blends between them.
import type { WorldId } from './rules';

export interface Look {
  // Colours
  /** Also the colour of the horizon. */
  fog: string;
  skyMid: string;
  skyTop: string;
  lightSky: string;
  lightGround: string;
  sun: string;
  disc: string;
  road: string;
  tracks: string;
  shoulder: string;
  line: string;
  /** Snowflakes or sand in the air. */
  flake: string;
  // Numbers
  /** Degrees above the horizon that stay in fog colour. Hides scenery that appears far away. */
  haze: number;
  ambient: number;
  sunlight: number;
  /** Direction the light comes from. Kept behind the camera so the backs of cars are lit. */
  sunX: number;
  sunY: number;
  sunZ: number;
  /** Strength of reflections in the player's paint. */
  shine: number;
  discSize: number;
  discOpacity: number;
  /** Degrees to the right of straight ahead, and above the horizon. */
  discTurn: number;
  discUp: number;
  stars: number;
  /** Car lights: glow behind cars and the pool in front of the player. */
  lamps: number;
  beam: number;
  /** 0 dry, 1 mirror. */
  wet: number;
  rain: number;
  flakes: number;
  flakeSize: number;
  /** Metres per second, downwards and sideways. */
  fall: number;
  wind: number;
  /** Snow or sand creeping over the road. */
  drift: number;
}

export const LOOKS: Record<WorldId, Look> = {
  coast: {
    fog: '#f4a57c', skyMid: '#cf6a8c', skyTop: '#47408a',
    lightSky: '#ffd6c2', lightGround: '#8a6078', sun: '#ffd9a0', disc: '#fff2c8',
    road: '#46424f', tracks: '#3a3744', shoulder: '#7a6a72', line: '#f7ecdc', flake: '#ffffff',
    haze: 4, ambient: 2, sunlight: 2.5, sunX: -7, sunY: 8, sunZ: 5, shine: 0.6,
    discSize: 78, discOpacity: 1, discTurn: -4, discUp: 6.5, stars: 0,
    lamps: 0, beam: 0, wet: 0, rain: 0, flakes: 0, flakeSize: 0.1, fall: 1, wind: 0, drift: 0,
  },
  city: {
    fog: '#3d2358', skyMid: '#211c50', skyTop: '#0b0e2c',
    lightSky: '#8c86d8', lightGround: '#5a3a78', sun: '#ffd0a4', disc: '#e8ecff',
    road: '#1d1d2e', tracks: '#161624', shoulder: '#2c2a42', line: '#e9e6ff', flake: '#ffffff',
    haze: 8.5, ambient: 2.2, sunlight: 2.3, sunX: 2, sunY: 6, sunZ: 9, shine: 0.85,
    discSize: 34, discOpacity: 0.95, discTurn: 9, discUp: 17, stars: 0.9,
    lamps: 1, beam: 0.42, wet: 0.42, rain: 0, flakes: 0, flakeSize: 0.1, fall: 1, wind: 0, drift: 0,
  },
  desert: {
    fog: '#f5d5a0', skyMid: '#93c8d4', skyTop: '#2f86c6',
    lightSky: '#fff1d6', lightGround: '#c98f5c', sun: '#fff3d0', disc: '#ffffff',
    road: '#5c5654', tracks: '#4d4847', shoulder: '#c79a68', line: '#fff4dc', flake: '#e8b678',
    haze: 5, ambient: 2.1, sunlight: 3, sunX: 5, sunY: 10, sunZ: 4, shine: 0.7,
    discSize: 40, discOpacity: 1, discTurn: 10, discUp: 17, stars: 0,
    lamps: 0, beam: 0, wet: 0, rain: 0, flakes: 0.12, flakeSize: 0.09, fall: 0.6, wind: 4, drift: 0.12,
  },
  mountain: {
    fog: '#93a5ab', skyMid: '#6e838f', skyTop: '#435566',
    lightSky: '#c4d6de', lightGround: '#56645e', sun: '#dce8ee', disc: '#ffffff',
    road: '#30363d', tracks: '#272c33', shoulder: '#4a5154', line: '#eef3f2', flake: '#ffffff',
    haze: 6.6, ambient: 2.3, sunlight: 1.3, sunX: -3, sunY: 9, sunZ: 5, shine: 0.75,
    discSize: 60, discOpacity: 0, discTurn: 0, discUp: 12, stars: 0,
    lamps: 0.75, beam: 0.2, wet: 0.55, rain: 0.5, flakes: 0, flakeSize: 0.1, fall: 20, wind: 1, drift: 0,
  },
  snow: {
    fog: '#cbdaea', skyMid: '#8fb2da', skyTop: '#4273b2',
    lightSky: '#e2eeff', lightGround: '#8b9cc0', sun: '#ffe7cf', disc: '#fff4e2',
    road: '#8794a8', tracks: '#5a6476', shoulder: '#cdd8e6', line: '#ffc64a', flake: '#ffffff',
    haze: 4.5, ambient: 2.1, sunlight: 1.7, sunX: -6, sunY: 7, sunZ: 5, shine: 0.7,
    discSize: 52, discOpacity: 0.9, discTurn: -9, discUp: 15, stars: 0,
    lamps: 0.35, beam: 0, wet: 0, rain: 0, flakes: 0.95, flakeSize: 0.15, fall: 4, wind: 2.5, drift: 0.35,
  },
};

/** What changes at full storm. */
export const STORMS: Partial<Record<WorldId, Partial<Look>>> = {
  desert: {
    fog: '#c98d52', skyMid: '#b97d49', skyTop: '#94643f',
    lightSky: '#e8b47c', lightGround: '#a06a40', sun: '#ffcf95', road: '#6f5c4c', shoulder: '#bd8a58',
    haze: 9, ambient: 2.2, sunlight: 1.2, discOpacity: 0.35, lamps: 0.8, flakes: 0.8, flakeSize: 0.13, wind: 16, drift: 0.7,
  },
  snow: {
    fog: '#d3dde8', skyMid: '#b5c6da', skyTop: '#7e9cc0',
    haze: 9, sunlight: 0.9, discOpacity: 0, lamps: 0.8, flakes: 1, flakeSize: 0.2, wind: 11, drift: 0.8,
  },
};
