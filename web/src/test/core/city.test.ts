import { describe, expect, it } from 'vitest';
import { develop, developmentCap, hasActedThisMonth, planDevelop } from '../../core/city';
import { execute } from '../../core/commands';
import { initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
import type { City } from '../../data/schemas';
import type { CommandContext, DevelopAction, GameState } from '../../core/types';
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

const base = initGame(data, scenario, 42);
const taiyuan = base.cities['taiyuan'] as City;

function ctx(actorFactionId = 'tang'): CommandContext {
  return { actorFactionId, balance: data.balance };
}

function withCity(state: GameState, cityId: string, patch: Partial<City>): GameState {
  return {
    ...state,
    cities: { ...state.cities, [cityId]: { ...(state.cities[cityId] as City), ...patch } }
  };
}

function developAt(
  state: GameState,
  action: DevelopAction,
  cityId = 'taiyuan',
  officerId?: string
) {
  return develop(state, 'tang', { cityId, action, officerId }, data.balance);
}

describe('城池指令：开垦', () => {
  it('扣除金、提升农业、写入月度标记与日志', () => {
    const result = developAt(base, 'reclaim');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const after = result.state.cities['taiyuan'] as City;
    expect(after.gold).toBe(taiyuan.gold - 200);
    expect(after.agriculture).toBeGreaterThan(taiyuan.agriculture);
    expect(result.state.flags['city.acted.taiyuan']).toBe(61701);
    expect(hasActedThisMonth(result.state, 'taiyuan')).toBe(true);
    expect(result.state.log.length).toBe(base.log.length + 1);
    expect(result.state.log[result.state.log.length - 1]?.text).toContain('开垦');
    expect(result.events).toEqual([
      {
        type: 'city.developed',
        cityId: 'taiyuan',
        action: 'reclaim',
        delta: after.agriculture - taiyuan.agriculture
      }
    ]);
  });

  it('本月重复执行返回 E_ALREADY_ACTED，且状态不变', () => {
    const first = developAt(base, 'reclaim');
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const before = JSON.stringify(first.state);
    const second = developAt(first.state, 'patrol');
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe('E_ALREADY_ACTED');
    }
    expect(JSON.stringify(first.state)).toBe(before);
  });

  it('跨月后重新解锁（turn.end 推进日期）', () => {
    const first = developAt(base, 'reclaim');
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const nextTurn = execute(first.state, { type: 'turn.end' }, ctx());
    expect(nextTurn.ok).toBe(true);
    if (!nextTurn.ok) {
      return;
    }
    expect(hasActedThisMonth(nextTurn.state, 'taiyuan')).toBe(false);
    const second = developAt(nextTurn.state, 'patrol');
    expect(second.ok).toBe(true);
  });

  it('资源不足返回 E_NO_RESOURCE', () => {
    const poor = withCity(base, 'taiyuan', { gold: 0 });
    const result = developAt(poor, 'reclaim');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NO_RESOURCE');
    }
  });

  it('非本势力城池返回 E_NOT_OWNER', () => {
    const result = develop(base, 'zheng', { cityId: 'taiyuan', action: 'reclaim' }, data.balance);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NOT_OWNER');
    }
  });

  it('城池或指令不存在返回 E_INVALID_TARGET', () => {
    const unknownCity = develop(base, 'tang', { cityId: 'ghost', action: 'reclaim' }, data.balance);
    expect(unknownCity.ok).toBe(false);
    if (!unknownCity.ok) {
      expect(unknownCity.code).toBe('E_INVALID_TARGET');
    }

    const unknownAction = develop(
      base,
      'tang',
      { cityId: 'taiyuan', action: 'ghost' as DevelopAction },
      data.balance
    );
    expect(unknownAction.ok).toBe(false);
    if (!unknownAction.ok) {
      expect(unknownAction.code).toBe('E_INVALID_TARGET');
    }
  });

  it('农业达到开发上限时返回 E_PREREQUISITE', () => {
    const cap = developmentCap(taiyuan, data.balance);
    const capped = withCity(base, 'taiyuan', { agriculture: cap });
    const result = developAt(capped, 'reclaim');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });
});

