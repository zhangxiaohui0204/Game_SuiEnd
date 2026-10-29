/**
 * 命令总线（01-architecture §7：UI 与 AI 只能发命令，execute 是唯一写入口）。
 * 命令先校验后执行：校验失败返回错误码且原状态不变；成功返回新状态。
 * 随机数只从 state.rng 派生，CommandContext 不再携带第二个随机源。
 */
import { AI_ENABLED_FLAG, runAiFactions } from '../ai';
import { appointGovernors, batchDevelop, planAppointGovernors, planBatchDevelop } from '../batch';
import { develop, planDevelop } from '../city';
import { executeDiplomacyAction, planDiplomacyAction } from '../diplomacy';
import { chooseEvent, planEventChoice } from '../events';
import { executeIntelRecon, planIntelRecon } from '../intel';
import {
  createArmy,
  disband,
  march,
  planCreateArmy,
  planDisband,
  planMarch,
  planOrders,
  planResupply,
  planRetreat,
  orders,
  resupply,
  retreat
} from '../military';
import {
  appoint,
  dismiss,
  executeOfficer,
  persuade,
  planAppoint,
  planDismiss,
  planExecute,
  planPersuade,
  planRecruit,
  planRelease,
  planReward,
  recruit,
  release,
  reward
} from '../personnelCommands';
import { enactPolicy, planEnactPolicy, planRepealPolicy, repealPolicy } from '../policy';
import { assertValid } from '../state';
import { executeSetHeir, planSetHeir } from '../succession';
import { resolveTurn } from '../turn';
import type {
  Command,
  CommandContext,
  CommandResult,
  DomainEvent,
  ErrorCode,
  GameState,
  HistoryInertiaLevel
} from '../types';

/** 历史惯性设置（P1-10c）：数值写入 state.flags，随存档持久化。 */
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

export type { Command, CommandContext, CommandResult, ErrorCode } from '../types';

// ---------- 可用性查询（02-module-spec §2.3：UI 的“为什么灰”与执行共用同一份校验） ----------

export type Availability = { ok: true } | { ok: false; code: ErrorCode; message: string };

// ---------- 处理器注册表 ----------

type HandlerFor<T extends Command['type']> = (
  state: GameState,
  command: Extract<Command, { type: T }>,
  ctx: CommandContext
) => CommandResult;

type AnyHandler = (state: GameState, command: Command, ctx: CommandContext) => CommandResult;

const handlers = new Map<Command['type'], AnyHandler>();

function register<T extends Command['type']>(type: T, handler: HandlerFor<T>): void {
  handlers.set(type, handler as AnyHandler);
}

function fail(code: ErrorCode, message: string): CommandResult {
  return { ok: false, code, message };
}

// ---------- city.develop（P1-04） ----------

register('city.develop', (state, command, ctx) =>
  develop(state, ctx.actorFactionId, command, ctx.balance)
);

register('city.batchDevelop', (state, command, ctx) =>
  batchDevelop(state, ctx.actorFactionId, command.action, ctx.balance)
);

// ---------- army.create / army.march（P1-09） ----------

register('army.create', (state, command, ctx) => createArmy(state, ctx.actorFactionId, command));

register('army.march', (state, command, ctx) => march(state, ctx.actorFactionId, command));

register('army.disband', (state, command, ctx) =>
  disband(state, ctx.actorFactionId, command.armyId)
);

register('army.retreat', (state, command, ctx) =>
  retreat(state, ctx.actorFactionId, command.armyId)
);

register('army.resupply', (state, command, ctx) =>
  resupply(state, ctx.actorFactionId, command, ctx.balance)
);

register('army.orders', (state, command, ctx) =>
  orders(state, ctx.actorFactionId, command, ctx.balance)
);

register('diplomacy.action', (state, command, ctx) =>
  executeDiplomacyAction(state, ctx.actorFactionId, command, ctx.balance)
);

register('policy.enact', (state, command, ctx) =>
  enactPolicy(state, ctx.actorFactionId, command, ctx.balance)
);

