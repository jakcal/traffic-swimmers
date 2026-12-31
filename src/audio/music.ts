import type { WorldId } from '../world/rules';
import type { AudioFrame } from './types';
import { asClip, loopSource, type Bank } from './bank';
import clips from './clips.json';

const FADE = 2.5; // seconds between two worlds
const FULL_COMBO = 8;

/** Volume and low-pass for the music: it opens up as the combo grows. */
export function musicMix(mode: AudioFrame['mode'], combo: number): { volume: number; cutoff: number } {
  if (mode === 'crash') return { volume: 0.3, cutoff: 280 };
  if (mode === 'over') return { volume: 0.3, cutoff: 700 };
  if (mode !== 'play') return { volume: 0.28, cutoff: 5000 };
  const heat = Math.min(combo, FULL_COMBO) / FULL_COMBO;
  return { volume: 0.42 + 0.2 * heat, cutoff: 4200 * (18000 / 4200) ** heat };
}

export interface Music {
  setWorld(id: WorldId): void;
  update(mode: AudioFrame['mode'], combo: number): void;
}

export function createMusic(ctx: AudioContext, bank: Bank, out: AudioNode): Music {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.5;
  filter.frequency.value = 5000;
  const volume = ctx.createGain();
  volume.gain.value = 0;
  filter.connect(volume).connect(out);

  let wanted: WorldId | null = null;
  let playing: { id: WorldId; source: AudioBufferSourceNode; gain: GainNode } | null = null;

  function play(id: WorldId, buffer: AudioBuffer) {
    const t = ctx.currentTime;
    const fade = playing ? FADE : 0.8;
    if (playing) {
      const old = playing;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, FADE / 4);
      old.source.stop(t + FADE * 1.5);
      old.source.addEventListener('ended', () => {
        old.gain.disconnect();
        if (wanted !== old.id && playing?.id !== old.id) bank.release(`music-${old.id}`);
      });
    }
    const source = loopSource(ctx, buffer, asClip(clips.music[id]));
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, t, fade / 4);
    source.connect(gain).connect(filter);
    source.start(0, source.loopStart);
    playing = { id, source, gain };
  }

  return {
    setWorld(id) {
      // A track that never started has no end to release it.
      if (wanted && wanted !== id && wanted !== playing?.id) bank.release(`music-${wanted}`);
      wanted = id;
    },
    update(mode, combo) {
      if (wanted && playing?.id !== wanted) {
        const buffer = bank.get(`music-${wanted}`);
        if (buffer) play(wanted, buffer);
      }
      const mix = musicMix(mode, combo);
      const t = ctx.currentTime;
      const speed = mode === 'crash' ? 0.06 : 0.35;
      volume.gain.setTargetAtTime(mix.volume, t, speed);
      filter.frequency.setTargetAtTime(mix.cutoff, t, speed);
    },
  };
}
