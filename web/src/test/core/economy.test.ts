import { describe, expect, it } from 'vitest';
import { forecastCityMonth, settleCity, settleMonth } from '../../core/economy';
import type { City } from '../../data/schemas';
import { initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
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

const scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
} as const;

const state = initGame(data, scenario, 42);
const taiyuan = state.cities['taiyuan'] as City;

function monthToSeason(month: number): 'spring' | 'summer' | 'autumn' | 'winter' {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

describe('economy 结算（纯函数）', () => {
  it('预测与结算同源：settle 应用的收支等于 forecast 的数值', () => {
    const forecast = forecastCityMonth(taiyuan, data.balance, 'spring');
    const settled = settleCity(taiyuan, data.balance, 'spring');
    // settle 直接应用 forecast 的收支（扣驻军粮耗）；delta 可由差值还原
    expect(settled.food - taiyuan.food).toBe(
      forecast.foodDelta - Math.floor(taiyuan.garrison / 10)
    );
    expect(settled.gold - taiyuan.gold).toBe(forecast.goldDelta);
  });

  it('产出为正：人口 80 万、农业 55 的城池春季粮产 > 0', () => {
    const forecast = forecastCityMonth(taiyuan, data.balance, 'spring');
    expect(forecast.foodDelta).toBeGreaterThan(0);
  });

  it('结算返回更新后的城池，且人口/民心在合法区间', () => {
    const settled = settleCity(taiyuan, data.balance, 'spring');
    expect(settled.population).toBeGreaterThanOrEqual(0);
    expect(settled.morale).toBeGreaterThanOrEqual(0);
    expect(settled.morale).toBeLessThanOrEqual(100);
  });

  it('兵役池每月恢复，且不超过可征兵役上限', () => {
    const drained = { ...taiyuan, manpower: 0 };
    const settled = settleCity(drained, data.balance, 'spring');
    expect(settled.manpower ?? 0).toBeGreaterThan(0);
    expect(settled.manpower ?? 0).toBeLessThanOrEqual(Math.max(0, 52200 - settled.garrison));
  });

  it('settleMonth 汇总所有城池结算结果（同长度）', () => {
    const results = settleMonth(state, data.balance);
    expect(results).toHaveLength(Object.keys(state.cities).length);
  });
});

describe('season 季节系数', () => {
  it('秋天粮产明显高于冬天（秋收）', () => {
    const autumn = forecastCityMonth(taiyuan, data.balance, 'autumn');
    const winter = forecastCityMonth(taiyuan, data.balance, 'winter');
    expect(autumn.foodDelta).toBeGreaterThan(winter.foodDelta);
  });

  it('月份到季节映射正确', () => {
    expect(monthToSeason(3)).toBe('spring');
    expect(monthToSeason(6)).toBe('summer');
    expect(monthToSeason(10)).toBe('autumn');
    expect(monthToSeason(1)).toBe('winter');
  });
});

describe('长期稳定性（12 回合无负数溢出）', () => {
  it('连续 12 次结算：所有城池金/粮 ≥ 0', () => {
    let current = state;
    for (let i = 0; i < 12; i++) {
      const month = ((617 - 617) * 12 + 1 + i) % 12;
      current = {
        ...current,
        cities: Object.fromEntries(
          Object.entries(current.cities).map(([id, city]) => [
            id,
            settleCity(city, data.balance, monthToSeason(month + 1))
          ])
        )
      };
      for (const city of Object.values(current.cities)) {
        expect(city.gold).toBeGreaterThanOrEqual(0);
        expect(city.food).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
