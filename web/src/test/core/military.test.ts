import { describe, expect, it } from 'vitest';
import { execute, type CommandContext } from '../../core/commands';
import { resolveTurn } from '../../core/turn';
import {
  availableTactics,
  currentCityOf,
  estimateBattle,
  findMarchRoute,
  resolveMovement,
  supplyOpenOf,
  troopTotal,
  scaleTroops
} from '../../core/military';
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

function ctx(actorFactionId = 'tang'): CommandContext {
  return { actorFactionId, balance: data.balance };
}

function createTaiyuanArmy(state: typeof base, total = 5000, food = 3000) {
  const infantry = Math.round(total * 0.6);
  const cavalry = Math.round(total * 0.2);
  const archer = total - infantry - cavalry;
  const result = execute(
    state,
    {
      type: 'army.create',
      cityId: 'taiyuan',
      leaderId: 'li_shimin',
      troops: { infantry, cavalry, archer, navy: 0 },
      food
    },
    ctx()
  );
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.state;
}

function withWeakMingzhou(state: typeof base) {
  return {
    ...state,
    cities: {
      ...Object.fromEntries(
        Object.entries(state.cities).map(([id, city]) => [
          id,
          city.factionId === 'xia' && id !== 'mingzhou'
            ? { ...city, factionId: 'tang', governorId: null }
            : city
        ])
      ),
      mingzhou: { ...state.cities.mingzhou, garrison: 300 }
    }
  };
}

