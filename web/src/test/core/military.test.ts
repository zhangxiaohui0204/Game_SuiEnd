import { describe, expect, it } from 'vitest';
import { execute, type CommandContext } from '../../core/commands';
import { resolveTurn } from '../../core/turn';
import { troopTotal, scaleTroops } from '../../core/military';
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
      ...state.cities,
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

describe('military 出征', () => {
  it('只能出征相邻敌城', () => {
    const next = createTaiyuanArmy(base);
    const army = Object.values(next.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }

    const luoyang = execute(
      next,
      { type: 'army.march', armyId: army.id, targetCityId: 'luoyang' },
      ctx()
    );
    expect(luoyang.ok).toBe(false);
    if (!luoyang.ok) {
      expect(luoyang.code).toBe('E_CITY_NOT_ADJACENT');
    }

    const own = execute(
      next,
      { type: 'army.march', armyId: army.id, targetCityId: 'hedong' },
      ctx()
    );
    expect(own.ok).toBe(false);
    if (!own.ok) {
      expect(own.code).toBe('E_INVALID_TARGET');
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
