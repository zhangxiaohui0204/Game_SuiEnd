import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import { MODIFIER_KEYS, aggregatePolicyModifiers } from '../../core/modifiers';
import { advancePolicies, policyArrearsKey, policyCooldownKey } from '../../core/policy';
import { assertValid, initGame } from '../../core/state';
import { resolveTurn } from '../../core/turn';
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

function withoutXiaCities(state: GameState): GameState {
  return {
    ...state,
    cities: Object.fromEntries(
      Object.entries(state.cities).map(([id, city]) => [
        id,
        city.factionId === 'xia' ? { ...city, factionId: 'tang', governorId: null } : city
      ])
    )
  };
}

function enact(state: GameState, policyId: string, slot: number, replace = false) {
  return execute(state, { type: 'policy.enact', policyId, slot, replace }, ctx);
}

function repeal(state: GameState, policyId: string) {
  return execute(state, { type: 'policy.repeal', policyId }, ctx);
}

describe('policy 配置与颁布', () => {
  it('14 项政策，3 个槽位，效果键都在聚合白名单内', () => {
    expect(Object.keys(data.balance.policy.policies)).toHaveLength(14);
    expect(data.balance.policy.slots).toBe(3);
    for (const config of Object.values(data.balance.policy.policies)) {
      for (const key of Object.keys(config.effects)) {
        expect(MODIFIER_KEYS).toContain(key);
      }
    }
  });

  it('颁布写入槽位、扣金并返回事件', () => {
    const result = enact(base, 'juntian', 0);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const policy = result.state.policies.find((item) => item.id === 'juntian');
    expect(policy?.slot).toBe(0);
    expect(policy?.progress).toBe(0);
    expect(policy?.active).toBe(false);
    expect(result.state.cities['taiyuan']?.gold).toBe(
      22000 - data.balance.policy.policies['juntian']!.goldCost
    );
    expect(result.events.some((event) => event.type === 'policy.enacted')).toBe(true);
  });

  it('槽位越界/槽位占用/未知政策被拦截', () => {
    const badSlot = enact(base, 'juntian', 3);
    expect(badSlot.ok).toBe(false);
    if (!badSlot.ok) {
      expect(badSlot.code).toBe('E_INVALID_TARGET');
    }

    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const occupied = enact(first.state, 'school', 0);
    expect(occupied.ok).toBe(false);
    if (!occupied.ok) {
      expect(occupied.code).toBe('E_SLOT_OCCUPIED');
    }

    const unknown = enact(base, 'ghost', 0);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.code).toBe('E_INVALID_TARGET');
    }
  });

  it('冲突政策双向拦截', () => {
    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const conflict = enact(first.state, 'tax_cut', 1);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.code).toBe('E_PREREQUISITE');
    }

    const reverseFirst = enact(base, 'tax_cut', 0);
    expect(reverseFirst.ok).toBe(true);
    if (!reverseFirst.ok) {
      return;
    }
    const reverse = enact(reverseFirst.state, 'juntian', 1);
    expect(reverse.ok).toBe(false);
    if (!reverse.ok) {
      expect(reverse.code).toBe('E_PREREQUISITE');
    }
  });

  it('替换旧政策会清空旧槽位并让旧政策进入冷却', () => {
    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const replaced = enact(first.state, 'school', 0, true);
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) {
      return;
    }
    expect(replaced.state.policies.map((item) => item.id)).toEqual(['school']);
    expect(replaced.state.flags[policyCooldownKey('tang', 'juntian')]).toBeTypeOf('number');

    const blocked = enact(replaced.state, 'juntian', 1);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe('E_PREREQUISITE');
    }
  });

  it('废止后冷却期内不能再颁布，过期后可再颁布', () => {
    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const repealed = repeal(first.state, 'juntian');
    expect(repealed.ok).toBe(true);
    if (!repealed.ok) {
      return;
    }
    expect(repealed.state.policies).toEqual([]);

    const blocked = enact(repealed.state, 'juntian', 0);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe('E_PREREQUISITE');
    }

    const later = { ...repealed.state, date: { year: 617, month: 5 } };
    const allowed = enact(later, 'juntian', 0);
    expect(allowed.ok).toBe(true);
  });

  it('未知政策/无槽位可废止被拦截', () => {
    const unknown = repeal(base, 'ghost');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.code).toBe('E_PREREQUISITE');
    }
  });
});