register('policy.repeal', (state, command, ctx) =>
  repealPolicy(state, ctx.actorFactionId, command.policyId, ctx.balance)
);

register('event.choose', (state, command, ctx) =>
  chooseEvent(state, ctx.actorFactionId, command, ctx.balance)
);

register('intel.recon', (state, command, ctx) =>
  executeIntelRecon(state, ctx.actorFactionId, command, ctx.balance)
);

register('succession.setHeir', (state, command, ctx) =>
  executeSetHeir(state, ctx.actorFactionId, command.officerId, ctx.balance.succession)
);

register('ai.run', (state, _command, ctx) => {
  if (ctx.actorFactionId !== state.playerFactionId) {
    return fail('E_NOT_OWNER', '只有玩家势力可以运行 AI');
  }
  const ai = runAiFactions(state, ctx.balance, ctx.balance.ai, { can, execute });
  return { ok: true, state: ai.state, events: ai.events };
});

// ---------- turn.end（P1-03 流水线接线） ----------

register('turn.end', (state, _command, ctx) => {
  if (ctx.actorFactionId !== state.playerFactionId) {
    return fail('E_NOT_OWNER', '只有玩家势力可以结束回合');
  }
  let base = state;
  const aiEvents: DomainEvent[] = [];
  if (state.flags[AI_ENABLED_FLAG] === 1) {
    const ai = runAiFactions(state, ctx.balance, ctx.balance.ai, { can, execute });
    base = ai.state;
    aiEvents.push(...ai.events);
  }
  const turn = resolveTurn(base, ctx.balance);
  const events: DomainEvent[] = [
    { type: 'turn.ended', date: turn.state.date },
    ...aiEvents,
    ...turn.events
  ];
  for (const report of turn.reports) {
    events.push({ type: 'battle.finished', report });
    if (report.cityCaptured) {
      events.push({
        type: 'city.captured',
        cityId: report.cityId,
        fromFactionId: report.defenderFactionId,
        toFactionId: report.attackerFactionId
      });
    }
  }
  for (const factionId of turn.eliminatedFactionIds) {
    events.push({ type: 'faction.eliminated', factionId });
  }
  return { ok: true, state: turn.state, events };
});

// ---------- settings.historyInertia（P1-10c） ----------

register('settings.historyInertia', (state, command, ctx) => {
  if (ctx.actorFactionId !== state.playerFactionId) {
    return fail('E_NOT_OWNER', '只有玩家势力可以修改历史惯性');
  }
  return {
    ok: true,
    state: {
      ...state,
      flags: {
        ...state.flags,
        [HISTORY_INERTIA_FLAG]: HISTORY_INERTIA_VALUES[command.level]
      }
    },
    events: []
  };
});

// ---------- personnel.recruit / personnel.reward（P2-01） ----------

register('personnel.recruit', (state, command, ctx) =>
  recruit(state, ctx.actorFactionId, command, ctx.balance)
);

register('personnel.reward', (state, command, ctx) =>
  reward(state, ctx.actorFactionId, command, ctx.balance)
);

register('personnel.persuade', (state, command, ctx) =>
  persuade(state, ctx.actorFactionId, command, ctx.balance)
);

register('personnel.release', (state, command, ctx) =>
  release(state, ctx.actorFactionId, command.officerId, ctx.balance)
);

register('personnel.execute', (state, command, ctx) =>
  executeOfficer(state, ctx.actorFactionId, command.officerId, ctx.balance)
);

register('personnel.appoint', (state, command, ctx) =>
  appoint(state, ctx.actorFactionId, command, ctx.balance)
);

register('personnel.appointGovernors', (state, _command, ctx) =>
  appointGovernors(state, ctx.actorFactionId, ctx.balance)
);

register('personnel.dismiss', (state, command, ctx) =>
  dismiss(state, ctx.actorFactionId, command.officerId, ctx.balance)
);

// ---------- 分发 ----------

