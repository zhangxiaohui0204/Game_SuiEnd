import { describe, expect, it } from 'vitest';
import { endTurn, resolveTurn } from '../../core/turn';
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

describe('endTurn', () => {
  it('结束回合后日期推进一个月（617年正月→二月）', () => {
    const next = endTurn(initGame(data, scenario, 42), data.balance);
    expect(next.date).toEqual({ year: 617, month: 2 });
  });

  it('十二月结束后跨年（617年12月→618年1月）', () => {
    const state = initGame(data, scenario, 42);
    const atDecember = {
      ...state,
      date: { year: 617, month: 12 }
    };
    const next = endTurn(atDecember, data.balance);
    expect(next.date).toEqual({ year: 618, month: 1 });
  });

  it('结束回合后日志新增经济结算条目', () => {
    const next = endTurn(initGame(data, scenario, 42), data.balance);
    expect(next.log.length).toBeGreaterThan(0);
    expect(next.log[next.log.length - 1]?.text).toContain('617年2月');
  });

  it('连续 12 回合：日期推进 12 个月、所有城池资源非负、不变式通过', () => {
    let state = initGame(data, scenario, 42);
    for (let i = 0; i < 12; i++) {
      state = endTurn(state, data.balance);
    }
    expect(state.date).toEqual({ year: 618, month: 1 });
    for (const city of Object.values(state.cities)) {
      expect(city.gold).toBeGreaterThanOrEqual(0);
      expect(city.food).toBeGreaterThanOrEqual(0);
    }
    // assertValid 不导出，直接校验关键字段不越界
    for (const city of Object.values(state.cities)) {
      expect(city.morale).toBeGreaterThanOrEqual(0);
      expect(city.morale).toBeLessThanOrEqual(100);
    }
  });

  it('月度结算会执行人事忠诚变化', () => {
    const next = endTurn(initGame(data, scenario, 42), data.balance);
    expect(next.officers['liu_wenjing']?.loyalty).toBe(100);
  });

  it('同 seed 两次 endTurn 结果一致（确定性）', () => {
    const a = endTurn(initGame(data, scenario, 42), data.balance);
    const b = endTurn(initGame(data, scenario, 42), data.balance);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('resolveTurn 会透出人事事件并推进日期', () => {
    const base = initGame(data, scenario, 42);
    const low = {
      ...base,
      officers: {
        ...base.officers,
        liu_heita: { ...base.officers['liu_heita']!, loyalty: 0 }
      },
      rng: { seed: 4, counter: 0, forks: {} }
    };
    const result = resolveTurn(low, data.balance);
    expect(result.state.date).toEqual({ year: 617, month: 2 });
    expect(
      result.events.some(
        (event) => event.type === 'officer.betrayed' || event.type === 'officer.left'
      )
    ).toBe(true);
  });
});
