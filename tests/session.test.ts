import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { harness } from './helpers.js';
import { isDirected } from '../server/session.js';
import type { Decision } from '../server/domain.js';
test('commands start, pause, recap, leave and resume a single durable session', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'zog-test-')), path = join(dir, 'campaign.sqlite');
  let h = harness(undefined, path);
  try {
    await h.session.command('start'); const id = h.session.state.sessionId;
    await h.session.command('start'); assert.equal(h.session.state.sessions.length, 1);
    h.session.assign('discord-one', 'rowan');
    await h.session.input('discord-one', 'Alice', 'Zog, remember we promised Mara to return.');
    assert.ok(h.session.state.campaign.facts.includes('we promised Mara to return.'));
    await h.session.command('pause'); const count = h.session.state.transcript.length;
    await h.session.input('discord-one', 'Alice', 'Zog, hello'); assert.equal(h.session.state.transcript.length, count);
    assert.match(await h.session.command('recap'), /promised Mara/);
    h.close(); h = harness(undefined, path);
    assert.equal(h.session.state.status, 'paused'); assert.equal(h.session.state.sessionId, id); assert.equal(h.session.state.characters[0].playerId, 'discord-one');
    await h.session.command('start'); await h.session.command('leave'); assert.equal(h.session.state.status, 'paused');
  } finally { h.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('wake-word routing preserves two player identities without replying to chatter', async () => {
  const h = harness();
  try {
    await h.session.command('start'); h.session.assign('one', 'rowan'); h.session.assign('two', 'pip');
    await h.session.input('one', 'Alice', 'We should ask Zog about that.');
    assert.equal(h.session.state.transcript.filter(e => e.kind === 'dm').length, 0);
    await h.session.input('two', 'Bob', 'Hey Zog, what about the bell?');
    assert.equal(h.session.state.transcript.filter(e => e.kind === 'dm').length, 1);
    assert.deepEqual(h.session.state.transcript.filter(e => e.kind === 'player').map(e => e.playerId), ['one', 'two']);
    assert.ok(h.audio.tracks.some(t => t.tag === 'bell'));
    assert.equal(isDirected('Zog, help'), true); assert.equal(isDirected('zoggy is cool'), false);
  } finally { h.close(); }
});
test('only engine commits mechanics; unknown targets leave state and events unchanged', async () => {
  const h = harness();
  try {
    await h.session.command('start');
    const before = JSON.stringify(h.session.state);
    assert.throws(() => h.session.execute({ type: 'initiative', characterIds: ['rowan', 'ghost'] }));
    assert.equal(JSON.stringify(h.session.state), before);
    h.session.execute({ type: 'damage', characterId: 'rat', expression: '1d2+7', reason: 'trap' });
    assert.equal(h.session.state.characters[2].hp, 0); assert.equal(h.session.state.events.length, 1);
    assert.ok(h.session.state.transcript.some(e => e.kind === 'rules' && e.text.includes('trap')));
    assert.throws(() => h.session.assign('one', 'rat'));
    h.session.assign('one', 'rowan'); assert.throws(() => h.session.assign('two', 'rowan'));
  } finally { h.close(); }
});
test('AI sees committed mechanical results before it narrates', async () => {
  let calls = 0;
  const h = harness({ async decide(context) {
    calls++;
    if (!context.results) return { text: 'This premature success must not appear', tools: [{ type: 'damage', characterId: 'rat', expression: '1d2+7', reason: 'trap' }] };
    assert.equal(context.state.characters[2].hp, 0); assert.equal(context.results.length, 1);
    return { text: 'The trap reduces the rat to zero HP.', tools: [] };
  }});
  try { await h.session.command('start'); await h.session.input('one', 'Alice', 'Zog, trigger trap'); assert.equal(calls, 2); assert.deepEqual(h.session.state.transcript.filter(e => e.kind === 'dm').map(e => e.text), ['The trap reduces the rat to zero HP.']); }
  finally { h.close(); }
});
test('malformed AI tools are rejected before anything commits', async () => {
  const h = harness({ async decide() { return { text: 'Victory', tools: [{ type: 'set_hp', hp: 100 }] } as unknown as Decision; } });
  try { await h.session.command('start'); await h.session.input('one', 'Alice', 'Zog, cheat'); assert.equal(h.session.state.events.length, 0); assert.equal(h.session.state.transcript.filter(e => e.kind === 'dm').length, 0); assert.ok(h.session.state.transcript.some(e => e.speaker === 'Turn error')); }
  finally { h.close(); }
});
test('demo journey persists a known location and exposes the simple encounter', async () => {
  const h = harness();
  try {
    await h.session.command('start');
    await h.session.input('one', 'Alice', 'Zog, we follow the map to the tower.');
    assert.equal(h.session.state.campaign.locationId, 'tower');
    assert.ok(h.session.state.transcript.some(e => e.kind === 'dm' && e.text.includes('giant rat')));
    assert.throws(() => h.session.execute({ type: 'travel', locationId: 'unknown' }));
    assert.equal(h.session.state.campaign.locationId, 'tower');
  } finally { h.close(); }
});
test('pause/interrupt cancels stale model decisions and queued narration', async () => {
  let finish!: (value: Decision) => void;
  const started = Promise.withResolvers<void>();
  const h = harness({ async decide() { started.resolve(); return new Promise(resolve => { finish = resolve; }); } });
  try {
    await h.session.command('start'); const pending = h.session.input('one', 'Alice', 'Zog, attack'); await started.promise;
    await h.session.command('pause'); finish({ text: 'Stale response', tools: [{ type: 'damage', characterId: 'rat', expression: '1d6', reason: 'stale' }] }); await pending;
    assert.equal(h.session.state.events.length, 0); assert.equal(h.audio.speaking, false); assert.equal(h.session.busy, false);
    assert.equal(h.session.state.transcript.some(e => e.text === 'Stale response'), false);
  } finally { h.close(); }
});
