/**
 * 人事与忠诚（P1-08 只做透明化预览；完整结算归 P2-01）。
 *
 * 忠诚公式来自 GAME_DESIGN §4.4。P1 可计算的项：
 * - 忠诚回归、君主魅力、势力声望；
 * 官职、俸禄、相性、闲置、战败/离间尚未接入，返回 null 并由 UI 标注“P2 接入”。
 * 这里只做展示，不参与 turn.end 结算，避免提前实现 P2 规则。
 */
import type { Balance } from '../data/schemas';
import type { GameState } from './types';

export interface LoyaltyFactor {
  key: string;
  label: string;
  /** null 表示规则尚未接入，UI 显示“P2 接入”。 */
  value: number | null;
  available: boolean;
}

export interface LoyaltyBreakdown {
  current: number;
  factors: LoyaltyFactor[];
  /** 已接入分项的合计，仅作参考，不代表下月实际变化。 */
  availableTotal: number;
  pendingCount: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 返回武将忠诚的分项拆解；武将不存在时返回 null。
 * 调用方只传玩家可见的武将，权限与情报过滤由 UI/selector 负责。
 */
export function explainLoyalty(
  state: GameState,
  officerId: string,
  balance: Balance
): LoyaltyBreakdown | null {
  const officer = state.officers[officerId];
  if (officer === undefined) {
    return null;
  }

  const faction = officer.factionId === null ? undefined : state.factions[officer.factionId];
  const ruler = faction === undefined ? undefined : state.officers[faction.rulerId];

  const factors: LoyaltyFactor[] = [
    {
      key: 'regression',
      label: '忠诚回归',
      value: round1(
        (balance.loyalty.regressionBase - officer.loyalty) * balance.loyalty.regressionRate
      ),
      available: true
    },
    { key: 'office', label: '官职加成', value: null, available: false },
    { key: 'salary', label: '俸禄', value: null, available: false },
    {
      key: 'charm',
      label: '君主魅力',
      value: ruler === undefined ? null : round1(ruler.stats.charm / balance.loyalty.charmDivisor),
      available: ruler !== undefined
    },
    { key: 'affinity', label: '相性', value: null, available: false },
    {
      key: 'prestige',
      label: '势力声望',
      value:
        faction === undefined ? null : round1(faction.prestige / balance.loyalty.prestigeDivisor),
      available: faction !== undefined
    },
    { key: 'idle', label: '闲置惩罚', value: null, available: false },
    { key: 'battle', label: '战败/离间', value: null, available: false }
  ];

  const availableTotal = round1(factors.reduce((sum, factor) => sum + (factor.value ?? 0), 0));

  return {
    current: officer.loyalty,
    factors,
    availableTotal,
    pendingCount: factors.filter((factor) => !factor.available).length
  };
}
