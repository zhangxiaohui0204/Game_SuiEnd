import { describe, expect, it } from 'vitest';
import { simulateGame } from '../../sim/simulate';
import { validateGameData } from '../../data/loader';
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

describe('P4-03 平衡模拟器', () => {
  it('固定种子可复现，玩家势力也交给 AI 跑', () => {
    const first = simulateGame(data, { seed: 42, maxYears: 1 });
    const second = simulateGame(data, { seed: 42, maxYears: 1 });

    expect(first).toEqual(second);
    expect(first.error).toBeNull();
    expect(first.months).toBe(12);
    expect(first.aiCommands).toBeGreaterThan(0);
    expect(first.cities).toBe(40);
  });

  it('不同种子会推进不同的对局状态', () => {
    const first = simulateGame(data, { seed: 42, maxYears: 1 });
    const second = simulateGame(data, { seed: 43, maxYears: 1 });

    expect(first.totalGold).not.toBe(second.totalGold);
  });

  it('可指定玩家势力，且固定种子仍可复现', () => {
    const first = simulateGame(data, {
      seed: 617,
      maxYears: 1,
      playerFactionId: 'xia'
    });
    const second = simulateGame(data, {
      seed: 617,
      maxYears: 1,
      playerFactionId: 'xia'
    });

    expect(first).toEqual(second);
    expect(first.playerFactionId).toBe('xia');
    expect(first.error).toBeNull();
  });

  it('轮换六势力玩家各跑 1 年都不报错', () => {
    for (const faction of data.factions) {
      const result = simulateGame(data, {
        seed: 617,
        maxYears: 1,
        playerFactionId: faction.id
      });
      expect(result.playerFactionId).toBe(faction.id);
      expect(result.error).toBeNull();
      expect(result.cities).toBe(40);
    }
  });
});