describe('military 编成', () => {
  it('残军缩放不会让任一兵种超过原兵力，且总数精确', () => {
    const scaled = scaleTroops({ infantry: 10, cavalry: 10, archer: 10, navy: 10 }, 39);

    expect(troopTotal(scaled)).toBe(39);
    expect(scaled.infantry).toBeLessThanOrEqual(10);
    expect(scaled.cavalry).toBeLessThanOrEqual(10);
    expect(scaled.archer).toBeLessThanOrEqual(10);
    expect(scaled.navy).toBeLessThanOrEqual(10);
  });

  it('编成军队会从城池扣除驻军与粮草', () => {
    const next = createTaiyuanArmy(base);

    const armies = Object.values(next.armies);
    expect(armies).toHaveLength(1);
    const army = armies[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    expect(troopTotal(army.troops)).toBe(5000);
    expect(army.stance).toBe('defend');
    expect(next.cities.taiyuan.garrison).toBe(3000);
    expect(next.cities.taiyuan.food).toBe(57000);
    expect(next.log[next.log.length - 1]?.text).toContain('编成');
  });

  it('超过统率上限被拒绝且状态不变', () => {
    const strong = {
      ...base,
      cities: {
        ...base.cities,
        taiyuan: { ...base.cities.taiyuan, garrison: 20000 }
      }
    };
    const before = JSON.stringify(strong);

    const result = execute(
      strong,
      {
        type: 'army.create',
        cityId: 'taiyuan',
        leaderId: 'li_shimin',
        troops: { infantry: 9600, cavalry: 0, archer: 0, navy: 0 },
        food: 1000
      },
      ctx()
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
      expect(result.message).toContain('统率上限');
    }
    expect(JSON.stringify(strong)).toBe(before);
  });

  it('驻军不足时返回资源错误', () => {
    const result = execute(
      base,
      {
        type: 'army.create',
        cityId: 'taiyuan',
        leaderId: 'li_shimin',
        troops: { infantry: 6000, cavalry: 2000, archer: 1000, navy: 0 },
        food: 1000
      },
      ctx()
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NO_RESOURCE');
      expect(result.message).toContain('驻军');
    }
  });

  it('同一城池同时只能有一支军团', () => {
    const next = createTaiyuanArmy(base);
    const before = JSON.stringify(next);

    const result = execute(
      next,
      {
        type: 'army.create',
        cityId: 'taiyuan',
        leaderId: 'li_yuan',
        troops: { infantry: 500, cavalry: 0, archer: 0, navy: 0 },
        food: 500
      },
      ctx()
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
    expect(JSON.stringify(next)).toBe(before);
  });

  it('解散军团会把兵力与粮草退回城池', () => {
    const next = createTaiyuanArmy(base);
    const army = Object.values(next.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const result = execute(next, { type: 'army.disband', armyId: army.id }, ctx());

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(Object.values(result.state.armies)).toHaveLength(0);
    expect(result.state.cities.taiyuan.garrison).toBe(8000);
    expect(result.state.cities.taiyuan.food).toBe(60000);
  });
});

describe('military 战前指令与预估', () => {
  it('可选战法由主将/副将特技与适性解锁', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const tactics = availableTactics(withArmy, army, data.balance);
    expect(tactics).toContain('charge');
    expect(tactics).toContain('arrow_rain');
    expect(tactics).not.toContain('fire');
  });

  it('战前指令写入阵法/战法/单挑/围城开关', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const result = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'wedge',
        tactics: ['charge'],
        duel: true,
        siegeOnFailure: true
      },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.armies[army.id]?.formation).toBe('wedge');
      expect(result.state.armies[army.id]?.tactics).toEqual(['charge']);
      expect(result.state.armies[army.id]?.duel).toBe(true);
      expect(result.state.armies[army.id]?.siegeOnFailure).toBe(true);
    }
  });

  it('未知阵法/未解锁战法/超数量被拒绝', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const unknown = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'ghost',
        tactics: [],
        duel: false,
        siegeOnFailure: false
      },
      ctx()
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.code).toBe('E_INVALID_TARGET');
    }

    const locked = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'fish_scale',
        tactics: ['fire'],
        duel: false,
        siegeOnFailure: false
      },
      ctx()
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) {
      expect(locked.code).toBe('E_PREREQUISITE');
    }

    const tooMany = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'fish_scale',
        tactics: ['charge', 'arrow_rain', 'hold'],
        duel: false,
        siegeOnFailure: false
      },
      ctx()
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) {
      expect(tooMany.code).toBe('E_PREREQUISITE');
    }
  });

  it('战力预估区间包含实际结算战力', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const ordered = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'wedge',
        tactics: ['charge'],
        duel: false,
        siegeOnFailure: false
      },
      ctx()
    );
    expect(ordered.ok).toBe(true);
    if (!ordered.ok) {
      return;
    }
    const estimate = estimateBattle(ordered.state, army.id, 'mingzhou', data.balance);
    expect(estimate).not.toBeNull();
    if (estimate === null) {
      return;
    }

    const marched = execute(
      ordered.state,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }
    const turn = resolveTurn(marched.state, data.balance);
    const report = turn.reports[0];
    expect(report).toBeTruthy();
    if (report === undefined) {
      return;
    }
    expect(report.attackerPower).toBeGreaterThanOrEqual(estimate.attackerMin);
    expect(report.attackerPower).toBeLessThanOrEqual(estimate.attackerMax);
    expect(report.defenderPower).toBe(estimate.defenderPower);
    expect(report.formation).toBe('wedge');
    expect(report.tactics).toEqual(['charge']);
  });
});

