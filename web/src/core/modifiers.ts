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

/** 空修正的引用值：用于「没有政策时结果与接入前逐字段一致」的快速判定。 */
const NO_MODIFIERS: ModifierSet = Object.freeze(emptyModifiers());

/** 修正是否全为 0（避免在热路径上做无意义的乘算与浮点误差）。 */
export function hasAnyModifier(modifiers: ModifierSet): boolean {
  return MODIFIER_KEYS.some((key) => modifiers[key] !== 0);
}

/** 按势力取修正；势力不存在或无政策时返回空修正（不返回 null，调用方少一层判空）。 */
export function modifiersOf(state: GameState, factionId: string, balance: Balance): ModifierSet {
  return aggregatePolicyModifiers(state, factionId, balance);
}

export { NO_MODIFIERS };

/**
 * 把「比例修正」应用到数值上（如 goldIncome +0.15 → ×1.15）。
 * 未接政策或修正为 0 时**原样返回**，保证接入前的既有数值分毫不变。
 */
export function applyRatio(value: number, modifier: number): number {
  return modifier === 0 ? value : value * (1 + modifier);
}
