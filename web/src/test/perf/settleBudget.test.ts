import { describe, expect, it } from 'vitest';
import { validateGameData } from '../../data/loader';
import { benchmarkTurns, buildLateGame, summarize } from '../../perf/benchTurn';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

/**
 * P4-07 月底结算性能软上限：晚期局面（默认 10 年、AI 开启）连续结算 30 回合，
 * 断言 p95 ≤ 软阈值（默认 250ms，可由 PERF_TURN_BUDGET_MS 覆盖）。
 * 100ms 红线不写进断言（CI 机器性能未知），只在基准报告里以实测值对比。
 */
const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});

const BUDGET_MS = Number(process.env.PERF_TURN_BUDGET_MS ?? 250);
const CONSTRUCT_YEARS = Number(process.env.PERF_CONSTRUCT_YEARS ?? 10);
const TIMED_TURNS = 30;

describe('P4-07 月底结算性能基准', () => {
  it(`晚期局面 ${TIMED_TURNS} 回合结算 p95 ≤ ${BUDGET_MS}ms`, () => {
    const late = buildLateGame(data, { seed: 617, years: CONSTRUCT_YEARS });
    const bench = benchmarkTurns(late.state, data.balance, TIMED_TURNS);
    const stats = summarize(bench.perTurnMs);
    const state = bench.state;

    console.log(
      `[perf] 局面 ${state.date.year}-${String(state.date.month).padStart(2, '0')} ` +
        `城池 ${Object.keys(state.cities).length} 军团 ${Object.keys(state.armies).length} ` +
        `武将 ${Object.keys(state.officers).length} 存活势力 ${late.activeFactions} ` +
        `（构造 ${late.months} 个月，提前结束=${late.stoppedEarly}）`
    );
    console.log(
      `[perf] 结算 ${bench.perTurnMs.length} 回合：p50=${stats.p50.toFixed(2)}ms ` +
        `p95=${stats.p95.toFixed(2)}ms max=${stats.max.toFixed(2)}ms mean=${stats.mean.toFixed(2)}ms ` +
        `（软阈值 ${BUDGET_MS}ms，红线 100ms）`
    );

    expect(late.months).toBeGreaterThan(0);
    expect(bench.perTurnMs).toHaveLength(TIMED_TURNS);
    expect(stats.p95).toBeLessThanOrEqual(BUDGET_MS);
  }, 30000);
});