describe('military 路线与 ETA', () => {
  it('太原到洺州 ETA 1，经河东到洛阳 ETA 2，虎牢关无安全路线', () => {
    const state = createTaiyuanArmy(base);
    const army = Object.values(state.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    expect(findMarchRoute(state, army, 'mingzhou')).toEqual({
      path: ['taiyuan', 'mingzhou'],
      etaMonths: 1
    });
    expect(findMarchRoute(state, army, 'luoyang')).toEqual({
      path: ['taiyuan', 'hedong', 'luoyang'],
      etaMonths: 2
    });
    expect(findMarchRoute(state, army, 'hulao')).toBeNull();
  });

  it('多跳出征写入 route 与 daysLeft，当前城仍为出发城', () => {
    const state = createTaiyuanArmy(base);
    const army = Object.values(state.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const result = execute(
      state,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const marching = result.state.armies[army.id];
    expect(marching?.route).toEqual(['taiyuan', 'hedong', 'luoyang']);
    expect(marching?.daysLeft).toBe(2);
    expect(marching === undefined ? null : currentCityOf(marching)).toBe('taiyuan');
  });

  it('目标城已有军团时拒绝行军', () => {
    const withHedongArmy = execute(
      base,
      {
        type: 'army.create',
        cityId: 'hedong',
        leaderId: 'liu_wenjing',
        troops: { infantry: 500, cavalry: 0, archer: 0, navy: 0 },
        food: 500
      },
      ctx()
    );
    expect(withHedongArmy.ok).toBe(true);
    if (!withHedongArmy.ok) {
      return;
    }
    const next = createTaiyuanArmy(withHedongArmy.state);
    const army = Object.values(next.armies).find((item) => item.fromCityId === 'taiyuan');
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const result = execute(
      next,
      { type: 'army.march', armyId: army.id, targetCityId: 'hedong' },
      ctx()
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });
});

describe('military 出征', () => {
  it('无安全路线被拒绝，友城可开赴驻防', () => {
    const next = createTaiyuanArmy(base);
    const army = Object.values(next.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const hulao = execute(
      next,
      { type: 'army.march', armyId: army.id, targetCityId: 'hulao' },
      ctx()
    );
    expect(hulao.ok).toBe(false);
    if (!hulao.ok) {
      expect(hulao.code).toBe('E_CITY_NOT_ADJACENT');
    }

    const own = execute(
      next,
      { type: 'army.march', armyId: army.id, targetCityId: 'hedong' },
      ctx()
    );
    expect(own.ok).toBe(true);
    if (own.ok) {
      expect(own.state.armies[army.id]?.stance).toBe('march');
      expect(own.state.armies[army.id]?.toCityId).toBe('hedong');
    }
  });

  it('出征后军团进入行军状态', () => {
    const next = createTaiyuanArmy(base);
    const army = Object.values(next.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const result = execute(
      next,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.armies[army.id]?.stance).toBe('march');
    expect(result.state.armies[army.id]?.toCityId).toBe('mingzhou');
    expect(result.state.armies[army.id]?.daysLeft).toBe(1);
  });
});

describe('military 月底移动与驻防', () => {
  it('多跳行军第一回合只走一跳，第二回合抵达敌城开战', () => {
    const weakened = {
      ...base,
      cities: {
        ...base.cities,
        luoyang: { ...base.cities.luoyang, garrison: 100 }
      }
    };
    const withArmy = createTaiyuanArmy(weakened);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const first = resolveTurn(marched.state, data.balance);
    expect(first.reports).toHaveLength(0);
    const moving = first.state.armies[army.id];
    expect(moving?.daysLeft).toBe(1);
    expect(moving?.fromCityId).toBe('taiyuan');
    expect(moving === undefined ? null : currentCityOf(moving)).toBe('hedong');

    const second = resolveTurn(first.state, data.balance);
    expect(second.reports).toHaveLength(1);
    expect(second.reports[0]?.cityId).toBe('luoyang');
    expect(second.state.cities.luoyang?.factionId).toBe('tang');
  });

  it('抵达友城后转为驻防并更新驻地', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'hedong' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = resolveTurn(marched.state, data.balance);
    expect(turn.reports).toHaveLength(0);
    const stationed = turn.state.armies[army.id];
    expect(stationed?.stance).toBe('defend');
    expect(stationed?.fromCityId).toBe('hedong');
    expect(stationed?.toCityId).toBeNull();
    expect(stationed?.route).toEqual([]);
  });

  it('中途城易主时军团撤回出发城', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const cut = {
      ...marched.state,
      cities: {
        ...marched.state.cities,
        hedong: { ...marched.state.cities.hedong, factionId: 'xia', governorId: null }
      }
    };
    const turn = resolveTurn(cut, data.balance);
    expect(turn.reports).toHaveLength(0);
    const returned = turn.state.armies[army.id];
    expect(returned?.stance).toBe('defend');
    expect(returned?.fromCityId).toBe('taiyuan');
    expect(returned?.route).toEqual([]);
  });
});

describe('military 撤回与运粮', () => {
  it('行军中撤回立即回到出发城，驻防军团不能撤回', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const retreated = execute(marched.state, { type: 'army.retreat', armyId: army.id }, ctx());
    expect(retreated.ok).toBe(true);
    if (!retreated.ok) {
      return;
    }
    const returned = retreated.state.armies[army.id];
    expect(returned?.stance).toBe('defend');
    expect(returned?.fromCityId).toBe('taiyuan');
    expect(returned?.toCityId).toBeNull();
    expect(returned?.route).toEqual([]);

    const again = execute(retreated.state, { type: 'army.retreat', armyId: army.id }, ctx());
    expect(again.ok).toBe(false);
    if (!again.ok) {
      expect(again.code).toBe('E_PREREQUISITE');
    }
  });

  it('出发城已失时拒绝撤回', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }
    const cut = {
      ...marched.state,
      cities: {
        ...marched.state.cities,
        taiyuan: { ...marched.state.cities.taiyuan, factionId: 'zheng', governorId: null }
      }
    };

    const result = execute(cut, { type: 'army.retreat', armyId: army.id }, ctx());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('同城运粮无损耗，相邻运粮按系数损耗', () => {
    const withArmy = createTaiyuanArmy(base, 5000, 1000);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const sameCity = execute(
      withArmy,
      { type: 'army.resupply', armyId: army.id, cityId: 'taiyuan', food: 500 },
      ctx()
    );
    expect(sameCity.ok).toBe(true);
    if (!sameCity.ok) {
      return;
    }
    expect(sameCity.state.armies[army.id]?.food).toBe(1500);
    expect(sameCity.state.cities.taiyuan.food).toBe(59000 - 500);

    const adjacent = execute(
      withArmy,
      { type: 'army.resupply', armyId: army.id, cityId: 'hedong', food: 1000 },
      ctx()
    );
    expect(adjacent.ok).toBe(true);
    if (!adjacent.ok) {
      return;
    }
    expect(adjacent.state.armies[army.id]?.food).toBe(1000 + 900);
    expect(adjacent.state.cities.hedong.food).toBe(45000 - 1000);
  });

  it('运粮来源不相邻或粮草不足被拒绝', () => {
    const withArmy = createTaiyuanArmy(base, 5000, 1000);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const noAdjacent = {
      ...withArmy,
      cities: {
        ...withArmy.cities,
        taiyuan: { ...withArmy.cities.taiyuan, adjacent: ['mingzhou'] },
        hedong: { ...withArmy.cities.hedong, adjacent: ['luoyang'] }
      }
    };
    const notAdjacent = execute(
      noAdjacent,
      { type: 'army.resupply', armyId: army.id, cityId: 'hedong', food: 100 },
      ctx()
    );
    expect(notAdjacent.ok).toBe(false);
    if (!notAdjacent.ok) {
      expect(notAdjacent.code).toBe('E_PREREQUISITE');
    }

    const poor = {
      ...withArmy,
      cities: { ...withArmy.cities, hedong: { ...withArmy.cities.hedong, food: 0 } }
    };
    const noFood = execute(
      poor,
      { type: 'army.resupply', armyId: army.id, cityId: 'hedong', food: 100 },
      ctx()
    );
    expect(noFood.ok).toBe(false);
    if (!noFood.ok) {
      expect(noFood.code).toBe('E_NO_RESOURCE');
    }
  });
});

describe('military 补给线', () => {
  it('补给线开启时从出发城补到保留月数', () => {
    const withArmy = createTaiyuanArmy(base, 5000, 500);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }
    expect(supplyOpenOf(marched.state, marched.state.armies[army.id]!)).toBe(true);

    const emptyFood = {
      ...marched.state,
      armies: {
        ...marched.state.armies,
        [army.id]: { ...marched.state.armies[army.id]!, food: 0 }
      }
    };
    const resolved = resolveMovement(emptyFood, data.balance);
    const moving = resolved.state.armies[army.id];
    expect(moving?.food).toBe(0);
    // 三阶段战斗会改变士气；补给测试只要求没有凭空回满。
    expect(moving?.morale).toBeLessThanOrEqual(80);
    expect(moving?.morale).toBeGreaterThan(0);
    expect(resolved.state.cities.taiyuan.food).toBe(60000 - 500 - 500);
  });

  it('补给线切断士气 -5，粮草耗尽额外 -10', () => {
    const withArmy = createTaiyuanArmy(base, 5000, 500);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'hedong' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }
    const cut = {
      ...marched.state,
      cities: {
        ...marched.state.cities,
        taiyuan: { ...marched.state.cities.taiyuan, factionId: 'zheng', governorId: null }
      },
      armies: {
        ...marched.state.armies,
        [army.id]: { ...marched.state.armies[army.id]!, food: 0 }
      }
    };
    expect(supplyOpenOf(cut, cut.armies[army.id]!)).toBe(false);

    const resolved = resolveMovement(cut, data.balance);
    const stationed = resolved.state.armies[army.id];
    expect(stationed?.morale).toBe(65);
    expect(stationed?.fromCityId).toBe('hedong');
  });
});

describe('military 与官职的交互', () => {
  it('主将持有中央官职时，城破后卸任官职并就任太守', () => {
    const dismissed = execute(base, { type: 'personnel.dismiss', officerId: 'li_shimin' }, ctx());
    expect(dismissed.ok).toBe(true);
    if (!dismissed.ok) {
      return;
    }
    const appointed = execute(
      dismissed.state,
      {
        type: 'personnel.appoint',
        officerId: 'li_shimin',
        post: { kind: 'office', officeId: 'chancellor' }
      },
      ctx()
    );
    expect(appointed.ok).toBe(true);
    if (!appointed.ok) {
      return;
    }

    const weakened = {
      ...appointed.state,
      cities: {
        ...appointed.state.cities,
        mingzhou: { ...appointed.state.cities.mingzhou, garrison: 100 }
      }
    };
    const withArmy = createTaiyuanArmy(weakened);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = execute(marched.state, { type: 'turn.end' }, ctx());
    expect(turn.ok).toBe(true);
    if (turn.ok) {
      expect(turn.state.cities.mingzhou.governorId).toBe('li_shimin');
      expect(turn.state.personnel.officers['li_shimin']?.officeId).toBeNull();
    }
  });
});

describe('military 围攻', () => {
  function siegeState() {
    const withArmy = createTaiyuanArmy(base, 1000, 500);
    const army = Object.values(withArmy.armies)[0];
    if (army === undefined) {
      throw new Error('编成失败');
    }
    const ordered = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'fish_scale',
        tactics: [],
        duel: false,
        siegeOnFailure: true
      },
      ctx()
    );
    if (!ordered.ok) {
      throw new Error(ordered.message);
    }
    const marched = execute(
      ordered.state,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    if (!marched.ok) {
      throw new Error(marched.message);
    }
    const turn = execute(marched.state, { type: 'turn.end' }, ctx());
    return { armyId: army.id, turn };
  }

  it('开启围城后战败转入围攻并提升 siege', () => {
    const { armyId, turn } = siegeState();
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const siege = turn.state.armies[armyId];
    expect(siege?.stance).toBe('siege');
    expect(siege?.toCityId).toBe('mingzhou');
    expect(turn.state.cities.mingzhou?.siege).toBe(1);
    expect(turn.state.cities.mingzhou?.factionId).toBe('xia');
  });

  it('围攻中可撤回', () => {
    const { armyId, turn } = siegeState();
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const result = execute(turn.state, { type: 'army.retreat', armyId }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.armies[armyId]?.stance).toBe('defend');
      expect(result.state.armies[armyId]?.toCityId).toBeNull();
      expect(result.state.armies[armyId]?.route).toEqual([]);
    }
  });

  it('围攻粮尽时撤回出发城', () => {
    const { armyId, turn } = siegeState();
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const siege = turn.state.armies[armyId];
    expect(siege).toBeTruthy();
    if (siege === undefined) {
      return;
    }
    const starving = {
      ...turn.state,
      armies: {
        ...turn.state.armies,
        [armyId]: { ...siege, food: 0, morale: 20 }
      }
    };
    const resolved = resolveMovement(starving, data.balance);
    const returned = resolved.state.armies[armyId];
    expect(returned?.stance).toBe('defend');
    expect(returned?.fromCityId).toBe('taiyuan');
    expect(returned?.route).toEqual([]);
  });

  it('围攻胜利后占城', () => {
    const { armyId, turn } = siegeState();
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const siege = turn.state.armies[armyId];
    expect(siege).toBeTruthy();
    if (siege === undefined) {
      return;
    }
    const strong = {
      ...turn.state,
      cities: {
        ...turn.state.cities,
        mingzhou: { ...turn.state.cities.mingzhou, garrison: 100 }
      },
      armies: {
        ...turn.state.armies,
        [armyId]: {
          ...siege,
          troops: { infantry: 3000, cavalry: 1000, archer: 1000, navy: 0 },
          food: 3000,
          morale: 80
        }
      }
    };
    const resolved = resolveMovement(strong, data.balance);
    expect(resolved.state.cities.mingzhou?.factionId).toBe('tang');
    expect(resolved.state.cities.mingzhou?.governorId).toBe('li_shimin');
    expect(resolved.state.armies[armyId]).toBeUndefined();
  });
});

