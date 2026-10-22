import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import { listVacantPosts } from '../../core/offices';
import { recruitChance, takeCaptive } from '../../core/personnelCommands';
import { initGame } from '../../core/state';
import type { GameState } from '../../core/types';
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

function ctx(actorFactionId = 'tang', balance = data.balance) {
  return { actorFactionId, balance };
}

/** 固定招募成功率，避免测试依赖随机种子。 */
function forcedRecruit(min: number, max: number) {
  return {
    ...data.balance,
    personnel: {
      ...data.balance.personnel,
      recruit: {
        ...data.balance.personnel.recruit,
        successMin: min,
        successMax: max
      }
    }
  };
}

function stateWithPrestige(prestige = 60) {
  const state = initGame(data, SUI_617_SCENARIO, 42);
  return {
    ...state,
    factions: {
      ...state.factions,
      tang: { ...state.factions['tang']!, prestige }
    }
  };
}

describe('personnel.recruit', () => {
  it('招募成功率由魅力/声望/礼金/相性组成', () => {
    const state = stateWithPrestige();
    const chance = recruitChance(state, 'tang', 'li_jing', 1000, data.balance);
    expect(chance).not.toBeNull();
    if (chance !== null) {
      expect(chance).toBeGreaterThan(0.9);
      expect(chance).toBeLessThanOrEqual(0.95);
    }
  });

  it('声望不足时拒绝招募名将', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx()
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('成功招募扣金、入城并写事件', () => {
    const state = stateWithPrestige();
    const result = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', forcedRecruit(1, 1))
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 1000);
      expect(result.state.officers['li_jing']?.factionId).toBe('tang');
      expect(result.state.officers['li_jing']?.cityId).toBe('taiyuan');
      expect(result.events[0]?.type).toBe('officer.recruited');
      expect(result.state.flags['personnel.attempt.li_jing']).toBe(61701);
    }
  });

  it('招募失败仍扣金且不加入势力', () => {
    const state = stateWithPrestige();
    const result = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', forcedRecruit(0, 0))
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 1000);
      expect(result.state.officers['li_jing']?.factionId).toBeNull();
      expect(result.events).toEqual([]);
    }
  });

  it('同月重复招募被拦截', () => {
    const state = stateWithPrestige();
    const balance = forcedRecruit(0, 0);
    const after = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', balance)
    );
    expect(after.ok).toBe(true);
    if (after.ok) {
      const again = execute(
        after.state,
        { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
        ctx('tang', balance)
      );
      expect(again.ok).toBe(false);
      if (!again.ok) {
        expect(again.code).toBe('E_ALREADY_ACTED');
      }
    }
  });

  it('俘虏不能被直接招募', () => {
    const state = stateWithPrestige();
    const captiveState = {
      ...state,
      personnel: {
        ...state.personnel,
        captives: [
          {
            officerId: 'li_jing',
            holderFactionId: 'zheng',
            cityId: 'luoyang',
            originalFactionId: null,
            capturedAt: { year: 617, month: 1 }
          }
        ]
      },
      officers: {
        ...state.officers,
        li_jing: { ...state.officers['li_jing']!, factionId: null, cityId: 'luoyang' }
      }
    };
    const result = execute(
      captiveState,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', forcedRecruit(1, 1))
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });
});

describe('personnel.reward', () => {
  it('扣金并提升忠诚，月内不可重复', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = execute(
      state,
      { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 200);
      expect(result.state.officers['liu_wenjing']?.loyalty).toBe(100);
      expect(result.state.personnel.officers['liu_wenjing']?.rewardCount).toBe(1);

      const again = execute(
        result.state,
        { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
        ctx()
      );
      expect(again.ok).toBe(false);
      if (!again.ok) {
        expect(again.code).toBe('E_ALREADY_ACTED');
      }
    }
  });

  it('金不足时拒绝', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const poor = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, gold: 0 }
      }
    };
    const result = execute(
      poor,
      { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
      ctx()
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NO_RESOURCE');
    }
  });
});

