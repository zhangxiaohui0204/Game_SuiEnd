import { describe, expect, it } from 'vitest';
import type { Army, GameState } from '../../core/types';
import { assertValid, initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
import type { GameData } from '../../data/schemas';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

const data: GameData = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});

const scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
} as const;

describe('initGame', () => {
  it('生成 617 正月开局状态', () => {
    const state = initGame(data, scenario, 42);
    expect(state.version).toBe(2);
    expect(state.date).toEqual({ year: 617, month: 1 });
    expect(state.playerFactionId).toBe('tang');
  });

  it('全量初始化 40 城 6 势力 100 将，且可被 assertValid 接受', () => {
    const state = initGame(data, scenario, 42);
    expect(Object.keys(state.cities)).toHaveLength(40);
    expect(Object.keys(state.factions)).toHaveLength(6);
    expect(Object.keys(state.officers)).toHaveLength(100);
    expect(() => assertValid(state)).not.toThrow();
  });

  it('武将按所在城归属势力；在野武将保持无势力', () => {
    const state = initGame(data, scenario, 42);
    expect(state.officers['li_shimin']?.factionId).toBe('tang');
    expect(state.officers['li_jing']?.factionId).toBeNull();
  });

  it('初始军事/政策/条约/事件/关系为空，日志为空', () => {
    const state = initGame(data, scenario, 42);
    expect(state.armies).toEqual({});
    expect(state.policies).toEqual([]);
    expect(state.treaties).toEqual([]);
    expect(state.pendingEvents).toEqual([]);
    expect(state.relations).toEqual({});
    expect(state.log).toEqual([]);
  });

  it('同 seed 两次初始化结果完全一致（确定性）', () => {
    const a = initGame(data, scenario, 2026);
    const b = initGame(data, scenario, 2026);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('rng 携带 seed，供后续回放使用', () => {
    const state = initGame(data, scenario, 7);
    expect(state.rng.seed).toBe(7);
    expect(state.rng.counter).toBe(0);
  });

  it('为每名武将初始化人事职业状态', () => {
    const state = initGame(data, scenario, 42);
    expect(Object.keys(state.personnel.officers)).toHaveLength(100);
    expect(state.personnel.officers['li_shimin']).toEqual({
      idleMonths: 0,
      rewardCount: 0,
      officeId: null
    });
    expect(state.personnel.captives).toEqual([]);
  });
});

function withTestArmy(state: GameState, patch: Partial<Army> = {}): GameState {
  const army: Army = {
    id: 'army-test',
    factionId: 'tang',
    leaderId: 'li_shimin',
    deputyIds: [],
    troops: { infantry: 1000, cavalry: 0, archer: 0, navy: 0 },
    food: 1000,
    morale: 80,
    training: 60,
    fromCityId: 'taiyuan',
    toCityId: 'luoyang',
    daysLeft: 2,
    stance: 'march',
    route: ['taiyuan', 'hedong', 'luoyang'],
    ...patch
  };
  return { ...state, armies: { ...state.armies, [army.id]: army } };
}

describe('assertValid', () => {
  it('拒绝不存在的玩家势力', () => {
    const state = initGame(data, scenario, 42);
    const broken = { ...state, playerFactionId: 'ghost' } as GameState;
    expect(() => assertValid(broken)).toThrow(/玩家势力/);
  });

  it('拒绝缺失城池集合', () => {
    const state = initGame(data, scenario, 42);
    const broken = { ...state, cities: {} } as unknown as GameState;
    expect(() => assertValid(broken)).toThrow(/城池/);
  });

  it('拒绝城池归属不存在的势力（孤立城池）', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, factionId: 'ghost' }
      }
    };
    expect(() => assertValid(broken)).toThrow(/taiyuan.*ghost|ghost.*taiyuan/s);
  });

  it('拒绝武将归属不存在的势力', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      officers: {
        ...state.officers,
        li_shimin: { ...state.officers['li_shimin']!, factionId: 'ghost' }
      }
    };
    expect(() => assertValid(broken)).toThrow(/li_shimin/);
  });

  it('拒绝武将所在城池不存在', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      officers: {
        ...state.officers,
        li_shimin: { ...state.officers['li_shimin']!, cityId: 'ghost_city' }
      }
    };
    expect(() => assertValid(broken)).toThrow(/li_shimin/);
  });

  it('拒绝城池太守不存在', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: 'ghost_officer' }
      }
    };
    expect(() => assertValid(broken)).toThrow(/governorId/);
  });

  it('拒绝势力君主非本势力武将', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      factions: {
        ...state.factions,
        tang: { ...state.factions['tang']!, rulerId: 'duan_da' }
      }
    };
    expect(() => assertValid(broken)).toThrow(/rulerId/);
  });

  it('拒绝负的 rng counter', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      rng: { seed: 42, counter: -1, forks: {} }
    };
    expect(() => assertValid(broken)).toThrow(/rng|counter/i);
  });

  it('拒绝不存在的职业状态引用与负闲置月数', () => {
    const state = initGame(data, scenario, 42);
    const ghost = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          ghost: { idleMonths: 0, rewardCount: 0, officeId: null }
        }
      }
    };
    expect(() => assertValid(ghost)).toThrow(/ghost/);

    const negative = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_shimin: { idleMonths: -1, rewardCount: 0, officeId: null }
        }
      }
    };
    expect(() => assertValid(negative)).toThrow(/idleMonths/);
  });

  it('拒绝同势力重复任命同一官职', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: null },
        hedong: { ...state.cities['hedong']!, governorId: null }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_shimin: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' },
          liu_wenjing: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };
    expect(() => assertValid(broken)).toThrow(/chancellor/);
  });

  it('拒绝无势力武将持有官职', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: null }
      },
      officers: {
        ...state.officers,
        li_shimin: { ...state.officers['li_shimin']!, factionId: null }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_shimin: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };
    expect(() => assertValid(broken)).toThrow(/官职/);
  });

  it('拒绝君主持有官职', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_yuan: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };
    expect(() => assertValid(broken)).toThrow(/君主/);
  });

  it('拒绝中央官职与太守兼任', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_shimin: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };
    expect(() => assertValid(broken)).toThrow(/太守/);
  });

  it('拒绝太守不在本城或不属于本势力', () => {
    const state = initGame(data, scenario, 42);
    const broken: GameState = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: 'liu_wenjing' }
      }
    };
    expect(() => assertValid(broken)).toThrow(/太守/);
  });

  it('拒绝路线首城与出发城不一致', () => {
    const state = initGame(data, scenario, 42);
    const broken = withTestArmy(state, { route: ['hedong', 'luoyang'] });
    expect(() => assertValid(broken)).toThrow(/route|路线/);
  });

  it('拒绝路线中不相邻的城池', () => {
    const state = initGame(data, scenario, 42);
    const broken = withTestArmy(state, { route: ['taiyuan', 'luoyang'], daysLeft: 1 });
    expect(() => assertValid(broken)).toThrow(/不连通|相邻/);
  });

  it('拒绝行军目标与路线终点不一致', () => {
    const state = initGame(data, scenario, 42);
    const broken = withTestArmy(state, { route: ['taiyuan', 'hedong'], daysLeft: 1 });
    expect(() => assertValid(broken)).toThrow(/终点|toCityId/);
  });

  it('拒绝驻防军团保留行军路线', () => {
    const state = initGame(data, scenario, 42);
    const broken = withTestArmy(state, {
      stance: 'defend',
      toCityId: null,
      daysLeft: 0,
      route: ['taiyuan', 'hedong']
    });
    expect(() => assertValid(broken)).toThrow(/驻防|route/);
  });

  it('拒绝非法战前指令字段类型', () => {
    const state = initGame(data, scenario, 42);
    const badFormation = withTestArmy(state, {
      formation: 1 as unknown as string
    });
    expect(() => assertValid(badFormation)).toThrow(/formation/);

    const badTactics = withTestArmy(state, {
      tactics: [1 as unknown as string]
    });
    expect(() => assertValid(badTactics)).toThrow(/tactics/);

    const badDuel = withTestArmy(state, {
      duel: 1 as unknown as boolean
    });
    expect(() => assertValid(badDuel)).toThrow(/duel/);
  });

  it('拒绝围城军团缺少目标城池', () => {
    const state = initGame(data, scenario, 42);
    const broken = withTestArmy(state, {
      stance: 'siege',
      toCityId: null,
      daysLeft: 0,
      route: []
    });
    expect(() => assertValid(broken)).toThrow(/围城/);
  });
});
