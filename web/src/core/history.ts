/**
 * 历史锚点（P2-08b）：条件触发、目标权重、active/broken 永久状态与事件调度。
 * 只写 flags/pendingEvents/log，不直接改城池、武将或军团；不刷兵、不传送。
 */
import type { Balance } from '../data/schemas';
import { relationOf } from './diplomacy';
import { appendLog } from './log';
import type { DomainEvent, GameDate, GameState } from './types';

type HistoryConfig = Balance['history'];
type HistoryAnchor = HistoryConfig['anchors'][number];

export const HISTORY_ACTIVE_PREFIX = 'history.anchor';
export const HISTORY_GRUDGE_PREFIX = 'history.grudge';

export interface HistoryObservation {
  state: GameState;
  events: DomainEvent[];
  weights: Record<string, number>;
  grudge: Record<string, number>;
}

export interface HistoryAllObservation {
  state: GameState;
  events: DomainEvent[];
  byFaction: Record<string, { weights: Record<string, number>; grudge: Record<string, number> }>;
}

function monthIndex(date: GameDate): number {
  return date.year * 12 + date.month - 1;
}

function compareDate(a: GameDate, b: GameDate): number {
  return a.year !== b.year ? a.year - b.year : a.month - b.month;
}

function addMonths(date: GameDate, months: number): GameDate {
  const total = date.year * 12 + (date.month - 1) + months;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

export function historyActiveKey(anchorId: string): string {
  return `${HISTORY_ACTIVE_PREFIX}.${anchorId}.active`;
}

export function historyBrokenKey(anchorId: string): string {
  return `${HISTORY_ACTIVE_PREFIX}.${anchorId}.broken`;
}

export function historyScheduledKey(anchorId: string): string {
  return `${HISTORY_ACTIVE_PREFIX}.${anchorId}.scheduled`;
}

function grudgeValueKey(cityId: string): string {
  return `${HISTORY_GRUDGE_PREFIX}.${cityId}`;
}

function grudgeUntilKey(cityId: string): string {
  return `${HISTORY_GRUDGE_PREFIX}.${cityId}.until`;
}

/** 未过期的破盟警惕值；只读，不清理 flag。 */
export function grudgeValueOf(state: GameState, cityId: string, date: GameDate): number {
  const value = state.flags[grudgeValueKey(cityId)] ?? 0;
  const until = state.flags[grudgeUntilKey(cityId)] ?? 0;
  return monthIndex(date) < until ? value : 0;
}

function conditionsMet(state: GameState, factionId: string, anchor: HistoryAnchor): boolean {
  const conditions = anchor.conditions;
  const cities = Object.values(state.cities).filter((city) => city.factionId === factionId);
  if (conditions.minCities !== undefined && cities.length < conditions.minCities) {
    return false;
  }
  if (conditions.maxCities !== undefined && cities.length > conditions.maxCities) {
    return false;
  }
  for (const owner of conditions.cityOwner ?? []) {
    if (state.cities[owner.cityId]?.factionId !== owner.factionId) {
      return false;
    }
  }
  for (const owner of conditions.cityNotOwner ?? []) {
    if (state.cities[owner.cityId]?.factionId === owner.factionId) {
      return false;
    }
  }
  if (
    conditions.relationBelow !== undefined &&
    relationOf(state, factionId, conditions.relationBelow.targetFactionId) >=
      conditions.relationBelow.value
  ) {
    return false;
  }
  if (conditions.flag !== undefined && state.flags[conditions.flag] === undefined) {
    return false;
  }
  if (conditions.notFlag !== undefined && state.flags[conditions.notFlag] !== undefined) {
    return false;
  }
  return true;
}

function markBroken(
  state: GameState,
  anchor: HistoryAnchor,
  date: GameDate,
  applyGrudge: boolean
): { state: GameState; event: DomainEvent } {
  const flags = { ...state.flags };
  flags[historyBrokenKey(anchor.id)] = monthIndex(date);
  delete flags[historyActiveKey(anchor.id)];
  if (applyGrudge && anchor.breakEffect !== undefined) {
    flags[grudgeValueKey(anchor.breakEffect.grudgeTargetCityId)] = anchor.breakEffect.value;
    flags[grudgeUntilKey(anchor.breakEffect.grudgeTargetCityId)] =
      monthIndex(date) + anchor.breakEffect.months;
  }
  return {
    state: {
      ...state,
      flags,
      log: appendLog(state, `历史锚点「${anchor.id}」破灭`, date)
    },
    event: {
      type: 'history.anchor',
      anchorId: anchor.id,
      factionId: anchor.factionId,
      status: 'broken'
    }
  };
}

/** 单势力观察：窗口 → 条件 → active/broken → 权重/警惕/事件调度。 */
export function observeAnchors(
  state: GameState,
  factionId: string,
  date: GameDate,
  config: HistoryConfig
): HistoryObservation {
  let current = state;
  const events: DomainEvent[] = [];
  const weights: Record<string, number> = {};
  const grudge: Record<string, number> = {};
  const anchors = config.anchors
    .filter((anchor) => anchor.factionId === factionId)
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const anchor of anchors) {
    if (current.flags[historyBrokenKey(anchor.id)] !== undefined) {
      continue;
    }
    if (compareDate(date, anchor.window.to) > 0) {
      const broken = markBroken(current, anchor, date, false);
      current = broken.state;
      events.push(broken.event);
      continue;
    }
    if (compareDate(date, anchor.window.from) < 0) {
      continue;
    }

    const active = current.flags[historyActiveKey(anchor.id)] !== undefined;
    if (!conditionsMet(current, factionId, anchor)) {
      if (active) {
        const broken = markBroken(current, anchor, date, true);
        current = broken.state;
        events.push(broken.event);
      }
      continue;
    }

    if (!active) {
      current = {
        ...current,
        flags: { ...current.flags, [historyActiveKey(anchor.id)]: 1 },
        log: appendLog(current, `历史锚点「${anchor.id}」生效`, date)
      };
      events.push({
        type: 'history.anchor',
        anchorId: anchor.id,
        factionId,
        status: 'active'
      });
    }

    if (anchor.setFlag !== undefined) {
      current = {
        ...current,
        flags: { ...current.flags, [anchor.setFlag]: 1 }
      };
    }

    if (
      anchor.scheduleEvent !== undefined &&
      current.flags[historyScheduledKey(anchor.id)] === undefined
    ) {
      const schedule = {
        id: `history-schedule-${anchor.id}`,
        eventId: 'event.schedule',
        due: addMonths(date, anchor.scheduleEvent.months),
        payload: { eventId: anchor.scheduleEvent.eventId }
      };
      current = {
        ...current,
        pendingEvents: [
          ...current.pendingEvents.filter((event) => event.id !== schedule.id),
          schedule
        ],
        flags: { ...current.flags, [historyScheduledKey(anchor.id)]: 1 },
        log: appendLog(current, `历史锚点「${anchor.id}」调度事件`, date)
      };
    }

    weights[anchor.targetCityId] = Math.min(
      100,
      (weights[anchor.targetCityId] ?? 0) + anchor.weight
    );
  }

  for (const anchor of anchors) {
    const target = anchor.breakEffect?.grudgeTargetCityId;
    if (target === undefined) {
      continue;
    }
    const value = grudgeValueOf(current, target, date);
    if (value > 0) {
      grudge[target] = Math.min(100, (grudge[target] ?? 0) + value);
    }
  }

  return { state: current, events, weights, grudge };
}

/** 全体势力观察；按 factionId 排序，输出每势力权重/警惕。 */
export function observeAllAnchors(
  state: GameState,
  balance: Balance,
  date: GameDate
): HistoryAllObservation {
  let current = state;
  const events: DomainEvent[] = [];
  const byFaction: HistoryAllObservation['byFaction'] = {};
  for (const factionId of Object.keys(current.factions).sort()) {
    const observed = observeAnchors(current, factionId, date, balance.history);
    current = observed.state;
    events.push(...observed.events);
    byFaction[factionId] = { weights: observed.weights, grudge: observed.grudge };
  }
  return { state: current, events, byFaction };
}
