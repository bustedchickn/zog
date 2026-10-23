import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/http.js';
import { harness } from './helpers.js';
test('local HTTP slice: start, assign two players, chatter, DM reply, rules, pause, export, security', async () => {
  const h = harness();
  const app = createApp(h.session, { snapshot: () => ({ players: [], channel: null }), leave: async () => { await h.session.command('leave'); } }, { ai: 'mock', stt: 'mock', tts: 'mock', model: 'mock', sttModel: 'mock', ttsModel: 'mock', voice: 'tone' });
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, body: unknown, extra: Record<string,string> = {}) => fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
  try {
    assert.equal((await send('input', { playerId: 'one', name: 'Alice', text: 'Zog, hello' })).status, 409);
    assert.equal((await send('command', { action: 'start' })).status, 200);
    for (const [playerId, characterId] of [['one', 'rowan'], ['two', 'pip']]) assert.equal((await send('assign', { playerId, characterId })).status, 200);
    await send('input', { playerId: 'one', name: 'Alice', text: 'Let us make a plan.' });
    await send('input', { playerId: 'two', name: 'Bob', text: 'Zog, ask Mara about the bell.' });
    const state = await fetch(`${base}/api/state`).then(r => r.json());
    assert.equal(state.transcript.filter((e: {kind: string}) => e.kind === 'dm').length, 1); assert.equal(state.characters[1].playerId, 'two');
    assert.equal((await send('tool', { type: 'set_hp', hp: 999 })).status, 400);
    assert.equal((await send('tool', { type: 'roll', expression: '2d6+1', reason: 'test' })).status, 200);
    assert.equal((await send('command', { action: 'pause' }, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await send('command', { action: 'pause' })).status, 200);
    assert.equal((await send('tool', { type: 'roll', expression: '1d20', reason: 'paused' })).status, 400);
    const exported = await fetch(`${base}/api/export`).then(r => r.json()); assert.equal(exported.status, 'paused'); assert.ok(exported.events.length >= 2);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); h.close(); }
});
