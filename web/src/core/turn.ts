/**
 * 回合流水线（05-backend-interactions §6.2 固定顺序；P1-03 接入经济与日期，后续步骤按槽位插入）。
 * 时间只在 endTurn 内推进一次；顺序变化必须更新文档并重跑固定种子回归。
 */
import { settleCity, seasonOfMonth } from './economy';
import { appendLog } from './log';
import type { Balance } from '../data/schemas';
import type { GameState } from './types';

export function advanceDate(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/**
 * 结束回合：经济结算 → 日期推进 → 写日志。
 * 确定性：不引入随机数与系统时钟；同输入必然同输出。
 * 城池月度指令标记用月份戳记录，跨月后自动失效，无需在这里清理。
 */
export function endTurn(state: GameState, balance: Balance): GameState {
  const nextDate = advanceDate(state.date.year, state.date.month);
  const season = seasonOfMonth(state.date.month);

  // 步骤 5（economy.settle，05 文档 §6.2）：全城收支/人口/民心
  const cities = Object.fromEntries(
    Object.entries(state.cities).map(([id, city]) => [id, settleCity(city, balance, season)])
  );

  const next: GameState = { ...state, date: nextDate, cities };

  // 步骤 14（save.autosave 之前的日志条）：记录新月份
  return {
    ...next,
    log: appendLog(state, `${nextDate.year}年${nextDate.month}月结算完成`, nextDate)
  };
}
