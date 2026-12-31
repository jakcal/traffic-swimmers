// Where the camera stands: behind the car while driving, circling it in the menu.
import type * as THREE from 'three';
import { CAMERA_BACK, WANTED_BACK } from './world/rules';

export const MENU_FOV = 64;
const SWING = 0.6; // radians to either side
/** Roomy enough for every car, in metres. */
const CAR = { w: 2, h: 2, l: 5 };
const LOOK_AT = 0.5;
const EYE = 2.5;

/** The part of the screen that is free for the car, in pixels from the top. */
export interface Band {
  top: number;
  bottom: number;
}

/** Fits the car between the texts of the menu. Call when the screen or the menu changes. */
export function frameMenu(camera: THREE.PerspectiveCamera, width: number, height: number, band: Band): number {
  const tall = Math.tan((MENU_FOV * Math.PI) / 360);
  const wide = (tall * width) / height;
  // The corner that comes closest to the edge, at full swing.
  const side = (CAR.l * Math.sin(SWING) + CAR.w * Math.cos(SWING)) / 2;
  const near = (CAR.l * Math.cos(SWING) - CAR.w * Math.sin(SWING)) / 2;
  const share = Math.max(0.2, (band.bottom - band.top) / height);
  const distance = Math.max(side / (wide * 0.95), (CAR.h * 0.75) / (tall * share)) + near;

  camera.fov = MENU_FOV;
  camera.aspect = width / height;
  camera.setViewOffset(width, height, 0, height / 2 - (band.top + band.bottom) / 2, width, height);
  return distance;
}

export function placeMenu(camera: THREE.PerspectiveCamera, carX: number, time: number, distance: number): void {
  const a = Math.sin(time * 0.5) * SWING;
  camera.position.set(carX + Math.sin(a) * distance, EYE, Math.cos(a) * distance);
  camera.lookAt(carX, LOOK_AT, 0);
}

const jitter = (amount: number) => (Math.random() - 0.5) * amount;

export function createChase(camera: THREE.PerspectiveCamera) {
  let x = 0;
  let fov = MENU_FOV;
  let shake = 0;
  let back = 0; // 1 while wanted: shows more of the road behind the car

  return {
    shake(amount: number) {
      shake = Math.max(shake, amount);
    },
    /** Calm again for a new run. */
    reset() {
      shake = back = 0;
    },
    update(dt: number, speed: number, carX: number, wanted = false) {
      back += (Number(wanted) - back) * Math.min(1, dt * 1.5);
      x += (carX * 0.8 - x) * Math.min(1, dt * 7);
      fov += (58 + speed * 0.22 + back * 3 - fov) * Math.min(1, dt * 3);
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      shake *= Math.exp(-dt * 4);
      const amount = shake * 0.9 + Math.max(0, speed - 60) * 0.0016;
      camera.position.set(x + jitter(amount), 6.2 + back * 1.2 + jitter(amount), CAMERA_BACK + back * WANTED_BACK);
      camera.lookAt(x * 0.9, 0.6, -11 + back * 4);
    },
  };
}
