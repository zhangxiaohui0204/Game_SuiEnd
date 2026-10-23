/**
 * 政策（P2-06）：3 槽位、颁布/替换/废止、月度推进、欠费暂停。
 * 效果不直接写进业务 if；由 modifiers.aggregatePolicyModifiers 统一聚合。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import type { City, CommandResult, DomainEvent, ErrorCode, GameState, PolicyState } from './types';

type Failure = { ok: false; code: ErrorCode; message: string };

function fail(code: ErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

function monthIndex(date: GameState['date']): number {
  return date.year * 12 + date.month - 1;
}

export function policyCooldownKey(factionId: string, policyId: string): string {
  return `policy.cooldown.${factionId}.${policyId}`;
}

/** 欠费标记；P3-01 政策面板用它显示当前欠费，而不是只看瞬时事件。 */
export function policyArrearsKey(factionId: string, policyId: string): string {
  return `policy.arrears.${factionId}.${policyId}`;
}

function cooldownUntil(state: GameState, factionId: string, policyId: string): number {
  const raw = state.flags[policyCooldownKey(factionId, policyId)];
  return typeof raw === 'number' ? raw : 0;
}

/** 政策费用/俸禄的外交城：优先君主所在城，否则势力城池按 id 第一座。 */
function policySeat(state: GameState, factionId: string): City | null {
  const faction = state.factions[factionId];
  if (faction === undefined) {
    return null;
  }
  const ruler = state.officers[faction.rulerId];
  if (ruler?.cityId !== null && ruler?.cityId !== undefined) {
    const city = state.cities[ruler.cityId];
    if (city !== undefined && city.factionId === factionId) {
      return city;
    }
  }
  return (
    Object.values(state.cities)
      .filter((city) => city.factionId === factionId)
      .sort((a, b) => a.id.localeCompare(b.id))[0] ?? null
  );
}

interface EnactPlan {
  ok: true;
  config: Balance['policy']['policies'][string];
  existing: PolicyState | undefined;
  seat: City;
}

/** 颁布/替换校验：槽位、重复、冲突、冷却、费用。 */
export function planEnactPolicy(
  state: GameState,
  actorFactionId: string,
  request: { policyId: string; slot: number; replace?: boolean },
  balance: Balance
): EnactPlan | Failure {
  const faction = state.factions[actorFactionId];
  if (faction === undefined) {
    return fail('E_NOT_OWNER', '执行方势力不存在');
  }
  const config = balance.policy.policies[request.policyId];
  if (config === undefined) {
    return fail('E_INVALID_TARGET', `未知政策：${request.policyId}`);
  }
  if (!Number.isInteger(request.slot) || request.slot < 0 || request.slot >= balance.policy.slots) {
    return fail('E_INVALID_TARGET', `槽位必须在 0–${balance.policy.slots - 1} 之间`);
  }
  if (
    state.policies.some(
      (policy) => policy.factionId === actorFactionId && policy.id === request.policyId
    )
  ) {
    return fail('E_PREREQUISITE', '该政策已在槽位中');
  }

  const existing = state.policies.find(
    (policy) => policy.factionId === actorFactionId && policy.slot === request.slot
  );
  if (existing !== undefined && request.replace !== true) {
    return fail('E_SLOT_OCCUPIED', '该槽位已有政策，需明确替换');
  }

  for (const policy of state.policies) {
    if (policy.factionId !== actorFactionId || policy.id === existing?.id) {
      continue;
    }
    const otherConfig = balance.policy.policies[policy.id];
    if (
      config.conflicts.includes(policy.id) ||
      otherConfig?.conflicts.includes(request.policyId) === true
    ) {
      return fail('E_PREREQUISITE', `与已颁布的${otherConfig?.name ?? policy.id}冲突`);
    }
  }

  if (monthIndex(state.date) < cooldownUntil(state, actorFactionId, request.policyId)) {
    return fail('E_PREREQUISITE', '政策冷却中，暂不能再次颁布');
  }

  const seat = policySeat(state, actorFactionId);
  if (seat === null) {
    return fail('E_PREREQUISITE', '本势力没有可用的政策城池');
  }
  if (seat.gold < config.goldCost) {
    return fail('E_NO_RESOURCE', `${seat.name}金不足，无法颁布${config.name}`);
  }

  return { ok: true, config, existing, seat };
}

