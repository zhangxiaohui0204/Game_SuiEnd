/**
 * 命令总线（01-architecture §7：UI 与 AI 只能发命令，execute 是唯一写入口）。
 * 命令先校验后执行：校验失败返回错误码且原状态不变；成功返回新状态。
 * 随机数只从 state.rng 派生，CommandContext 不再携带第二个随机源。
 *
 * 2026-10-29 拆分：分发内核与注册表在 registry.ts，命令按域文件注册
 * （city/turn/personnel/army/diplomacy/policy/event/ai/succession/intel）；
 * 本文件只做汇总导出，对外 API 完全不变。
 */
import './city';
import './turn';
import './personnel';
import './army';
import './diplomacy';
import './policy';
import './event';
import './ai';
import './succession';
import './intel';
import { can, execute, validate, type Availability } from './registry';
import {
  DEFAULT_HISTORY_INERTIA,
  HISTORY_INERTIA_FLAG,
  HISTORY_INERTIA_ORDER,
  HISTORY_INERTIA_VALUES,
  historyInertiaOf
} from './historyInertia';

export { can, validate, execute };
export type { Availability };
export {
  DEFAULT_HISTORY_INERTIA,
  HISTORY_INERTIA_FLAG,
  HISTORY_INERTIA_ORDER,
  HISTORY_INERTIA_VALUES,
  historyInertiaOf
};
export type { Command, CommandContext, CommandResult, ErrorCode } from '../types';
