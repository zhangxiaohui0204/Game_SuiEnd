import { describe, expect, it } from 'vitest';
import { AI_ENABLED_FLAG, assessFaction, runAiFactions } from '../../core/ai';
import { can, execute } from '../../core/commands';
import { assertValid, initGame } from '../../core/state';
import { resolveTurn } from '../../core/turn';
import type { Army, GameState } from '../../core/types';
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
const base = initGame(data, SUI_617_SCENARIO, 42);
const deps = { can, execute };
const ctx = { actorFactionId: 'tang', balance: data.balance };

function run(state: GameState = base, balance = data.balance) {
  return runAiFactions(state, balance, balance.ai, deps);
}

describe('ai 配置与预算', () => {
  it('三国策配置与确定性预算', () => {
    expect(data.balance.ai.factions['tang']).toBeTruthy();
    expect(data.balance.ai.factions['zheng']).toBeTruthy();
    expect(data.balance.ai.factions['xia']).toBeTruthy();
    expect(data.balance.ai.budget).toEqual({ maxCommands: 50, maxEvaluations: 200 });
  });

  it('战略评估返回资源、兵力、邻敌威胁与目标城', () => {
    const assessment = assessFaction(base, 'zheng');
    expect(assessment.factionId).toBe('zheng');
    expect(assessment.cityCount).toBe(
      Object.values(base.cities).filter((city) => city.factionId === 'zheng').length
    );
    expect(assessment.totalGold).toBeGreaterThan(0);
    expect(assessment.armyTroops).toBe(0);
    expect(assessment.threat).toBeGreaterThan(0);
    expect(assessment.targetCityId).not.toBeNull();
  });

  it('AI 会在本城尝试招募在野武将', () => {
    const officer = base.officers['li_jing'];
    expect(officer).toBeTruthy();
    if (officer === undefined) {
      return;
    }
    const withOfficer: GameState = {
      ...base,
      factions: {
        ...base.factions,
        zheng: { ...base.factions['zheng']!, prestige: 70 }
      },
      officers: {
        ...base.officers,
        li_jing: { ...officer, factionId: null, cityId: 'luoyang' }
      }
    };
    const recruitBalance = {
      ...data.balance,
      personnel: {
        ...data.balance.personnel,
        recruit: {
          ...data.balance.personnel.recruit,
          successMin: 1,
          successMax: 1
        }
      }
    };
    const result = runAiFactions(withOfficer, recruitBalance, recruitBalance.ai, deps);
    assertValid(result.state);
    expect(result.commands.some((record) => record.command.type === 'personnel.recruit')).toBe(
      true
    );
  });

  it('AI 只对非玩家势力发命令，预算不超限', () => {
    const result = run();
    assertValid(result.state);
    expect(result.commands.length).toBeGreaterThan(0);
    expect(result.commands.some((record) => record.command.type === 'city.develop')).toBe(true);
    expect(result.commands.some((record) => record.command.type === 'army.create')).toBe(true);
    expect(result.commands.every((record) => record.factionId !== 'tang')).toBe(true);
    for (const report of Object.values(result.reports)) {
      expect(report.commands).toBeLessThanOrEqual(data.balance.ai.budget.maxCommands);
      expect(report.evaluations).toBeLessThanOrEqual(data.balance.ai.budget.maxEvaluations);
    }
    expect(Object.keys(result.reports).sort()).toEqual(['sui', 'wei', 'wu', 'xia', 'zheng']);
  });

  it('低驻军时 AI 会征兵，且军团数不超过配置上限', () => {
    const lowGarrison: GameState = {
      ...base,
      cities: {
        ...base.cities,
        luoyang: { ...base.cities['luoyang']!, garrison: 100 }
      }
    };
    const result = run(lowGarrison);
    expect(
      result.commands.some(
        (record) => record.command.type === 'city.develop' && record.command.action === 'recruit'
      )
    ).toBe(true);
    const zhengArmies = Object.values(result.state.armies).filter(
      (army) => army.factionId === 'zheng'
    );
    expect(zhengArmies.length).toBeLessThanOrEqual(
      result.state ? (data.balance.ai.maxArmiesPerFaction ?? 3) : 3
    );
  });

  it('弱势 AI 有邻接领先势力时优先合攻领先者', () => {
    const zhengCity = base.cities['luoyang']!;
    const leader = Object.values(base.officers).find(
      (officer) => officer.alive && officer.factionId === 'zheng' && officer.cityId === zhengCity.id
    );
    expect(leader).toBeTruthy();
    if (leader === undefined) {
      return;
    }
    const created = execute(
      base,
      {
        type: 'army.create',
        cityId: zhengCity.id,
        leaderId: leader.id,
        troops: { infantry: 3000, cavalry: 1000, archer: 1000, navy: 0 },
        food: 3000
      },
      { actorFactionId: 'zheng', balance: data.balance }
    );
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const noAnchors = {
      ...data.balance,
      history: { ...data.balance.history, anchors: [] },
      ai: {
        ...data.balance.ai,
        factions: {
          ...data.balance.ai.factions,
          zheng: { ...data.balance.ai.factions['zheng']!, attackThreshold: 0 }
        }
      }
    };
    const armyId = Object.keys(created.state.armies)[0];
    expect(armyId).toBeTruthy();
    const result = runAiFactions(created.state, noAnchors, noAnchors.ai, deps);
    const march = result.commands.find(
      (record) =>
        record.factionId === 'zheng' &&
        record.command.type === 'army.march' &&
        record.command.armyId === armyId
    );
    expect(march).toBeTruthy();
    if (march?.command.type === 'army.march') {
      expect(march.command.targetCityId).toBe('hedong');
    }
  });

  it('AI 会解散断粮残军，释放军团名额', () => {
    const city = Object.values(base.cities).find((item) => item.factionId === 'zheng');
    expect(city).toBeTruthy();
    if (city === undefined) {
      return;
    }
    const leader = Object.values(base.officers).find(
      (officer) => officer.alive && officer.factionId === 'zheng' && officer.cityId === city.id
    );
    expect(leader).toBeTruthy();
    if (leader === undefined) {
      return;
    }
    const weakArmy: Army = {
      id: 'army-test-weak',
      factionId: 'zheng',
      leaderId: leader.id,
      deputyIds: [],
      troops: { infantry: 100, cavalry: 0, archer: 0, navy: 0 },
      quality: { rookie: 0, veteran: 100, elite: 0 },
      food: 0,
      morale: 20,
      training: 50,
      fromCityId: city.id,
      toCityId: null,
      daysLeft: 0,
      stance: 'defend',
      route: [],
      formation: 'fish_scale',
      tactics: [],
      duel: false,
      siegeOnFailure: false
    };
    const result = run({ ...base, armies: { [weakArmy.id]: weakArmy } });
    expect(
      result.commands.some(
        (record) => record.command.type === 'army.disband' && record.command.armyId === weakArmy.id
      )
    ).toBe(true);
  });

  it('调低预算后每势力命令/评估均被截断', () => {
    const capped = {
      ...data.balance,
      ai: {
        ...data.balance.ai,
        budget: { maxCommands: 1, maxEvaluations: 1 }
      }
    };
    const result = run(base, capped);
    assertValid(result.state);
    for (const report of Object.values(result.reports)) {
      expect(report.commands).toBeLessThanOrEqual(1);
      expect(report.evaluations).toBeLessThanOrEqual(1);
    }
    expect(result.commands.length).toBeLessThanOrEqual(5);
  });
});

