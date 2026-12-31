import type { WorldId } from '../world/rules';
import type { AudioFrame } from './types';
import { asClip, loopSource, sfxClip, type Bank } from './bank';
import clips from './clips.json';

const FADE = 2.5; // seconds between two worlds
const FULL_COMBO = 8;
const FASTER = 0.012; // per star

/** Volume and low-pass for the music: it opens up as the combo grows, and while wanted. */
export function musicMix(mode: AudioFrame['mode'], combo: number, stars = 0): { volume: number; cutoff: number } {
  if (mode === 'crash') return { volume: 0.3, cutoff: 280 };
  if (mode === 'over') return { volume: 0.3, cutoff: 700 };
  if (mode !== 'play') return { volume: 0.28, cutoff: 5000 };
  const heat = Math.max(Math.min(combo, FULL_COMBO) / FULL_COMBO, stars * 0.2);
  return { volume: 0.42 + 0.2 * heat, cutoff: 4200 * (18000 / 4200) ** heat };
}

/** Playback rate that puts the one bar long tension loop on the beat of a world's music. */
export function tensionRate(id: WorldId): number {
  return (sfxClip('tension')[1] * clips.bars[id]) / asClip(clips.music[id])[1];
}

export interface Music {
  setWorld(id: WorldId): void;
  update(mode: AudioFrame['mode'], combo: number, stars?: number): void;
}

interface Track {
  id: WorldId;
  source: AudioBufferSourceNode;
  gain: GainNode;
  startedAt: number;
  rate: number;
  tension: { source: AudioBufferSourceNode; gain: GainNode } | null;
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
  let playing: Track | null = null;

  const rateFor = (stars: number) => 1 + FASTER * stars;

  function play(id: WorldId, buffer: AudioBuffer, stars: number) {
    const t = ctx.currentTime;
    const fade = playing ? FADE : 0.8;
    if (playing) {
      const old = playing;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, FADE / 4);
      old.source.stop(t + FADE * 1.5);
      old.tension?.source.stop(t + FADE * 1.5);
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
    source.playbackRate.value = rateFor(stars);
    source.start(t, source.loopStart);
    playing = { id, source, gain, startedAt: t, rate: rateFor(stars), tension: null };
  }

  /** Starts silent and in step with the music. From then on both change speed together. */
  function addTension(track: Track, buffer: AudioBuffer) {
    const [start, length] = sfxClip('tension');
    const rate = track.rate * tensionRate(track.id);
    const t = ctx.currentTime + 0.05;
    const source = loopSource(ctx, buffer, [start, length]);
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(track.gain);
    source.start(t, start + (((t - track.startedAt) * rate) % length));
    track.tension = { source, gain };
  }

  function chase(track: Track, stars: number) {
    if (!track.tension) {
      const buffer = bank.get('sfx');
      if (!buffer) return; // the speed stays as it is, so the beat can still be found later
      addTension(track, buffer);
    }
    const t = ctx.currentTime;
    const { source, gain } = track.tension!;
    gain.gain.setTargetAtTime(stars ? 0.15 + 0.1 * stars : 0, t, 0.4);
    if (track.rate === rateFor(stars)) return;
    track.rate = rateFor(stars);
    track.source.playbackRate.setTargetAtTime(track.rate, t + 0.06, 0.5);
    source.playbackRate.setTargetAtTime(track.rate * tensionRate(track.id), t + 0.06, 0.5);
  }

  return {
    setWorld(id) {
      // A track that never started has no end to release it.
      if (wanted && wanted !== id && wanted !== playing?.id) bank.release(`music-${wanted}`);
      wanted = id;
    },
    update(mode, combo, stars = 0) {
      if (wanted && playing?.id !== wanted) {
        const buffer = bank.get(`music-${wanted}`);
        if (buffer) play(wanted, buffer, stars);
      }
      if (playing) chase(playing, stars);
      const mix = musicMix(mode, combo, stars);
      const t = ctx.currentTime;
      const speed = mode === 'crash' ? 0.06 : 0.35;
      volume.gain.setTargetAtTime(mix.volume, t, speed);
      filter.frequency.setTargetAtTime(mix.cutoff, t, speed);
    },
  };
}
