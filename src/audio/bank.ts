// Loads sound files on demand and plays clips out of them.
import clips from './clips.json';

const RETRY_MS = 8000;

// Imported, so each build names them by content: clips.json never meets a file it was not made for.
const urls = import.meta.glob<string>('./files/*.m4a', { query: '?url', import: 'default', eager: true });

export type SfxName = keyof typeof clips.sfx;
export type EngineId = keyof typeof clips.engines;
/** [start, length] in seconds. */
export type Clip = readonly [start: number, length: number];

export const asClip = (value: readonly number[]): Clip => [value[0] ?? 0, value[1] ?? 0];
export const sfxClip = (name: SfxName): Clip => asClip(clips.sfx[name]);

export interface Bank {
  /** The decoded file, or undefined while it is missing. Asking starts the download. */
  get(name: string): AudioBuffer | undefined;
  release(name: string): void;
}

export function createBank(ctx: BaseAudioContext): Bank {
  const ready = new Map<string, AudioBuffer>();
  const waiting = new Set<string>();
  const unwanted = new Set<string>();

  async function load(name: string) {
    waiting.add(name);
    try {
      const response = await fetch(urls[`./files/${name}.m4a`]!);
      if (!response.ok) throw new Error(String(response.status));
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (!unwanted.has(name)) ready.set(name, buffer);
      waiting.delete(name);
    } catch {
      // The game goes on without this sound; try again later.
      setTimeout(() => waiting.delete(name), RETRY_MS);
    }
  }

  return {
    get(name) {
      unwanted.delete(name);
      const buffer = ready.get(name);
      if (!buffer && !waiting.has(name)) void load(name);
      return buffer;
    },
    release(name) {
      ready.delete(name);
      unwanted.add(name);
    },
  };
}

export function loopSource(ctx: BaseAudioContext, buffer: AudioBuffer, [start, length]: Clip): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = start;
  source.loopEnd = start + length;
  return source;
}
