import { z } from 'zod';
export const ability = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']);
export type Ability = z.infer<typeof ability>;
export type Character = { id: string; name: string; kind: 'pc' | 'npc'; playerId?: string; ac: number; hp: number; maxHp: number; abilities: Record<Ability, number>; attackBonus: number; damage: string; initiative?: number };
export type Entry = { id: string; at: string; sessionId: string; speaker: string; playerId?: string; kind: 'player' | 'dm' | 'system' | 'rules'; text: string };
export type State = {
  preferences?: { personality: string };
  campaign: { id: string; name: string; tone: string; locationId: string; facts: string[]; locations: { id: string; name: string; description: string }[]; npcs: { id: string; name: string; personality: string }[]; quests: { id: string; description: string; status: string }[] };
  sessions: { id: string; startedAt: string; endedAt?: string }[];
  sessionId: string; status: 'idle' | 'running' | 'paused'; characters: Character[]; transcript: Entry[];
  events: { id: string; at: string; sessionId: string; tool: unknown; result: unknown }[];
};
const id = z.string().min(1).max(80);
export const toolSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('roll'), expression: z.string().max(30), reason: z.string().min(1).max(200) }).strict(),
  z.object({ type: z.enum(['check', 'save']), characterId: id, ability, dc: z.number().int().min(1).max(30), mode: z.enum(['normal', 'advantage', 'disadvantage']) }).strict(),
  z.object({ type: z.literal('initiative'), characterIds: z.array(id).min(1).max(20) }).strict(),
  z.object({ type: z.literal('attack'), attackerId: id, targetId: id, mode: z.enum(['normal', 'advantage', 'disadvantage']) }).strict(),
  z.object({ type: z.literal('damage'), characterId: id, expression: z.string().max(30), reason: z.string().min(1).max(200) }).strict(),
  z.object({ type: z.literal('remember'), fact: z.string().min(1).max(500) }).strict(),
  z.object({ type: z.literal('travel'), locationId: id }).strict(),
  z.object({ type: z.literal('audio'), bus: z.enum(['music', 'ambience', 'sfx']), tag: z.string().min(1).max(50) }).strict()
]);
export type Tool = z.infer<typeof toolSchema>;
export const decisionSchema = z.object({ text: z.string().max(2000), tools: z.array(toolSchema).max(5) }).strict();
export type Decision = z.infer<typeof decisionSchema>;
export function initialState(): State {
  return {
    campaign: { id: 'lantern', name: 'The Bell Beneath Blackwater', locationId: 'tavern', tone: process.env.CAMPAIGN_TONE ?? 'Mysterious but welcoming fantasy.',
      facts: ['The party began at the Lantern & Lark tavern.', 'A bell rings beneath the abandoned Blackwater watchtower at midnight.'],
      locations: [{ id: 'tavern', name: 'Lantern & Lark', description: 'Rain taps the windows; amber firelight warms the crowded common room.' }, { id: 'tower', name: 'Blackwater Watchtower', description: 'A flooded cellar conceals an old signal bell and one hostile giant rat.' }],
      npcs: [{ id: 'mara', name: 'Mara Reed', personality: 'A dry-witted innkeeper who counts cups whenever nervous. Wants the tower made safe.' }],
      quests: [{ id: 'bell', description: 'Discover who rings the submerged bell and make the watchtower safe.', status: 'open' }] },
    sessions: [], sessionId: '', status: 'idle', transcript: [], events: [], characters: [
      { id: 'rowan', name: 'Rowan', kind: 'pc', ac: 16, hp: 12, maxHp: 12, abilities: { str: 3, dex: 1, con: 2, int: 0, wis: 1, cha: -1 }, attackBonus: 5, damage: '1d8+3' },
      { id: 'pip', name: 'Pip', kind: 'pc', ac: 14, hp: 9, maxHp: 9, abilities: { str: -1, dex: 3, con: 1, int: 1, wis: 2, cha: 0 }, attackBonus: 5, damage: '1d6+3' },
      { id: 'rat', name: 'Giant rat', kind: 'npc', ac: 12, hp: 7, maxHp: 7, abilities: { str: -2, dex: 2, con: 0, int: -4, wis: 0, cha: -3 }, attackBonus: 4, damage: '1d4+2' }
    ]
  };
}
