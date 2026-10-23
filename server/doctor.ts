import { generateDependencyReport } from '@discordjs/voice';
import OpusScript from 'opusscript';
console.log(generateDependencyReport());
const opus = new OpusScript(48000, 2, OpusScript.Application.VOIP);
const packet = opus.encode(Buffer.alloc(3840), 960);
console.log(`Opus local encode/decode: ${opus.decode(packet).length === 3840 ? 'PASS' : 'FAIL'}`);
opus.delete();
console.log('Live Discord reception/DAVE handshake still requires a configured bot and two human participants.');
