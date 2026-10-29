import { describe, expect, it } from 'vitest';
import { validateGameData } from '../../data/loader';
import { simulateGame } from '../../sim/simulate';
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

const cityById = new Map(data.cities.map((city) => [city.id, city]));
const factionById = new Map(data.factions.map((faction) => [faction.id, faction]));
const officerById = new Map(data.officers.map((officer) => [officer.id, officer]));

describe('P4-05c-b 历史版图与武将分布', () => {
  it('夏骑兵经济与 AI 编成偏好高于唐', () => {
    expect(balanceJson.factionTraits?.xia?.initialHorses).toBeGreaterThan(
      balanceJson.factionTraits?.tang?.initialHorses ?? 0
    );
    expect(balanceJson.factionTraits?.xia?.horsesPerCavalry).toBeLessThan(
      balanceJson.factionTraits?.tang?.horsesPerCavalry ?? 1
    );
    expect(balanceJson.factionTraits?.xia?.recruitMix?.cavalry).toBeGreaterThan(
      balanceJson.factionTraits?.tang?.recruitMix?.cavalry ?? 0
    );
    expect(balanceJson.ai.factions['xia']?.troopMix?.cavalry).toBeGreaterThan(
      balanceJson.ai.factions['tang']?.troopMix?.cavalry ?? 0
    );
  });

  it('势力战斗修正已配置且唐/夏修正生效', () => {
    expect(balanceJson.combat.factionModifiers?.tang).toEqual({
      attack: 1.5,
      defense: 1.3
    });
    expect(balanceJson.combat.factionModifiers?.xia).toEqual({
      attack: 2.1,
      defense: 1.6
    });
    expect(balanceJson.ai.factions['tang']?.attackThreshold).toBe(0.3);
    expect(balanceJson.ai.factions['tang']?.maxArmies).toBe(4);
    expect(balanceJson.ai.factions['xia']?.attackThreshold).toBe(0.45);
    expect(balanceJson.ai.factions['wei']?.attackThreshold).toBe(0.4);
    expect(balanceJson.combat.factionModifiers?.wei).toEqual({
      attack: 1.8,
      defense: 1.5
    });
  });

  // P5-02：QA-04 落地后统一率掉到 21.5%，把默认军团上限 3→4 回补到 26.9%（1000 局 15 年）。
  it('军团上限按 P5-02 基线校准为 4', () => {
    expect(balanceJson.ai.maxArmiesPerFaction).toBe(4);
  });

  it('40 城按唐/郑/夏/隋/魏/吴分布为 10/7/4/7/7/5', () => {
    expect(data.cities).toHaveLength(40);
    const counts = Object.fromEntries(
      data.factions.map((faction) => [
        faction.id,
        data.cities.filter((city) => city.factionId === faction.id).length
      ])
    );
    expect(counts).toEqual({
      tang: 10,
      zheng: 7,
      xia: 4,
      sui: 7,
      wei: 7,
      wu: 5
    });
  });

  it('关键历史城池归属符合 617 年基线', () => {
    const expected: Record<string, string> = {
      taiyuan: 'tang',
      changan: 'tang',
      hedong: 'tang',
      luoyang: 'zheng',
      hulao: 'zheng',
      mingzhou: 'xia',
      ye: 'xia',
      jizhou: 'xia',
      shangdang: 'xia',
      jiankang: 'sui',
      jiangdu: 'sui',
      youzhou: 'sui',
      songzhou: 'wei',
      chengdu: 'wei',
      hanzhong: 'wei',
      lingnan: 'wu',
      quanzhou: 'wu',
      changsha: 'wu'
    };

    for (const [cityId, factionId] of Object.entries(expected)) {
      expect(cityById.get(cityId)?.factionId).toBe(factionId);
    }
  });

  it('每个势力至少 4 城，最大势力不超过 10 城', () => {
    for (const faction of data.factions) {
      const count = data.cities.filter((city) => city.factionId === faction.id).length;
      expect(count).toBeGreaterThanOrEqual(4);
      expect(count).toBeLessThanOrEqual(10);
    }
  });

  it('君主、关键武将和太守都在本势力本城', () => {
    for (const faction of data.factions) {
      const ruler = officerById.get(faction.rulerId);
      expect(ruler).toBeTruthy();
      expect(ruler?.factionId).toBe(faction.id);
      expect(cityById.get(ruler?.cityId ?? '')?.factionId).toBe(faction.id);
    }

    const keyOfficers: Array<[string, string, string]> = [
      ['li_shimin', 'tang', 'taiyuan'],
      ['wang_shichong', 'zheng', 'luoyang'],
      ['dou_jiande', 'xia', 'mingzhou'],
      ['li_mi', 'wei', 'songzhou']
    ];
    for (const [officerId, factionId, cityId] of keyOfficers) {
      const officer = officerById.get(officerId);
      expect(officer).toBeTruthy();
      expect(officer?.factionId).toBe(factionId);
      expect(officer?.cityId).toBe(cityId);
    }

    for (const city of data.cities) {
      expect(city.governorId).not.toBeNull();
      const governor = officerById.get(city.governorId ?? '');
      expect(governor).toBeTruthy();
      expect(governor?.factionId).toBe(city.factionId);
      expect(governor?.cityId).toBe(city.id);
    }
  });

  it('每势力至少 4 名武将，且武将不会被留在敌城', () => {
    for (const faction of data.factions) {
      expect(
        data.officers.filter((officer) => officer.factionId === faction.id).length
      ).toBeGreaterThanOrEqual(4);
    }
    for (const officer of data.officers) {
      if (officer.factionId === null || officer.cityId === null) {
        continue;
      }
      expect(cityById.get(officer.cityId)?.factionId).toBe(officer.factionId);
    }
  });

  it('每个势力至少有一座本势力相邻城，避免完全孤城', () => {
    for (const faction of data.factions) {
      const cities = data.cities.filter((city) => city.factionId === faction.id);
      const hasFriendlyNeighbor = cities.some((city) =>
        city.adjacent.some((id) => cityById.get(id)?.factionId === faction.id)
      );
      expect(hasFriendlyNeighbor).toBe(true);
      expect(factionById.get(faction.id)).toBeTruthy();
    }
  });
});

describe('P4-05c-b 历史版图模拟冒烟', () => {
  it('六势力各作玩家跑 15 年：无错误且能产生攻城/灭国', () => {
    let captures = 0;
    let eliminations = 0;
    for (const faction of data.factions) {
      const result = simulateGame(data, {
        seed: 617,
        maxYears: 15,
        playerFactionId: faction.id
      });
      expect(result.playerFactionId).toBe(faction.id);
      expect(result.error).toBeNull();
      expect(result.cities).toBe(40);
      captures += result.cityCaptures;
      eliminations += result.eliminations;
    }
    expect(captures).toBeGreaterThan(0);
    expect(eliminations).toBeGreaterThan(0);
  });
});
