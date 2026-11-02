import { describe, expect, it } from 'vitest';
import { validateGameData } from '../../data/loader';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

describe('P0-08 验收：真实样例数据（40 城 / 6 势力 / 100 将）', () => {
  const data = validateGameData({
    cities: citiesJson,
    factions: factionsJson,
    officers: officersJson,
    balance: balanceJson
  });

  it('全部样例文件通过 schema 与交叉校验', () => {
    expect(data.cities).toHaveLength(40);
    expect(data.factions).toHaveLength(6);
    expect(data.officers).toHaveLength(100);
  });

  it('6 势力/100 将 ID 与姓名唯一，君主和所在城合法', () => {
    expect(new Set(data.factions.map((faction) => faction.id)).size).toBe(6);
    expect(new Set(data.officers.map((officer) => officer.id)).size).toBe(100);
    expect(new Set(data.officers.map((officer) => officer.name)).size).toBe(100);
    const cityById = new Map(data.cities.map((city) => [city.id, city]));
    const factionById = new Map(data.factions.map((faction) => [faction.id, faction]));

    for (const faction of data.factions) {
      const ruler = data.officers.find((officer) => officer.id === faction.rulerId);
      expect(ruler).toBeTruthy();
      expect(ruler?.factionId).toBe(faction.id);
      expect(data.cities.some((city) => city.factionId === faction.id)).toBe(true);
    }
    for (const officer of data.officers) {
      if (officer.cityId === null) {
        // 贤才池：尚未出仕、也未任城。
        expect(officer.factionId).toBeNull();
        continue;
      }
      const city = cityById.get(officer.cityId);
      expect(city).toBeTruthy();
      if (officer.factionId !== null) {
        expect(city?.factionId).toBe(officer.factionId);
      }
      if (officer.id === factionById.get(officer.factionId ?? '')?.rulerId) {
        expect(officer.cityId).toBe(city?.id ?? null);
      }
    }
  });

  it('每座城池都有合法太守，且太守在本城、属本势力', () => {
    const officerById = new Map(data.officers.map((officer) => [officer.id, officer]));
    for (const city of data.cities) {
      expect(city.governorId).not.toBeNull();
      const governor = city.governorId === null ? undefined : officerById.get(city.governorId);
      expect(governor).toBeTruthy();
      expect(governor?.factionId).toBe(city.factionId);
      expect(governor?.cityId).toBe(city.id);
    }
    expect(data.officers.filter((officer) => officer.factionId === null)).toHaveLength(21);
  });

  it('贤才池：20 名未出仕武将既无势力也未任城，ID 与姓名唯一', () => {
    // P5-03/F7：factionId 与 cityId 同为 null 表示「尚未被发现」，由 personnel.searchTalent 寻访。
    const pool = data.officers.filter(
      (officer) => officer.factionId === null && officer.cityId === null
    );
    expect(pool).toHaveLength(20);
    expect(new Set(pool.map((officer) => officer.id)).size).toBe(20);
    expect(new Set(pool.map((officer) => officer.name)).size).toBe(20);
    for (const officer of pool) {
      expect(officer.alive).toBe(true);
      // 数值不超过李世民（95），避免贤才池盖过历史君主。
      expect(Math.max(...Object.values(officer.stats))).toBeLessThanOrEqual(92);
    }
  });

  it('40 城连通：从任意城池可达其余城池', () => {
    const adjacency = new Map(data.cities.map((city) => [city.id, city.adjacent]));
    const start = data.cities[0]!.id;
    const visited = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of adjacency.get(current) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    expect(visited.size).toBe(data.cities.length);
  });

  it('城池资源锚点在合法区间', () => {
    for (const city of data.cities) {
      expect(city.morale).toBeLessThanOrEqual(100);
      expect(city.food).toBeGreaterThanOrEqual(0);
      expect(city.gold).toBeGreaterThanOrEqual(0);
    }
  });
});
