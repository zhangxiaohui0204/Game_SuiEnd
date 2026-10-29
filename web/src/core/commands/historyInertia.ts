/**
 * 历史惯性档位（P1-10c）：独立于命令分发，供 settings.historyInertia 域与 index 导出共用。
 */
import type { GameState, HistoryInertiaLevel } from '../types';

export const HISTORY_INERTIA_FLAG = 'settings.historyInertia';
export const DEFAULT_HISTORY_INERTIA: HistoryInertiaLevel = 'medium';
export const HISTORY_INERTIA_VALUES: Record<HistoryInertiaLevel, number> = {
  off: 0,
  weak: 1,
  medium: 2,
  strong: 3
};
export const HISTORY_INERTIA_ORDER: readonly HistoryInertiaLevel[] = [
  'off',
  'weak',
  'medium',
  'strong'
];

/** 读取档位；缺失或非法值回退到默认“中”，保证旧档可直接续玩。 */
export function historyInertiaOf(state: GameState): HistoryInertiaLevel {
  const raw = state.flags[HISTORY_INERTIA_FLAG];
  if (raw === HISTORY_INERTIA_VALUES.off) {
    return 'off';
  }
  if (raw === HISTORY_INERTIA_VALUES.weak) {
    return 'weak';
  }
  if (raw === HISTORY_INERTIA_VALUES.strong) {
    return 'strong';
  }
  return DEFAULT_HISTORY_INERTIA;
}
