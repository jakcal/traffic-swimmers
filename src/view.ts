// Everything three.js: renderer, cars, camera. Reads the sim, never changes it.
import * as THREE from 'three';
import { createChase, frameMenu, MENU_FOV, placeMenu } from './cameras';
import type { Band } from './cameras';
import type { Car } from './cars/cars';
import { makeCar } from './cars/models';
import type { CarModel } from './cars/models';
import { createQuality } from './quality';
import type { Sim, TrafficCar } from './sim';
import { createTrafficModels } from './traffic';
import { createWorld } from './world';

export interface Crash {
  t: number;
  /** Which way the player is thrown. */
  side: number;
  /** Speed at the moment of the crash. */
  speed: number;
  hit: TrafficCar;
}

export function createView(canvas: HTMLElement, frame: HTMLElement, sim: Sim, firstCar: Car) {
  const s = sim.state;
  const renderer = new THREE.WebGLRenderer({ canvas: canvas as HTMLCanvasElement, antialias: true });
  const quality = createQuality(Math.min(devicePixelRatio, 2));
  renderer.setPixelRatio(quality.ratio);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(MENU_FOV, 9 / 16, 1, 500);
  const world = createWorld(scene, renderer);
  const traffic = createTrafficModels(scene);
  const chase = createChase(camera);
  let player = addPlayer(firstCar);
  let width = 9;
  let height = 16;
  let band: Band | null = null; // set while the menu is open
  let menuDistance = 8;
  let time = 0;

  // Shaders of the cars, also of the blinkers that are still off.
  traffic.update(s, 0);
  renderer.compile(scene, camera);

  function addPlayer(car: Car): CarModel {
    const model = makeCar(car.id, car.paint, car, { detailed: true });
    scene.add(model);
    return model;
  }

  function frameShot() {
    if (band) menuDistance = frameMenu(camera, width, height, band);
    else {
      camera.aspect = width / height;
      camera.clearViewOffset(); // also updates the projection
    }
  }

  new ResizeObserver(() => {
    if (!frame.clientWidth || !frame.clientHeight) return;
    width = frame.clientWidth;
    height = frame.clientHeight;
    renderer.setSize(width, height, false);
    frameShot();
    renderer.render(scene, camera); // resizing clears the picture, also while paused
  }).observe(frame);
  // After a loss of the graphics context, which may happen while paused.
  renderer.domElement.addEventListener('webglcontextrestored', () => renderer.render(scene, camera));

  function drawPlayer(dt: number, speed: number, crash: Crash | null) {
    const { chassis, wheels, wheelRadius } = player.userData;
    for (const w of wheels) {
      w.spin.rotation.x = (w.spin.rotation.x - (speed * dt) / wheelRadius) % (Math.PI * 2);
      if (w.steer) w.hub.rotation.y = crash ? 0.4 : -s.vx * 0.012;
    }
    if (crash) {
      const k = 1 - Math.exp(-crash.t * 3);
      player.position.set(s.x + crash.side * k * 1.4, Math.sin(Math.min(1, crash.t * 2) * Math.PI) * 0.9, 0);
      player.rotation.y = crash.side * k * 2.4;
      chassis.rotation.set(0, 0, crash.side * k * 0.12);
      traffic.spin(crash.hit, -crash.side * k * 0.7);
      return;
    }
    player.position.set(s.x, 0, 0);
    player.rotation.y = -s.vx * 0.013;
    const pitch = sim.input.brake ? -0.035 : sim.input.gas ? 0.022 : 0;
    chassis.rotation.x += (pitch - chassis.rotation.x) * Math.min(1, dt * 8);
    chassis.rotation.z += (s.vx * 0.006 - chassis.rotation.z) * Math.min(1, dt * 14);
  }

  return {
    world,
    shake: chase.shake,
    setCar(car: Car) {
      scene.remove(player); // its shape stays cached: 12 cars take about 6 MB
      player = addPlayer(car);
    },
    /** Menu shot between these edges, or null for the driving camera. */
    setMenuBand(next: Band | null) {
      band = next;
      frameShot();
    },
    /** Lowers the resolution if frames stay slow. */
    watchSpeed(ms: number) {
      if (quality.sample(ms)) renderer.setPixelRatio(quality.ratio);
    },
    update(dt: number, speed: number, crash: Crash | null) {
      time += dt;
      world.update(dt, speed, s.x, s);
      traffic.update(s, time);
      drawPlayer(dt, speed, crash);
      if (band) placeMenu(camera, s.x, time, menuDistance);
      else chase.update(dt, speed, s.x);
      renderer.render(scene, camera);
    },
  };
}
