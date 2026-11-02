/**
 * 数值约束表（共享契约层）：从 Zod 实体 schema **自动派生**的整数/范围清单。
 *
 * 存在理由：P5-04 死档事故的根因是「两套校验器各写一套规则」——
 * - `assertValid`（结算出口，每次 execute 后）手写字段清单，只查范围不查整数；
 * - `CitySchema`/`OfficerSchema`（读档入口）用 `.int()` 严格校验。
 * 两边不对称时，浮点能通过结算、写进内存、被存进档，直到下次读档才 fail-closed。
 *
 * 修法不是把 Zod 搬进 assertValid（实测全量 parse 慢 12.6x，一回合 300 次命令会到 404ms，
 * 突破 250ms 软阈值），而是**让约束只有一处来源**：本文件在模块加载时遍历一次 schema，
 * 把 `.int()` 与 `.min()/.max()` 抽成纯数据表；运行时 `assertValid` 只做数字比较，
 * 开销与手写清单同级，但**新增字段会自动被覆盖**，不会再漂移。
 *
 * 本目录不得 import core/data/app（check:arch R5），只依赖 zod 与同层的 entities。
 */
import { z } from 'zod';
import { ArmySchema, CitySchema, FactionSchema, OfficerSchema } from './entities';

/** 单条数值约束：`path` 是相对实体根字段的路径（如 ['stats','lead']）。 */
export interface NumericConstraint {
  path: readonly string[];
  /** `path.join('.')` 的预计算值：热路径上免去每次拼串。 */
  label: string;
  min?: number;
  max?: number;
  optional: boolean;
}

/**
 * 递归遍历 Zod schema，收集所有 `.int()` 数字字段。
 * 只处理实体契约实际用到的节点类型；遇到未知类型直接跳过（宁可漏检形状，也不崩）。
 */
function collect(
  schema: z.ZodTypeAny,
  path: string[],
  optional: boolean,
  out: NumericConstraint[]
): void {
  const def = schema._def as { typeName?: string } & Record<string, unknown>;
  switch (def.typeName) {
    case 'ZodObject': {
      const shape = (schema as unknown as z.ZodObject<z.ZodRawShape>).shape;
      for (const [key, value] of Object.entries(shape)) {
        collect(value as z.ZodTypeAny, [...path, key], optional, out);
      }
      return;
    }
    case 'ZodOptional':
    case 'ZodNullable':
    case 'ZodDefault':
      collect(def.innerType as z.ZodTypeAny, path, true, out);
      return;
    // superRefine / refine / transform 包一层，内层才是真正的形状。
    case 'ZodEffects':
      collect(def.schema as z.ZodTypeAny, path, optional, out);
      return;
    case 'ZodNumber': {
      const checks = (def.checks ?? []) as Array<{ kind: string; value?: number }>;
      // 只收整数约束：浮点字段（如战报里的 winChance）本来就允许小数。
      if (!checks.some((check) => check.kind === 'int')) {
        return;
      }
      const constraint: NumericConstraint = {
        path,
        label: path.join('.'),
        optional
      };
      const min = checks.find((check) => check.kind === 'min');
      const max = checks.find((check) => check.kind === 'max');
      if (min?.value !== undefined) {
        constraint.min = min.value;
      }
      if (max?.value !== undefined) {
        constraint.max = max.value;
      }
      out.push(constraint);
      return;
    }
    default:
      // 字符串/枚举/数组等非数值字段不参与数值约束。
      return;
  }
}

function derive(schema: z.ZodTypeAny): readonly NumericConstraint[] {
  const out: NumericConstraint[] = [];
  collect(schema, [], false, out);
  return Object.freeze(out.map((item) => Object.freeze(item)));
}

/** 城池整数约束（population/garrison/morale/... 含 0–100 属性）。 */
export const CITY_NUMERIC_CONSTRAINTS = derive(CitySchema);

/** 武将整数约束（五维/loyalty/affinity/birthYear）。 */
export const OFFICER_NUMERIC_CONSTRAINTS = derive(OfficerSchema);

/** 势力整数约束（prestige/legitimacy/horses）。 */
export const FACTION_NUMERIC_CONSTRAINTS = derive(FactionSchema);

/** 军团整数约束（troops/quality/food/morale/training/daysLeft）。 */
export const ARMY_NUMERIC_CONSTRAINTS = derive(ArmySchema);

/** 按路径取值；任一层缺失返回 undefined（用于可选字段判定）。 */
export function valueAtPath(holder: unknown, path: readonly string[]): unknown {
  let current: unknown = holder;
  for (const key of path) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * 校验一个实体是否符合派生出的数值约束，返回错误描述（全部合法时返回空数组）。
 * 只做数值形状校验；跨实体引用完整性由 core 的 assertValid 继续负责。
 */
export function checkNumericConstraints(
  subject: string,
  holder: unknown,
  constraints: readonly NumericConstraint[]
): string[] {
  const errors: string[] = [];
  for (const constraint of constraints) {
    // 内联取值：valueAtPath 每次调用都要走一遍循环，这里路径深度固定且已知，
    // 直接按长度展开能省下热路径上的函数调用开销（assertValid 每回合要跑数百次）。
    const path = constraint.path;
    let value: unknown = holder;
    for (let index = 0; index < path.length; index += 1) {
      if (value === null || typeof value !== 'object') {
        value = undefined;
        break;
      }
      value = (value as Record<string, unknown>)[path[index] as string];
    }
    if (value === undefined) {
      // 可选字段缺失（如旧档没有 manpower）交给 schema 自己兜底，此处不判错。
      if (!constraint.optional) {
        errors.push(`${subject} 的 ${constraint.label} 缺失`);
      }
      continue;
    }
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      errors.push(`${subject} 的 ${constraint.label} 必须是整数，当前 ${String(value)}`);
      continue;
    }
    if (constraint.min !== undefined && value < constraint.min) {
      errors.push(`${subject} 的 ${constraint.label} 不得小于 ${constraint.min}，当前 ${value}`);
    }
    if (constraint.max !== undefined && value > constraint.max) {
      errors.push(`${subject} 的 ${constraint.label} 不得大于 ${constraint.max}，当前 ${value}`);
    }
  }
  return errors;
}
