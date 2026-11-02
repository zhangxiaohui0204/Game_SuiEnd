/**
 * P5-04 回归：势力 AI 开启后长期对局的状态必须能存档往返。
 *
 * 背景：`settings.ai.enabled` 此前全仓无写入点，真实对局中除玩家外无人行动，
 * 因此「AI 结算产生的状态能否存读档」这条链路从未被跑到。接通开关后暴露真 P0：
 * `battle.ts` 的回合士气损失是浮点（moraleLossPerCasualty × loserLossRatio），
 * 经 `report.defenderMorale` 写回 `city.morale`。`assertValid` 只查范围不查整数，
 * 所以状态能玩、能存，但读档时 OfficerSchema/CitySchema 的 `.int()` 直接失败 →
 * 玩家存档变成不可读的死档。
 *
 * 本文件把「AI 跑过若干回合后，整份 state 仍满足实体 schema 且能往返」焊死，
 * 避免同类浮点泄漏再次悄悄穿过 assertValid。
 */
import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import { AI_ENABLED_FLAG } from '../../core/ai';
import { buildSaveMeta, deserializeSave, serializeSave } from '../../core/save';
import { assertValid, initGame } from '../../core/state';
import type { GameState } from '../../core/types';
import { CitySchema, OfficerSchema } from '../../contracts/entities';
import { validateGameData } from '../../data/loader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});

function ctx(state: GameState) {
  return { actorFactionId: state.playerFactionId, balance: data.balance };
}

function withAiEnabled(state: GameState): GameState {
  return { ...state, flags: { ...state.flags, [AI_ENABLED_FLAG]: 1 } };
}

/** 推进若干回合，返回每回合后的状态快照。 */
function playTurns(months: number, seed = 42): GameState[] {
  let state = withAiEnabled(initGame(data, SUI_617_SCENARIO, seed));
  const snapshots: GameState[] = [state];
  for (let index = 0; index < months; index += 1) {
    const result = execute(state, { type: 'turn.end' }, ctx(state));
    if (!result.ok) {
      throw new Error(`第 ${index + 1} 回合结算失败：${result.code} ${result.message}`);
    }
    state = result.state;
    snapshots.push(state);
  }
  return snapshots;
}

function roundtrip(state: GameState) {
  const file = serializeSave(state, buildSaveMeta(state, SUI_617_SCENARIO.id, 0, ''), 'T');
  return deserializeSave(JSON.parse(JSON.stringify(file)) as unknown, { balance: data.balance });
}

describe('P5-04 势力 AI 与存档兼容', () => {
  it('AI 开启 24 回合后，状态仍满足实体 schema 且可存档往返', () => {
    const [latest] = playTurns(24).slice(-1);
    expect(latest).toBeDefined();
    if (latest === undefined) {
      return;
    }

    // 先确认 AI 真的动过手，否则这条用例会退化成空转。
    expect(Object.keys(latest.armies).length).toBeGreaterThan(0);
    expect(
      latest.log.some((entry) => entry.text.includes('易主') || entry.text.includes('进攻'))
    ).toBe(true);

    expect(() => assertValid(latest)).not.toThrow();
    for (const city of Object.values(latest.cities)) {
      expect(CitySchema.safeParse(city).success).toBe(true);
    }
    for (const officer of Object.values(latest.officers)) {
      expect(OfficerSchema.safeParse(officer).success).toBe(true);
    }
    expect(roundtrip(latest).ok).toBe(true);
  });

  it('city.morale / army.morale 始终为整数（战斗士气损失不得引入浮点）', () => {
    for (const state of playTurns(18)) {
      for (const city of Object.values(state.cities)) {
        expect(Number.isInteger(city.morale)).toBe(true);
        expect(Number.isInteger(city.order)).toBe(true);
        expect(Number.isInteger(city.training)).toBe(true);
        expect(Number.isInteger(city.garrison)).toBe(true);
      }
      for (const army of Object.values(state.armies)) {
        expect(Number.isInteger(army.morale)).toBe(true);
        expect(Number.isInteger(army.training)).toBe(true);
        expect(Number.isInteger(army.food)).toBe(true);
        expect(Number.isInteger(army.daysLeft)).toBe(true);
      }
    }
  });

  it('每回合结束都能立即存档往返（玩家自动存档依赖此性质）', () => {
    for (const state of playTurns(12)) {
      const result = roundtrip(state);
      if (!result.ok) {
        throw new Error(
          `日期 ${state.date.year}-${state.date.month} 存档往返失败：${result.message}`
        );
      }
      expect(result.state.date).toEqual(state.date);
    }
  });

  it('关闭 AI 时对局不产生 AI 行动（调试开关仍然有效）', () => {
    let state = initGame(data, SUI_617_SCENARIO, 42);
    state = { ...state, flags: { ...state.flags, [AI_ENABLED_FLAG]: 0 } };
    const before = Object.values(state.cities)
      .filter((city) => city.factionId !== 'tang')
      .reduce((sum, city) => sum + city.garrison, 0);
    for (let index = 0; index < 6; index += 1) {
      const result = execute(state, { type: 'turn.end' }, ctx(state));
      if (!result.ok) {
        throw new Error(result.message);
      }
      state = result.state;
    }
    const after = Object.values(state.cities)
      .filter((city) => city.factionId !== 'tang')
      .reduce((sum, city) => sum + city.garrison, 0);
    expect(Object.keys(state.armies)).toHaveLength(0);
    expect(after).toBe(before);
  });
});

