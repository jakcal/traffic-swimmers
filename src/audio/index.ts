import type { WorldId } from '../world/rules';
import { load, save } from '../storage';
import type { AudioFrame, GameAudio } from './types';
import { createBank, loopSource, sfxClip, type Bank, type SfxName } from './bank';
import { createEngine, type Engine } from './engine';
import { createMusic, type Music } from './music';
import { createSirens, type Sirens } from './sirens';
import { createTraffic, panOf, type TrafficSound } from './traffic';

const MASTER = 0.9;
const FADE_OUT_MS = 90;
const HORN_GAP = 2.5; // seconds
const PENTATONIC = [0, 2, 4, 7, 9];
const RADIO: readonly SfxName[] = ['radio1', 'radio2', 'radio3']; // one more tone per star

/** Playback rate that climbs one note of the scale per combo step. */
export function comboPitch(combo: number): number {
  const step = Math.min(Math.max(combo, 1), 11) - 1;
  const semitones = Math.floor(step / 5) * 12 + PENTATONIC[step % 5]!;
  return 2 ** ((semitones - 5) / 12);
}

const pickOne = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

interface PlayOptions {
  volume?: number;
  pan?: number;
  rate?: number;
  /** Slide to this rate over the length of the clip. */
  endRate?: number;
  delay?: number;
}

interface Desk {
  ctx: AudioContext;
  master: GainNode;
  effects: GainNode;
  bank: Bank;
  engine: Engine;
  traffic: TrafficSound;
  sirens: Sirens;
  music: Music;
  air: { wind: GainNode; road: GainNode; windSource: AudioBufferSourceNode } | null;
}

