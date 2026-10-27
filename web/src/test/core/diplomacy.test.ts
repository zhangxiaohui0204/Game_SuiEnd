import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import {
  addTreaty,
  attitudeOf,
  changeRelation,
  relationKey,
  relationOf,
  tickDiplomacy
} from '../../core/diplomacy';
import { buildSaveMeta, deserializeSave, serializeSave } from '../../core/save';
import { assertValid, initGame } from '../../core/state';
import type { DiploAction, GameState } from '../../core/types';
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

/** 历史版图中夏有 4 城；这些用例仍需要一个“仅剩一城”的目标。 */
function withOnlyXiaCity(state: GameState): GameState {
  return {
    ...state,
    cities: Object.fromEntries(
      Object.entries(state.cities).map(([id, city]) => [
        id,
        city.factionId === 'xia' && id !== 'mingzhou'
          ? { ...city, factionId: 'tang', governorId: null }
          : city
      ])
    )
  };
}

function withRelation(state: GameState, target: string, value: number): GameState {
  return {
    ...state,
    relations: { ...state.relations, [relationKey('tang', target)]: value }
  };
}

function act(
  state: GameState,
  action: DiploAction,
  target = 'zheng',
  offer?: { gold?: number; officerId?: string }
) {
  return execute(
    state,
    {
      type: 'diplomacy.action',
      targetFactionId: target,
      action,
      offer
    },
    ctx
  );
}

describe('diplomacy 关系与态度', () => {
  it('关系键按字典序，写入会截断到 -100~100', () => {
    expect(relationKey('zheng', 'tang')).toBe('tang|zheng');
    const increased = changeRelation(base, 'zheng', 'tang', 500);
    expect(relationOf(increased, 'tang', 'zheng')).toBe(100);
    const decreased = changeRelation(base, 'tang', 'zheng', -500);
    expect(relationOf(decreased, 'zheng', 'tang')).toBe(-100);
  });

  it('态度五档：同盟/友好/中立/警惕/敌对', () => {
    expect(attitudeOf(withRelation(base, 'zheng', 35), 'tang', 'zheng')).toBe('friendly');
    expect(attitudeOf(withRelation(base, 'zheng', 0), 'tang', 'zheng')).toBe('neutral');
    expect(attitudeOf(withRelation(base, 'zheng', -25), 'tang', 'zheng')).toBe('wary');
    expect(attitudeOf(withRelation(base, 'zheng', -60), 'tang', 'zheng')).toBe('hostile');
    const allied = addTreaty(base, 'alliance', 'tang', 'zheng', 24, base.date);
    expect(attitudeOf(allied, 'tang', 'zheng')).toBe('allied');
  });
});

