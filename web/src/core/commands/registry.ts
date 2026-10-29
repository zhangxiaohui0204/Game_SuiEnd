/**
 * 命令总线内核：处理器与可用性双注册表 + can/validate/execute 分发。
 * 域文件在 import 时向本模块注册；index.ts 汇总并对外导出。
 * 随机数只从 state.rng 派生，CommandContext 不再携带第二个随机源。
 */
import { assertValid } from '../state';
import type { Command, CommandContext, CommandResult, ErrorCode, GameState } from '../types';

export type Availability = { ok: true } | { ok: false; code: ErrorCode; message: string };

type HandlerFor<T extends Command['type']> = (
  state: GameState,
  command: Extract<Command, { type: T }>,
  ctx: CommandContext
) => CommandResult;
type AnyHandler = (state: GameState, command: Command, ctx: CommandContext) => CommandResult;

type AvailabilityFor<T extends Command['type']> = (
  state: GameState,
  command: Extract<Command, { type: T }>,
  ctx: CommandContext
) => Availability;
type AnyAvailability = (state: GameState, command: Command, ctx: CommandContext) => Availability;

const handlers = new Map<Command['type'], AnyHandler>();
const availability = new Map<Command['type'], AnyAvailability>();

/** 注册一个命令的处理器与可用性判断（两者必须成对提供）。 */
export function register<T extends Command['type']>(
  type: T,
  handler: HandlerFor<T>,
  can: AvailabilityFor<T>
): void {
  handlers.set(type, handler as AnyHandler);
  availability.set(type, can as AnyAvailability);
}

export function fail(code: ErrorCode, message: string): CommandResult {
  return { ok: false, code, message };
}

/** 只校验不执行：成功返回 ok，失败返回第一个阻塞原因（可直接用于按钮禁用提示）。 */
export function can(state: GameState, command: Command, ctx: CommandContext): Availability {
  const check = availability.get(command.type);
  if (!check) {
    return {
      ok: false,
      code: 'E_UNKNOWN_COMMAND',
      message: `未注册的命令类型：${command.type}`
    };
  }
  return check(state, command, ctx);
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