export function createAudio(): GameAudio {
  let desk: Desk | null = null;
  let muted = load('muted') === '1';
  let world: WorldId | null = null;
  let mode: AudioFrame['mode'] = 'menu';
  let lastFrame: AudioFrame | null = null;
  let lastHorn = -HORN_GAP;
  let lastResume = 0;
  let running = false;

  function build(): Desk | null {
    if (typeof AudioContext === 'undefined') return null;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    const master = ctx.createGain();
    master.gain.value = 0;
    limiter.connect(master).connect(ctx.destination);
    const effects = ctx.createGain();
    effects.connect(limiter);
    const bank = createBank(ctx);
    const music = createMusic(ctx, bank, limiter);
    if (world) music.setWorld(world);
    bank.get('sfx');
    return {
      ctx, master, effects, bank, music, air: null,
      engine: createEngine(ctx, bank, limiter, (volume, delay) => play(pickOne(['pop0', 'pop1', 'pop2', 'pop3']), { volume: volume * 0.55, delay, rate: 0.85 + Math.random() * 0.3 })),
      traffic: createTraffic(ctx, bank, effects),
      sirens: createSirens(ctx, bank, effects, (pan) => play('ram', { volume: 0.8, pan: pan * 0.7 })),
    };
  }

  const wantsSound = () => !muted && !document.hidden && mode !== 'paused';

  function resume(d: Desk) {
    lastResume = performance.now();
    // Rejected when the phone still holds the audio session, for example during a call.
    d.ctx.resume().catch(() => {});
  }

  /** Fade, then stop the audio clock, so everything continues where it was. */
  function sync() {
    if (!desk) return;
    const d = desk;
    const wanted = wantsSound();
    if (wanted && d.ctx.state !== 'running' && performance.now() - lastResume > 1000) resume(d);
    if (wanted === running) return;
    running = wanted;
    const t = d.ctx.currentTime;
    d.master.gain.cancelScheduledValues(t);
    d.master.gain.setTargetAtTime(wanted ? MASTER : 0, t, 0.02);
    if (wanted) resume(d);
    else setTimeout(() => !running && void d.ctx.suspend().catch(() => {}), FADE_OUT_MS);
  }

  function play(name: SfxName, options: PlayOptions = {}) {
    const { volume = 1, pan = 0, rate = 1, delay = 0, endRate = rate } = options;
    if (!desk || !running) return;
    const { ctx, bank, effects } = desk;
    const buffer = bank.get('sfx');
    if (!buffer || ctx.state !== 'running') return;
    const [start, length] = sfxClip(name);
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(rate, t);
    if (endRate !== rate) source.playbackRate.linearRampToValueAtTime(endRate, t + length);
    const gain = ctx.createGain();
    gain.gain.value = volume;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    source.connect(gain).connect(panner).connect(effects);
    source.start(t, start, length);
    source.addEventListener('ended', () => panner.disconnect());
  }

  function updateAir(d: Desk, speed: number) {
    const buffer = d.bank.get('sfx');
    if (!buffer) return;
    if (!d.air) {
      const make = (name: SfxName) => {
        const source = loopSource(d.ctx, buffer, sfxClip(name));
        const gain = d.ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain).connect(d.effects);
        source.start(0, source.loopStart);
        return { source, gain };
      };
      const wind = make('wind');
      d.air = { wind: wind.gain, windSource: wind.source, road: make('road').gain };
    }
    const pace = Math.min(speed / 90, 1.1);
    const t = d.ctx.currentTime;
    d.air.wind.gain.setTargetAtTime(0.32 * pace ** 2, t, 0.15);
    d.air.windSource.playbackRate.setTargetAtTime(0.7 + 0.6 * pace, t, 0.15);
    d.air.road.gain.setTargetAtTime(0.4 * pace, t, 0.15);
  }

  function horn(side: number) {
    if (!desk || desk.ctx.currentTime - lastHorn < HORN_GAP || Math.random() > 0.35) return;
    lastHorn = desk.ctx.currentTime;
    const beside = lastFrame?.traffic.find((c) => Math.abs(c.z) < 10 && Math.sign(c.x - lastFrame!.playerX) === side);
    const name: SfxName = beside?.type === 'truck' ? 'truckHorn' : pickOne(['horn0', 'horn1', 'horn2']);
    // Falls in pitch, as the car is already behind you.
    play(name, { volume: 0.4, pan: side * 0.7, endRate: 0.9, delay: 0.12 + Math.random() * 0.2 });
  }

  function unlock() {
    if (muted) return;
    desk ??= build();
    if (!desk) return;
    if (wantsSound() && desk.ctx.state !== 'running') resume(desk);
    sync();
  }

  document.addEventListener('visibilitychange', sync);

  return {
    unlock,
    update(frame, dt) {
      mode = frame.mode;
      lastFrame = frame;
      sync();
      if (!desk || !running) return;
      desk.engine.update(frame, dt);
      desk.music.update(frame.mode, frame.combo, frame.mode === 'play' ? frame.police.stars : 0);
      if (frame.mode === 'play') {
        desk.traffic.update(frame);
        desk.sirens.update(frame, dt);
      } else {
        desk.traffic.silence();
        desk.sirens.silence();
      }
      updateAir(desk, frame.mode === 'play' ? frame.speed : 0);
    },
    setWorld(id) {
      world = id;
      desk?.music.setWorld(id);
    },
    steer() {
      play(pickOne(['squeal0', 'squeal1', 'squeal2']), { volume: 0.13 + Math.random() * 0.05, rate: 0.9 + Math.random() * 0.25 });
    },
    nearMiss(combo, side) {
      play('chime', { volume: 0.4, rate: comboPitch(combo) });
      play('carPass0', { volume: 0.45, rate: 1.7, pan: panOf(side * 3) });
      horn(side);
    },
    level() {
      play('levelUp', { volume: 0.55 });
    },
    crash() {
      play('crash', { volume: 1.1 });
    },
    wanted(stars) {
      play(RADIO[Math.min(Math.max(stars, 1), 3) - 1]!, { volume: 0.9, pan: -0.2 });
    },
    roadblock(side) {
      play('warning', { volume: 0.8, pan: side * 0.6 });
    },
    nitro() {
      play('levelUp', { volume: 0.5, rate: 1.35 });
      play('carPass1', { volume: 0.7, rate: 0.7, endRate: 1.6 });
    },
    smash(x) {
      play('ram', { volume: 0.9, rate: 0.85 + Math.random() * 0.3, pan: panOf(x) });
    },
    wreck(x, z) {
      play('wreck', { volume: 1 / (1 + Math.hypot(x, z) / 30), pan: panOf(x) });
      play('chime', { volume: 0.4, rate: comboPitch(6), delay: 0.25 });
      play('chime', { volume: 0.4, rate: comboPitch(9), delay: 0.38 });
    },
    escaped() {
      play('escaped', { volume: 0.55, delay: 0.1 });
    },
    busted() {
      play('busted', { volume: 0.75 });
    },
    scrape(side) {
      play('scrape', { volume: 0.7, rate: 0.92 + Math.random() * 0.16, pan: side * 0.75 });
    },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      save('muted', muted ? '1' : '0');
      if (muted) sync();
      else unlock();
    },
  };
}