describe('diplomacy 立即动作', () => {
  it('送礼立即加关系并从外交城扣金，每月只能行动一次', () => {
    const result = act(base, 'gift', 'zheng', { gold: 2000 });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(relationOf(result.state, 'tang', 'zheng')).toBe(16);
    expect(result.state.cities['taiyuan']?.gold).toBe(22000 - 2000);
    expect(result.state.flags['diplomacy.acted.tang']).toBe(61701);

    const second = act(result.state, 'gift', 'zheng', { gold: 1000 });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe('E_ALREADY_ACTED');
    }
  });

  it('非法目标、自我外交、金额不足被拦截', () => {
    const self = act(base, 'gift', 'tang', { gold: 1000 });
    expect(self.ok).toBe(false);
    if (!self.ok) {
      expect(self.code).toBe('E_INVALID_TARGET');
    }

    const ghost = act(base, 'gift', 'ghost', { gold: 1000 });
    expect(ghost.ok).toBe(false);
    if (!ghost.ok) {
      expect(ghost.code).toBe('E_INVALID_TARGET');
    }

    const poor = act(base, 'gift', 'zheng', { gold: 500 });
    expect(poor.ok).toBe(false);
    if (!poor.ok) {
      expect(poor.code).toBe('E_NO_RESOURCE');
    }
  });

  it('离间降低目标武将忠诚与双方关系', () => {
    const before = base.officers['duan_da']?.loyalty ?? 0;
    const withIntel = {
      ...base,
      flags: { ...base.flags, 'intel.tang|zheng': 2 }
    };
    const result = act(withIntel, 'intrigue', 'zheng', { officerId: 'duan_da' });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.officers['duan_da']?.loyalty).toBe(
      before - data.balance.diplomacy.intrigueLoyalty
    );
    expect(relationOf(result.state, 'tang', 'zheng')).toBe(data.balance.diplomacy.intrigueRelation);
    expect(result.state.cities['taiyuan']?.gold).toBe(22000 - data.balance.diplomacy.intrigueGold);
  });

  it('宣战立即撕毁条约、扣声望并返回事件', () => {
    const allied = addTreaty(base, 'alliance', 'tang', 'zheng', 24, base.date);
    const result = act(allied, 'declare_war', 'zheng');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.treaties).toEqual([]);
    expect(relationOf(result.state, 'tang', 'zheng')).toBe(
      data.balance.diplomacy.declareWarRelation
    );
    expect(result.state.factions['tang']?.prestige).toBe(
      55 -
        data.balance.diplomacy.declareWarPrestigeLoss -
        data.balance.diplomacy.breakTreatyPrestigeLoss
    );
    expect(result.events.some((event) => event.type === 'diplomacy.declared')).toBe(true);
    expect(result.events.some((event) => event.type === 'treaty.broken')).toBe(true);
    expect(attitudeOf(result.state, 'tang', 'zheng')).toBe('hostile');

    const ready = {
      ...result.state,
      flags: { ...result.state.flags, 'diplomacy.acted.tang': 0 }
    };
    const again = act(ready, 'declare_war', 'zheng');
    expect(again.ok).toBe(false);
    if (!again.ok) {
      expect(again.code).toBe('E_PREREQUISITE');
    }
  });

  it('停战答复成功后清除战争状态', () => {
    const war = {
      ...base,
      relations: {
        ...base.relations,
        'tang|zheng': data.balance.diplomacy.declareWarRelation
      },
      flags: { ...base.flags, 'diplomacy.war.tang|zheng': 61701 }
    };
    const sent = act(war, 'truce');
    expect(sent.ok).toBe(true);
    if (!sent.ok) {
      return;
    }
    expect(attitudeOf(sent.state, 'tang', 'zheng')).toBe('hostile');

    const turn = execute(sent.state, { type: 'turn.end' }, ctx);
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    expect(turn.state.treaties.some((treaty) => treaty.type === 'truce')).toBe(true);
    expect(attitudeOf(turn.state, 'tang', 'zheng')).not.toBe('hostile');
  });
});

