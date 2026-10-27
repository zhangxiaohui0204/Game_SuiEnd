/**
 * P4-07 规则层性能基准：月底结算耗时（`npm run perf:rules`）。
 *
 * 口径说明：
 * - 计时只允许出现在 `web/src/perf` 与 UI 层（`01-architecture.md` 随机数约束），
 *   规则层（`core/*`）不得引入 `performance.now()`。
 * - 计时用 `execute(state, { type: 'turn.end' }, ctx)`：当 `flags['settings.ai.enabled'] === 1`
 *   时，`turn.end` 会先内联执行 `runAiFactions` 再 `resolveTurn`（见 `core/commands/index.ts`），
 *   因此覆盖「AI 决策 + 结算」全链路，与浏览器里点「结束回合」一致。
 * - 事件在浏览器中由玩家手动选择（属 UI 时间），故基准**不调用** `autoResolveEvents`；
 *   这会让待处理事件在计时回合中累积，与真实「玩家不处理事件」的情形相当，属保守口径。
 *
 * 构造阶段沿用模拟器同路径（`runAiFactions(includePlayer: true)` → `resolveTurn` → 事件首选项），
 * 目的是得到一个真实推进过 10 年的晚期局面。
 */
import fs from 'node:fs';
import path from 'node:path';
import { AI_ENABLED_FLAG, runAiFactions } from '../core/ai';
import { can, execute } from '../core/commands';
import { EVENT_OFFER } from '../core/events';
import { initGame } from '../core/state';
import { resolveTurn } from '../core/turn';
import { validateGameData } from '../data/loader';
import { SUI_617_SCENARIO } from '../data/scenario';
import type { Balance, GameData } from '../data/schemas';
import type { GameState } from '../core/types';

// ---------- 可复用构造与计时（测试与 CLI 共用同一套逻辑） ----------

export interface LateGameOptions {
  seed: number;
  /** 构造年数：推进 years*12 个月。 */
  years: number;
  /** 玩家势力 id；缺省用剧本默认的唐。 */
  playerFactionId?: string;
}

export interface LateGameState {
  state: GameState;
  /** 实际推进的月份数；提前统一时小于 years*12。 */
  months: number;
  /** 是否提前结束（统一或全灭），需要如实报告，不得伪造回合数。 */
  stoppedEarly: boolean;
  /** 构造结束时的存活势力数。 */
  activeFactions: number;
}

export interface TurnBenchmarkResult {
  /** 逐回合耗时（毫秒），顺序即执行顺序。 */
  perTurnMs: number[];
  /** 计时结束后的最终状态。 */
  state: GameState;
}

export interface TurnStats {
  p50: number;
  p95: number;
  max: number;
  mean: number;
}

function factionCityCount(state: GameState, factionId: string): number {
  return Object.values(state.cities).filter((city) => city.factionId === factionId).length;
}

/** 有城池的存活势力 id（与平衡模拟器口径一致）。 */
export function activeFactionIds(state: GameState): string[] {
  return Object.keys(state.factions)
    .filter((factionId) => factionCityCount(state, factionId) > 0)
    .sort();
}

/** 自动选择事件首选项；仅用于构造阶段的局面推进，计时阶段不调用。 */
function autoResolveEvents(state: GameState, data: GameData): GameState {
  let current = state;
  for (let guard = 0; guard < 32; guard += 1) {
    const offer = current.pendingEvents.find((event) => event.eventId === EVENT_OFFER);
    if (offer === undefined) {
      break;
    }
    const eventId = offer.payload?.eventId;
    if (typeof eventId !== 'string') {
      break;
    }
    const optionId = data.balance.events.find((event) => event.id === eventId)?.options[0]?.id;
    if (optionId === undefined) {
      break;
    }
    const result = execute(
      current,
      { type: 'event.choose', eventId, optionId },
      { actorFactionId: current.playerFactionId, balance: data.balance }
    );
    if (!result.ok) {
      break;
    }
    current = result.state;
  }
  return current;
}

/**
 * 构造晚期局面：`initGame` 后按模拟器同路径推进 years*12 个月（玩家势力也交给 AI）。
 * 若中途只剩 ≤1 个势力（统一/全灭）则提前结束，并在返回值里如实标记。
 */
export function buildLateGame(data: GameData, options: LateGameOptions): LateGameState {
  const maxMonths = Math.max(1, Math.floor(options.years * 12));
  const scenario =
    options.playerFactionId === undefined
      ? SUI_617_SCENARIO
      : { ...SUI_617_SCENARIO, playerFactionId: options.playerFactionId };
  let state = initGame(data, scenario, options.seed);
  let months = 0;
  let stoppedEarly = false;

  while (months < maxMonths) {
    if (activeFactionIds(state).length <= 1) {
      stoppedEarly = true;
      break;
    }
    const ai = runAiFactions(
      state,
      data.balance,
      data.balance.ai,
      { can, execute },
      { includePlayer: true }
    );
    state = ai.state;
    state = resolveTurn(state, data.balance).state;
    months += 1;
    state = autoResolveEvents(state, data);
    if (activeFactionIds(state).length <= 1) {
      stoppedEarly = true;
      break;
    }
  }

  return {
    state,
    months,
    stoppedEarly,
    activeFactions: activeFactionIds(state).length
  };
}

