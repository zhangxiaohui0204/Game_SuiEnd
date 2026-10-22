/**
 * 人事与忠诚：本模块提供忠诚拆解与共享人事公式（相性距离、职业状态、月份戳、fork 随机流）。
 * 月度结算在 personnelSettle.ts，命令在 personnelCommands.ts。
 *
 * 忠诚公式来自 GAME_DESIGN §4.4。P2-01 已接入的项：
 * - 忠诚回归、君主魅力、势力声望、相性、闲置惩罚；
 * 官职、俸禄、战败/离间仍待后续任务，返回 null 并由 UI 标注“P2 接入”。
 * 拆解本身只做展示，结算由 personnelSettle 在 turn.end 中调用。
 */
import type { Balance } from '../data/schemas';
import { fork, nextFloat } from './rng';
import type { GameState, OfficerCareer, Rng } from './types';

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

/** 相性环形距离：0..75。 */
export function affinityGap(a: number, b: number): number {
  const diff = Math.abs(a - b);
  return Math.min(diff, 150 - diff);
}

/** 取武将职业状态；旧档或新增武将没有记录时返回默认值。 */
export function careerOf(state: GameState, officerId: string): OfficerCareer {
  return (
    state.personnel.officers[officerId] ?? {
      idleMonths: 0,
      rewardCount: 0,
      officeId: null
    }
  );
}

/** 月份戳：用于同月一次限制。 */
export function monthStamp(date: GameState['date']): number {
  return date.year * 100 + date.month;
}

/**
 * 从独立 fork 取一个 [0,1) 随机数，并把 fork 计数器写回主 rng。
 * 不消耗主 rng.counter，保证固定种子回放稳定。
 */
export function rollFork(rng: Rng, label: string): [number, Rng] {
  const forked = fork(rng, label);
  const [value, advanced] = nextFloat(forked);
  return [value, { ...rng, forks: { ...rng.forks, [label]: advanced.counter } }];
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
    {
      key: 'affinity',
      label: '相性',
      value:
        ruler === undefined
          ? null
          : round1(
              balance.loyalty.affinityRange *
                (1 -
                  (2 * affinityGap(officer.affinity, ruler.affinity)) /
                    balance.loyalty.affinityGapMax)
            ),
      available: ruler !== undefined
    },
    {
      key: 'prestige',
      label: '势力声望',
      value:
        faction === undefined ? null : round1(faction.prestige / balance.loyalty.prestigeDivisor),
      available: faction !== undefined
    },
    {
      key: 'idle',
      label: '闲置惩罚',
      value: round1(
        0 - Math.min(careerOf(state, officerId).idleMonths, balance.loyalty.idlePenaltyMax)
      ),
      available: true
    },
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