describe('diplomacy 次月答复与条约', () => {
  it('高关系同盟次月接受并生成条约', () => {
    const sent = act(withRelation(base, 'zheng', 90), 'alliance');
    expect(sent.ok).toBe(true);
    if (!sent.ok) {
      return;
    }
    expect(sent.state.pendingEvents).toHaveLength(1);

    const turn = execute(sent.state, { type: 'turn.end' }, ctx);
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    const treaty = turn.state.treaties.find((item) => item.type === 'alliance');
    expect(treaty?.monthsLeft).toBe(data.balance.diplomacy.allianceMonths);
    expect(
      turn.events.some(
        (event) =>
          event.type === 'diplomacy.replied' && event.accepted && event.action === 'alliance'
      )
    ).toBe(true);
    expect(
      turn.state.pendingEvents.filter((event) => event.eventId === 'diplomacy.reply')
    ).toHaveLength(0);
  });

  it('关系在答复时不足则拒绝并降低关系', () => {
    const sent = act(withRelation(base, 'zheng', 45), 'alliance');
    expect(sent.ok).toBe(true);
    if (!sent.ok) {
      return;
    }
    const turn = execute(sent.state, { type: 'turn.end' }, ctx);
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    expect(turn.state.treaties).toEqual([]);
    expect(relationOf(turn.state, 'tang', 'zheng')).toBe(45 - 1 - 5);
  });

  it('停战/联姻/称臣按阈值生成对应条约', () => {
    const truceSent = act(base, 'truce');
    expect(truceSent.ok).toBe(true);
    if (!truceSent.ok) {
      return;
    }
    const truceTurn = execute(truceSent.state, { type: 'turn.end' }, ctx);
    expect(truceTurn.ok && truceTurn.state.treaties.some((t) => t.type === 'truce')).toBe(true);

    const marriageSent = act(withRelation(base, 'zheng', 40), 'marriage');
    expect(marriageSent.ok).toBe(true);
    if (!marriageSent.ok) {
      return;
    }
    const marriageTurn = execute(marriageSent.state, { type: 'turn.end' }, ctx);
    expect(marriageTurn.ok && marriageTurn.state.treaties.some((t) => t.type === 'marriage')).toBe(
      true
    );

    const vassalSent = act(withRelation(base, 'xia', 30), 'vassal', 'xia');
    expect(vassalSent.ok).toBe(true);
    if (!vassalSent.ok) {
      return;
    }
    const vassalTurn = execute(vassalSent.state, { type: 'turn.end' }, ctx);
    expect(vassalTurn.ok).toBe(true);
    if (vassalTurn.ok) {
      const vassal = vassalTurn.state.treaties.find((t) => t.type === 'vassal');
      expect(vassal?.a).toBe('xia');
      expect(vassal?.b).toBe('tang');
    }
  });

  it('已有同盟时再次结盟被拦截，借兵驻军不足返回资源错误', () => {
    const allied = addTreaty(base, 'alliance', 'tang', 'zheng', 24, base.date);
    const duplicate = act(allied, 'alliance');
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.code).toBe('E_PREREQUISITE');
    }

    const weak = {
      ...withOnlyXiaCity(base),
      cities: {
        ...base.cities,
        luoyang: { ...base.cities.luoyang!, garrison: 100 }
      }
    };
    const borrow = act(withRelation(weak, 'zheng', 90), 'borrow');
    expect(borrow.ok).toBe(false);
    if (!borrow.ok) {
      expect(borrow.code).toBe('E_NO_RESOURCE');
    }
  });

  it('借兵接受后从目标外交城转驻军', () => {
    const sent = act(withRelation(base, 'zheng', 90), 'borrow');
    expect(sent.ok).toBe(true);
    if (!sent.ok) {
      return;
    }
    const turn = execute(sent.state, { type: 'turn.end' }, ctx);
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    expect(turn.state.cities['taiyuan']?.garrison).toBe(
      base.cities['taiyuan']!.garrison + data.balance.diplomacy.borrowTroops
    );
    expect(turn.state.cities['luoyang']?.garrison).toBe(
      base.cities['luoyang']!.garrison - data.balance.diplomacy.borrowTroops
    );
  });

  it('劝降接受后和平吞并目标势力，政策槽位冲突自动让位', () => {
    const weak = {
      ...withOnlyXiaCity(base),
      factions: {
        ...base.factions,
        xia: { ...base.factions['xia']!, prestige: 20 }
      },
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
          factionId: 'xia',
          slot: 0,
          progress: 0,
          monthsLeft: 0,
          active: false
        }
      ],
      relations: { ...base.relations, [relationKey('tang', 'xia')]: 90 }
    };
    const sent = act(weak, 'persuade', 'xia');
    expect(sent.ok).toBe(true);
    if (!sent.ok) {
      return;
    }
    const turn = execute(sent.state, { type: 'turn.end' }, ctx);
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    expect(turn.state.factions['xia']).toBeUndefined();
    expect(turn.state.cities['mingzhou']?.factionId).toBe('tang');
    expect(turn.state.officers['dou_jiande']?.factionId).toBe('tang');
    expect(turn.events.some((event) => event.type === 'faction.eliminated')).toBe(true);

    const tangPolicies = turn.state.policies.filter((policy) => policy.factionId === 'tang');
    expect(tangPolicies.map((policy) => policy.id).sort()).toEqual(['juntian', 'school']);
    expect(new Set(tangPolicies.map((policy) => policy.slot)).size).toBe(2);
  });
});