describe('policy 月度推进与效果', () => {
  it('足额维护费时按月推进，到 100 转为 active 并聚合效果', () => {
    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    let state = first.state;
    let completed = false;
    for (let month = 1; month <= 4; month += 1) {
      const advance = advancePolicies(state, data.balance);
      state = advance.state;
      completed = completed || advance.events.some((event) => event.type === 'policy.completed');
      expect(state.policies[0]?.progress).toBe(month * 25);
    }
    expect(completed).toBe(true);
    expect(state.policies[0]?.active).toBe(true);
    const modifiers = aggregatePolicyModifiers(state, 'tang', data.balance);
    expect(modifiers.foodIncome).toBeCloseTo(0.1, 10);
    expect(modifiers.loyalty).toBe(1);
  });

  it('欠费时进度暂停、政策不取消并产生 arrears 事件', () => {
    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const poor = {
      ...first.state,
      cities: {
        ...first.state.cities,
        taiyuan: { ...first.state.cities['taiyuan']!, gold: 0 }
      }
    };
    const advance = advancePolicies(poor, data.balance);
    expect(advance.state.policies[0]?.progress).toBe(0);
    expect(advance.state.policies[0]?.active).toBe(false);
    expect(advance.events.some((event) => event.type === 'policy.arrears')).toBe(true);
    expect(advance.state.flags[policyArrearsKey('tang', 'juntian')]).toBeDefined();
    expect(advance.state.log[advance.state.log.length - 1]?.text).toContain('欠费');
  });

  it('多个 active 政策的同类效果叠加', () => {
    const stacked: GameState = {
      ...base,
      policies: [
        {
          id: 'juntian',
          factionId: 'tang',
          slot: 0,
          progress: 100,
          monthsLeft: 0,
          active: true
        },
        {
          id: 'school',
          factionId: 'tang',
          slot: 1,
          progress: 100,
          monthsLeft: 0,
          active: true
        }
      ]
    };
    const modifiers = aggregatePolicyModifiers(stacked, 'tang', data.balance);
    expect(modifiers.loyalty).toBe(2);
    expect(modifiers.foodIncome).toBeCloseTo(0.1, 10);
    expect(modifiers.buildSpeed).toBeCloseTo(0.05, 10);
    expect(modifiers.recruitChance).toBeCloseTo(0.03, 10);
    expect(aggregatePolicyModifiers(stacked, 'zheng', data.balance).loyalty).toBe(0);
  });

  it('势力灭亡后其政策在推进中清理', () => {
    const conquered: GameState = {
      ...withoutXiaCities(base),
      policies: [
        {
          id: 'juntian',
          factionId: 'xia',
          slot: 0,
          progress: 50,
          monthsLeft: 0,
          active: false
        }
      ]
    };
    const advance = advancePolicies(conquered, data.balance);
    expect(advance.state.policies).toEqual([]);
    expect(advance.events.some((event) => event.type === 'policy.repealed')).toBe(true);
  });

  it('回合结算会推进政策进度', () => {
    const first = enact(base, 'juntian', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const turn = resolveTurn(first.state, data.balance);
    expect(turn.state.policies[0]?.progress).toBe(25);
  });

  it('重复槽位/进度与 active 不一致会被 assertValid 拒绝', () => {
    const duplicateSlot: GameState = {
      ...base,
      policies: [
        {
          id: 'juntian',
          factionId: 'tang',
          slot: 0,
          progress: 0,
          monthsLeft: 0,
          active: false
        },
        {
          id: 'school',
          factionId: 'tang',
          slot: 0,
          progress: 0,
          monthsLeft: 0,
          active: false
        }
      ]
    };
    expect(() => assertValid(duplicateSlot)).toThrow(/槽位/);

    const badActive: GameState = {
      ...base,
      policies: [
        {
          id: 'juntian',
          factionId: 'tang',
          slot: 0,
          progress: 0,
          monthsLeft: 0,
          active: true
        }
      ]
    };
    expect(() => assertValid(badActive)).toThrow(/active/);
  });
});
