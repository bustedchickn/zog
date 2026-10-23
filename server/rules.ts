import { randomInt } from 'node:crypto';
import type { Character, State, Tool } from './domain.js';
export type Random = (sides: number) => number;
export const secureRandom: Random = sides => randomInt(1, sides + 1);
export function roll(expression: string, random: Random = secureRandom, critical = false) {
  const match = /^(\d{1,2})d(\d{1,4})([+-]\d{1,3})?$/i.exec(expression.trim());
  if (!match) throw new Error('Use NdS with an optional modifier, e.g. 2d6+3.');
  const count = Number(match[1]) * (critical ? 2 : 1), sides = Number(match[2]), modifier = Number(match[3] ?? 0);
  if (count < 1 || count > 40 || sides < 2 || sides > 1000) throw new Error('Dice limits: 1–40 dice; 2–1000 sides.');
  const dice = Array.from({ length: count }, () => random(sides));
  if (dice.some(n => !Number.isInteger(n) || n < 1 || n > sides)) throw new Error('Invalid random source.');
  return { expression, dice, modifier, total: dice.reduce((a, b) => a + b, 0) + modifier };
}
function d20(mode: 'normal' | 'advantage' | 'disadvantage', random: Random) {
  const dice = [roll('1d20', random).total];
  if (mode !== 'normal') dice.push(roll('1d20', random).total);
  return { dice, natural: mode === 'disadvantage' ? Math.min(...dice) : Math.max(...dice) };
}
function character(state: State, id: string): Character {
  const found = state.characters.find(c => c.id === id);
  if (!found) throw new Error(`Unknown character: ${id}`);
  return found;
}
export function applyRule(state: State, tool: Exclude<Tool, { type: 'audio' }>, random: Random = secureRandom): unknown {
  switch (tool.type) {
    case 'travel': {
      const location = state.campaign.locations.find(l => l.id === tool.locationId);
      if (!location) throw new Error('Unknown location.');
      state.campaign.locationId = location.id;
      return { location: location.name };
    }
    case 'roll': return roll(tool.expression, random);
    case 'check': case 'save': {
      const c = character(state, tool.characterId), result = d20(tool.mode, random), total = result.natural + c.abilities[tool.ability];
      return { ...result, modifier: c.abilities[tool.ability], total, dc: tool.dc, success: total >= tool.dc };
    }
    case 'initiative': {
      if (new Set(tool.characterIds).size !== tool.characterIds.length) throw new Error('Duplicate initiative participants.');
      const participants = tool.characterIds.map(id => character(state, id));
      const order = participants.map(c => ({ id: c.id, ...roll(`1d20${c.abilities.dex >= 0 ? '+' : ''}${c.abilities.dex}`, random) }));
      for (const item of order) character(state, item.id).initiative = item.total;
      return order.sort((a, b) => b.total - a.total); // Ties remain in supplied order; DM resolves ties.
    }
    case 'attack': {
      const attacker = character(state, tool.attackerId), target = character(state, tool.targetId);
      if (attacker.id === target.id || attacker.hp === 0 || target.hp === 0) throw new Error('Attack requires distinct conscious combatants.');
      const result = d20(tool.mode, random), total = result.natural + attacker.attackBonus;
      const hit = result.natural === 20 || (result.natural !== 1 && total >= target.ac);
      const damage = hit ? roll(attacker.damage, random, result.natural === 20) : null;
      if (damage) target.hp = Math.max(0, target.hp - Math.max(0, damage.total));
      return { ...result, total, ac: target.ac, hit, critical: result.natural === 20, damage, hp: target.hp };
    }
    case 'damage': {
      const target = character(state, tool.characterId), damage = roll(tool.expression, random);
      target.hp = Math.max(0, target.hp - Math.max(0, damage.total));
      return { ...damage, hp: target.hp, reason: tool.reason };
    }
    case 'remember':
      if (!state.campaign.facts.includes(tool.fact)) state.campaign.facts.push(tool.fact);
      return { remembered: tool.fact };
  }
}
