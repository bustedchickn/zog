import { Store } from '../server/store.js';
import { Session } from '../server/session.js';
import { AudioDirector } from '../server/audio.js';
import { MockDM, type DMProvider } from '../server/ai.js';
import { MockSpeaker, MockTranscriber, VoiceEngine } from '../server/voice.js';
export function harness(dm: DMProvider = new MockDM(), path = ':memory:') {
  const store = new Store(path), audio = new AudioDirector();
  const session = new Session(store, dm, new VoiceEngine(new MockTranscriber(), new MockSpeaker(), audio), audio, 'Test personality');
  return { store, audio, session, close() { session.interrupt(); audio.closeOutput(); store.close(); } };
}
