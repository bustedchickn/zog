import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HostedDM } from '../server/ai.js';
import { HostedSpeaker, HostedTranscriber, MockTranscriber, type HostedConfig } from '../server/voice.js';
import { initialState } from '../server/domain.js';
const config: HostedConfig = { key: 'test-only', baseUrl: 'https://provider.invalid/v1', aiModel: 'test-dm', sttModel: 'test-stt', ttsModel: 'test-tts', voice: 'onyx' };
test('hosted provider contract: JSON decisions, WAV STT, PCM TTS conversion (mocked network)', async () => {
  const original = globalThis.fetch;
  const signal = new AbortController().signal;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal((options?.headers as Record<string,string>).Authorization, 'Bearer test-only');
      if (String(url).endsWith('/responses')) {
        const body = JSON.parse(options!.body as string); assert.equal(body.model, 'test-dm'); assert.equal(body.text.format.type, 'json_object'); assert.equal(body.store, false);
        return Response.json({ output: [{ content: [{ type: 'output_text', text: '{"text":"Mara greets you.","tools":[]}' }] }] });
      }
      if (String(url).endsWith('/audio/transcriptions')) {
        const form = options!.body as FormData; assert.equal(form.get('model'), 'test-stt'); const bytes = Buffer.from(await (form.get('file') as Blob).arrayBuffer()); assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
        return Response.json({ text: 'Zog, hello.' });
      }
      const body = JSON.parse(options!.body as string); assert.equal(body.response_format, 'pcm'); assert.equal(body.voice, 'onyx');
      const pcm = Buffer.alloc(4); pcm.writeInt16LE(1234); pcm.writeInt16LE(-1234, 2); return new Response(pcm);
    };
    const decision = await new HostedDM(config).decide({ state: initialState(), text: 'Zog, hello', playerId: 'one', personality: 'Warm' }, signal); assert.equal(decision.text, 'Mara greets you.');
    assert.equal(await new HostedTranscriber(config).transcribe(Buffer.alloc(19200), signal), 'Zog, hello.');
    const pcm = await new HostedSpeaker(config).synthesize('Hello', signal); assert.equal(pcm.length, 16); assert.deepEqual(Array.from({length: 8}, (_, i) => pcm.readInt16LE(i * 2)), [1234,1234,1234,1234,-1234,-1234,-1234,-1234]);
    assert.equal(await new MockTranscriber().transcribe(), '');
  } finally { globalThis.fetch = original; }
});
test('provider failures omit upstream response body and credentials', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('private error context', { status: 401 });
    await assert.rejects(() => new HostedSpeaker(config).synthesize('hello', new AbortController().signal), error => error instanceof Error && error.message.includes('401') && !error.message.includes('private') && !error.message.includes('test-only'));
  } finally { globalThis.fetch = original; }
});
