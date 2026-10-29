import { describe, expect, it } from 'vitest';
import { aliveFactionIds, deriveOutcome, monthsPlayedOf } from '../../core/outcome';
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

function newGame(): GameState {
  return initGame(data, scenario, 42);
}

/** 只保留指定势力的城池，用来构造统一/败亡局面。 */
function keepCitiesOf(state: GameState, factionId: string | null): GameState {
  const cities = Object.fromEntries(
    Object.entries(state.cities).filter(([, city]) => city.factionId === factionId)
  );
  return { ...state, cities };
}

describe('P4-13 终局派生', () => {
  it('只剩玩家势力时判定为统一', () => {
    const state = keepCitiesOf(newGame(), 'tang');
    const outcome = deriveOutcome(state);

    expect(outcome).not.toBeNull();
    expect(outcome?.kind).toBe('victory');
    expect(outcome?.factionId).toBe('tang');
    expect(outcome?.cityCount).toBe(Object.keys(state.cities).length);
    expect(outcome?.aliveFactionCount).toBe(1);
    expect(outcome?.officerCount).toBeGreaterThan(0);
  });

  it('玩家城池归零时判定为败亡', () => {
    const state = keepCitiesOf(newGame(), null);
    const outcome = deriveOutcome(state);

    expect(outcome?.kind).toBe('defeat');
    expect(outcome?.cityCount).toBe(0);
    expect(outcome?.aliveFactionCount).toBe(0);
  });

  it('多势力共存时不判定终局', () => {
    expect(deriveOutcome(newGame())).toBeNull();
  });

  it('残留的空势力记录不计入存活', () => {
    const base = keepCitiesOf(newGame(), 'tang');
    const withGhost = {
      ...base,
      factions: {
        ...base.factions,
        ghost: { ...base.factions.tang, id: 'ghost', name: '幽灵' }
      }
    } as GameState;

    expect(aliveFactionIds(withGhost)).toEqual(['tang']);
    expect(deriveOutcome(withGhost)?.kind).toBe('victory');
  });

  it('玩家势力记录缺失时返回 null 而不是猜结局', () => {
    const state = { ...keepCitiesOf(newGame(), 'tang'), playerFactionId: 'missing' } as GameState;
    expect(deriveOutcome(state)).toBeNull();
  });

  it('月份从 617 年正月起算且含首月', () => {
    expect(monthsPlayedOf({ year: 617, month: 1 })).toBe(1);
    expect(monthsPlayedOf({ year: 617, month: 2 })).toBe(2);
    expect(monthsPlayedOf({ year: 618, month: 1 })).toBe(13);
  });

  it('同一状态两次派生结果一致', () => {
    const state = keepCitiesOf(newGame(), 'tang');
    expect(deriveOutcome(state)).toEqual(deriveOutcome(state));
  });
});