describe('ai 命令与回合', () => {
  it('ai.run 只允许玩家触发，执行后状态合法', () => {
    const result = execute(base, { type: 'ai.run' }, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    assertValid(result.state);
    expect(result.state).not.toBe(base);

    const notPlayer = execute(base, { type: 'ai.run' }, { ...ctx, actorFactionId: 'zheng' });
    expect(notPlayer.ok).toBe(false);
    if (!notPlayer.ok) {
      expect(notPlayer.code).toBe('E_NOT_OWNER');
    }
  });

  it('turn.end 在 AI 开关开启时先跑 AI 再结算', () => {
    const enabled = {
      ...base,
      flags: { ...base.flags, [AI_ENABLED_FLAG]: 1 }
    };
    const result = execute(enabled, { type: 'turn.end' }, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.date).toEqual({ year: 617, month: 2 });
    assertValid(result.state);
  });

  it('固定种子 20 回合命令序列与最终状态可复现', () => {
    const simulate = () => {
      let state = initGame(data, SUI_617_SCENARIO, 42);
      const sequence: Array<Array<{ factionId: string; type: string }>> = [];
      for (let turn = 0; turn < 20; turn += 1) {
        const ai = run(state);
        sequence.push(
          ai.commands.map((record) => ({
            factionId: record.factionId,
            type: record.command.type
          }))
        );
        state = resolveTurn(ai.state, data.balance).state;
        assertValid(state);
      }
      return { sequence, state };
    };

    const first = simulate();
    const second = simulate();
    expect(JSON.stringify(first.sequence)).toBe(JSON.stringify(second.sequence));
    expect(JSON.stringify(first.state)).toBe(JSON.stringify(second.state));
    expect(first.state.date).toEqual({ year: 618, month: 9 });
  });
});
