/**
 * 批量操作（P4-12）：多城同令与一键补任太守。
 *
 * 设计要点：
 * - 全部按城池 id 字典序遍历，逐城复用单城命令的校验与执行（`develop` / `appoint`），
 *   保证「批量」与「逐城手点」得到完全一致的结果，不产生第二套规则。
 * - 逐城命令的日志会被丢弃，只留一条汇总，避免 10 城刷 10 行盖住其它信息。
 * - 返回的 `batch.completed` 是瞬时事件，不写存档，仅供 UI 提示。
 */
import type { Balance } from '../data/schemas';
import { develop, planDevelop } from './city';
import { appendLog } from './log';
import { appoint, planAppoint } from './personnelCommands';
import type { CommandResult, DevelopAction, DomainEvent, GameState, PostRef } from './types';

export interface BatchSkip {
  cityId: string;
  message: string;
}

export interface BatchPlan {
  /** 可执行的城池 id（字典序）。 */
  targets: string[];
  /** 会被跳过的城池与原因，用于确认弹窗预览。 */
  skipped: BatchSkip[];
}

function factionCityIds(state: GameState, actorFactionId: string): string[] {
  return Object.keys(state.cities)
    .filter((cityId) => state.cities[cityId]?.factionId === actorFactionId)
    .sort();
}

/** 批量同令的预览：哪些城能做、哪些会被跳过（与执行共用同一套校验）。 */
export function planBatchDevelop(
  state: GameState,
  actorFactionId: string,
  action: DevelopAction,
  balance: Balance
): BatchPlan {
  const targets: string[] = [];
  const skipped: BatchSkip[] = [];
  for (const cityId of factionCityIds(state, actorFactionId)) {
    const probe = planDevelop(state, actorFactionId, { cityId, action }, balance);
    if (probe.ok) {
      targets.push(cityId);
    } else {
      skipped.push({ cityId, message: probe.message });
    }
  }
  return { targets, skipped };
}

/** 一次命令对全部可执行城池执行同一条内政指令。 */
export function batchDevelop(
  state: GameState,
  actorFactionId: string,
  action: DevelopAction,
  balance: Balance
): CommandResult {
  const cityIds = factionCityIds(state, actorFactionId);
  let current = state;
  const events: DomainEvent[] = [];
  const done: string[] = [];
  const skipped: BatchSkip[] = [];

  for (const cityId of cityIds) {
    const result = develop(current, actorFactionId, { cityId, action }, balance);
    if (result.ok) {
      current = result.state;
      events.push(...result.events);
      done.push(cityId);
    } else {
      skipped.push({ cityId, message: result.message });
    }
  }

  if (done.length === 0) {
    const first = skipped[0];
    return {
      ok: false,
      code: 'E_PREREQUISITE',
      message: first === undefined ? '没有可执行批量指令的城池' : first.message
    };
  }

  const actionName = balance.cityAction.actions[action]?.name ?? action;
  const summary = `批量${actionName}：${done.length} 城完成${
    skipped.length > 0 ? `，${skipped.length} 城跳过` : ''
  }`;
  return {
    ok: true,
    state: { ...current, log: appendLog({ ...current, log: state.log }, summary) },
    events: [
      ...events,
      { type: 'batch.completed', scope: 'develop', done: done.length, skipped: skipped.length }
    ]
  };
}

export interface GovernorAssignment {
  cityId: string;
  officerId: string;
}

/** 一键补任太守的预览：只补空缺，不覆盖现任。 */
export function planAppointGovernors(
  state: GameState,
  actorFactionId: string,
  balance: Balance
): { assignments: GovernorAssignment[]; vacancies: number } {
  const rulerId = state.factions[actorFactionId]?.rulerId;
  const vacant = factionCityIds(state, actorFactionId)
    .map((cityId) => state.cities[cityId])
    .filter((city) => city !== undefined && city.governorId === null);

  const assignments: GovernorAssignment[] = [];
  for (const city of vacant) {
    const candidates = Object.values(state.officers)
      .filter(
        (officer) =>
          officer.alive &&
          officer.factionId === actorFactionId &&
          officer.cityId === city.id &&
          officer.id !== rulerId
      )
      .sort(
        (a, b) =>
          b.stats.politics - a.stats.politics ||
          b.stats.charm - a.stats.charm ||
          a.id.localeCompare(b.id)
      );

    for (const officer of candidates) {
      const post: PostRef = { kind: 'governor', cityId: city.id };
      const plan = planAppoint(state, actorFactionId, { officerId: officer.id, post }, balance);
      if (plan.ok) {
        assignments.push({ cityId: city.id, officerId: officer.id });
        break;
      }
    }
  }

  return { assignments, vacancies: vacant.length };
}

/** 为所有空缺太守位补任（每城取政略/魅力最高的本城武将）。 */
export function appointGovernors(
  state: GameState,
  actorFactionId: string,
  balance: Balance
): CommandResult {
  const { assignments, vacancies } = planAppointGovernors(state, actorFactionId, balance);
  if (assignments.length === 0) {
    return {
      ok: false,
      code: 'E_PREREQUISITE',
      message: vacancies === 0 ? '本势力没有空缺的太守位' : '空缺太守位没有合适的本城武将'
    };
  }

  let current = state;
  const events: DomainEvent[] = [];
  let done = 0;
  for (const assignment of assignments) {
    const result = appoint(
      current,
      actorFactionId,
      { officerId: assignment.officerId, post: { kind: 'governor', cityId: assignment.cityId } },
      balance
    );
    if (result.ok) {
      current = result.state;
      events.push(...result.events);
      done += 1;
    }
  }

  if (done === 0) {
    return { ok: false, code: 'E_PREREQUISITE', message: '补任太守失败：没有可执行的任命' };
  }

  const summary = `一键补任太守：${done} 城到位${vacancies > done ? `，${vacancies - done} 城仍空缺` : ''}`;
  return {
    ok: true,
    state: { ...current, log: appendLog({ ...current, log: state.log }, summary) },
    events: [
      ...events,
      { type: 'batch.completed', scope: 'governors', done, skipped: vacancies - done }
    ]
  };
}
