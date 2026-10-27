import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import { buildSaveMeta, deserializeSave, serializeSave } from '../../core/save';
import { assertValid, initGame } from '../../core/state';
import {
  ageOf,
  autoHeirId,
  deathChance,
  eligibleHeirs,
  resolveRulerDeath,
  successionTick
} from '../../core/succession';
import type { GameState } from '../../core/types';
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
const ctx = { actorFactionId: 'tang', balance: data.balance };

const forced = {
  ...data.balance,
  succession: {
    ...data.balance.succession,
    middleRate: 1,
    oldRate: 1
  }
};

function withHeir(state: GameState, officerId: string | null): GameState {
  const result = execute(
    state,
    { type: 'succession.setHeir', officerId },
    { actorFactionId: 'tang', balance: data.balance }
  );
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.state;
}

describe('succession 寿命与立储', () => {
  it('年龄与病故概率符合 46–60 / 61+ 两档', () => {
    const ruler = base.officers['li_yuan']!;
    expect(ageOf(ruler, { year: 618, month: 1 })).toBe(52);
    expect(deathChance(45, data.balance.succession)).toBe(0);
    expect(deathChance(46, data.balance.succession)).toBeCloseTo(0.003);
    expect(deathChance(60, data.balance.succession)).toBeCloseTo(0.045);
    expect(deathChance(61, data.balance.succession)).toBeCloseTo(0.16);
    expect(deathChance(100, forced.succession)).toBe(1);
  });

  it('立储只接受本势力、成年、带血缘的存活武将，并可撤销', () => {
    const set = withHeir(base, 'li_shimin');
    expect(set.factions['tang']?.heirId).toBe('li_shimin');
    expect(eligibleHeirs(set, 'tang', data.balance.succession).map((o) => o.id)).toContain(
      'li_shimin'
    );
    expect(autoHeirId(set, 'zheng', data.balance.succession)).not.toBeNull();

    const nonBlood = execute(base, { type: 'succession.setHeir', officerId: 'liu_wenjing' }, ctx);
    expect(nonBlood.ok).toBe(false);
    if (!nonBlood.ok) {
      expect(nonBlood.code).toBe('E_PREREQUISITE');
    }

    const foreign = execute(base, { type: 'succession.setHeir', officerId: 'dou_jiande' }, ctx);
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) {
      expect(foreign.code).toBe('E_INVALID_TARGET');
    }

    const young = {
      ...base,
      officers: {
        ...base.officers,
        li_shimin: { ...base.officers['li_shimin']!, birthYear: 610 }
      }
    };
    const underage = execute(young, { type: 'succession.setHeir', officerId: 'li_shimin' }, ctx);
    expect(underage.ok).toBe(false);
    if (!underage.ok) {
      expect(underage.code).toBe('E_PREREQUISITE');
    }

    const cleared = withHeir(set, null);
    expect(cleared.factions['tang']?.heirId).toBeNull();
  });

  it('君主病故后储君即位，声望/忠诚/相性基准切换并保持势力', () => {
    const state = withHeir(base, 'li_shimin');
    const beforePrestige = state.factions['tang']?.prestige ?? 0;
    const result = resolveRulerDeath(state, 'tang', data.balance.succession, {
      year: 618,
      month: 1
    });
    const next = result.state;

    expect(next.factions['tang']?.rulerId).toBe('li_shimin');
    expect(next.factions['tang']?.heirId).toBeNull();
    expect(next.factions['tang']?.prestige).toBe(beforePrestige - 10);
    expect(next.officers['li_yuan']?.alive).toBe(false);
    expect(next.officers['li_yuan']?.factionId).toBeNull();
    expect(next.officers['li_shimin']?.loyalty).toBe(100);
    expect(next.officers['liu_wenjing']?.loyalty).toBe(85);
    expect(result.events.some((event) => event.type === 'ruler.died')).toBe(true);
    expect(result.events.some((event) => event.type === 'ruler.succeeded')).toBe(true);
    expect(() => assertValid(next)).not.toThrow();
  });

  it('储君随存档往返', () => {
    const state = withHeir(base, 'li_shimin');
    const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 60, '');
    const file = serializeSave(state, meta, '2026-10-23T08:00:00.000Z');
    const loaded = deserializeSave(JSON.parse(JSON.stringify(file)), { balance: data.balance });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.state.factions['tang']?.heirId).toBe('li_shimin');
    }
  });

  it('AI 势力无储君时按血缘/相性/能力自动即位', () => {
    const result = resolveRulerDeath(base, 'zheng', data.balance.succession, {
      year: 618,
      month: 1
    });
    expect(result.state.factions['zheng']?.rulerId).not.toBe('wang_shichong');
    expect(result.state.officers['wang_shichong']?.alive).toBe(false);
    expect(result.events.some((event) => event.type === 'ruler.succeeded')).toBe(true);
    expect(() => assertValid(result.state)).not.toThrow();
  });

  it('无合法继承人时进入势力分裂失败态', () => {
    const noBloodline = {
      ...base,
      officers: Object.fromEntries(
        Object.entries(base.officers).map(([id, officer]) => [
          id,
          officer.factionId === 'tang' ? { ...officer, bloodline: false } : officer
        ])
      )
    };
    const result = resolveRulerDeath(noBloodline, 'tang', data.balance.succession, {
      year: 618,
      month: 1
    });
    expect(result.state.flags['succession.split.tang']).toBeDefined();
    expect(result.state.factions['tang']?.rulerId).toBe('li_yuan');
    expect(result.events.some((event) => event.type === 'faction.split')).toBe(true);
    expect(result.events.some((event) => event.type === 'ruler.succeeded')).toBe(false);
    expect(() => assertValid(result.state)).not.toThrow();
  });
});

describe('succession 年度判定', () => {
  it('只在 1 月判定，固定 seed 可复现', () => {
    const nonJanuary = successionTick(base, forced, { year: 618, month: 2 });
    expect(nonJanuary.events).toEqual([]);

    const first = successionTick(base, forced, { year: 618, month: 1 });
    const second = successionTick(base, forced, { year: 618, month: 1 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.events.some((event) => event.type === 'ruler.died')).toBe(true);
  });
});
