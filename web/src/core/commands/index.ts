/**
 * 命令总线（01-architecture §7：UI 与 AI 只能发命令，execute 是唯一写入口）。
 * 命令先校验后执行：校验失败返回错误码且原状态不变；成功返回新状态。
 */
import type { Balance } from '../../data/schemas';
import type { GameState, Rng } from '../../core/types';

// ---------- 错误码（01-architecture §11 首批） ----------

export type ErrorCode =
  | 'E_NOT_OWNER'
  | 'E_CITY_NOT_ADJACENT'
  | 'E_NO_RESOURCE'
  | 'E_ALREADY_ACTED'
  | 'E_SLOT_OCCUPIED'
  | 'E_PREREQUISITE'
  | 'E_INVALID_TARGET'
  | 'E_ARMY_EMPTY'
  | 'E_SAVE_VERSION'
  | 'E_UNKNOWN_COMMAND'
  | 'E_INTERNAL';

// ---------- 命令类型（01-architecture §7.1） ----------

export type Command =
  | { type: 'city.develop'; cityId: string; action: string; officerId?: string }
  | { type: 'turn.end' };

// ---------- 结果与上下文（01-architecture §7.2） ----------

export type CommandResult =
  | { ok: true; state: GameState; events: unknown[] }
  | { ok: false; code: ErrorCode; message: string; details?: Record<string, unknown> };

export interface CommandContext {
  actorFactionId: string;
  balance: Balance;
  rng: Rng;
}

type CommandHandler = (state: GameState, command: Command, ctx: CommandContext) => CommandResult;

function fail(code: ErrorCode, message: string): CommandResult {
  return { ok: false, code, message };
}

// ---------- 处理器注册表 ----------

const handlers = new Map<string, CommandHandler>();

function register(type: string, handler: CommandHandler): void {
  handlers.set(type, handler);
}

// ---------- turn.end（P1-02 骨架；完整回合流水线见 P1-03） ----------

register('turn.end', (state, _command, ctx) => {
  if (ctx.actorFactionId !== state.playerFactionId) {
    return fail('E_NOT_OWNER', '只有玩家势力可以结束回合');
  }
  // MVP 骨架：返回内容一致的新状态；日期推进与经济结算在 P1-03 接入。
  return { ok: true, state: structuredClone(state), events: [] };
});

// ---------- 分发 ----------

export function execute(state: GameState, command: Command, ctx: CommandContext): CommandResult {
  const handler = handlers.get(command.type);
  if (!handler) {
    return fail('E_UNKNOWN_COMMAND', `未注册的命令类型：${command.type}`);
  }
  try {
    return handler(state, command, ctx);
  } catch (error) {
    return fail('E_INTERNAL', error instanceof Error ? error.message : '未知内部错误');
  }
}
