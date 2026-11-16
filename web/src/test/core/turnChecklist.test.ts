import { describe, expect, it } from 'vitest';
import { buildTurnChecklist } from '../../core/turnChecklist';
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

const base = initGame(data, SUI_617_SCENARIO, 42);

describe('结束回合检查清单（纯函数）', () => {
  it('开局冬季库存充足但军粮入不敷出，未执行内政作为可选提醒', () => {
    const checklist = buildTurnChecklist(base, data.balance);

    // 617 年正月是冬季：多数城池粮产低于驻军粮耗，但库存足够，属于欠饷而非缺粮。
    expect(
      checklist.critical.some((item) => item.cityId === 'taiyuan' && item.kind === 'arrears')
    ).toBe(true);
    expect(checklist.critical.some((item) => item.kind === 'foodShortage')).toBe(false);
    const unacted = checklist.optional.filter((item) => item.kind === 'unactedCity');
    expect(unacted).toHaveLength(10);
    expect(checklist.optional.filter((item) => item.kind === 'vacantGovernor')).toHaveLength(0);
  });

  it('春季粮产恢复后不再报告欠饷', () => {
    const game = { ...base, date: { year: 617, month: 3 } };
    const checklist = buildTurnChecklist(game, data.balance);
    expect(checklist.critical).toHaveLength(0);
  });

  it('库存见底且军粮消耗大于产出时报告缺粮', () => {
    const game = {
      ...base,
      cities: {
        ...base.cities,
        taiyuan: { ...base.cities.taiyuan, food: 0, garrison: 20000 }
      }
    };

    const checklist = buildTurnChecklist(game, data.balance);
    const item = checklist.critical.find(
      (entry) => entry.cityId === 'taiyuan' && entry.kind === 'foodShortage'
    );

    expect(item).toBeTruthy();
    expect(item?.message).toContain('缺口');
  });

  it('库存足够但军粮入不敷出时报告欠饷', () => {
    const game = {
      ...base,
      cities: {
        ...base.cities,
        taiyuan: { ...base.cities.taiyuan, food: 60000, garrison: 50000 }
      }
    };

    const checklist = buildTurnChecklist(game, data.balance);

    expect(
      checklist.critical.some((entry) => entry.cityId === 'taiyuan' && entry.kind === 'arrears')
    ).toBe(true);
    expect(
      checklist.critical.some(
        (entry) => entry.cityId === 'taiyuan' && entry.kind === 'foodShortage'
      )
    ).toBe(false);
  });

  it('本月已执行内政且太守有效时不再产生可选提醒', () => {
    const game = {
      ...base,
      flags: {
        ...base.flags,
        'city.acted.taiyuan': 61701,
        'city.acted.hedong': 61701
      }
    };

    const checklist = buildTurnChecklist(game, data.balance);
    const acted = checklist.optional.filter(
      (item) =>
        item.kind === 'unactedCity' && (item.cityId === 'taiyuan' || item.cityId === 'hedong')
    );
    expect(acted).toHaveLength(0);
  });

  it('邻城兵力压过守备时给出边境敌情提示', () => {
    const game = {
      ...base,
      cities: {
        ...base.cities,
        // 河东守备 1000，邻城洛阳（郑）12000，兵力比 12 倍，应触发高风险提示。
        hedong: { ...base.cities.hedong, garrison: 1000 }
      }
    };

    const checklist = buildTurnChecklist(game, data.balance);
    const item = checklist.optional.find(
      (entry) => entry.kind === 'borderThreat' && entry.cityId === 'hedong'
    );

    expect(item?.message).toContain('河东');
    expect(item?.message).toContain('洛阳');
  });

  it('太守空缺时提示任免', () => {
    const game = {
      ...base,
      cities: {
        ...base.cities,
        hedong: { ...base.cities.hedong, governorId: null }
      }
    };

    const checklist = buildTurnChecklist(game, data.balance);
    const item = checklist.optional.find(
      (entry) => entry.cityId === 'hedong' && entry.kind === 'vacantGovernor'
    );
    expect(item?.message).toContain('太守空缺');
  });
});