describe('military 单挑与俘获', () => {
  it('单挑结果写入战报且同 seed 可复现', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const ordered = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'fish_scale',
        tactics: [],
        duel: true,
        siegeOnFailure: false
      },
      ctx()
    );
    expect(ordered.ok).toBe(true);
    if (!ordered.ok) {
      return;
    }
    const marched = execute(
      ordered.state,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const first = resolveTurn(marched.state, data.balance);
    const second = resolveTurn(marched.state, data.balance);
    const report = first.reports[0];
    expect(report?.duel).not.toBeNull();
    expect(report?.lines.some((line) => line.includes('单挑'))).toBe(true);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('单挑后的士气变化会落盘到军团与城池', () => {
    const strongBase = {
      ...base,
      officers: {
        ...base.officers,
        li_shimin: {
          ...base.officers['li_shimin']!,
          stats: { ...base.officers['li_shimin']!.stats, might: 100 }
        }
      }
    };
    const withArmy = createTaiyuanArmy(strongBase, 1000, 500);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const ordered = execute(
      withArmy,
      {
        type: 'army.orders',
        armyId: army.id,
        formation: 'fish_scale',
        tactics: [],
        duel: true,
        siegeOnFailure: true
      },
      ctx()
    );
    expect(ordered.ok).toBe(true);
    if (!ordered.ok) {
      return;
    }
    const marched = execute(
      ordered.state,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = execute(marched.state, { type: 'turn.end' }, ctx());
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const battle = turn.events.find((event) => event.type === 'battle.finished');
    expect(battle?.type).toBe('battle.finished');
    if (battle?.type !== 'battle.finished') {
      return;
    }
    expect(battle.report.duel?.winner).toBe('attacker');
    expect(battle.report.attackerMorale).toBeGreaterThan(0);
    expect(battle.report.defenderMorale).toBeGreaterThanOrEqual(0);
    expect(turn.state.armies[army.id]?.morale).toBe(battle.report.attackerMorale);
    expect(turn.state.cities.mingzhou?.morale).toBe(battle.report.defenderMorale);
  });

  it('攻方获胜后弱守将被俘，君主不被俘', () => {
    const captureBalance = {
      ...data.balance,
      combat: { ...data.balance.combat, captureBase: 1, captureMax: 1 }
    };
    const weakened = {
      ...base,
      cities: {
        ...base.cities,
        mingzhou: { ...base.cities.mingzhou, garrison: 100 }
      }
    };
    const withArmy = createTaiyuanArmy(weakened);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = execute(
      marched.state,
      { type: 'turn.end' },
      { actorFactionId: 'tang', balance: captureBalance }
    );
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const battle = turn.events.find((event) => event.type === 'battle.finished');
    expect(battle).toBeTruthy();
    if (battle?.type !== 'battle.finished') {
      return;
    }
    expect(battle.report.capturedOfficerIds).toContain('liu_heita');
    expect(battle.report.capturedOfficerIds).not.toContain('dou_jiande');
    expect(turn.state.officers['liu_heita']?.factionId).toBeNull();
    expect(turn.state.officers['dou_jiande']?.factionId).toBe('xia');
    expect(turn.state.personnel.captives.some((captive) => captive.officerId === 'liu_heita')).toBe(
      true
    );
  });
});

describe('military 驻防与太守', () => {
  it('驻防友城会把军团武将迁入该城并卸任原城太守', () => {
    const withArmy = createTaiyuanArmy(base);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'hedong' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = execute(marched.state, { type: 'turn.end' }, ctx());
    expect(turn.ok).toBe(true);
    if (turn.ok) {
      expect(turn.state.armies[army.id]?.fromCityId).toBe('hedong');
      expect(turn.state.officers['li_shimin']?.cityId).toBe('hedong');
      expect(turn.state.cities.taiyuan?.governorId).toBeNull();
      expect(turn.state.cities.hedong?.governorId).toBe('liu_wenjing');
    }
  });

  it('副将任原城太守时，城破后原城太守位清空', () => {
    const weakened = {
      ...base,
      cities: {
        ...base.cities,
        mingzhou: { ...base.cities.mingzhou, garrison: 100 }
      }
    };
    const created = execute(
      weakened,
      {
        type: 'army.create',
        cityId: 'taiyuan',
        leaderId: 'li_yuan',
        deputyIds: ['li_shimin'],
        troops: { infantry: 3000, cavalry: 1000, archer: 1000, navy: 0 },
        food: 3000
      },
      ctx()
    );
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const army = Object.values(created.state.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const marched = execute(
      created.state,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = execute(marched.state, { type: 'turn.end' }, ctx());
    expect(turn.ok).toBe(true);
    if (turn.ok) {
      expect(turn.state.cities.taiyuan?.governorId).toBeNull();
      expect(turn.state.officers['li_shimin']?.cityId).toBe('mingzhou');
      expect(turn.state.cities.mingzhou?.governorId).toBe('li_yuan');
    }
  });
});

describe('military 退路', () => {
  it('战败且出发城已失时军团溃散', () => {
    const withArmy = createTaiyuanArmy(base, 1000, 500);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }
    const cut = {
      ...marched.state,
      cities: {
        ...marched.state.cities,
        taiyuan: { ...marched.state.cities.taiyuan, factionId: 'zheng', governorId: null }
      }
    };

    const turn = resolveTurn(cut, data.balance);
    expect(turn.reports[0]?.winner).toBe('defender');
    expect(turn.state.armies[army.id]).toBeUndefined();
  });
});

describe('military 月底结算与战报', () => {
  it('攻方获胜后城池易主、势力被灭，战报字段完整', () => {
    const weakened = withWeakMingzhou(base);
    const withArmy = createTaiyuanArmy(weakened);
    const army = Object.values(withArmy.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = resolveTurn(marched.state, data.balance);
    expect(turn.reports).toHaveLength(1);
    const report = turn.reports[0];
    expect(report).toBeTruthy();
    if (report === undefined) {
      return;
    }

    expect(report.winner).toBe('attacker');
    expect(report.cityCaptured).toBe(true);
    expect(report.cityId).toBe('mingzhou');
    expect(report.attackerTroops).toBe(5000);
    expect(report.defenderTroops).toBe(300);
    expect(report.attackerLosses).toBeGreaterThanOrEqual(0);
    expect(report.defenderLosses).toBeGreaterThan(0);
    expect(report.lines.length).toBeGreaterThanOrEqual(3);
    expect(report.attackerSurvivors).toBeGreaterThan(0);

    expect(turn.state.cities.mingzhou.factionId).toBe('tang');
    expect(turn.state.cities.mingzhou.governorId).toBe('li_shimin');
    expect(turn.state.cities.mingzhou.garrison).toBe(report.attackerSurvivors);
    expect(Object.values(turn.state.armies)).toHaveLength(0);
    expect(turn.eliminatedFactionIds).toContain('xia');
    expect(turn.state.rng.counter).toBeGreaterThan(marched.state.rng.counter);
  });

  it('城破后未被俘的守方武将转为在野，君主留守（P4-10 QA-04）', () => {
    const weakened = withWeakMingzhou(base);
    const withArmy = createTaiyuanArmy(weakened);
    const army = Object.values(withArmy.armies)[0];
    if (army === undefined) {
      throw new Error('缺少军团');
    }

    const marched = execute(
      withArmy,
      { type: 'army.march', armyId: army.id, targetCityId: 'mingzhou' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = resolveTurn(marched.state, data.balance);
    const report = turn.reports[0];
    if (report === undefined) {
      throw new Error('缺少战报');
    }
    expect(report.cityCaptured).toBe(true);
    const captured = new Set(report.capturedOfficerIds);

    // 君主必须留在原势力，否则 assertValid 的 rulerId 校验会失败。
    expect(turn.state.officers.dou_jiande?.factionId).toBe('xia');

    // 其余守将：未被俘的转为在野（留在本城、可被胜方招降），且不再持有中央官职。
    const stranded = ['liu_heita', 'su_dingfang'].filter((id) => !captured.has(id));
    expect(stranded.length).toBeGreaterThan(0);
    for (const officerId of stranded) {
      expect(turn.state.officers[officerId]?.factionId).toBeNull();
      expect(turn.state.officers[officerId]?.cityId).toBe('mingzhou');
      expect(turn.state.personnel.officers[officerId]?.officeId ?? null).toBeNull();
    }
  });

  it('守方获胜时城池不失，攻方残军返回并转为驻守', () => {
    const result = execute(
      base,
      {
        type: 'army.create',
        cityId: 'hedong',
        leaderId: 'liu_wenjing',
        troops: { infantry: 600, cavalry: 200, archer: 200, navy: 0 },
        food: 1000
      },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const army = Object.values(result.state.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const marched = execute(
      result.state,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(marched.ok).toBe(true);
    if (!marched.ok) {
      return;
    }

    const turn = resolveTurn(marched.state, data.balance);
    const report = turn.reports[0];
    expect(report).toBeTruthy();
    if (report === undefined) {
      return;
    }

    expect(report.winner).toBe('defender');
    expect(report.cityCaptured).toBe(false);
    expect(turn.state.cities.luoyang.factionId).toBe('zheng');

    const returned = turn.state.armies[army.id];
    expect(returned).toBeTruthy();
    if (returned === undefined) {
      return;
    }
    expect(returned.stance).toBe('defend');
    expect(returned.toCityId).toBeNull();
    expect(troopTotal(returned.troops)).toBe(report.attackerSurvivors);
    expect(troopTotal(returned.troops)).toBeGreaterThan(0);
    expect(troopTotal(returned.troops)).toBeLessThan(report.attackerTroops);
  });
});