describe('俘虏处理', () => {
  function captiveState() {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    return takeCaptive(state, 'duan_da', 'tang', 'luoyang', 'zheng');
  }

  it('登记俘虏会清空中央官职并释放槽位', () => {
    const base = initGame(data, SUI_617_SCENARIO, 42);
    const prepared: GameState = {
      ...base,
      cities: {
        ...base.cities,
        luoyang: { ...base.cities['luoyang']!, governorId: null }
      },
      personnel: {
        ...base.personnel,
        officers: {
          ...base.personnel.officers,
          duan_da: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };

    const captive = takeCaptive(prepared, 'duan_da', 'tang', 'luoyang', 'zheng');

    expect(captive.personnel.officers['duan_da']?.officeId).toBeNull();
    expect(listVacantPosts(captive, 'zheng', data.balance)).toContainEqual({
      kind: 'office',
      officeId: 'chancellor'
    });
  });

  it('处决持有官职的俘虏会释放槽位并通过不变式校验', () => {
    const base = initGame(data, SUI_617_SCENARIO, 42);
    const prepared: GameState = {
      ...base,
      cities: {
        ...base.cities,
        luoyang: { ...base.cities['luoyang']!, governorId: null }
      },
      officers: {
        ...base.officers,
        duan_da: { ...base.officers['duan_da']!, factionId: null, cityId: 'luoyang' }
      },
      personnel: {
        officers: {
          ...base.personnel.officers,
          duan_da: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        },
        captives: [
          {
            officerId: 'duan_da',
            holderFactionId: 'tang',
            cityId: 'luoyang',
            originalFactionId: 'zheng',
            capturedAt: { year: 617, month: 1 }
          }
        ]
      }
    };

    const result = execute(prepared, { type: 'personnel.execute', officerId: 'duan_da' }, ctx());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.personnel.officers['duan_da']?.officeId).toBeNull();
      expect(listVacantPosts(result.state, 'zheng', data.balance)).toContainEqual({
        kind: 'office',
        officeId: 'chancellor'
      });
    }
  });

  it('登记俘虏会清空势力与太守', () => {
    const state = captiveState();
    expect(state.officers['duan_da']?.factionId).toBeNull();
    expect(state.officers['duan_da']?.cityId).toBe('luoyang');
    expect(state.personnel.captives).toHaveLength(1);
    expect(state.cities['luoyang']?.governorId).toBeNull();
  });

  it('招降成功加入付款城', () => {
    const balance = {
      ...data.balance,
      personnel: {
        ...data.balance.personnel,
        persuade: { ...data.balance.personnel.persuade, successMin: 1, successMax: 1 }
      }
    };
    const result = execute(
      captiveState(),
      { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', balance)
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBe('tang');
      expect(result.state.officers['duan_da']?.cityId).toBe('taiyuan');
      expect(result.state.personnel.captives).toEqual([]);
      expect(result.events[0]?.type).toBe('officer.recruited');
    }
  });

  it('招降失败仍扣金、忠诚下降且继续扣留', () => {
    const state = captiveState();
    const balance = {
      ...data.balance,
      personnel: {
        ...data.balance.personnel,
        persuade: { ...data.balance.personnel.persuade, successMin: 0, successMax: 0 }
      }
    };
    const result = execute(
      state,
      { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'taiyuan', gold: 500 },
      ctx('tang', balance)
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBeNull();
      expect(result.state.officers['duan_da']?.loyalty).toBe(83);
      expect(result.state.personnel.captives).toHaveLength(1);
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 500);
    }
  });

  it('非扣留势力不能处理俘虏', () => {
    const result = execute(
      captiveState(),
      { type: 'personnel.release', officerId: 'duan_da' },
      ctx('xia')
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NOT_OWNER');
    }
  });

  it('释放回原势力并提升声望', () => {
    const state = captiveState();
    const result = execute(state, { type: 'personnel.release', officerId: 'duan_da' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBe('zheng');
      expect(result.state.officers['duan_da']?.cityId).toBe('luoyang');
      expect(result.state.factions['tang']?.prestige).toBe(state.factions['tang']!.prestige + 3);
      expect(result.events[0]?.type).toBe('officer.released');
    }
  });

  it('处决后武将被标记死亡', () => {
    const state = captiveState();
    const result = execute(state, { type: 'personnel.execute', officerId: 'duan_da' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.alive).toBe(false);
      expect(result.state.officers['duan_da']?.cityId).toBeNull();
      expect(result.state.factions['tang']?.prestige).toBe(state.factions['tang']!.prestige - 5);
      expect(result.events[0]?.type).toBe('officer.executed');
    }
  });

  it('原势力灭亡后释放为在野，留在扣留城', () => {
    const state = captiveState();
    const cities = Object.fromEntries(
      Object.entries(state.cities).map(([id, city]) => [
        id,
        { ...city, factionId: 'tang', governorId: null }
      ])
    );
    const result = execute(
      { ...state, cities },
      { type: 'personnel.release', officerId: 'duan_da' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBeNull();
      expect(result.state.officers['duan_da']?.cityId).toBe('luoyang');
    }
  });

  it('originalFactionId 为空时释放为在野', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const captive = takeCaptive(state, 'duan_da', 'tang', 'luoyang', null);
    const result = execute(captive, { type: 'personnel.release', officerId: 'duan_da' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBeNull();
    }
  });

  it('君主、重复俘虏与不存在的目标不能登记为俘虏', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    expect(() => takeCaptive(state, 'li_yuan', 'xia', 'mingzhou')).toThrow(/君主/);
    expect(() => takeCaptive(state, 'ghost', 'tang', 'taiyuan')).toThrow(/不存在|已死亡/);

    const once = takeCaptive(state, 'duan_da', 'tang', 'luoyang', 'zheng');
    expect(() => takeCaptive(once, 'duan_da', 'tang', 'luoyang')).toThrow(/已经是俘虏/);
  });

  it('赏赐增益按次数递减且不低于下限', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const veteran = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          liu_wenjing: { idleMonths: 0, rewardCount: 4, officeId: null }
        }
      }
    };
    const result = execute(
      veteran,
      { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['liu_wenjing']?.loyalty).toBe(94);
      expect(result.state.personnel.officers['liu_wenjing']?.rewardCount).toBe(5);
    }
  });

  it('礼金越界时拒绝招募', () => {
    const state = stateWithPrestige();
    for (const gold of [50, 2000]) {
      const result = execute(
        state,
        { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold },
        ctx()
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('E_NO_RESOURCE');
      }
    }
  });

  it('同月重复招降被拦截', () => {
    const balance = {
      ...data.balance,
      personnel: {
        ...data.balance.personnel,
        persuade: { ...data.balance.personnel.persuade, successMin: 0, successMax: 0 }
      }
    };
    const first = execute(
      captiveState(),
      { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'taiyuan', gold: 500 },
      ctx('tang', balance)
    );
    expect(first.ok).toBe(true);
    if (first.ok) {
      const again = execute(
        first.state,
        { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'taiyuan', gold: 500 },
        ctx('tang', balance)
      );
      expect(again.ok).toBe(false);
      if (!again.ok) {
        expect(again.code).toBe('E_ALREADY_ACTED');
      }
    }
  });

  it('俘虏城池不存在时返回 E_INVALID_TARGET', () => {
    const result = execute(
      captiveState(),
      { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'ghost', gold: 500 },
      ctx()
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_INVALID_TARGET');
    }
  });
});
