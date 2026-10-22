import { describe, expect, it } from 'vitest';
import { settlePersonnel } from '../../core/personnelSettle';
import { initGame } from '../../core/state';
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

describe('personnel.settle', () => {
  it('太守忠诚含官职加成，俸禄从所治城池扣除', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = settlePersonnel(state, data.balance);

    expect(result.state.officers['liu_wenjing']?.loyalty).toBe(100);
    expect(result.state.personnel.officers['liu_wenjing']).toEqual({
      idleMonths: 0,
      rewardCount: 0,
      officeId: null
    });
    expect(result.state.cities['hedong']?.gold).toBe(15000 - data.balance.office.governor.salary);
    expect(result.events).toEqual([]);
  });

  it('城池金不足时欠薪，不扣金且俸禄分项为负', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const poor = {
      ...state,
      cities: {
        ...state.cities,
        hedong: { ...state.cities['hedong']!, gold: 50 }
      }
    };
    const result = settlePersonnel(poor, data.balance);

    expect(result.state.cities['hedong']?.gold).toBe(50);
    expect(result.state.officers['liu_wenjing']?.loyalty).toBe(95);
    expect(result.state.log[result.state.log.length - 1]?.text).toContain('欠薪');
  });

  it('中央官职俸禄从武将所在城扣除', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const appointed = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: null }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_shimin: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };
    const result = settlePersonnel(appointed, data.balance);

    expect(result.state.cities['taiyuan']?.gold).toBe(22000 - 300);
  });

  it('闲置月数累计并产生惩罚', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const idleState = {
      ...state,
      cities: {
        ...state.cities,
        hedong: { ...state.cities['hedong']!, governorId: null }
      }
    };
    const result = settlePersonnel(idleState, data.balance);

    expect(result.state.personnel.officers['liu_wenjing']?.idleMonths).toBe(1);
    expect(result.state.officers['liu_wenjing']?.loyalty).toBe(96);
  });

  it('低忠诚武将会出走，且同 seed 可复现', () => {
    const base = initGame(data, SUI_617_SCENARIO, 42);
    const low = {
      ...base,
      cities: {
        ...base.cities,
        mingzhou: { ...base.cities['mingzhou']!, governorId: null }
      },
      officers: {
        ...base.officers,
        liu_heita: { ...base.officers['liu_heita']!, loyalty: 0 }
      }
    };

    const a = settlePersonnel({ ...low, rng: { seed: 3, counter: 0, forks: {} } }, data.balance);
    const b = settlePersonnel({ ...low, rng: { seed: 3, counter: 0, forks: {} } }, data.balance);

    expect(a.events[0]?.type).toBe('officer.betrayed');
    expect(a.state.officers['liu_heita']?.factionId).toBeNull();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('恢复太守后闲置月数清零', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const idleState = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          liu_wenjing: { idleMonths: 5, rewardCount: 0, officeId: null }
        }
      }
    };
    const result = settlePersonnel(idleState, data.balance);
    expect(result.state.personnel.officers['liu_wenjing']?.idleMonths).toBe(0);
  });

  it('忠诚 15–29 且命中判定时标记为出走并清空太守位', () => {
    const base = initGame(data, SUI_617_SCENARIO, 42);
    const low = {
      ...base,
      cities: {
        ...base.cities,
        mingzhou: { ...base.cities['mingzhou']!, governorId: null }
      },
      officers: {
        ...base.officers,
        liu_heita: { ...base.officers['liu_heita']!, loyalty: 15 }
      }
    };
    const result = settlePersonnel(
      { ...low, rng: { seed: 4, counter: 0, forks: {} } },
      data.balance
    );

    expect(result.events[0]?.type).toBe('officer.left');
    expect(result.state.officers['liu_heita']?.factionId).toBeNull();
    expect(result.state.cities['mingzhou']?.governorId).toBeNull();
  });
});
