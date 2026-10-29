/**
 * 终局判定（P4-13）：从 GameState 派生的纯函数，不写任何状态、不引入随机数。
 *
 * 口径（设计稿 §3.1）：
 * - 势力是否存活 = 是否仍有城池，与 `military.ts` 的 `stillAlive` 一致；
 *   和平吞并后残留的 factions 记录因无城池而不计入存活。
 * - 先判败亡、再判统一，二者互斥。
 * - 玩家势力记录缺失时返回 null（脏档，由 assertValid 负责拦截），不臆造结局。
 */
import type { GameDate, GameState } from './types';

export type OutcomeKind = 'victory' | 'defeat';

export interface Outcome {
  kind: OutcomeKind;
  factionId: string;
  factionName: string;
  /** 终局时点：最后一次结算后的日期。 */
  date: GameDate;
  /** 自开局（617 年正月）起算的月数，含首月。 */
  monthsPlayed: number;
  cityCount: number;
  officerCount: number;
  aliveFactionCount: number;
}

/** P1-01：全剧本固定 617 年正月开局；改开局时间时需同步这里。 */
const START_YEAR = 617;
const START_MONTH = 1;

/** 仍有城池的势力 id，按字典序返回（确定性，便于测试与展示）。 */
export function aliveFactionIds(state: GameState): string[] {
  const ids = new Set<string>();
  for (const city of Object.values(state.cities)) {
    ids.add(city.factionId);
  }
  return [...ids].filter((id) => state.factions[id] !== undefined).sort();
}

/** 开局至今的月数：617-01 为 1，618-01 为 13。 */
export function monthsPlayedOf(date: GameDate): number {
  return (date.year - START_YEAR) * 12 + (date.month - START_MONTH) + 1;
}

/** 终局封盘的统一文案：封盘闸门与按钮禁用原因共用，避免两处措辞漂移。 */
export function outcomeHoldMessage(outcome: Outcome): string {
  return outcome.kind === 'victory' ? '天下已定，无需再发号施令' : '势力已亡，无法继续行动';
}

export function deriveOutcome(state: GameState): Outcome | null {
  const faction = state.factions[state.playerFactionId];
  if (faction === undefined) {
    return null;
  }

  const alive = aliveFactionIds(state);
  const cities = Object.values(state.cities).filter((city) => city.factionId === faction.id);
  const officers = Object.values(state.officers).filter(
    (officer) => officer.alive && officer.factionId === faction.id
  );

  const base = {
    factionId: faction.id,
    factionName: faction.name,
    date: { ...state.date },
    monthsPlayed: monthsPlayedOf(state.date),
    cityCount: cities.length,
    officerCount: officers.length,
    aliveFactionCount: alive.length
  };

  if (cities.length === 0) {
    return { kind: 'defeat', ...base };
  }
  if (alive.length === 1 && alive[0] === faction.id) {
    return { kind: 'victory', ...base };
  }
  return null;
}
