import { describe, expect, it } from 'vitest';
import { deriveThreats } from '../../core/threat';
import { initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import type { Army, GameState } from '../../core/types';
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

/** 敌军（夏）自洺州向玩家城池太原行军；patch 可改目标/跳数/姿态。 */
function enemyArmy(patch: Partial<Army> = {}): Army {
  return {
    id: 'army-xia',
    factionId: 'xia',
    leaderId: 'dou_jiande',
    deputyIds: [],
    troops: { infantry: 4000, cavalry: 2000, archer: 1000, navy: 0 },
    food: 5000,
    morale: 90,
    training: 60,
    fromCityId: 'mingzhou',
    toCityId: 'taiyuan',
    daysLeft: 1,
    stance: 'march',
    route: ['mingzhou', 'taiyuan'],
    ...patch
  };
}

function withArmies(...armies: Army[]): GameState {
  return { ...base, armies: Object.fromEntries(armies.map((army) => [army.id, army])) };
}

describe('deriveThreats（P5-03/F3）', () => {
  it('无威胁：没有军团时返回空数组', () => {
    expect(deriveThreats(base)).toEqual([]);
  });

  it('单条：敌军行军目标为玩家城池时汇总势力、城池、兵力与跳数', () => {
    expect(deriveThreats(withArmies(enemyArmy()))).toEqual([
      {
        armyId: 'army-xia',
        factionName: '夏',
        fromCityId: 'mingzhou',
        toCityId: 'taiyuan',
        troops: 7000,
        hops: 1
      }
    ]);
  });

  it('多条：按剩余跳数升序，忽略己方军团与非玩家目标', () => {
    const threats = deriveThreats(
      withArmies(
        enemyArmy({
          id: 'far',
          daysLeft: 3,
          route: ['mingzhou', 'ye', 'shangdang', 'taiyuan']
        }),
        enemyArmy({ id: 'near', daysLeft: 1 }),
        enemyArmy({ id: 'self', factionId: 'tang', leaderId: 'li_shimin' }),
        enemyArmy({ id: 'other', toCityId: 'luoyang' })
      )
    );

    expect(threats.map((threat) => threat.armyId)).toEqual(['near', 'far']);
    expect(threats[0]?.hops).toBe(1);
    expect(threats[1]?.hops).toBe(3);
  });

  it('已抵达：daysLeft 为 0 或转入围城的军团不再预警', () => {
    expect(deriveThreats(withArmies(enemyArmy({ daysLeft: 0 })))).toEqual([]);
    expect(deriveThreats(withArmies(enemyArmy({ stance: 'siege' })))).toEqual([]);
  });
});
