import { describe, expect, it } from 'vitest';
import { planDevelop } from '../../core/city';
import { execute } from '../../core/commands';
import { listVacantPosts } from '../../core/offices';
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

const state = initGame(data, SUI_617_SCENARIO, 42);
const ctx = { actorFactionId: 'tang', balance: data.balance };

/** 清空某城太守，便于构造“无职务”的唐将。 */
function withoutGovernor(base: GameState, cityId: string): GameState {
  return {
    ...base,
    cities: { ...base.cities, [cityId]: { ...base.cities[cityId]!, governorId: null } }
  };
}

describe('官职空缺查询', () => {
  it('唐势力初始有 2 个中央官职空缺与 12 个新太守空缺', () => {
    const vacant = listVacantPosts(state, 'tang', data.balance);
    const central = vacant.filter((post) => post.kind === 'office');
    const governors = vacant.filter((post) => post.kind === 'governor');

    expect(central).toEqual([
      { kind: 'office', officeId: 'chancellor' },
      { kind: 'office', officeId: 'grand_general' }
    ]);
    expect(governors).toHaveLength(12);
    expect(governors).toContainEqual({ kind: 'governor', cityId: 'changan' });
  });

  it('未知势力返回空列表', () => {
    expect(listVacantPosts(state, 'ghost', data.balance)).toEqual([]);
  });
});

describe('官职任命与罢免', () => {
  it('任命无职务武将为丞相后写入 officeId 并返回事件', () => {
    const freed = withoutGovernor(state, 'taiyuan');
    const result = execute(
      freed,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.personnel.officers['li_shimin']?.officeId).toBe('chancellor');
    expect(result.events[0]?.type).toBe('officer.appointed');
    expect(result.state.log[result.state.log.length - 1]?.text).toContain('丞相');
  });

  it('同势力重复任命同一官职返回 E_SLOT_OCCUPIED', () => {
    const freed = withoutGovernor(withoutGovernor(state, 'taiyuan'), 'hedong');
    const first = execute(
      freed,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }

    const second = execute(
      first.state,
      {
        type: 'personnel.appoint',
        officerId: 'liu_wenjing',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe('E_SLOT_OCCUPIED');
    }
  });

  it('已任太守者不能再任中央官职', () => {
    const result = execute(
      state,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('君主不能另授官职', () => {
    const result = execute(
      state,
      {
        type: 'personnel.appoint',
        officerId: 'li_yuan',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('任命敌方武将返回 E_NOT_OWNER', () => {
    const result = execute(
      state,
      {
        type: 'personnel.appoint',
        officerId: 'duan_da',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NOT_OWNER');
    }
  });

  it('未知官职返回 E_INVALID_TARGET', () => {
    const freed = withoutGovernor(state, 'taiyuan');
    const result = execute(
      freed,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'office', officeId: 'ghost' }
      },
      ctx
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_INVALID_TARGET');
    }
  });

  it('罢免后官职槽重新空缺', () => {
    const freed = withoutGovernor(state, 'taiyuan');
    const appointed = execute(
      freed,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx
    );
    expect(appointed.ok).toBe(true);
    if (!appointed.ok) {
      return;
    }

    const dismissed = execute(
      appointed.state,
      { type: 'personnel.dismiss', officerId: 'li_shimin' },
      ctx
    );
    expect(dismissed.ok).toBe(true);
    if (!dismissed.ok) {
      return;
    }
    expect(dismissed.state.personnel.officers['li_shimin']?.officeId).toBeNull();
    expect(listVacantPosts(dismissed.state, 'tang', data.balance)).toContainEqual({
      kind: 'office',
      officeId: 'chancellor'
    });
  });

  it('任命与罢免太守需先腾出槽位，且武将要在本城', () => {
    const dismissed = execute(state, { type: 'personnel.dismiss', officerId: 'li_shimin' }, ctx);
    expect(dismissed.ok).toBe(true);
    if (!dismissed.ok) {
      return;
    }
    expect(dismissed.state.cities['taiyuan']?.governorId).toBeNull();

    const appointed = execute(
      dismissed.state,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'governor', cityId: 'taiyuan' }
      },
      ctx
    );
    expect(appointed.ok).toBe(true);
    if (!appointed.ok) {
      return;
    }
    expect(appointed.state.cities['taiyuan']?.governorId).toBe('li_shimin');

    const freedHedong = withoutGovernor(appointed.state, 'hedong');
    const occupied = execute(
      freedHedong,
      {
        type: 'personnel.appoint',
        officerId: 'liu_wenjing',
        post: { kind: 'governor', cityId: 'taiyuan' }
      },
      ctx
    );
    expect(occupied.ok).toBe(false);
    if (!occupied.ok) {
      expect(occupied.code).toBe('E_SLOT_OCCUPIED');
    }

    const away = execute(
      withoutGovernor(dismissed.state, 'hedong'),
      {
        type: 'personnel.appoint',
        officerId: 'liu_wenjing',
        post: { kind: 'governor', cityId: 'taiyuan' }
      },
      ctx
    );
    expect(away.ok).toBe(false);
    if (!away.ok) {
      expect(away.code).toBe('E_PREREQUISITE');
    }
  });

  it('任命太守后城池内政效率按配置提升，空缺列表同步更新', () => {
    const dismissed = execute(state, { type: 'personnel.dismiss', officerId: 'li_shimin' }, ctx);
    expect(dismissed.ok).toBe(true);
    if (!dismissed.ok) {
      return;
    }
    expect(listVacantPosts(dismissed.state, 'tang', data.balance)).toContainEqual({
      kind: 'governor',
      cityId: 'taiyuan'
    });

    const before = planDevelop(
      dismissed.state,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_shimin' },
      data.balance
    );
    const appointed = execute(
      dismissed.state,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'governor', cityId: 'taiyuan' }
      },
      ctx
    );
    expect(appointed.ok).toBe(true);
    if (!appointed.ok || !before.ok) {
      return;
    }
    const after = planDevelop(
      appointed.state,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_shimin' },
      data.balance
    );
    expect(after.ok).toBe(true);
    if (after.ok) {
      expect(after.preview.efficiency - before.preview.efficiency).toBeCloseTo(
        data.balance.office.governor.efficiencyBonus,
        10
      );
    }
  });

  it('罢免无职务武将返回 E_PREREQUISITE，且失败不改变状态', () => {
    const before = JSON.stringify(state);
    const result = execute(state, { type: 'personnel.dismiss', officerId: 'li_yuan' }, ctx);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
    expect(JSON.stringify(state)).toBe(before);
  });
});