/**
 * assertValid 的整数性防线：这是死档事故的**根因修复**。
 *
 * 事故链：战斗士气算出浮点 → 写回 city.morale → assertValid 只查范围放行 →
 * 自动存档序列化 → 下次读档时 CitySchema 的 .int() 失败 → 死档。
 * 修复后浮点应在「产生它的那一回合」就被 assertValid 拦下，命令直接失败，
 * 根本走不到存档那一步。
 */
describe('assertValid 整数性防线（死档根因修复）', () => {
  const base = initGame(data, SUI_617_SCENARIO, 42);

  it('city.morale 为浮点时被拒绝', () => {
    const taiyuan = base.cities['taiyuan'];
    expect(taiyuan).toBeDefined();
    if (taiyuan === undefined) {
      return;
    }
    const broken: GameState = {
      ...base,
      cities: { ...base.cities, taiyuan: { ...taiyuan, morale: 62.5 } }
    };
    expect(() => assertValid(broken)).toThrow(/morale 必须是整数/);
  });

  it('city 属性超出 0–100 时被拒绝（范围约束同样来自 schema）', () => {
    const taiyuan = base.cities['taiyuan'];
    if (taiyuan === undefined) {
      return;
    }
    const broken: GameState = {
      ...base,
      cities: { ...base.cities, taiyuan: { ...taiyuan, order: 140 } }
    };
    expect(() => assertValid(broken)).toThrow(/order 不得大于 100/);
  });

  it('army.morale / training / food / daysLeft 为浮点时被拒绝', () => {
    const army = {
      id: 'a1',
      factionId: 'tang',
      leaderId: 'li_shimin',
      deputyIds: [],
      troops: { infantry: 1000, cavalry: 0, archer: 0, navy: 0 },
      food: 1000,
      morale: 80,
      training: 60,
      fromCityId: 'taiyuan',
      toCityId: null,
      daysLeft: 0,
      stance: 'defend' as const,
      route: ['taiyuan']
    };
    for (const patch of [
      { morale: 71.3 },
      { training: 60.5 },
      { food: 1000.25 },
      { daysLeft: 1.5 }
    ]) {
      const broken: GameState = { ...base, armies: { a1: { ...army, ...patch } } };
      expect(() => assertValid(broken)).toThrow(/必须是整数/);
    }
  });

  it('officer.loyalty 与五维为浮点时被拒绝', () => {
    const officer = base.officers['li_shimin'];
    expect(officer).toBeDefined();
    if (officer === undefined) {
      return;
    }
    const brokenLoyalty: GameState = {
      ...base,
      officers: { ...base.officers, li_shimin: { ...officer, loyalty: 88.4 } }
    };
    expect(() => assertValid(brokenLoyalty)).toThrow(/loyalty 必须是整数/);

    const brokenStats: GameState = {
      ...base,
      officers: {
        ...base.officers,
        li_shimin: { ...officer, stats: { ...officer.stats, lead: 95.2 } }
      }
    };
    expect(() => assertValid(brokenStats)).toThrow(/lead 必须是整数/);
  });

  it('浮点状态会被 execute 直接拒绝，不会产生可存档的半坏状态', () => {
    // 构造一个 morale 有浮点的局面（模拟旧缺陷现场），再发一条命令。
    const taiyuan = base.cities['taiyuan'];
    if (taiyuan === undefined) {
      return;
    }
    const dirty: GameState = {
      ...base,
      cities: { ...base.cities, taiyuan: { ...taiyuan, morale: 59.7 } }
    };
    const result = execute(dirty, { type: 'turn.end' }, ctx(dirty));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_INTERNAL');
      expect(result.message).toContain('整数');
    }
  });
});
