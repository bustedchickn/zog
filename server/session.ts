import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { decisionSchema, toolSchema, type State, type Tool, type Entry } from './domain.js';
import type { DMProvider } from './ai.js';
import { applyRule } from './rules.js';
import type { Store } from './store.js';
import type { VoiceEngine } from './voice.js';
import type { AudioDirector } from './audio.js';
export const isDirected = (text: string) => /^\s*(?:(?:hey|okay|ok)[,\s]+)?(?:zog|dm|dungeon master)\b/i.test(text);
export class Session extends EventEmitter {
  state: State;
  busy = false;
  private queue: Promise<void> = Promise.resolve();
  private abort?: AbortController;
  private generation = 0;
  constructor(private store: Store, private dm: DMProvider, public voice: VoiceEngine, public audio: AudioDirector, public personality: string) {
    super(); this.state = store.load(); this.personality = this.state.preferences?.personality ?? personality; this.save();
  }
  save() { this.state.preferences = { personality: this.personality }; this.store.save(this.state); this.emit('change'); }
  log(kind: Entry['kind'], speaker: string, text: string, playerId?: string) {
    this.state.transcript.push({ id: randomUUID(), at: new Date().toISOString(), sessionId: this.state.sessionId, kind, speaker, text, playerId }); this.save();
  }
  interrupt() { this.generation++; this.abort?.abort(); this.audio.interrupt(); this.emit('change'); }
  async command(action: 'start' | 'pause' | 'recap' | 'leave') {
    if (action === 'start') {
      if (this.state.status === 'running') return 'Session is already running.';
      if (!this.state.sessionId) {
        this.state.sessionId = randomUUID(); this.state.sessions.push({ id: this.state.sessionId, startedAt: new Date().toISOString() });
      }
      this.state.status = 'running'; this.save();
      this.log('system', 'Session', 'Session started/resumed. Voice is transcribed and saved. Zog uses an AI-generated voice. Say “Zog” or “DM” to address the DM.');
      return 'Session running. Say “Zog, describe the tavern” to begin.';
    }
    if (action === 'pause' || action === 'leave') {
      this.interrupt(); this.audio.stop(); this.state.status = 'paused'; this.log('system', 'Session', action === 'leave' ? 'Disconnected; session saved for resuming.' : 'Session paused; listening suspended.');
      return 'Session paused and saved.';
    }
    const recap = `${this.state.campaign.name}. ${this.state.campaign.facts.join(' ')}\nRecent events: ${this.state.transcript.filter(e => e.kind === 'rules' || e.kind === 'player').slice(-6).map(e => `${e.speaker}: ${e.text}`).join(' | ') || 'No actions yet.'}`.slice(0, 3500);
    this.log('dm', 'Zog', recap);
    if (this.state.status === 'running') {
      this.interrupt(); const generation = this.generation;
      this.queue = this.queue.then(async () => {
        if (generation !== this.generation || this.state.status !== 'running') return;
        this.abort = new AbortController();
        try { await this.voice.speak(recap, this.abort.signal); } catch (e) { if (!this.abort.signal.aborted) this.log('system', 'Voice', String(e)); }
      });
      await this.queue;
    }
    return recap;
  }
  input(playerId: string, name: string, text: string, directed = isDirected(text)): Promise<void> {
    if (this.state.status !== 'running' || !text.trim()) return Promise.resolve();
    this.log('player', name, text, playerId);
    if (!directed) return Promise.resolve();
    const generation = this.generation;
    const task = async () => {
      if (generation !== this.generation || this.state.status !== 'running') return;
      this.busy = true; const abort = new AbortController(); this.abort = abort; this.emit('change');
      const context = { state: structuredClone(this.state), playerId, text, personality: this.personality, audioTags: this.audio.snapshot().assets.map(a => ({ tag: a.tag, bus: a.bus })) };
      try {
        let decision = decisionSchema.parse(await this.dm.decide(context, abort.signal));
        if (abort.signal.aborted) return;
        if (decision.tools.length) {
          const results = decision.tools.map(tool => {
            try { return { tool, result: this.execute(tool) }; }
            catch (e) { const error = e instanceof Error ? e.message : 'Tool failed'; this.log('system', 'Tool rejected', error); return { tool, error }; }
          });
          decision = decisionSchema.parse(await this.dm.decide({ ...context, state: structuredClone(this.state), results }, abort.signal));
          if (abort.signal.aborted) return;
          if (decision.tools.length) throw new Error('AI requested extra tools on the results pass; turn stopped.');
        }
        if (decision.text.trim()) {
          this.log('dm', 'Zog', decision.text);
          await this.voice.speak(decision.text, abort.signal);
        }
      } catch (e) { if (!abort.signal.aborted) this.log('system', 'Turn error', e instanceof Error ? e.message : String(e)); }
      finally { this.busy = false; this.emit('change'); }
    };
    this.queue = this.queue.then(task, task); return this.queue;
  }
  execute(input: unknown) {
    if (this.state.status !== 'running') throw new Error('Start/resume the session first.');
    const tool: Tool = toolSchema.parse(input);
    // Rules execute against a copy; exceptions cannot leave partially mutated game state.
    const next = structuredClone(this.state);
    let result: unknown;
    if (tool.type === 'audio') { this.audio.play(tool.bus, tool.tag); result = { playing: tool.tag, bus: tool.bus }; }
    else result = applyRule(next, tool);
    next.events.push({ id: randomUUID(), at: new Date().toISOString(), sessionId: next.sessionId, tool, result });
    this.store.save(next); this.state = next;
    this.log('rules', 'Engine', JSON.stringify({ tool, result }));
    return result;
  }
  assign(playerId: string, characterId: string) {
    const character = this.state.characters.find(c => c.id === characterId && c.kind === 'pc');
    if (!character) throw new Error('Unknown player character.');
    if (character.playerId && character.playerId !== playerId) throw new Error('Character is assigned to another player.');
    for (const c of this.state.characters) if (c.playerId === playerId) delete c.playerId;
    character.playerId = playerId; this.save();
  }
  async idle() { await this.queue; }
}
