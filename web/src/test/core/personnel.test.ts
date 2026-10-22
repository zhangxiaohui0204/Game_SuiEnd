import { describe, expect, it } from 'vitest';
import { explainLoyalty } from '../../core/personnel';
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

const state = initGame(data, SUI_617_SCENARIO, 42);

describe('personnel 忠诚拆解（纯函数）', () => {
  it('刘文静的忠诚分项包含相性与闲置', () => {
    const breakdown = explainLoyalty(state, 'liu_wenjing', data.balance);

    expect(breakdown).not.toBeNull();
    if (breakdown === null) {
      return;
    }

    expect(breakdown.current).toBe(90);
    expect(breakdown.factors.find((factor) => factor.key === 'regression')?.value).toBe(-2);
    expect(breakdown.factors.find((factor) => factor.key === 'charm')?.value).toBe(3.6);
    expect(breakdown.factors.find((factor) => factor.key === 'affinity')?.value).toBe(3.7);
    expect(breakdown.factors.find((factor) => factor.key === 'prestige')?.value).toBe(1.8);
    expect(breakdown.factors.find((factor) => factor.key === 'idle')?.value).toBe(0);
    expect(breakdown.factors.find((factor) => factor.key === 'office')?.value).toBe(3);
    expect(breakdown.factors.find((factor) => factor.key === 'salary')?.value).toBe(0);
    expect(breakdown.availableTotal).toBe(10.1);
    expect(breakdown.pendingCount).toBe(1);
  });

  it('闲置月数会计入拆解', () => {
    const idleState = {
      ...state,
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          liu_wenjing: { idleMonths: 3, rewardCount: 0, officeId: null }
        }
      }
    };
    const breakdown = explainLoyalty(idleState, 'liu_wenjing', data.balance);
    expect(breakdown?.factors.find((factor) => factor.key === 'idle')?.value).toBe(-3);
  });

  it('只剩战败/离间分项待 P2-04 接入', () => {
    const breakdown = explainLoyalty(state, 'li_shimin', data.balance);
    expect(breakdown).not.toBeNull();
    if (breakdown === null) {
      return;
    }

    const pending = breakdown.factors.filter((factor) => !factor.available);
    expect(pending.map((factor) => factor.key)).toEqual(['battle']);
  });

  it('中央官职按配置给忠诚加成，欠薪时俸禄为负', () => {
    const freed = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: null }
      }
    };
    const appointed = {
      ...freed,
      personnel: {
        ...freed.personnel,
        officers: {
          ...freed.personnel.officers,
          li_shimin: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };

    const breakdown = explainLoyalty(appointed, 'li_shimin', data.balance);
    expect(breakdown?.factors.find((factor) => factor.key === 'office')?.value).toBe(6);
    expect(breakdown?.factors.find((factor) => factor.key === 'salary')?.value).toBe(0);

    const poor = {
      ...appointed,
      cities: {
        ...appointed.cities,
        taiyuan: { ...appointed.cities['taiyuan']!, gold: 0 }
      }
    };
    expect(
      explainLoyalty(poor, 'li_shimin', data.balance)?.factors.find(
        (factor) => factor.key === 'salary'
      )?.value
    ).toBe(-5);
  });

  it('无职务武将的官职与俸禄分项为 0 且可用', () => {
    const breakdown = explainLoyalty(state, 'li_yuan', data.balance);
    expect(breakdown).not.toBeNull();
    if (breakdown === null) {
      return;
    }

    const office = breakdown.factors.find((factor) => factor.key === 'office');
    const salary = breakdown.factors.find((factor) => factor.key === 'salary');
    expect(office?.available).toBe(true);
    expect(office?.value).toBe(0);
    expect(salary?.available).toBe(true);
    expect(salary?.value).toBe(0);
  });

  it('未知武将返回 null', () => {
    expect(explainLoyalty(state, 'nobody', data.balance)).toBeNull();
  });
});
