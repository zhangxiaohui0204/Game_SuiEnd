/**
 * 结构化日志（02-module-spec §2.18）。
 * 只保留最近 100 条（存档设计 §3.1）：全量日志会让存档无限膨胀，UI 日志条只需近期记录。
 */
import type { GameDate, GameState, LogEntry } from './types';

export const LOG_LIMIT = 100;

/** 回合序号：以 617 年正月为第 1 回合，便于日志与回放对齐。 */
export function turnIndex(date: GameDate): number {
  return (date.year - 617) * 12 + date.month;
}

/**
 * 追加一条日志，返回新的日志数组（不突变输入）。
 * date 缺省取当前状态日期；跨月结算时传入新日期，日志序号才与回合一致。
 */
export function appendLog(state: GameState, text: string, date: GameDate = state.date): LogEntry[] {
  const entry: LogEntry = { turn: turnIndex(date), text };
  return [...state.log, entry].slice(-LOG_LIMIT);
}
