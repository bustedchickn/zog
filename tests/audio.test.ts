import { test } from 'node:test';
import assert from 'node:assert/strict';
import OpusScript from 'opusscript';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { createAudioResource, StreamType } from '@discordjs/voice';
import { AudioDirector, FRAME_BYTES, readWav, wav } from '../server/audio.js';
import { hasSpeech } from '../server/voice.js';
test('four-bus PCM mix ducks music during narration and interrupts only narration', () => {
  const audio = new AudioDirector(); const pcm = Buffer.alloc(FRAME_BYTES * 3); for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(1000, i);
  audio.assets.set('constant', { tag: 'constant', bus: 'music', pcm, license: 'test' }); audio.volumes.music = 1; audio.play('music', 'constant');
  for (let i = 0; i < 50; i++) audio.frame();
  assert.equal(audio.frame().readInt16LE(0), 1000);
  audio.narrate(pcm); assert.equal(audio.frame().readInt16LE(0), 1250);
  audio.interrupt(); assert.equal(audio.frame().readInt16LE(0), 1000);
  assert.ok(audio.tracks.every(t => t.bus !== 'narration')); audio.stop(); assert.equal(audio.frame().readInt16LE(0), 0);
});
test('loop transitions fade old tracks out and finish effects', () => {
  const audio = new AudioDirector(); audio.play('music', 'tavern'); for (let i = 0; i < 60; i++) audio.frame();
  audio.play('music', 'rain'); assert.equal(audio.tracks.length, 2);
  for (let i = 0; i < 60; i++) audio.frame(); assert.equal(audio.tracks.length, 1); assert.equal(audio.tracks[0].tag, 'rain');
  audio.play('sfx', 'bell'); for (let i = 0; i < 160; i++) audio.frame(); assert.equal(audio.tracks.some(t => t.bus === 'sfx'), false);
});
test('WAV imports reject malformed formats, traversal and invalid sample rates', () => {
  const pcm = Buffer.alloc(400); assert.deepEqual(readWav(wav(pcm)), pcm);
  assert.throws(() => readWav(wav(pcm, 24000))); assert.throws(() => readWav(Buffer.alloc(44))); assert.throws(() => readWav(wav(pcm).subarray(0, 90)));
  const audio = new AudioDirector(); assert.throws(() => audio.import('../secret', wav(pcm))); assert.throws(() => audio.import('bell', wav(pcm))); audio.import('my-cue', wav(pcm)); assert.ok(audio.assets.has('my-cue'));
});
test('Opus receive decoding and energy VAD accept speech energy and reject silence', () => {
  const codec = new OpusScript(48000, 2, OpusScript.Application.VOIP);
  try {
    const pcm = Buffer.alloc(FRAME_BYTES); for (let i = 0; i < 960; i++) { const v = Math.round(6000 * Math.sin(i * .1)); pcm.writeInt16LE(v, i * 4); pcm.writeInt16LE(v, i * 4 + 2); }
    const decoded = Buffer.from(codec.decode(codec.encode(pcm, 960)));
    assert.equal(decoded.length, FRAME_BYTES); assert.equal(hasSpeech(Buffer.concat(Array(6).fill(decoded))), true); assert.equal(hasSpeech(Buffer.alloc(FRAME_BYTES * 6)), false); assert.equal(hasSpeech(decoded), false);
  } finally { codec.delete(); }
});
test('Discord raw output pipeline encodes mixer PCM into decodable Opus without FFmpeg', async () => {
  const source = Readable.from([Buffer.alloc(FRAME_BYTES * 5)]);
  const resource = createAudioResource(source, { inputType: StreamType.Raw });
  const decoder = new OpusScript(48000, 2, OpusScript.Application.VOIP);
  try {
    if (!resource.playStream.readableLength) await once(resource.playStream, 'readable');
    const packet = resource.read(); assert.ok(packet);
    assert.equal(decoder.decode(packet).length, FRAME_BYTES);
  } finally { source.destroy(); resource.playStream.destroy(); decoder.delete(); }
});
