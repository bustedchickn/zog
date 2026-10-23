import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { State } from '../server/domain';
import './style.css';
type Snapshot = State & { busy: boolean; discord: { ready: boolean; channel: string | null; connection: string; players: {id: string; name: string}[] }; audio: { volumes: Record<string, number>; tracks: { bus: string; tag: string }[]; assets: { tag: string; bus: string; license: string }[] }; settings: { ai: string; stt: string; tts: string; model: string; sttModel: string; ttsModel: string; voice: string; personality: string; tone: string } };
async function post(path: string, body: unknown) {
  const response = await fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error); return result;
}
function App() {
  const [state, setState] = useState<Snapshot>(), [error, setError] = useState(''), [notice, setNotice] = useState(''), [connected, setConnected] = useState(false);
  const [player, setPlayer] = useState('demo-rowan'), [text, setText] = useState('Zog, tell me about the bell.'), [sending, setSending] = useState(false);
  const [personality, setPersonality] = useState(''), [tone, setTone] = useState(''), [expression, setExpression] = useState('1d20+3');
  const initialized = useRef(false), transcript = useRef<HTMLDivElement>(null), context = useRef<AudioContext | null>(null);
  useEffect(() => {
    const events = new EventSource('/api/events');
    events.onmessage = event => { const data = JSON.parse(event.data) as Snapshot; setState(data); setConnected(true); if (!initialized.current) { setPersonality(data.settings.personality); setTone(data.settings.tone); initialized.current = true; } };
    events.onerror = () => setConnected(false);
    return () => events.close();
  }, []);
  useEffect(() => { transcript.current?.scrollTo({ top: transcript.current.scrollHeight, behavior: 'smooth' }); }, [state?.transcript.length]);
  async function act(path: string, body: unknown) { try { setError(''); const result = await post(path, body); if (result.message) setNotice(result.message); } catch (e) { setError(String(e)); } }
  async function preview(tag: string) {
    try { context.current ??= new AudioContext(); await context.current.resume(); const pcm = await fetch(`/api/audio/asset/${tag}`).then(r => r.arrayBuffer()); const sound = context.current.createBufferSource(); sound.buffer = await context.current.decodeAudioData(pcm); sound.connect(context.current.destination); sound.start(); } catch (e) { setError(String(e)); }
  }
  if (!state) return <main><h1>Zog</h1><p>Connecting to the local dungeon master…</p><p>{!connected && 'Start the API server with npm run dev.'}</p></main>;
  const players = [...state.discord.players, { id: 'demo-rowan', name: 'Demo · Rowan' }, { id: 'demo-pip', name: 'Demo · Pip' }];
  return <main>
    <header><div><span className="eyebrow">YOUR TABLE, ANYWHERE</span><h1>Zog <small>Dungeon Master</small></h1></div><span className={`badge ${connected ? 'good' : ''}`}>{connected ? state.status : 'Reconnecting…'} · {state.busy ? 'Thinking' : 'Ready'}</span></header>
    <section className="bar"><div><h2>{state.campaign.name}</h2><p>{state.discord.channel ? `Discord · ${state.discord.channel} · ${state.discord.connection}` : 'Local demo · Discord disconnected'}</p></div><nav>{['start', 'pause', 'recap', 'interrupt', 'leave'].map(action => <button key={action} onClick={() => act('command', { action })}>{action === 'start' ? 'Start / resume' : action === 'leave' ? 'Disconnect' : action}</button>)}</nav></section>
    <p className="hint">Voice is transcribed and saved. Hosted providers receive audio/text when enabled. Zog’s voice is AI-generated. Agree with your group before joining. Address “Zog” or “DM” to trigger a response.</p>
    {error && <p role="alert" className="error">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    <div className="grid"><section className="panel conversation"><h2>At the table <span className="muted">Live transcript</span></h2><div ref={transcript} className="transcript" aria-live="polite">
      {!state.transcript.length && <div className="empty"><h3>A bell rings beneath Blackwater.</h3><p>Start a session, assign a character, and ask Zog about the tavern.</p></div>}
      {state.transcript.map(entry => <article key={entry.id} className={`entry ${entry.kind}`}><div><strong>{entry.speaker}</strong><time>{new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{entry.text}</p></article>)}
    </div><form onSubmit={async e => { e.preventDefault(); setSending(true); const current = text; setText(''); await act('input', { playerId: player, name: players.find(p => p.id === player)?.name ?? player, text: current }); setSending(false); }}>
      <label>Speak as<select value={player} onChange={e => setPlayer(e.target.value)}>{players.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Text input (also works with mock providers)<textarea value={text} onChange={e => setText(e.target.value)} maxLength={2000} placeholder="Zog, I ask Mara about the tower." /></label><button className="primary" disabled={sending || state.status !== 'running' || !text.trim()}>{sending ? 'Waiting…' : 'Send to table'}</button>
    </form></section>
    <aside><section className="panel"><h2>Party & encounter</h2>{state.characters.map(c => <div className="character" key={c.id}><div><strong>{c.name}</strong><span className="muted">{c.id} · {c.kind === 'pc' ? (players.find(p => p.id === c.playerId)?.name ?? c.playerId ?? 'Unassigned') : 'Encounter'}</span></div><span>{c.hp}/{c.maxHp} HP · AC {c.ac}{c.initiative !== undefined ? ` · Init ${c.initiative}` : ''}</span>{c.kind === 'pc' && <button onClick={() => act('assign', { playerId: player, characterId: c.id })}>Assign selected player</button>}</div>)}
      <form onSubmit={e => { e.preventDefault(); void act('tool', { type: 'roll', expression, reason: 'Dashboard roll' }); }}><label>Dice expression<input value={expression} onChange={e => setExpression(e.target.value)} maxLength={30}/></label><button disabled={state.status !== 'running'}>Roll dice</button></form>
      <button disabled={state.status !== 'running'} onClick={() => act('tool', { type: 'initiative', characterIds: state.characters.map(c => c.id) })}>Roll initiative</button>
      <p className="hint">Attacks and checks can be requested through Zog. Mock DM supports “Zog, attack the rat” and “Zog, roll a check.”</p>
    </section><section className="panel"><h2>Campaign journal</h2><ul>{state.campaign.facts.map((fact, i) => <li key={i}>{fact}</li>)}</ul><p>{state.campaign.quests[0]?.description}</p><a href="/api/export" download>Export saved campaign</a><p className="hint">Session {state.sessionId ? state.sessionId.slice(0, 8) : 'not started'} · {state.sessions.length} session record(s). Disconnect and resume preserve this session.</p></section></aside></div>
    <div className="grid lower"><section className="panel"><h2>Audio director</h2><p className="hint">Four buses mix on the server for Discord. Preview plays a sample in this browser. Demo assets are synthesized, not orchestral recordings.</p><div className="buses">{Object.entries(state.audio.volumes).map(([bus, volume]) => <label key={bus}>{bus} · {Math.round(volume * 100)}%<input type="range" min="0" max="1" step="0.05" value={volume} onChange={e => act('audio/volume', { bus, volume: Number(e.target.value) })}/></label>)}</div>
      <p>{state.discord.channel ? 'Playing' : 'Queued (Discord disconnected)'}: {state.audio.tracks.map(t => `${t.bus}: ${t.tag}`).join(' · ') || 'Silence'}</p><div className="assets">{state.audio.assets.map(asset => <div key={asset.tag}><strong>{asset.tag}</strong><span>{asset.bus}</span><button onClick={() => act('tool', { type: 'audio', bus: asset.bus, tag: asset.tag })} disabled={state.status !== 'running'}>Play in Discord</button><button onClick={() => preview(asset.tag)}>Preview</button></div>)}</div><button onClick={() => act('audio/stop', {})}>Stop all audio</button>
      <label>Import your own 48 kHz stereo 16-bit PCM WAV (max 24 MB)<input type="file" accept=".wav" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; try { const tag = file.name.replace(/\.wav$/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40); const response = await fetch(`/api/audio/import/${tag}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: file }); if (!response.ok) throw new Error((await response.json()).error); setNotice(`Imported ${tag}.`); } catch (e) { setError(String(e)); } }}/></label>
    </section><section className="panel"><h2>DM & voice settings</h2><dl><dt>Reasoning</dt><dd>{state.settings.ai} · {state.settings.model}</dd><dt>Transcription</dt><dd>{state.settings.stt} · {state.settings.sttModel}</dd><dt>Speech</dt><dd>{state.settings.tts} · {state.settings.ttsModel} · {state.settings.voice}</dd></dl><p className="hint">Provider, model and voice configuration comes from .env; restart to apply. Mock speech is a short tone; mock transcription returns no text. Use this form for the offline conversation.</p><form onSubmit={e => { e.preventDefault(); void act('settings', { personality, tone }); }}><label>Zog’s personality<textarea value={personality} onChange={e => setPersonality(e.target.value)} maxLength={500}/></label><label>Campaign tone<textarea value={tone} onChange={e => setTone(e.target.value)} maxLength={500}/></label><button>Save behavior</button></form></section></div>
    <footer>SRD 5.1 · 2014 rules subset · Zog 0.1 · Local dashboard</footer>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
