import { describe, expect, it } from 'vitest';
import { validateGameData } from '../../data/loader';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

describe('P0-08 验收：真实样例数据（40 城 / 6 势力 / 80 将）', () => {
  const data = validateGameData({
    cities: citiesJson,
    factions: factionsJson,
    officers: officersJson,
    balance: balanceJson
  });

  it('全部样例文件通过 schema 与交叉校验', () => {
    expect(data.cities).toHaveLength(40);
    expect(data.factions).toHaveLength(6);
    expect(data.officers).toHaveLength(80);
  });

  it('6 势力/80 将 ID 与姓名唯一，君主和所在城合法', () => {
    expect(new Set(data.factions.map((faction) => faction.id)).size).toBe(6);
    expect(new Set(data.officers.map((officer) => officer.id)).size).toBe(80);
    expect(new Set(data.officers.map((officer) => officer.name)).size).toBe(80);
    const cityById = new Map(data.cities.map((city) => [city.id, city]));
    const factionById = new Map(data.factions.map((faction) => [faction.id, faction]));

    for (const faction of data.factions) {
      const ruler = data.officers.find((officer) => officer.id === faction.rulerId);
      expect(ruler).toBeTruthy();
      expect(ruler?.factionId).toBe(faction.id);
      expect(data.cities.some((city) => city.factionId === faction.id)).toBe(true);
    }
    for (const officer of data.officers) {
      const city = officer.cityId === null ? undefined : cityById.get(officer.cityId);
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
    expect(data.officers.filter((officer) => officer.factionId === null)).toHaveLength(1);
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