/** 只校验不执行：成功返回 ok，失败返回第一个阻塞原因（可直接用于按钮禁用提示）。 */
export function can(state: GameState, command: Command, ctx: CommandContext): Availability {
  switch (command.type) {
    case 'city.develop': {
      const plan = planDevelop(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'city.batchDevelop': {
      const plan = planBatchDevelop(state, ctx.actorFactionId, command.action, ctx.balance);
      if (plan.targets.length === 0) {
        const first = plan.skipped[0];
        return {
          ok: false,
          code: 'E_PREREQUISITE',
          message: first === undefined ? '没有可执行批量指令的城池' : first.message
        };
      }
      return { ok: true };
    }
    case 'turn.end':
      return ctx.actorFactionId === state.playerFactionId
        ? { ok: true }
        : { ok: false, code: 'E_NOT_OWNER', message: '只有玩家势力可以结束回合' };
    case 'settings.historyInertia':
      return ctx.actorFactionId === state.playerFactionId
        ? { ok: true }
        : { ok: false, code: 'E_NOT_OWNER', message: '只有玩家势力可以修改历史惯性' };
    case 'personnel.recruit': {
      const plan = planRecruit(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.reward': {
      const plan = planReward(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.persuade': {
      const plan = planPersuade(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.release': {
      const plan = planRelease(state, ctx.actorFactionId, command.officerId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.execute': {
      const plan = planExecute(state, ctx.actorFactionId, command.officerId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.appoint': {
      const plan = planAppoint(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.appointGovernors': {
      const plan = planAppointGovernors(state, ctx.actorFactionId, ctx.balance);
      if (plan.assignments.length === 0) {
        return {
          ok: false,
          code: 'E_PREREQUISITE',
          message: plan.vacancies === 0 ? '本势力没有空缺的太守位' : '空缺太守位没有合适的本城武将'
        };
      }
      return { ok: true };
    }
    case 'personnel.dismiss': {
      const plan = planDismiss(state, ctx.actorFactionId, command.officerId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'army.create': {
      const plan = planCreateArmy(state, ctx.actorFactionId, command);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'army.march': {
      const plan = planMarch(state, ctx.actorFactionId, command);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'army.disband': {
      const plan = planDisband(state, ctx.actorFactionId, command.armyId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'army.retreat': {
      const plan = planRetreat(state, ctx.actorFactionId, command.armyId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'army.resupply': {
      const plan = planResupply(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'army.orders': {
      const plan = planOrders(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'diplomacy.action': {
      const plan = planDiplomacyAction(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'policy.enact': {
      const plan = planEnactPolicy(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'policy.repeal': {
      const plan = planRepealPolicy(state, ctx.actorFactionId, command.policyId, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'event.choose': {
      const plan = planEventChoice(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'ai.run':
      return ctx.actorFactionId === state.playerFactionId
        ? { ok: true }
        : { ok: false, code: 'E_NOT_OWNER', message: '只有玩家势力可以运行 AI' };
    case 'succession.setHeir': {
      const plan = planSetHeir(
        state,
        ctx.actorFactionId,
        command.officerId,
        ctx.balance.succession
      );
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'intel.recon': {
      const plan = planIntelRecon(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    default: {
      const unknown = command as { type: string };
      return {
        ok: false,
        code: 'E_UNKNOWN_COMMAND',
        message: `未注册的命令类型：${unknown.type}`
      };
    }
  }
}

/** validate 是 can 的语义别名（02-module-spec §2.3）；保留两个名字便于命令层与 UI 层各取所需。 */
export function validate(state: GameState, command: Command, ctx: CommandContext): Availability {
  return can(state, command, ctx);
}

export function execute(state: GameState, command: Command, ctx: CommandContext): CommandResult {
  const handler = handlers.get(command.type);
  if (!handler) {
    return fail('E_UNKNOWN_COMMAND', `未注册的命令类型：${command.type}`);
  }

  let result: CommandResult;
  try {
    result = handler(state, command, ctx);
  } catch (error) {
    return fail('E_INTERNAL', error instanceof Error ? error.message : '未知内部错误');
  }

  if (result.ok) {
    try {
      assertValid(result.state);
    } catch (error) {
      return fail('E_INTERNAL', error instanceof Error ? error.message : '新状态未通过不变式校验');
    }
  }
  return result;
}
