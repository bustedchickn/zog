import 'dotenv/config';
import { z } from 'zod';
export function loadConfig() {
  const provider = z.enum(['mock', 'openai']);
  const env = z.object({
    AI_PROVIDER: provider.default('mock'), STT_PROVIDER: provider.default('mock'), TTS_PROVIDER: provider.default('mock'),
    PORT: z.coerce.number().int().min(1024).max(65535).default(3001), DATABASE_PATH: z.string().default('data/zog.sqlite'),
    OPENAI_API_KEY: z.string().default(''), OPENAI_BASE_URL: z.url().default('https://api.openai.com/v1'),
    AI_MODEL: z.string().default('gpt-4.1-mini'), STT_MODEL: z.string().default('gpt-4o-mini-transcribe'), TTS_MODEL: z.string().default('gpt-4o-mini-tts'), TTS_VOICE: z.string().default('onyx'),
    PERSONALITY: z.string().default('Mildly eccentric and theatrical; concise, warm, and curious.')
  }).parse(process.env);
  if ([env.AI_PROVIDER, env.STT_PROVIDER, env.TTS_PROVIDER].includes('openai') && !env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is required for hosted providers.');
  return { ...env, hosted: { key: env.OPENAI_API_KEY, baseUrl: env.OPENAI_BASE_URL, aiModel: env.AI_MODEL, sttModel: env.STT_MODEL, ttsModel: env.TTS_MODEL, voice: env.TTS_VOICE } };
}
