import { describe, expect, it } from 'vitest';
import { validateGameData } from '../../data/loader';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

describe('P0-08 验收：真实样例数据（40 城 / 3 势力 / 10 将）', () => {
  const data = validateGameData({
    cities: citiesJson,
    factions: factionsJson,
    officers: officersJson,
    balance: balanceJson
  });

  it('全部样例文件通过 schema 与交叉校验', () => {
    expect(data.cities).toHaveLength(40);
    expect(data.factions).toHaveLength(3);
    expect(data.officers).toHaveLength(10);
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
