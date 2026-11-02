/**
 * 回合流水线（05-backend-interactions §6.2 固定顺序）。
 * P1-09 在 economy 前接入：行军 → 战斗 → 城池易主。
 * P2-01 在日期推进前接入人事结算；结算顺序为 行军/战斗 → 经济 → 人事 → 日期推进 → 日志。
 * 时间只在 endTurn/resolveTurn 内推进一次；顺序变化必须更新文档并重跑固定种子回归。
 */
import { resolveDiplomacyReplies, tickDiplomacy } from './diplomacy';
import { replenishFactionHorses, settleCity, seasonOfMonth } from './economy';
import { rollEvents } from './events';
import { observeAllAnchors } from './history';
import { resolveIntelExpiry } from './intel';
import { appendLog } from './log';
import { modifiersOf } from './modifiers';
import { successionTick } from './succession';
import { resolveMovement } from './military';
import { settlePersonnel } from './personnelSettle';
import { advancePolicies } from './policy';
import type { Balance } from '../data/schemas';
import type { BattleReport, DomainEvent, GameState } from './types';

export interface TurnResolution {
  state: GameState;
  reports: BattleReport[];
  eliminatedFactionIds: string[];
  events: DomainEvent[];
}

export function advanceDate(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/**
 * 结束回合完整结算：行军/战斗 → 经济 → 人事 → 日期推进 → 日志。
 * 战报是瞬时结果，放在返回值里交给命令层转为 DomainEvent，不写 GameState。
 */
export function resolveTurn(state: GameState, balance: Balance): TurnResolution {
  const movement = resolveMovement(state, balance);
  const nextDate = advanceDate(state.date.year, state.date.month);
  const season = seasonOfMonth(state.date.month);

  const cities = Object.fromEntries(
    Object.entries(movement.state.cities).map(([id, city]) => [
      id,
      // 政策修正按城池所属势力取（P2-06 接入经济）：金/粮收入、人口增长、民心。
      settleCity(city, balance, season, modifiersOf(movement.state, city.factionId, balance))
    ])
  );

  const factions = replenishFactionHorses(movement.state.factions, balance);
  const policyAdvance = advancePolicies({ ...movement.state, cities, factions }, balance);
  const settled = settlePersonnel(policyAdvance.state, balance, nextDate);
  const diplomacyTick = tickDiplomacy(settled.state, balance);
  const dated: GameState = { ...diplomacyTick.state, date: nextDate };
  const replies = resolveDiplomacyReplies(dated, nextDate, balance);
  const historyObserved = observeAllAnchors(replies.state, balance, nextDate);
  const intelExpired = resolveIntelExpiry(historyObserved.state, nextDate);
  const succession = successionTick(intelExpired.state, balance, nextDate);
  const eventRoll = rollEvents(succession.state, balance, nextDate);
  return {
    state: {
      ...eventRoll.state,
      log: appendLog(eventRoll.state, `${nextDate.year}年${nextDate.month}月结算完成`, nextDate)
    },
    reports: movement.reports,
    eliminatedFactionIds: movement.eliminatedFactionIds,
    events: [
      ...policyAdvance.events,
      ...settled.events,
      ...diplomacyTick.events,
      ...replies.events,
      ...historyObserved.events,
      ...intelExpired.events,
      ...succession.events,
      ...eventRoll.events
    ]
  };
}

/**
 * 结束回合并只返回新状态（测试与只关心状态的调用方使用）。
 * 需要战报时调用 resolveTurn。
 */
export function endTurn(state: GameState, balance: Balance): GameState {
  return resolveTurn(state, balance).state;
}
