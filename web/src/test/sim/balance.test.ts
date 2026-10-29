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

describe('P4-05c-d 势力战斗修正验收', () => {
  it('20 局 15 年轮换玩家：至少两个胜者、无错误、产生攻城/灭国', () => {
    let unified = 0;
    let captures = 0;
    let eliminations = 0;
    const winners = new Set<string>();
    const players = data.factions.map((faction) => faction.id);

    for (let index = 0; index < 20; index += 1) {
      const playerFactionId = players[index % players.length]!;
      const result = simulateGame(data, {
        seed: 617 + index,
        maxYears: 15,
        playerFactionId
      });
      expect(result.error).toBeNull();
      expect(result.playerFactionId).toBe(playerFactionId);
      if (result.winner !== null) {
        unified += 1;
        winners.add(result.winner);
      }
      captures += result.cityCaptures;
      eliminations += result.eliminations;
    }

    expect(unified).toBeGreaterThan(0);
    expect(captures).toBeGreaterThan(0);
    expect(eliminations).toBeGreaterThan(0);
    expect(winners.size).toBeGreaterThan(1);
    // 不在这里断言"某个具体势力必胜"：P4-10 QA-04 落地后单势力胜率约 5%（唐 5/魏 11/夏 5，
    // 见 `npm run sim -- --games=100 --max-years=15`），20 局样本里出现 0 胜的概率约 36%，
    // 断言会成为随机红灯。势力级胜率由 100 局模拟（P5-01/P5-02）跟踪，不进单测。
  });
});
