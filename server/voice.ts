import type { AudioDirector } from './audio.js';
import { wav } from './audio.js';
export interface Transcriber { transcribe(pcm: Buffer, signal: AbortSignal): Promise<string> }
export interface Speaker { synthesize(text: string, signal: AbortSignal): Promise<Buffer> }
export class MockTranscriber implements Transcriber {
  async transcribe() { return ''; } // Real audio is intentionally not fabricated as text.
}
export class MockSpeaker implements Speaker {
  async synthesize() {
    // Audible confirmation only, never presented as intelligible speech.
    const pcm = Buffer.alloc(4800 * 4);
    for (let i = 0; i < 4800; i++) { const v = Math.round(Math.sin(i / 48000 * 440 * Math.PI * 2) * 1800 * Math.sin(i / 4800 * Math.PI)); pcm.writeInt16LE(v, i * 4); pcm.writeInt16LE(v, i * 4 + 2); }
    return pcm;
  }
}
export type HostedConfig = { key: string; baseUrl: string; aiModel: string; sttModel: string; ttsModel: string; voice: string };
export async function hostedRequest(config: HostedConfig, path: string, body: BodyInit, signal: AbortSignal, json = true) {
  const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${config.key}`, ...(json ? { 'Content-Type': 'application/json' } : {}) }, body, signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) });
  if (!response.ok) throw new Error(`Provider ${path} failed (HTTP ${response.status}). Check model, credentials and quota.`);
  return response;
}
export class HostedTranscriber implements Transcriber {
  constructor(private config: HostedConfig) {}
  async transcribe(pcm: Buffer, signal: AbortSignal) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wav(pcm))], { type: 'audio/wav' }), 'utterance.wav');
    form.append('model', this.config.sttModel);
    const result = await (await hostedRequest(this.config, '/audio/transcriptions', form, signal, false)).json() as { text: string };
    if (typeof result.text !== 'string') throw new Error('Invalid transcription response.');
    return result.text.trim();
  }
}
export class HostedSpeaker implements Speaker {
  constructor(private config: HostedConfig) {}
  async synthesize(text: string, signal: AbortSignal) {
    const response = await hostedRequest(this.config, '/audio/speech', JSON.stringify({ model: this.config.ttsModel, voice: this.config.voice, input: text, response_format: 'pcm' }), signal);
    const source = Buffer.from(await response.arrayBuffer()); // API: 24kHz mono s16le; output: 48kHz stereo.
    if (source.length % 2 || source.length > 24_000 * 2 * 180) throw new Error('Invalid or excessive TTS response.');
    const pcm = Buffer.alloc(source.length * 4);
    for (let i = 0; i < source.length / 2; i++) for (let j = 0; j < 4; j++) pcm.writeInt16LE(source.readInt16LE(i * 2), i * 8 + j * 2);
    return pcm;
  }
}
// Energy VAD supplements Discord's speaking/silence packets; this is not a neural VAD.
export function hasSpeech(pcm: Buffer, threshold = 180) {
  if (pcm.length < 19200) return false; // >=100 ms stereo at 48kHz
  let energy = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) energy += pcm.readInt16LE(i) ** 2;
  return Math.sqrt(energy / (pcm.length / 2)) >= threshold;
}
export class VoiceEngine {
  constructor(public transcriber: Transcriber, public speaker: Speaker, private audio: AudioDirector) {}
  async speak(text: string, signal: AbortSignal) { const pcm = await this.speaker.synthesize(text, signal); if (!signal.aborted) this.audio.narrate(pcm); }
}
