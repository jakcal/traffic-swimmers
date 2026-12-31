import type { AudioFrame } from './types';
import { asClip, loopSource, type Bank, type EngineId } from './bank';
import clips from './clips.json';
import { createGearbox, loopWeights, REV_POINTS } from './gearbox';

/** volume: loudness in the mix. pops: how much the exhaust cracks, 0 to 1. */
export const VOICES: Record<EngineId, { volume: number; pops: number }> = {
  gti: { volume: 0.9, pops: 0.7 },
  m3e46: { volume: 1, pops: 0.4 },
  m3gtr: { volume: 1.1, pops: 1 },
  m4: { volume: 1, pops: 0.9 },
  p911: { volume: 1, pops: 0.5 },
  r34: { volume: 0.95, pops: 0.7 },
  gtr: { volume: 0.95, pops: 0.6 },
  supra: { volume: 1, pops: 0.8 },
  rs6: { volume: 0.95, pops: 0.9 },
  f40: { volume: 1.05, pops: 1 },
  huracan: { volume: 1.05, pops: 0.8 },
  g63: { volume: 1, pops: 0.8 },
};
const isEngineId = (id: string): id is EngineId => id in VOICES;

interface Voice {
  id: EngineId;
  out: GainNode;
  loops: { source: AudioBufferSourceNode; gain: GainNode; point: number; onGas: boolean }[];
}

export interface Engine {
  update(frame: AudioFrame, dt: number): void;
}

export function createEngine(ctx: AudioContext, bank: Bank, out: AudioNode, pop: (volume: number, delay: number) => void): Engine {
  const box = createGearbox();
  let voice: Voice | null = null;
  let wantedId: EngineId | null = null;
  let driving = false;
  let load = 0;
  let usualLoad = 0; // what the ear got used to
  let wasGas = false;

  function start(id: EngineId, buffer: AudioBuffer): Voice {
    const sound = clips.engines[id];
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    const make = (onGas: boolean) => (onGas ? sound.on : sound.off).map((clip, point) => {
      const source = loopSource(ctx, buffer, asClip(clip));
      const level = ctx.createGain();
      level.gain.value = 0;
      source.connect(level).connect(gain);
      source.start(0, source.loopStart);
      return { source, gain: level, point, onGas };
    });
    return { id, out: gain, loops: [...make(true), ...make(false)] };
  }

  function stop(old: Voice) {
    old.out.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    for (const { source } of old.loops) source.stop(ctx.currentTime + 0.3);
    old.loops[0]?.source.addEventListener('ended', () => old.out.disconnect());
  }

  function liftOff(pops: number) {
    if (box.revs < 0.55) return;
    const count = Math.round(Math.random() * 3 * pops + pops);
    for (let i = 0; i < count; i++) pop((0.5 + Math.random() * 0.5) * pops, 0.06 + i * 0.09 + Math.random() * 0.08);
  }

  return {
    update(frame, dt) {
      const id = isEngineId(frame.carId) ? frame.carId : 'm4';
      const drive = frame.mode === 'play';
      if (drive || frame.mode === 'menu') {
        if (wantedId && wantedId !== id) bank.release(`engine-${wantedId}`);
        wantedId = id;
        const buffer = bank.get(`engine-${id}`);
        if (voice && voice.id !== id) {
          stop(voice);
          voice = null;
        }
        if (buffer && !voice && drive) voice = start(id, buffer);
      }
      const t = ctx.currentTime;
      if (!drive) {
        // A crash kills the engine at once.
        if (driving) voice?.out.gain.setTargetAtTime(0, t, 0.05);
        driving = false;
        return;
      }
      if (!driving) box.reset(frame.speed);
      driving = true;

      const gas = frame.gas && !frame.brake;
      const pops = VOICES[id].pops;
      const shift = box.step(frame.speed, gas, dt);
      if (shift === 'up' && gas && Math.random() < pops) pop(0.6 * pops, 0.05);
      if (wasGas && !gas) liftOff(pops);
      wasGas = gas;

      const wanted = gas ? 1 : frame.brake ? 0 : 0.35;
      load += (wanted - load) * (1 - Math.exp(-dt / 0.07));
      usualLoad += (load - usualLoad) * (1 - Math.exp(-dt / 5));
      if (!voice) return;

      const fresh = Math.max(0, load - usualLoad);
      const clutch = box.shifting ? 0.3 : 1;
      const volume = (0.3 + 0.19 * load + 0.2 * fresh) * (0.75 + 0.35 * box.revs) * VOICES[id].volume;
      voice.out.gain.setTargetAtTime(volume * (box.shifting ? 0.6 : 1), t, 0.025);
      const weights = loopWeights(box.revs);
      const on = Math.sin((load * clutch * Math.PI) / 2);
      const off = Math.cos((load * clutch * Math.PI) / 2);
      for (const { source, gain, point, onGas } of voice.loops) {
        source.playbackRate.setTargetAtTime(box.revs / REV_POINTS[point]!, t, 0.015);
        gain.gain.setTargetAtTime(weights[point]! * (onGas ? on : off), t, 0.02);
      }
    },
  };
}