/** 确保 AI 开关打开；缺失或不等于 1 时补上（与真实对局的 turn.end 内联 AI 分支一致）。 */
function ensureAiEnabled(state: GameState): GameState {
  if (state.flags[AI_ENABLED_FLAG] === 1) {
    return state;
  }
  return { ...state, flags: { ...state.flags, [AI_ENABLED_FLAG]: 1 } };
}

/**
 * 在给定局面上连续执行 turns 次 `turn.end` 并逐回合计时。
 * 计时用 `performance.now()`，只存在于本文件（规则层零改动）。
 */
export function benchmarkTurns(
  state: GameState,
  balance: Balance,
  turns: number
): TurnBenchmarkResult {
  let current = ensureAiEnabled(state);
  const perTurnMs: number[] = [];

  for (let index = 0; index < turns; index += 1) {
    const started = performance.now();
    const result = execute(
      current,
      { type: 'turn.end' },
      { actorFactionId: current.playerFactionId, balance }
    );
    const elapsed = performance.now() - started;
    if (!result.ok) {
      throw new Error(`turn.end 执行失败：${result.code} ${result.message}`);
    }
    current = result.state;
    perTurnMs.push(elapsed);
  }

  return { perTurnMs, state: current };
}

/** 最近秩法求百分位（与 perTurnMs 长度无关，稳定可复现）。 */
function percentile(sortedAsc: number[], percent: number): number {
  if (sortedAsc.length === 0) {
    return 0;
  }
  const rank = Math.ceil((percent / 100) * sortedAsc.length);
  const index = Math.min(sortedAsc.length - 1, Math.max(0, rank - 1));
  return sortedAsc[index]!;
}

/** 汇总 p50/p95/max/mean。 */
export function summarize(perTurnMs: number[]): TurnStats {
  if (perTurnMs.length === 0) {
    return { p50: 0, p95: 0, max: 0, mean: 0 };
  }
  const sorted = [...perTurnMs].sort((a, b) => a - b);
  const total = perTurnMs.reduce((sum, value) => sum + value, 0);
  return {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1]!,
    mean: total / perTurnMs.length
  };
}

// ---------- CLI ----------

interface BenchArgs {
  seed: number;
  years: number;
  turns: number;
  out: string | null;
}

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline !== undefined) {
    return inline.slice(prefix.length);
  }
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function parseArgs(): BenchArgs {
  const seed = Number(readArg('seed') ?? 617);
  const years = Number(readArg('years') ?? 10);
  const turns = Number(readArg('turns') ?? 60);
  if (!Number.isInteger(seed) || seed < 0) {
    throw new Error('--seed 必须是非负整数');
  }
  if (!Number.isFinite(years) || years <= 0) {
    throw new Error('--years 必须是正数');
  }
  if (!Number.isInteger(turns) || turns <= 0) {
    throw new Error('--turns 必须是正整数');
  }
  const out = readArg('out');
  return { seed, years, turns, out: out === undefined ? null : path.resolve(process.cwd(), out) };
}

function readJson(name: string): unknown {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public', 'data', name), 'utf8'));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

async function main(): Promise<void> {
  const args = parseArgs();
  const data = validateGameData({
    cities: readJson('cities.json') as unknown[],
    factions: readJson('factions.json') as unknown[],
    officers: readJson('officers.json') as unknown[],
    balance: readJson('balance.json')
  });

  const buildStarted = performance.now();
  const late = buildLateGame(data, { seed: args.seed, years: args.years });
  const buildMs = performance.now() - buildStarted;

  const bench = benchmarkTurns(late.state, data.balance, args.turns);
  const stats = summarize(bench.perTurnMs);
  const state = bench.state;
  const totalMs = bench.perTurnMs.reduce((sum, value) => sum + value, 0);

  const report = {
    seed: args.seed,
    years: args.years,
    turns: bench.perTurnMs.length,
    date: state.date,
    cities: Object.keys(state.cities).length,
    armies: Object.keys(state.armies).length,
    officers: Object.keys(state.officers).length,
    constructMonths: late.months,
    stoppedEarly: late.stoppedEarly,
    activeFactions: late.activeFactions,
    p50: round3(stats.p50),
    p95: round3(stats.p95),
    max: round3(stats.max),
    mean: round3(stats.mean),
    perTurnMs: bench.perTurnMs.map(round3)
  };

  if (late.stoppedEarly) {
    console.log(
      `注意：构造阶段提前结束（${late.months} 个月，存活势力 ${late.activeFactions}），未达到 ${args.years} 年视野。`
    );
  }
  console.log(
    `局面 ${state.date.year}-${String(state.date.month).padStart(2, '0')} 城池=${report.cities} 军团=${report.armies} 武将=${report.officers}（构造 ${late.months} 个月，用时 ${(buildMs / 1000).toFixed(1)}s）`
  );
  console.log(
    `结算 ${report.turns} 回合：p50=${report.p50.toFixed(2)}ms p95=${report.p95.toFixed(2)}ms max=${report.max.toFixed(2)}ms mean=${report.mean.toFixed(2)}ms（合计 ${(totalMs / 1000).toFixed(2)}s）`
  );

  if (args.out !== null) {
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`输出：${args.out}`);
  }
}

// 被 vitest import 时不自动执行基准（vitest 会置 process.env.VITEST）。
if (process.env.VITEST !== 'true') {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
