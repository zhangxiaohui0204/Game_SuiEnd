import { describe, expect, it } from 'vitest';
import { RISK_WEIGHT, deriveBorderThreats, worstThreatByCity } from '../../core/borderIntel';
import { createArmy } from '../../core/military/formations';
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

describe('边境情势（纯派生，不写状态）', () => {
  it('开局能派生出接壤敌情，且风险与兵力比口径一致', () => {
    const threats = deriveBorderThreats(base);

    expect(threats.length).toBeGreaterThan(0);
    for (const threat of threats) {
      expect(base.cities[threat.cityId]?.factionId).toBe(base.playerFactionId);
      expect(base.cities[threat.enemyCityId]?.factionId).not.toBe(base.playerFactionId);
      expect(threat.ownTroops).toBeGreaterThan(0);
    }

    const high = threats.find((threat) => threat.risk === 'high');
    expect(high).toBeTruthy();
    expect(high?.ratio ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('情报等级 0 时只报「情报不足」，不暴露兵力数字', () => {
    const game = { ...base, flags: { ...base.flags, 'intel.tang|zheng': 0 } };
    const threats = deriveBorderThreats(game).filter((threat) => threat.enemyFactionId === 'zheng');

    expect(threats.length).toBeGreaterThan(0);
    for (const threat of threats) {
      expect(threat.intelLevel).toBe(0);
      expect(threat.enemyTroops).toBeNull();
      expect(threat.risk).toBe('unknown');
    }
  });

  it('情报等级 2 起给出精确兵力', () => {
    const game = { ...base, flags: { ...base.flags, 'intel.tang|zheng': 2 } };
    const threat = deriveBorderThreats(game).find((entry) => entry.enemyCityId === 'luoyang');

    expect(threat?.intelLevel).toBe(2);
    expect(threat?.enemyTroops).toBe(game.cities.luoyang.garrison);
  });

  it('编成军团不改变总守备（驻军扣减与军团兵力互补）', () => {
    const result = createArmy(base, 'tang', {
      cityId: 'taiyuan',
      leaderId: 'li_shimin',
      troops: { infantry: 2000, cavalry: 0, archer: 0, navy: 0 },
      food: 1000
    });
    expect(result.ok).toBe(true);
    const after = result.ok ? result.state : base;

    const before = deriveBorderThreats(base).find((threat) => threat.cityId === 'taiyuan');
    const now = deriveBorderThreats(after).find((threat) => threat.cityId === 'taiyuan');

    expect(now?.ownTroops).toBe(before?.ownTroops);
  });

  it('按风险排序，且每城只保留最危险的一条供检查清单使用', () => {
    const threats = deriveBorderThreats(base);
    const ordered = threats.every(
      (threat, index) =>
        index === 0 || RISK_WEIGHT[threats[index - 1].risk] >= RISK_WEIGHT[threat.risk]
    );
    expect(ordered).toBe(true);

    const worst = worstThreatByCity(threats);
    expect(worst.size).toBeGreaterThan(0);
    for (const [cityId, threat] of worst) {
      expect(threat.cityId).toBe(cityId);
    }
  });
});