/** 颁布政策；替换时旧政策进入冷却并发出 repealed 事件。 */
export function enactPolicy(
  state: GameState,
  actorFactionId: string,
  request: { policyId: string; slot: number; replace?: boolean },
  balance: Balance
): CommandResult {
  const plan = planEnactPolicy(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }

  const cities = { ...state.cities };
  const seat = cities[plan.seat.id];
  if (seat !== undefined) {
    cities[seat.id] = { ...seat, gold: seat.gold - plan.config.goldCost };
  }
  const flags = { ...state.flags };
  const policies = state.policies.filter(
    (policy) => policy.factionId !== actorFactionId || policy.slot !== request.slot
  );
  const events: DomainEvent[] = [];

  if (plan.existing !== undefined) {
    const oldConfig = balance.policy.policies[plan.existing.id];
    flags[policyCooldownKey(actorFactionId, plan.existing.id)] =
      monthIndex(state.date) + (oldConfig?.cooldownMonths ?? 0);
    events.push({
      type: 'policy.repealed',
      policyId: plan.existing.id,
      slot: plan.existing.slot
    });
  }

  policies.push({
    id: request.policyId,
    factionId: actorFactionId,
    slot: request.slot,
    progress: 0,
    monthsLeft: 0,
    active: false
  });
  events.push({
    type: 'policy.enacted',
    policyId: request.policyId,
    slot: request.slot
  });

  return {
    ok: true,
    state: {
      ...state,
      cities,
      flags,
      policies,
      log: appendLog(
        state,
        `${plan.config.name}${plan.existing === undefined ? '颁布' : '替换旧政策'}`,
        state.date
      )
    },
    events
  };
}

interface RepealPlan {
  ok: true;
  policy: PolicyState;
  config: Balance['policy']['policies'][string];
}

export function planRepealPolicy(
  state: GameState,
  actorFactionId: string,
  policyId: string,
  balance: Balance
): RepealPlan | Failure {
  const policy = state.policies.find(
    (item) => item.factionId === actorFactionId && item.id === policyId
  );
  if (policy === undefined) {
    return fail('E_PREREQUISITE', '该政策不在槽位中');
  }
  const config = balance.policy.policies[policyId];
  if (config === undefined) {
    return fail('E_INVALID_TARGET', `未知政策：${policyId}`);
  }
  return { ok: true, policy, config };
}

/** 废止政策：立即清空槽位并进入冷却。 */
export function repealPolicy(
  state: GameState,
  actorFactionId: string,
  policyId: string,
  balance: Balance
): CommandResult {
  const plan = planRepealPolicy(state, actorFactionId, policyId, balance);
  if (!plan.ok) {
    return plan;
  }
  return {
    ok: true,
    state: {
      ...state,
      policies: state.policies.filter(
        (policy) => !(policy.factionId === actorFactionId && policy.id === policyId)
      ),
      flags: {
        ...state.flags,
        [policyCooldownKey(actorFactionId, policyId)]:
          monthIndex(state.date) + plan.config.cooldownMonths
      },
      log: appendLog(state, `${plan.config.name}废止`, state.date)
    },
    events: [{ type: 'policy.repealed', policyId, slot: plan.policy.slot }]
  };
}

export interface PolicyAdvance {
  state: GameState;
  events: DomainEvent[];
}

/**
 * 月度推进：每项已颁布政策按顺序扣维护费；足额则进度 +progressPerMonth，
 * 到 100 转为 active；欠费只暂停进度，不自动废止。
 */
export function advancePolicies(state: GameState, balance: Balance): PolicyAdvance {
  let cities = { ...state.cities };
  const flags = { ...state.flags };
  let log = state.log;
  const events: DomainEvent[] = [];
  const policies: PolicyState[] = [];
  const ordered = [...state.policies].sort(
    (a, b) => a.factionId.localeCompare(b.factionId) || a.slot - b.slot
  );

  for (const policy of ordered) {
    const config = balance.policy.policies[policy.id];
    if (config === undefined) {
      continue;
    }
    const factionAlive = Object.values(state.cities).some(
      (city) => city.factionId === policy.factionId
    );
    if (!factionAlive) {
      events.push({ type: 'policy.repealed', policyId: policy.id, slot: policy.slot });
      log = appendLog({ ...state, log }, `${config.name}因势力灭亡废止`, state.date);
      continue;
    }

    let paid = true;
    if (config.upkeep > 0) {
      const seat = policySeat({ ...state, cities }, policy.factionId);
      const payer = seat === null ? undefined : cities[seat.id];
      if (
        payer !== undefined &&
        payer.factionId === policy.factionId &&
        payer.gold >= config.upkeep
      ) {
        cities = {
          ...cities,
          [payer.id]: { ...payer, gold: payer.gold - config.upkeep }
        };
        delete flags[policyArrearsKey(policy.factionId, policy.id)];
      } else {
        paid = false;
        flags[policyArrearsKey(policy.factionId, policy.id)] = monthIndex(state.date);
        events.push({ type: 'policy.arrears', policyId: policy.id, slot: policy.slot });
        log = appendLog({ ...state, log }, `${config.name}欠费，进度暂停`, state.date);
      }
    }

    let progress = policy.progress;
    let active = policy.active;
    if (paid && progress < 100) {
      progress = Math.min(100, progress + config.progressPerMonth);
      if (progress >= 100) {
        active = true;
        events.push({ type: 'policy.completed', policyId: policy.id, slot: policy.slot });
        log = appendLog({ ...state, log }, `${config.name}已生效`, state.date);
      }
    }
    if (progress >= 100) {
      active = true;
    }
    policies.push({ ...policy, progress, active });
  }

  return { state: { ...state, cities, flags, policies, log }, events };
}

export { aggregatePolicyModifiers as collectPolicyModifiers } from './modifiers';
