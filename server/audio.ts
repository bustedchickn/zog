import { Readable } from 'node:stream';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
export type Bus = 'narration' | 'music' | 'ambience' | 'sfx';
export const RATE = 48000, FRAME_SAMPLES = 960, FRAME_BYTES = FRAME_SAMPLES * 4;
export type Asset = { tag: string; bus: Exclude<Bus, 'narration'>; pcm: Buffer; license: string };
type Track = { pcm: Buffer; offset: number; loop: boolean; gain: number; target: number; step: number; tag: string; bus: Bus };
export function wav(pcm: Buffer, rate = RATE, channels = 2) {
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(pcm.length + 36, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
export function readWav(buffer: Buffer): Buffer {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Expected a WAV file.');
  let valid = false, pcm: Buffer | undefined;
  for (let i = 12; i + 8 <= buffer.length;) {
    const type = buffer.toString('ascii', i, i + 4), size = buffer.readUInt32LE(i + 4), start = i + 8;
    if (start + size > buffer.length) throw new Error('Truncated WAV chunk.');
    if (type === 'fmt ') valid = size >= 16 && buffer.readUInt16LE(start) === 1 && buffer.readUInt16LE(start + 2) === 2 && buffer.readUInt32LE(start + 4) === RATE && buffer.readUInt16LE(start + 14) === 16;
    if (type === 'data') pcm = buffer.subarray(start, start + size);
    i = start + size + (size % 2);
  }
  if (!valid || !pcm?.length || pcm.length % 4) throw new Error('Import requires 48 kHz stereo signed 16-bit PCM WAV.');
  return pcm;
}
function synth(seconds: number, sample: (time: number) => number): Buffer {
  const pcm = Buffer.alloc(Math.floor(seconds * RATE) * 4);
  for (let i = 0; i < pcm.length / 4; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, sample(i / RATE))) * 16000);
    pcm.writeInt16LE(v, i * 4); pcm.writeInt16LE(v, i * 4 + 2);
  }
  return pcm;
}
export class AudioDirector {
  onChange?: () => void;
  assets = new Map<string, Asset>();
  tracks: Track[] = [];
  volumes: Record<Bus, number> = { narration: 1, music: 0.35, ambience: 0.25, sfx: 0.6 };
  private timer?: NodeJS.Timeout;
  private stream?: Readable;
  constructor(private assetDir?: string) {
    this.assets.set('tavern', { tag: 'tavern', bus: 'music', license: 'CC0 — synthesized by Zog', pcm: synth(8, t => Math.sin(t * Math.PI / 8) ** 2 * (Math.sin(t * 2 * Math.PI * 110) * .2 + Math.sin(t * 2 * Math.PI * 165) * .1)) });
    this.assets.set('rain', { tag: 'rain', bus: 'ambience', license: 'CC0 — synthesized by Zog', pcm: synth(4, t => Math.sin(t * Math.PI / 4) ** 2 * (Math.random() - .5) * .15) });
    this.assets.set('bell', { tag: 'bell', bus: 'sfx', license: 'CC0 — synthesized by Zog', pcm: synth(3, t => (1 - Math.exp(-t * 100)) * Math.exp(-t * 2) * (Math.sin(t * 2 * Math.PI * 440) * .5 + Math.sin(t * 2 * Math.PI * 1173) * .2)) });
    if (assetDir) {
      mkdirSync(assetDir, { recursive: true });
      const manifest = join(assetDir, 'manifest.json');
      if (existsSync(manifest)) for (const tag of JSON.parse(readFileSync(manifest, 'utf8')) as string[]) {
        if (!/^[a-z0-9-]{1,40}$/.test(tag)) continue;
        this.assets.set(tag, { tag, bus: 'sfx', license: 'User supplied; verify usage rights', pcm: readWav(readFileSync(join(assetDir, `${tag}.wav`))) });
      }
    }
  }
  import(tag: string, buffer: Buffer) {
    if (!/^[a-z0-9-]{1,40}$/.test(tag) || this.assets.has(tag)) throw new Error('Use a new lowercase tag (letters, digits, hyphens; max 40).');
    const pcm = readWav(buffer);
    this.assets.set(tag, { tag, bus: 'sfx', pcm, license: 'User supplied; verify usage rights' });
    if (this.assetDir) {
      writeFileSync(join(this.assetDir, `${tag}.wav`), buffer);
      const tags = [...this.assets.values()].filter(a => a.license.startsWith('User')).map(a => a.tag);
      writeFileSync(join(this.assetDir, 'manifest.json'), JSON.stringify(tags));
    }
  }
  get speaking() { return this.tracks.some(t => t.bus === 'narration'); }
  snapshot() { return { volumes: this.volumes, tracks: this.tracks.map(t => ({ bus: t.bus, tag: t.tag })), assets: [...this.assets.values()].map(({ pcm, ...a }) => a) }; }
  play(bus: Exclude<Bus, 'narration'>, tag: string) {
    const asset = this.assets.get(tag);
    if (!asset) throw new Error(`Unknown audio tag: ${tag}`);
    if (bus === 'sfx') {
      const effects = this.tracks.filter(t => t.bus === 'sfx').slice(-7);
      this.tracks = [...this.tracks.filter(t => t.bus !== 'sfx'), ...effects];
    } else {
      this.tracks = this.tracks.filter(t => t.bus !== bus || t.target !== 0);
      for (const t of this.tracks.filter(t => t.bus === bus)) { t.target = 0; t.step = 1 / 50; }
    }
    this.tracks.push({ pcm: asset.pcm, offset: 0, loop: bus !== 'sfx', gain: bus === 'sfx' ? 1 : 0, target: 1, step: 1 / 50, tag, bus });
  }
  narrate(pcm: Buffer) { this.interrupt(); if (pcm.length) this.tracks.push({ pcm, offset: 0, loop: false, gain: 1, target: 1, step: 1, tag: 'Zog', bus: 'narration' }); }
  interrupt() { this.tracks = this.tracks.filter(t => t.bus !== 'narration'); }
  stop(bus?: Bus) { this.tracks = bus ? this.tracks.filter(t => t.bus !== bus) : []; }
  frame(): Buffer {
    const out = Buffer.alloc(FRAME_BYTES), duck = this.speaking ? .25 : 1;
    for (const track of this.tracks) {
      track.gain += Math.sign(track.target - track.gain) * Math.min(track.step, Math.abs(track.target - track.gain));
      const gain = track.gain * this.volumes[track.bus] * (['music', 'ambience'].includes(track.bus) ? duck : 1);
      for (let i = 0; i < FRAME_BYTES; i += 2) {
        if (track.offset >= track.pcm.length) { if (track.loop) track.offset = 0; else break; }
        const value = out.readInt16LE(i) + Math.round(track.pcm.readInt16LE(track.offset) * gain);
        out.writeInt16LE(Math.max(-32768, Math.min(32767, value)), i); track.offset += 2;
      }
    }
    const count = this.tracks.length;
    this.tracks = this.tracks.filter(t => !(t.target === 0 && t.gain <= 0) && (t.loop || t.offset < t.pcm.length));
    if (count !== this.tracks.length) this.onChange?.();
    return out;
  }
  output(): Readable {
    this.closeOutput();
    this.stream = new Readable({ read() {}, highWaterMark: FRAME_BYTES * 5 });
    // Respect backpressure: do not advance audio while the voice player is stalled.
    this.timer = setInterval(() => { if (this.stream && this.stream.readableLength < FRAME_BYTES * 5) this.stream.push(this.frame()); }, 20);
    return this.stream;
  }
  closeOutput() { if (this.timer) clearInterval(this.timer); this.timer = undefined; this.stream?.destroy(); this.stream = undefined; }
}
