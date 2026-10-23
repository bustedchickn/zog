import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState, toolSchema } from '../server/domain.js';
import { applyRule, roll } from '../server/rules.js';
test('dice preserve individual results, modifiers and bounded cryptographic ranges', () => {
  assert.deepEqual(roll('2d6-3', () => 4), { expression: '2d6-3', dice: [4, 4], modifier: -3, total: 5 });
  for (const bad of ['0d6', '100d6', '1d1', '1d9999', '1d6;process.exit()', '999999999d6', '1d6+Infinity']) assert.throws(() => roll(bad));
  for (let i = 0; i < 200; i++) { const n = roll('1d20').total; assert.ok(n >= 1 && n <= 20); }
});
test('2014 checks and saves do not automatically succeed on natural 20 or fail on 1', () => {
  const state = initialState();
  const check = { type: 'check', characterId: 'rowan', ability: 'str', dc: 30, mode: 'normal' } as const;
  assert.equal((applyRule(state, check, () => 20) as {success: boolean}).success, false);
  assert.equal((applyRule(state, { ...check, type: 'save', dc: 3 }, () => 1) as {success: boolean}).success, true);
});
test('advantage selects the higher die, disadvantage the lower', () => {
  for (const [mode, expected] of [['advantage', 18], ['disadvantage', 2]] as const) {
    const dice = [2, 18];
    const result = applyRule(initialState(), { type: 'check', characterId: 'pip', ability: 'dex', dc: 12, mode }, () => dice.shift()!) as {natural: number; total: number};
    assert.equal(result.natural, expected); assert.equal(result.total, expected + 3);
  }
});
test('attack natural 1 misses and natural 20 doubles damage dice, not modifier', () => {
  const tool = { type: 'attack', attackerId: 'rowan', targetId: 'rat', mode: 'normal' } as const;
  let state = initialState();
  const miss = applyRule(state, tool, () => 1) as {hit: boolean}; assert.equal(miss.hit, false); assert.equal(state.characters[2].hp, 7);
  state = initialState(); const values = [20, 2, 1];
  const hit = applyRule(state, tool, () => values.shift()!) as {damage: {dice: number[]; total: number}; critical: boolean};
  assert.equal(hit.critical, true); assert.deepEqual(hit.damage.dice, [2, 1]); assert.equal(hit.damage.total, 6); assert.equal(state.characters[2].hp, 1);
});
test('damage never heals or drops below zero; initiative stores stable results', () => {
  const state = initialState();
  applyRule(state, { type: 'damage', characterId: 'rat', expression: '1d6-9', reason: 'test' }, () => 1); assert.equal(state.characters[2].hp, 7);
  applyRule(state, { type: 'damage', characterId: 'rat', expression: '2d20', reason: 'fall' }, () => 20); assert.equal(state.characters[2].hp, 0);
  const order = applyRule(state, { type: 'initiative', characterIds: ['rowan', 'pip'] }, () => 10) as {id: string}[];
  assert.equal(order[0].id, 'pip'); assert.equal(state.characters[1].initiative, 13);
});
test('tool validation rejects unknown, overpowered structural and extra fields', () => {
  for (const tool of [{ type: 'set_hp', hp: 999 }, { type: 'attack', attackerId: 'rowan', targetId: 'rat', mode: 'normal', result: 20 }, { type: 'check', characterId: 'rowan', ability: 'luck', dc: 1, mode: 'normal' }, { type: 'audio', bus: 'narration', tag: '../../secret' }]) assert.equal(toolSchema.safeParse(tool).success, false);
});