describe('城池指令：预览与结算同源', () => {
  it('planDevelop 不推进随机数，执行结果与预览一致', () => {
    const rngBefore = JSON.stringify(base.rng);
    const first = planDevelop(base, 'tang', { cityId: 'taiyuan', action: 'reclaim' }, data.balance);
    const second = planDevelop(
      base,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim' },
      data.balance
    );
    expect(first).toEqual(second);
    expect(JSON.stringify(base.rng)).toBe(rngBefore);

    const result = developAt(base, 'reclaim');
    expect(result.ok).toBe(true);
    if (!first.ok || !result.ok) {
      return;
    }
    const after = result.state.cities['taiyuan'] as City;
    expect(after.agriculture).toBe(first.preview.statAfter);
    expect(result.state.rng.counter).toBe(base.rng.counter + 2);
  });

  it('政治越高，同一随机序列下的增量越高', () => {
    const liShimin = peoplePlan('li_shimin');
    const liYuan = peoplePlan('li_yuan');
    expect(liShimin.ok && liYuan.ok).toBe(true);
    if (liShimin.ok && liYuan.ok) {
      expect(liYuan.preview.efficiency).toBeGreaterThan(liShimin.preview.efficiency);
      expect(liYuan.preview.delta).toBeGreaterThanOrEqual(liShimin.preview.delta);
    }
  });
});

function peoplePlan(officerId: string) {
  return planDevelop(
    base,
    'tang',
    { cityId: 'taiyuan', action: 'reclaim', officerId },
    data.balance
  );
}

describe('太守加成（P2-02）', () => {
  it('有效太守让同一执行人的效率提升 governor.efficiencyBonus', () => {
    const withoutGovernor = withCity(base, 'taiyuan', { governorId: null });
    const withGovernor = planDevelop(
      base,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_yuan' },
      data.balance
    );
    const without = planDevelop(
      withoutGovernor,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_yuan' },
      data.balance
    );

    expect(withGovernor.ok && without.ok).toBe(true);
    if (withGovernor.ok && without.ok) {
      expect(withGovernor.preview.efficiency - without.preview.efficiency).toBeCloseTo(
        data.balance.office.governor.efficiencyBonus,
        10
      );
      expect(withGovernor.preview.delta).toBeGreaterThanOrEqual(without.preview.delta);
    }
  });

  it('太守不在本城时不提供加成', () => {
    const invalid = withCity(base, 'taiyuan', { governorId: 'liu_wenjing' });
    const withoutGovernor = withCity(base, 'taiyuan', { governorId: null });
    const invalidPlan = planDevelop(
      invalid,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_yuan' },
      data.balance
    );
    const withoutPlan = planDevelop(
      withoutGovernor,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_yuan' },
      data.balance
    );

    expect(invalidPlan.ok && withoutPlan.ok).toBe(true);
    if (invalidPlan.ok && withoutPlan.ok) {
      expect(invalidPlan.preview.efficiency).toBeCloseTo(withoutPlan.preview.efficiency, 10);
    }
  });
});

