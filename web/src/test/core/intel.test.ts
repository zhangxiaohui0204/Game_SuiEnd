import { describe, expect, it } from 'vitest';
import { assessFaction } from '../../core/ai';
import { execute } from '../../core/commands';
import {
  cityIntelView,
  garrisonEstimate,
  intelLevel,
  resolveIntelExpiry,
  setIntelLevel
} from '../../core/intel';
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
const base = initGame(data, SUI_617_SCENARIO, 42);
const ctx = { actorFactionId: 'tang', balance: data.balance };

function recon(
  state: GameState,
  mode: 'recon' | 'infiltrate' = 'recon',
  targetCityId = 'luoyang',
  gold = 100,
  balance = data.balance
) {
  return execute(
    state,
    {
      type: 'intel.recon',
      targetFactionId: 'zheng',
      targetCityId,
      mode,
      officerId: 'li_shimin',
      gold
    },
    { actorFactionId: 'tang', balance }
  );
}

describe('intel 等级与可见度', () => {
  it('接壤默认 1 级，不接壤 0 级', () => {
    expect(intelLevel(base, 'tang', 'zheng')).toBe(1);
    expect(intelLevel(base, 'tang', 'xia')).toBe(1);
    expect(intelLevel(base, 'tang', 'sui')).toBe(0);

    const own = cityIntelView(base, 'tang', 'taiyuan', data.balance.intel);
    expect(own.known).toBe(true);
    expect(own.garrison).toBe(8000);
    expect(own.officers?.some((officer) => officer.id === 'li_shimin')).toBe(true);

    const level1 = cityIntelView(base, 'tang', 'luoyang', data.balance.intel);
    expect(level1.known).toBe(true);
    expect(level1.garrisonBand).toBeTruthy();
    expect(level1.garrison).toBeUndefined();
    expect(level1.defense).toBeUndefined();
    expect(level1.officers).toBeUndefined();

    const level2State = setIntelLevel(base, 'tang', 'zheng', 2);
    const level2 = cityIntelView(level2State, 'tang', 'luoyang', data.balance.intel);
    expect(level2.garrison).toBe(12000);
    expect(level2.defense).toBe(80);
    expect(level2.governorId).toBe('duan_da');
    expect(level2.officers).toBeUndefined();

    const level3State = setIntelLevel(base, 'tang', 'zheng', 3);
    const level3 = cityIntelView(level3State, 'tang', 'luoyang', data.balance.intel);
    expect(level3.officers?.some((officer) => officer.id === 'duan_da')).toBe(true);
    expect(level3.officers?.every((officer) => officer.loyaltyBand !== undefined)).toBe(true);
  });

  it('区间估计不返回精确驻军', () => {
    expect(garrisonEstimate(12000, data.balance.intel)).toBe(10000);
    expect(garrisonEstimate(35000, data.balance.intel)).toBe(35000);
    expect(garrisonEstimate(60000, data.balance.intel)).toBe(60000);
    const assessment = assessFaction(base, 'zheng', data.balance);
    expect(assessment.threat % 5000).toBe(0);
  });
});

describe('intel 斥候与潜入', () => {
  it('斥候成功提升到 2 级、扣金并安排 6 个月后到期', () => {
    const result = recon(base);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(intelLevel(result.state, 'tang', 'zheng')).toBe(2);
    expect(result.state.cities.taiyuan.gold).toBe(21900);
    const expiry = result.state.pendingEvents.find((event) => event.eventId === 'intel.expire');
    expect(expiry?.due).toEqual({ year: 617, month: 7 });
    expect(result.events.some((event) => event.type === 'intel.gained')).toBe(true);

    const expired = resolveIntelExpiry(result.state, { year: 617, month: 7 });
    expect(intelLevel(expired.state, 'tang', 'zheng')).toBe(1);
    expect(expired.events.some((event) => event.type === 'intel.expired')).toBe(true);
  });

  it('潜入成功提升到 3 级', () => {
    const level2 = setIntelLevel(base, 'tang', 'zheng', 2);
    const successBalance = {
      ...data.balance,
      intel: {
        ...data.balance.intel,
        infiltrateBaseChance: 1,
        infiltrateOrderPenalty: 0
      }
    };
    const result = recon(level2, 'infiltrate', 'luoyang', 100, successBalance);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(intelLevel(result.state, 'tang', 'zheng')).toBe(3);
    }
  });

  it('潜入失败暴露：声望下降且不升 3 级', () => {
    const level2 = setIntelLevel(base, 'tang', 'zheng', 2);
    const failBalance = {
      ...data.balance,
      intel: {
        ...data.balance.intel,
        infiltrateBaseChance: 0,
        infiltrateOrderPenalty: 0
      }
    };
    const before = level2.factions['tang']?.prestige ?? 0;
    const result = recon(level2, 'infiltrate', 'luoyang', 100, failBalance);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(intelLevel(result.state, 'tang', 'zheng')).toBe(2);
      expect(result.state.factions['tang']?.prestige).toBe(
        before - failBalance.intel.exposePrestigeLoss
      );
      expect(result.events.some((event) => event.type === 'intel.exposed')).toBe(true);
    }
  });

  it('非接壤目标、智力不足、费用越界与未到 2 级潜入被拦截', () => {
    const far = execute(
      base,
      {
        type: 'intel.recon',
        targetFactionId: 'sui',
        targetCityId: 'jiangdu',
        mode: 'recon',
        officerId: 'li_shimin',
        gold: 100
      },
      ctx
    );
    expect(far.ok).toBe(false);
    if (!far.ok) {
      expect(far.code).toBe('E_PREREQUISITE');
    }

    const lowIntel = execute(
      base,
      {
        type: 'intel.recon',
        targetFactionId: 'zheng',
        targetCityId: 'luoyang',
        mode: 'recon',
        officerId: 'pei_ji',
        gold: 100
      },
      ctx
    );
    expect(lowIntel.ok).toBe(false);
    if (!lowIntel.ok) {
      expect(lowIntel.code).toBe('E_PREREQUISITE');
    }

    const poor = recon(base, 'recon', 'luoyang', 50);
    expect(poor.ok).toBe(false);
    if (!poor.ok) {
      expect(poor.code).toBe('E_NO_RESOURCE');
    }

    const noLevel2 = recon(base, 'infiltrate');
    expect(noLevel2.ok).toBe(false);
    if (!noLevel2.ok) {
      expect(noLevel2.code).toBe('E_PREREQUISITE');
    }
  });

  it('离间要求情报等级 2', () => {
    const blocked = execute(
      base,
      {
        type: 'diplomacy.action',
        targetFactionId: 'zheng',
        action: 'intrigue',
        offer: { officerId: 'duan_da' }
      },
      ctx
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe('E_PREREQUISITE');
    }

    const allowed = execute(
      setIntelLevel(base, 'tang', 'zheng', 2),
      {
        type: 'diplomacy.action',
        targetFactionId: 'zheng',
        action: 'intrigue',
        offer: { officerId: 'duan_da' }
      },
      ctx
    );
    expect(allowed.ok).toBe(true);
  });
});
