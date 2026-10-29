import { describe, expect, it } from 'vitest';
import { planAppointGovernors } from '../../core/batch';
import { execute } from '../../core/commands';
import { initGame } from '../../core/state';
import type { GameState } from '../../core/types';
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

const scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
} as const;

function ctx(state: GameState) {
  return { actorFactionId: state.playerFactionId, balance: data.balance };
}

/** 把本势力城池的金/粮拉满，排除资源不足对批量断言的影响。 */
function richGame(): GameState {
  const base = initGame(data, scenario, 42);
  const cities = Object.fromEntries(
    Object.entries(base.cities).map(([id, city]) =>
      city.factionId === 'tang' ? [id, { ...city, gold: 99999, food: 99999 }] : [id, city]
    )
  );
  return { ...base, cities };
}

function tangCityIds(state: GameState): string[] {
  return Object.keys(state.cities)
    .filter((cityId) => state.cities[cityId]?.factionId === 'tang')
    .sort();
}

describe('P4-12 批量同令', () => {
  it('一次命令完成全部可执行城池，且只留一条汇总日志', () => {
    const game = richGame();
    const cityCount = tangCityIds(game).length;
    const logBefore = game.log.length;

    const result = execute(game, { type: 'city.batchDevelop', action: 'reclaim' }, ctx(game));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    const completed = result.events.find((event) => event.type === 'batch.completed');
    expect(completed).toBeTruthy();
    if (completed?.type !== 'batch.completed') {
      return;
    }

    // 完成 + 跳过 = 全部本势力城池；逐城事件数与完成数一致
    // （夹具里个别城没有常驻武将，会以「无可用执行人」跳过，这是预期行为）
    expect(completed.done + completed.skipped).toBe(cityCount);
    expect(completed.done).toBeGreaterThan(0);
    expect(result.events.filter((event) => event.type === 'city.developed')).toHaveLength(
      completed.done
    );

    // 日志只多一条汇总，而不是每城一行
    expect(result.state.log.length).toBe(logBefore + 1);
    expect(result.state.log.at(-1)?.text).toContain(`批量开垦：${completed.done} 城完成`);
  });

  it('本月已执行过的城被跳过：再次批量返回失败且不改状态', () => {
    const game = richGame();
    const first = execute(game, { type: 'city.batchDevelop', action: 'reclaim' }, ctx(game));
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }

    const again = execute(
      first.state,
      { type: 'city.batchDevelop', action: 'reclaim' },
      ctx(first.state)
    );
    expect(again.ok).toBe(false);
  });

  it('部分城池资源不足时只跳过该城，批量仍成功', () => {
    const game = richGame();
    const [brokeCityId] = tangCityIds(game);
    expect(brokeCityId).toBeTruthy();
    if (brokeCityId === undefined) {
      return;
    }
    const broke: GameState = {
      ...game,
      cities: {
        ...game.cities,
        [brokeCityId]: { ...game.cities[brokeCityId], gold: 0, food: 0 }
      }
    };

    const result = execute(broke, { type: 'city.batchDevelop', action: 'reclaim' }, ctx(broke));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const completed = result.events.find((event) => event.type === 'batch.completed');
    expect(completed).toBeTruthy();
    if (completed?.type === 'batch.completed') {
      expect(completed.skipped).toBeGreaterThanOrEqual(1);
      expect(completed.done).toBe(tangCityIds(game).length - completed.skipped);
    }
    expect(result.state.cities[brokeCityId].agriculture).toBe(
      broke.cities[brokeCityId].agriculture
    );
  });
});

describe('P4-12 一键补任太守', () => {
  it('补齐全部空缺太守位，太守在本城且不覆盖现任', () => {
    const game = initGame(data, scenario, 42);
    const cleared: GameState = {
      ...game,
      cities: Object.fromEntries(
        Object.entries(game.cities).map(([id, city]) =>
          city.factionId === 'tang' ? [id, { ...city, governorId: null }] : [id, city]
        )
      )
    };
    const otherGovernors = Object.fromEntries(
      Object.entries(game.cities)
        .filter(([, city]) => city.factionId !== 'tang')
        .map(([id, city]) => [id, city.governorId])
    );

    const result = execute(cleared, { type: 'personnel.appointGovernors' }, ctx(cleared));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    for (const cityId of tangCityIds(result.state)) {
      const governorId = result.state.cities[cityId].governorId;
      if (governorId === null) {
        continue;
      }
      const governor = result.state.officers[governorId];
      expect(governor?.cityId).toBe(cityId);
      expect(governor?.factionId).toBe('tang');
    }

    // 非本势力城池的太守不受影响。
    for (const [cityId, governorId] of Object.entries(otherGovernors)) {
      expect(result.state.cities[cityId].governorId).toBe(governorId);
    }

    // 幂等：再跑一次没有可补任的位子。
    expect(planAppointGovernors(result.state, 'tang', data.balance).assignments).toHaveLength(0);
  });

  it('没有空缺时返回失败并给出原因', () => {
    const game = initGame(data, scenario, 42);
    const result = execute(game, { type: 'personnel.appointGovernors' }, ctx(game));
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.message).toContain('空缺');
  });
});
