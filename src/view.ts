// Everything three.js: renderer, cars, camera. Reads the sim, never changes it.
import * as THREE from 'three';
import { createChase, frameMenu, MENU_FOV, placeMenu } from './cameras';
import type { Band } from './cameras';
import type { Car } from './cars/cars';
import { makeCar } from './cars/models';
import type { CarModel } from './cars/models';
import { createNitroView } from './nitro';
import { createParticles } from './particles';
import { createPoliceView } from './police/view';
import { createQuality } from './quality';
import { TUNE } from './sim';
import type { Sim, TrafficCar } from './sim';
import { createTrafficModels } from './traffic';
import { createWorld } from './world';
import { softSpot } from './world/textures';

const SCRAPE_SECONDS = 0.7;

export interface Crash {
  t: number;
  /** Which way the player is thrown. */
  side: number;
  /** Speed at the moment of the crash. */
  speed: number;
  hit: TrafficCar;
}

/** Points at a chaser that is outside the picture. */
export interface ChaserMark {
  shown: boolean;
  /** 0 = left edge of the screen, 1 = right edge. */
  x: number;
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
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const police = createPoliceView(scene, calm);
  const sparks = createParticles(scene, { count: 48, color: '#ffc46b', map: softSpot(), bright: true, gravity: 14, stretch: 6 });
  const nitro = createNitroView(scene);
  const marks: ChaserMark[] = [0, 1].map(() => ({ shown: false, x: 0.5 }));
  const point = new THREE.Vector3();
  const chase = createChase(camera);
  let player = addPlayer(firstCar);
  let width = 9;
  let height = 16;
  let band: Band | null = null; // set while the menu is open
  let menuDistance = 8;
  let time = 0;
  let scrapeSide = 0; // 0: not touching the rail
  let scrapeTime = 0;
  let turn = 0;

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

  /** The sim moves the car to the rail and back; this adds sparks and returns how far it is shaken. */
  function drawScrape(dt: number, speed: number): number {
    if (!scrapeSide) return 0;
    scrapeTime += dt;
    if (scrapeTime > SCRAPE_SECONDS) scrapeSide = 0;
    if (TUNE.railX - s.car.w / 2 - Math.abs(s.x) < 0.9) {
      for (let i = 0; i < 5; i++) {
        sparks.emit(
          scrapeSide * TUNE.railX, 0.55 + Math.random() * 0.2, 1.6 - Math.random() * 3,
          -scrapeSide * (1 + Math.random() * 6), 1.5 + Math.random() * 4, speed * (0.25 + Math.random() * 0.3),
          0.1 + Math.random() * 0.08, 0.25 + Math.random() * 0.3,
        );
      }
    }
    return calm ? 0 : Math.sin(scrapeTime * 65) * 0.045 * Math.exp(-scrapeTime * 6);
  }

  function markChasers() {
    let n = 0;
    for (const c of s.police.chasers) {
      const mark = marks[n];
      if (!mark || c.state === 'wrecked' || c.state === 'leaving') continue;
      n++;
      point.set(c.x, 1.5, c.z - 1); // its light bar
      const behindCamera = point.z > camera.position.z - 1;
      point.project(camera);
      mark.shown = !band && (behindCamera || point.y < -0.96 || Math.abs(point.x) > 1);
      point.set(c.x, 0, 5).project(camera); // the lane, next to the player's car
      mark.x = THREE.MathUtils.clamp((point.x + 1) / 2, 0.08, 0.92);
    }
    for (; n < marks.length; n++) marks[n]!.shown = false;
  }

  function drawPlayer(dt: number, speed: number, crash: Crash | null) {
    const { chassis, wheels, wheelRadius } = player.userData;
    for (const w of wheels) {
      w.spin.rotation.x = (w.spin.rotation.x - (speed * dt) / wheelRadius) % (Math.PI * 2);
      if (w.steer) w.hub.rotation.y = crash ? 0.4 : -s.vx * 0.012;
    }
    if (crash) {
      scrapeSide = 0;
      const k = 1 - Math.exp(-crash.t * 3);
      player.position.set(s.x + crash.side * k * 1.4, Math.sin(Math.min(1, crash.t * 2) * Math.PI) * 0.9, 0);
      player.rotation.y = crash.side * k * 2.4;
      chassis.rotation.set(0, 0, crash.side * k * 0.12);
      traffic.spin(crash.hit, -crash.side * k * 0.7);
      return;
    }
    const jiggle = drawScrape(dt, speed);
    // The rail throws the car around within one frame, so its nose follows a little later.
    turn += (s.vx * -0.013 - turn) * (scrapeSide ? Math.min(1, dt * 18) : 1);
    player.position.set(s.x, 0, 0);
    player.rotation.y = turn + jiggle;
    const pitch = sim.input.brake ? -0.035 : sim.input.gas ? 0.022 : 0;
    chassis.rotation.x += (pitch - chassis.rotation.x) * Math.min(1, dt * 8);
    chassis.rotation.z += (s.vx * 0.006 - chassis.rotation.z) * Math.min(1, dt * 14) + jiggle * 0.5;
  }

  return {
    world,
    shake: chase.shake,
    /** For the HUD. The same objects every frame. */
    marks: marks as readonly Readonly<ChaserMark>[],
    /** The car bumps into the rail on this side: -1 left, 1 right. */
    scrape(side: number) {
      scrapeSide = side;
      scrapeTime = 0;
      chase.shake(0.2);
    },
    /** A car is knocked away, x metres to the right of the player. */
    smash(x: number) {
      chase.shake(0.3);
      for (let i = 0; i < 14; i++) {
        sparks.emit(
          s.x + x * 0.5, 0.7, -s.car.l / 2, (Math.random() - 0.5) * 14, 2 + Math.random() * 6, Math.random() * 14,
          0.14 + Math.random() * 0.1, 0.3 + Math.random() * 0.3,
        );
      }
    },
    /** Forgets the effects of the last run. */
    reset() {
      scrapeSide = turn = 0;
      sparks.clear();
      nitro.clear();
      police.clear();
      chase.reset();
      for (const mark of marks) mark.shown = false;
    },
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
    /** Returns true in the frame in which the player is rammed. */
    update(dt: number, speed: number, crash: Crash | null): boolean {
      time += dt;
      world.update(dt, speed, s.x, s);
      traffic.update(s, time);
      drawPlayer(dt, speed, crash);
      sparks.update(dt);
      nitro.update(s, dt, time);
      const rammed = police.update(s, dt, time, speed);
      if (rammed) chase.shake(0.35);
      if (band) placeMenu(camera, s.x, time, menuDistance);
      else chase.update(dt, speed, s.x, s.police.stars > 0);
      camera.updateMatrixWorld();
      markChasers();
      renderer.render(scene, camera);
      return rammed;
    },
  };
}
