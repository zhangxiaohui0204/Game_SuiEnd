/**
 * 修正聚合（P2-06）：把已生效政策的 effects 累加成统一结构。
 * 禁止业务函数里散落 `if (policy === '...')`；新增政策只改数据。
 */
import type { Balance } from '../data/schemas';
import type { GameState } from './types';

export const MODIFIER_KEYS = [
  'goldIncome',
  'foodIncome',
  'morale',
  'loyalty',
  'recruitChance',
  'defense',
  'attack',
  'moveSpeed',
  'supplyCost',
  'buildSpeed',
  'populationGrowth',
  'order'
] as const;

export type ModifierKey = (typeof MODIFIER_KEYS)[number];

export type ModifierSet = Record<ModifierKey, number>;

export function emptyModifiers(): ModifierSet {
  return {
    goldIncome: 0,
    foodIncome: 0,
    morale: 0,
    loyalty: 0,
    recruitChance: 0,
    defense: 0,
    attack: 0,
    moveSpeed: 0,
    supplyCost: 0,
    buildSpeed: 0,
    populationGrowth: 0,
    order: 0
  };
}

/** 只聚合该势力当前 active 的政策；按政策 id 累加，效果可叠加。 */
export function aggregatePolicyModifiers(
  state: GameState,
  factionId: string,
  balance: Balance
): ModifierSet {
  const result = emptyModifiers();
  for (const policy of state.policies) {
    if (policy.factionId !== factionId || !policy.active) {
      continue;
    }
    const effects = balance.policy.policies[policy.id]?.effects;
    if (effects === undefined) {
      continue;
    }
    for (const key of MODIFIER_KEYS) {
      const value = effects[key];
      if (typeof value === 'number') {
        result[key] += value;
      }
    }
  }
  return result;
}

export { aggregatePolicyModifiers as aggregate };
