import { describe, expect, it } from 'vitest';
import { can, execute } from '../../core/commands';
import { initGame } from '../../core/state';
import { planSearchTalent, searchTalentChance, talentPool } from '../../core/talent';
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

function newState(seed = 42): GameState {
  return initGame(data, SUI_617_SCENARIO, seed);
}

/** 把成功率钉死在固定值，避免测试依赖具体随机种子。 */
function forcedChance(min: number, max: number) {
  const searchTalent = data.balance.personnel.searchTalent;
  if (searchTalent === undefined) {
    throw new Error('balance.personnel.searchTalent 缺失');
  }
  return {
    ...data.balance,
    personnel: {
      ...data.balance.personnel,
      searchTalent: { ...searchTalent, successMin: min, successMax: max }
    }
  };
}

describe('personnel.searchTalent', () => {
  it('贤才池 = 存活、无势力、未任城，按 id 排序', () => {
    const pool = talentPool(newState());
    expect(pool).toHaveLength(20);
    expect(pool.every((officer) => officer.factionId === null && officer.cityId === null)).toBe(
      true
    );
    const ids = pool.map((officer) => officer.id);
    expect(ids).toEqual([...ids].sort((a, b) => a.localeCompare(b)));
    // 已在河东待招募的李靖不算贤才池（他有城无势力）。
    expect(ids).not.toContain('li_jing');
  });

  it('成功率由智力/治安/民心/声望组成，并夹在上下限内', () => {
    const state = newState();
    const city = state.cities['taiyuan']!;
    const governor = state.officers[city.governorId!]!;
    const balance = data.balance;
    const config = balance.personnel.searchTalent!;

    const chance = searchTalentChance(state, 'tang', city, governor, balance);
    expect(chance).toBeGreaterThan(config.baseChance);
    expect(chance).toBeLessThanOrEqual(config.successMax);
    // 无执行人时智力项按 0 计，成功率只会更低。
    expect(searchTalentChance(state, 'tang', city, null, balance)).toBeLessThan(chance);
  });

  it('成功时从池中安置一名贤才到搜索城，仍无势力，可接续招募', () => {
    const state = newState();
    const balance = forcedChance(1, 1);
    const goldBefore = state.cities['taiyuan']!.gold;
    const poolBefore = talentPool(state).map((officer) => officer.id);

    const result = execute(
      state,
      { type: 'personnel.searchTalent', cityId: 'taiyuan' },
      ctx('tang', balance)
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const next = result.state;
    expect(next.cities['taiyuan']?.gold).toBe(
      goldBefore - balance.personnel.searchTalent!.goldCost
    );

    const discovered = talentPool(state)
      .map((officer) => officer.id)
      .filter((id) => next.officers[id]?.cityId === 'taiyuan');
    expect(discovered).toHaveLength(1);
    const found = disclosedOfficer(result.state, discovered[0]!);
    expect(found.factionId).toBeNull();
    expect(result.events).toEqual([
      { type: 'officer.discovered', officerId: found.id, cityId: 'taiyuan', factionId: 'tang' }
    ]);
    expect(next.log.at(-1)?.text).toContain(found.name);
    expect(talentPool(next)).toHaveLength(poolBefore.length - 1);

    // 找到后即可走既有招募命令（复用 P2-01，不新增规则）；声望补足以免触发名望门槛。
    const richState: GameState = {
      ...next,
      factions: { ...next.factions, tang: { ...next.factions['tang']!, prestige: 70 } }
    };
    expect(
      can(
        richState,
        {
          type: 'personnel.recruit',
          officerId: found.id,
          cityId: 'taiyuan',
          gold: data.balance.personnel.recruit.minGold
        },
        ctx('tang')
      ).ok
    ).toBe(true);
  });

  it('失败时不产生贤才、仍扣金并占用行动位', () => {
    const state = newState();
    const balance = forcedChance(0, 0);
    const goldBefore = state.cities['taiyuan']!.gold;

    const result = execute(
      state,
      { type: 'personnel.searchTalent', cityId: 'taiyuan' },
      ctx('tang', balance)
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.cities['taiyuan']?.gold).toBe(
      goldBefore - balance.personnel.searchTalent!.goldCost
    );
    expect(talentPool(result.state)).toHaveLength(20);
    expect(result.events).toEqual([]);
    expect(result.state.log.at(-1)?.text).toContain('访贤未遇');
  });

  it('占用与内政共用的本月行动位：访贤后本月不能再开垦，次月恢复', () => {
    const state = newState();
    const balance = forcedChance(0, 0);
    const after = execute(
      state,
      { type: 'personnel.searchTalent', cityId: 'taiyuan' },
      ctx('tang', balance)
    );
    expect(after.ok).toBe(true);
    if (!after.ok) {
      return;
    }
    expect(
      can(
        after.state,
        { type: 'city.develop', cityId: 'taiyuan', action: 'reclaim' },
        ctx('tang', balance)
      )
    ).toEqual({
      ok: false,
      code: 'E_ALREADY_ACTED',
      message: '太原本月已执行过指令'
    });
    expect(
      can(after.state, { type: 'personnel.searchTalent', cityId: 'taiyuan' }, ctx('tang', balance))
        .ok
    ).toBe(false);

    const nextMonth: GameState = { ...after.state, date: { year: 617, month: 2 } };
    expect(
      can(nextMonth, { type: 'personnel.searchTalent', cityId: 'taiyuan' }, ctx('tang', balance)).ok
    ).toBe(true);
  });

  it('非本势力城池返回 E_NOT_OWNER，金不足返回 E_NO_RESOURCE', () => {
    const state = newState();
    expect(rejectCode(state, { type: 'personnel.searchTalent', cityId: 'luoyang' })).toBe(
      'E_NOT_OWNER'
    );

    const poor: GameState = {
      ...state,
      cities: { ...state.cities, taiyuan: { ...state.cities['taiyuan']!, gold: 0 } }
    };
    expect(rejectCode(poor, { type: 'personnel.searchTalent', cityId: 'taiyuan' })).toBe(
      'E_NO_RESOURCE'
    );
  });

  it('贤才池取尽后返回 E_PREREQUISITE，不产生半初始化状态', () => {
    const state = newState();
    const drained: GameState = {
      ...state,
      officers: Object.fromEntries(
        Object.entries(state.officers).map(([id, officer]) => [
          id,
          officer.factionId === null && officer.cityId === null
            ? { ...officer, alive: false }
            : officer
        ])
      )
    };
    const result = execute(
      drained,
      { type: 'personnel.searchTalent', cityId: 'taiyuan' },
      ctx('tang')
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.code).toBe('E_PREREQUISITE');
    expect(result.message).toContain('贤才');
  });

  it('同一固定种子重复执行结果一致（确定性）', () => {
    const first = execute(
      newState(7),
      { type: 'personnel.searchTalent', cityId: 'taiyuan' },
      ctx('tang')
    );
    const second = execute(
      newState(7),
      { type: 'personnel.searchTalent', cityId: 'taiyuan' },
      ctx('tang')
    );
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }
    expect(JSON.stringify(first.state)).toBe(JSON.stringify(second.state));
  });

  it('can() 与 execute() 对同一命令给出相同结论', () => {
    const state = newState();
    const command = { type: 'personnel.searchTalent' as const, cityId: 'taiyuan' };
    expect(can(state, command, ctx('tang')).ok).toBe(true);
    expect(execute(state, command, ctx('tang')).ok).toBe(true);

    const rejected = { type: 'personnel.searchTalent' as const, cityId: 'luoyang' };
    const availability = can(state, rejected, ctx('tang'));
    const result = execute(state, rejected, ctx('tang'));
    expect(availability.ok).toBe(false);
    expect(result.ok).toBe(false);
    if (!availability.ok && !result.ok) {
      expect(availability.code).toBe(result.code);
      expect(availability.message).toBe(result.message);
    }
  });

  it('预览给出与结算一致的耗金、成功率与池量', () => {
    const state = newState();
    const plan = planSearchTalent(state, 'tang', { cityId: 'taiyuan' }, data.balance);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.goldCost).toBe(data.balance.personnel.searchTalent!.goldCost);
    expect(plan.pool).toHaveLength(20);

    // 预览不推进随机数、不改状态。
    expect(state.rng).toEqual(newState().rng);
    expect(talentPool(state)).toHaveLength(20);
  });
});

/** 断言辅助：取已发现的武将（必然存在），避免测试里写非空断言串。 */
function disclosedOfficer(state: GameState, officerId: string) {
  const officer = state.officers[officerId];
  if (officer === undefined) {
    throw new Error(`武将不存在：${officerId}`);
  }
  return officer;
}

/** 断言辅助：可用性被拒时取错误码（可用时直接判失败）。 */
function rejectCode(state: GameState, command: Parameters<typeof can>[1]): string {
  const availability = can(state, command, ctx('tang'));
  if (availability.ok) {
    throw new Error('期望命令不可用，实际可用');
  }
  return availability.code;
}
