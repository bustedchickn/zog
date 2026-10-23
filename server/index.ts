import { resolve, dirname } from 'node:path';
import { AudioDirector } from './audio.js';
import { MockDM, HostedDM } from './ai.js';
import { loadConfig } from './config.js';
import { DiscordGateway } from './discord.js';
import { createApp } from './http.js';
import { Session } from './session.js';
import { Store } from './store.js';
import { HostedSpeaker, HostedTranscriber, MockSpeaker, MockTranscriber, VoiceEngine } from './voice.js';
const config = loadConfig();
const store = new Store(config.DATABASE_PATH);
const audio = new AudioDirector(resolve(dirname(config.DATABASE_PATH), 'assets'));
const voice = new VoiceEngine(config.STT_PROVIDER === 'mock' ? new MockTranscriber() : new HostedTranscriber(config.hosted), config.TTS_PROVIDER === 'mock' ? new MockSpeaker() : new HostedSpeaker(config.hosted), audio);
const session = new Session(store, config.AI_PROVIDER === 'mock' ? new MockDM() : new HostedDM(config.hosted), voice, audio, config.PERSONALITY);
const gateway = new DiscordGateway(session);
audio.onChange = () => session.emit('change');
const app = createApp(session, gateway, { ai: config.AI_PROVIDER, stt: config.STT_PROVIDER, tts: config.TTS_PROVIDER, model: config.AI_MODEL, sttModel: config.STT_MODEL, ttsModel: config.TTS_MODEL, voice: config.TTS_VOICE });
const server = app.listen(config.PORT, '127.0.0.1', () => console.log(`Zog dashboard/API: http://127.0.0.1:${config.PORT} (dev dashboard: http://127.0.0.1:5173)`));
if (process.env.DISCORD_TOKEN) void gateway.login(process.env.DISCORD_TOKEN).then(() => { console.log('Discord gateway ready.'); session.emit('change'); }).catch(error => session.log('system', 'Discord login', error instanceof Error ? error.message : 'Login failed.'));
let closing = false;
async function close() {
  if (closing) return; closing = true;
  await gateway.close(); await session.idle(); audio.closeOutput(); store.close(); server.closeAllConnections(); server.close();
}
process.on('SIGINT', () => { void close(); }); process.on('SIGTERM', () => { void close(); });