describe('diplomacy tick 与不变式', () => {
  it('关系向 0 衰减，条约到期移除并产生事件', () => {
    const state = addTreaty(withRelation(base, 'zheng', 5), 'truce', 'tang', 'zheng', 1, base.date);
    const tick = tickDiplomacy(state, data.balance);
    expect(relationOf(tick.state, 'tang', 'zheng')).toBe(4);
    expect(tick.state.treaties).toEqual([]);
    expect(tick.events[0]?.type).toBe('treaty.expired');
  });

  it('势力被灭后其条约在 tick 中清理', () => {
    const conquered = {
      ...withOnlyXiaCity(base),
      cities: {
        ...withOnlyXiaCity(base).cities,
        mingzhou: { ...base.cities.mingzhou!, factionId: 'tang', governorId: null }
      },
      treaties: [
        {
          id: 'treaty-truce-tang-xia-6171',
          a: 'tang',
          b: 'xia',
          type: 'truce' as const,
          monthsLeft: 12
        }
      ]
    };
    const tick = tickDiplomacy(conquered, data.balance);
    expect(tick.state.treaties).toEqual([]);
    expect(tick.events.some((event) => event.type === 'treaty.expired')).toBe(true);
  });

  it('附庸不能向宗主宣战', () => {
    const vassal = addTreaty(base, 'vassal', 'zheng', 'tang', 24, base.date);
    const result = execute(
      vassal,
      { type: 'diplomacy.action', targetFactionId: 'tang', action: 'declare_war' },
      { actorFactionId: 'zheng', balance: data.balance }
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('关系、条约与待答复事件随存档往返', () => {
    const state: GameState = {
      ...base,
      relations: { 'tang|zheng': 42 },
      treaties: [
        {
          id: 'treaty-alliance-tang-zheng-6171',
          a: 'tang',
          b: 'zheng',
          type: 'alliance',
          monthsLeft: 12
        }
      ],
      pendingEvents: [
        {
          id: 'diplo-61701-tang-zheng-truce',
          eventId: 'diplomacy.reply',
          due: { year: 617, month: 2 },
          payload: {
            actorFactionId: 'tang',
            targetFactionId: 'zheng',
            action: 'truce',
            offer: {}
          }
        }
      ]
    };
    const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 60, '');
    const file = serializeSave(state, meta, '2026-10-22T08:00:00.000Z');
    const result = deserializeSave(JSON.parse(JSON.stringify(file)), { balance: data.balance });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.relations['tang|zheng']).toBe(42);
      expect(result.state.treaties[0]?.type).toBe('alliance');
      expect(result.state.pendingEvents[0]?.eventId).toBe('diplomacy.reply');
    }
  });

  it('重复条约与非法关系键会被 assertValid 拒绝', () => {
    const duplicate = {
      ...base,
      treaties: [
        { id: 't1', a: 'tang', b: 'zheng', type: 'alliance' as const, monthsLeft: 24 },
        { id: 't2', a: 'zheng', b: 'tang', type: 'alliance' as const, monthsLeft: 24 }
      ]
    };
    expect(() => assertValid(duplicate)).toThrow(/重复/);
    const badKey = { ...base, relations: { 'zheng|tang': 5 } };
    expect(() => assertValid(badKey)).toThrow(/字典序/);
  });
});
