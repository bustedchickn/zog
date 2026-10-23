import express from 'express';
import { z } from 'zod';
import { resolve } from 'node:path';
import { wav } from './audio.js';
import type { Session } from './session.js';
export type Gateway = { snapshot(): unknown; leave(): Promise<void> };
export function createApp(session: Session, gateway: Gateway, settings: { ai: string; stt: string; tts: string; model: string; sttModel: string; ttsModel: string; voice: string }) {
  const app = express();
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (!['127.0.0.1', 'localhost'].includes(req.hostname) || (origin && ![`http://127.0.0.1:${process.env.PORT || 3001}`, `http://localhost:${process.env.PORT || 3001}`, 'http://127.0.0.1:5173', 'http://localhost:5173'].includes(origin))) {
      res.status(403).json({ error: 'Local dashboard access only.' }); return;
    }
    if (req.method === 'POST' && !req.is('application/json') && !req.is('audio/wav')) { res.status(415).json({ error: 'Expected application/json or audio/wav.' }); return; }
    next();
  });
  app.use(express.json({ limit: '32kb' }));
  const snapshot = () => ({ ...session.state, transcript: session.state.transcript.slice(-200), events: session.state.events.slice(-30), busy: session.busy, discord: gateway.snapshot(), audio: session.audio.snapshot(), settings: { ...settings, personality: session.personality, tone: session.state.campaign.tone } });
  app.get('/api/state', (_req, res) => res.json(snapshot()));
  app.get('/api/export', (_req, res) => { res.attachment('zog-campaign.json').json(session.state); });
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream'); res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Connection', 'keep-alive'); res.flushHeaders();
    const update = () => res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    update(); session.on('change', update);
    const timer = setInterval(() => res.write(': heartbeat\n\n'), 15000);
    req.on('close', () => { session.off('change', update); clearInterval(timer); });
  });
  app.post('/api/command', async (req, res) => {
    const { action } = z.object({ action: z.enum(['start', 'pause', 'recap', 'leave', 'interrupt']) }).strict().parse(req.body);
    if (action === 'leave') { await gateway.leave(); res.json({ message: 'Disconnected and saved.' }); }
    else if (action === 'interrupt') { session.interrupt(); res.json({ message: 'Narration interrupted.' }); }
    else res.json({ message: await session.command(action) });
  });
  app.post('/api/input', async (req, res) => {
    const input = z.object({ playerId: z.string().min(1).max(80), name: z.string().min(1).max(80), text: z.string().min(1).max(2000), directed: z.boolean().optional() }).strict().parse(req.body);
    if (session.state.status !== 'running') { res.status(409).json({ error: 'Start/resume the session first.' }); return; }
    await session.input(input.playerId, input.name, input.text, input.directed); res.json({ ok: true });
  });
  app.post('/api/assign', (req, res) => {
    const input = z.object({ playerId: z.string().min(1).max(80), characterId: z.string() }).strict().parse(req.body);
    session.assign(input.playerId, input.characterId); res.json({ ok: true });
  });
  app.post('/api/tool', (req, res) => { res.json({ result: session.execute(req.body) }); });
  app.post('/api/audio/volume', (req, res) => {
    const { bus, volume } = z.object({ bus: z.enum(['narration', 'music', 'ambience', 'sfx']), volume: z.number().min(0).max(1) }).strict().parse(req.body);
    session.audio.volumes[bus] = volume; session.emit('change'); res.json({ ok: true });
  });
  app.post('/api/audio/stop', (_req, res) => { session.audio.stop(); session.emit('change'); res.json({ ok: true }); });
  app.get('/api/audio/asset/:tag', (req, res) => {
    const asset = session.audio.assets.get(req.params.tag);
    if (!asset) { res.status(404).json({ error: 'Unknown asset.' }); return; }
    res.type('audio/wav').send(wav(asset.pcm));
  });
  app.post('/api/audio/import/:tag', express.raw({ type: 'audio/wav', limit: '24mb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new Error('Upload a WAV file with Content-Type audio/wav.');
    session.audio.import(req.params.tag as string, req.body); session.emit('change'); res.json({ ok: true });
  });
  app.post('/api/settings', (req, res) => {
    const { personality, tone } = z.object({ personality: z.string().min(1).max(500), tone: z.string().min(1).max(500) }).strict().parse(req.body);
    session.personality = personality; session.state.campaign.tone = tone; session.save(); res.json({ ok: true });
  });
  app.use(express.static(resolve('dist')));
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: error instanceof z.ZodError ? z.prettifyError(error) : error instanceof Error ? error.message : 'Request failed.' });
  });
  return app;
}
