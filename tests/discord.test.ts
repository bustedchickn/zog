import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import OpusScript from 'opusscript';
import { VoiceConnectionStatus, type VoiceConnection } from '@discordjs/voice';
import type { VoiceBasedChannel } from 'discord.js';
import { DiscordGateway } from '../server/discord.js';
import { harness } from './helpers.js';
test('receive pipeline decodes per-user Opus, preserves identity, excludes bots, and cancels paused audio (simulated transport)', async () => {
  const h = harness(), gateway = new DiscordGateway(h.session), streams = new Map<string, PassThrough>();
  const members = new Map([['one', { id: 'one', displayName: 'Alice', user: { bot: false } }], ['two', { id: 'two', displayName: 'Bob', user: { bot: false } }], ['bot', { id: 'bot', displayName: 'Zog', user: { bot: true } }]]);
  gateway.channel = { members } as unknown as VoiceBasedChannel;
  gateway.connection = { state: { status: VoiceConnectionStatus.Destroyed }, receiver: { subscribe(id: string) { const stream = new PassThrough({ objectMode: true }); streams.set(id, stream); return stream; } } } as unknown as VoiceConnection;
  // Inject at the receiver's speaking-start boundary; no Discord network is contacted.
  const capture = (id: string) => Reflect.get(gateway, 'capture').call(gateway, id);
  const received = Promise.withResolvers<void>(); let transcripts = 0;
  h.session.voice.transcriber = { async transcribe() { transcripts++; return 'We are discussing our plan.'; } };
  const changed = () => { if (h.session.state.transcript.filter(e => e.kind === 'player').length === 2) received.resolve(); };
  h.session.on('change', changed);
  const codec = new OpusScript(48000, 2, OpusScript.Application.VOIP);
  try {
    await h.session.command('start');
    capture('bot'); assert.equal(streams.has('bot'), false);
    const pcm = Buffer.alloc(3840);
    for (let i = 0; i < 960; i++) { const value = Math.round(6000 * Math.sin(i * .1)); pcm.writeInt16LE(value, i * 4); pcm.writeInt16LE(value, i * 4 + 2); }
    for (const id of ['one', 'two']) {
      capture(id); const stream = streams.get(id)!;
      for (let i = 0; i < 8; i++) stream.write(Buffer.from(codec.encode(pcm, 960)));
      const closed = once(stream, 'close'); stream.end(); await closed;
    }
    await received.promise; await h.session.idle();
    assert.deepEqual(h.session.state.transcript.filter(e => e.kind === 'player').map(e => [e.playerId, e.speaker]), [['one', 'Alice'], ['two', 'Bob']]);
    assert.equal(h.session.state.transcript.filter(e => e.kind === 'dm').length, 0);
    capture('one'); const stream = streams.get('one')!;
    for (let i = 0; i < 8; i++) stream.write(Buffer.from(codec.encode(pcm, 960)));
    const closed = once(stream, 'close'); await h.session.command('pause'); await closed;
    assert.equal(transcripts, 2);
  } finally { codec.delete(); h.session.off('change', changed); await gateway.close(); h.close(); }
});