describe('城池指令：其余指令', () => {
  it('征兵：驻军增加、民心下降、扣粮', () => {
    const result = developAt(base, 'recruit');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const after = result.state.cities['taiyuan'] as City;
    expect(after.garrison).toBeGreaterThan(taiyuan.garrison);
    expect(after.morale).toBeLessThan(taiyuan.morale);
    expect(after.food).toBe(taiyuan.food - 200);
    expect(after.gold).toBe(taiyuan.gold);
    expect(after.garrisonQuality?.rookie ?? 0).toBeGreaterThan(
      taiyuan.garrisonQuality?.rookie ?? 0
    );
    const mix = after.garrisonMix;
    expect(mix).toBeTruthy();
    if (mix !== undefined) {
      expect(mix.infantry + mix.cavalry + mix.archer + mix.navy).toBe(after.garrison);
    }
  });

  it('征兵消耗兵役池与势力马匹', () => {
    const plan = planDevelop(base, 'tang', { cityId: 'taiyuan', action: 'recruit' }, data.balance);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.preview.garrisonDelta).toBeGreaterThan(0);
    expect(plan.preview.horseCost).toBeGreaterThan(0);
    expect(plan.city.manpower).toBe(
      Math.max(0, (taiyuan.manpower ?? 0) - plan.preview.garrisonDelta)
    );
    const result = developAt(base, 'recruit');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.factions['tang']?.horses).toBe(
      (base.factions['tang']?.horses ?? 0) - plan.preview.horseCost
    );
  });

  it('兵役池不足时征兵量被截断', () => {
    const low = withCity(base, 'taiyuan', { manpower: 10 });
    const plan = planDevelop(low, 'tang', { cityId: 'taiyuan', action: 'recruit' }, data.balance);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.preview.garrisonDelta).toBe(10);
    expect(plan.city.manpower).toBe(0);
  });

  it('兵役池为空时征兵返回 E_NO_RESOURCE 且状态不变', () => {
    const empty = withCity(base, 'taiyuan', { manpower: 0 });
    const before = JSON.stringify(empty);
    const result = developAt(empty, 'recruit');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NO_RESOURCE');
    }
    expect(JSON.stringify(empty)).toBe(before);
  });

  it('马匹不足时骑兵转为步兵，总兵力不变', () => {
    const xia = {
      ...base,
      factions: {
        ...base.factions,
        xia: { ...base.factions['xia']!, horses: 0 }
      }
    };
    const plan = planDevelop(xia, 'xia', { cityId: 'mingzhou', action: 'recruit' }, data.balance);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.preview.garrisonDelta).toBeGreaterThan(0);
    expect(plan.preview.recruitMix.cavalry).toBe(0);
    expect(plan.preview.horseCost).toBe(0);
    expect(
      plan.preview.recruitMix.infantry +
        plan.preview.recruitMix.cavalry +
        plan.preview.recruitMix.archer +
        plan.preview.recruitMix.navy
    ).toBe(plan.preview.garrisonDelta);
  });

  it('练兵在训练阈值后把新卒转为劲旅', () => {
    const drilling = withCity(base, 'taiyuan', {
      garrison: 100,
      garrisonMix: { infantry: 100, cavalry: 0, archer: 0, navy: 0 },
      garrisonQuality: { rookie: 100, veteran: 0, elite: 0 },
      training: 60
    });
    const result = developAt(drilling, 'drill');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const after = result.state.cities['taiyuan'] as City;
    expect(after.garrisonQuality?.veteran ?? 0).toBeGreaterThan(0);
    expect((after.garrisonQuality?.rookie ?? 0) + (after.garrisonQuality?.veteran ?? 0)).toBe(
      after.garrison
    );
  });

  it('屯田：粮产增加、农业 +1 以上、驻军不足被拦截', () => {
    const result = developAt(base, 'farm');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const after = result.state.cities['taiyuan'] as City;
    expect(after.food).toBeGreaterThan(taiyuan.food);
    expect(after.agriculture).toBeGreaterThan(taiyuan.agriculture);

    const noGarrison = withCity(base, 'taiyuan', { garrison: 0 });
    const blocked = developAt(noGarrison, 'farm');
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe('E_PREREQUISITE');
    }
  });

  it('修城：被围困时返回 E_PREREQUISITE', () => {
    const sieged = withCity(base, 'taiyuan', { siege: 2 });
    const result = developAt(sieged, 'fortify');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('执行人必须在本城且属于本势力', () => {
    const otherCity = developAt(base, 'reclaim', 'taiyuan', 'liu_wenjing');
    expect(otherCity.ok).toBe(false);
    if (!otherCity.ok) {
      expect(otherCity.code).toBe('E_INVALID_TARGET');
    }

    const enemy = developAt(base, 'reclaim', 'taiyuan', 'wang_shichong');
    expect(enemy.ok).toBe(false);
    if (!enemy.ok) {
      expect(enemy.code).toBe('E_NOT_OWNER');
    }
  });

  it('九条指令在资源充足时均可执行', () => {
    const actions: DevelopAction[] = [
      'reclaim',
      'commerce',
      'fortify',
      'recruit',
      'drill',
      'relief',
      'patrol',
      'school',
      'farm'
    ];
    for (const action of actions) {
      const result = developAt(base, action);
      expect(result.ok, `指令 ${action} 应可执行`).toBe(true);
    }
  });
});

describe('城池指令：确定性', () => {
  it('同 seed 同指令两次执行结果完全一致', () => {
    const first = developAt(base, 'reclaim');
    const second = developAt(base, 'reclaim');
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
