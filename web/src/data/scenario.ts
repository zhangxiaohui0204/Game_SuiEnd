/**
 * 首版剧本常量（P1）。
 * 617 年正月开局，玩家默认唐；正式选槽与势力选择在 P1-10c 接入。
 */
import type { Scenario } from '../core/types';

export const SUI_617_SCENARIO: Scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
};
