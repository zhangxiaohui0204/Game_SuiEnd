import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import {
  EVENT_OFFER,
  EVENT_SCHEDULE,
  eventChoiceKey,
  eventFiredKey,
  rollEvents
} from '../../core/events';
import { initGame } from '../../core/state';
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

function offers(state: GameState) {
  return state.pendingEvents.filter((event) => event.eventId === EVENT_OFFER);
}

function choose(state: GameState, eventId: string, optionId: string) {
  return execute(state, { type: 'event.choose', eventId, optionId }, ctx);
}

describe('events 配置与触发', () => {
  it('10 个样例事件，id 唯一，每个至少 2 个选项', () => {
    expect(data.balance.events).toHaveLength(10);
    expect(new Set(data.balance.events.map((event) => event.id)).size).toBe(10);
    for (const event of data.balance.events) {
      expect(event.options.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('首次 roll 生成 9 个 offer，延迟事件不直接触发', () => {
    const rolled = rollEvents(base, data.balance, { year: 617, month: 2 });
    expect(offers(rolled.state)).toHaveLength(9);
    expect(rolled.state.flags[eventFiredKey('turkic_raid')]).toBeUndefined();
    expect(rolled.events.filter((event) => event.type === 'event.show')).toHaveLength(9);
  });

  it('重复 roll 不重复触发同一事件', () => {
    const first = rollEvents(base, data.balance, { year: 617, month: 2 });
    const second = rollEvents(first.state, data.balance, { year: 617, month: 2 });
    expect(offers(second.state)).toHaveLength(9);
    expect(second.events.filter((event) => event.type === 'event.show')).toHaveLength(0);
  });

  it('条件不满足时不触发', () => {
    const poor = {
      ...base,
      factions: {
        ...base.factions,
        tang: { ...base.factions['tang']!, prestige: 0 }
      }
    };
    const rolled = rollEvents(poor, data.balance, { year: 617, month: 2 });
    const ids = offers(rolled.state).map((offer) => offer.payload?.eventId);
    expect(ids).not.toContain('jinyang_banner');
    expect(ids).not.toContain('scholar');
    expect(offers(rolled.state)).toHaveLength(7);
  });
});

describe('events 选项与效果', () => {
  it('选择选项后应用效果、移除 offer 并记录选择', () => {
    const rolled = rollEvents(base, data.balance, { year: 617, month: 2 });
    const played = { ...rolled.state, date: { year: 617, month: 2 } };
    const result = choose(played, 'jinyang_banner', 'raise');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.flags['event.chain.started']).toBe(1);
    expect(result.state.flags[eventChoiceKey('jinyang_banner')]).toBe(0);
    expect(result.state.factions['tang']?.prestige).toBe(60);
    expect(result.state.cities['taiyuan']?.gold).toBe(21500);
    expect(offers(result.state).some((offer) => offer.payload?.eventId === 'jinyang_banner')).toBe(
      false
    );
    const schedule = result.state.pendingEvents.filter((event) => event.eventId === EVENT_SCHEDULE);
    expect(schedule[0]?.due).toEqual({ year: 617, month: 4 });
    expect(result.events[0]?.type).toBe('event.resolved');
  });

  it('无 offer、非法选项、非玩家选择均被拦截', () => {
    const noOffer = choose(base, 'jinyang_banner', 'raise');
    expect(noOffer.ok).toBe(false);
    if (!noOffer.ok) {
      expect(noOffer.code).toBe('E_PREREQUISITE');
    }

    const rolled = rollEvents(base, data.balance, { year: 617, month: 2 });
    const badOption = choose(rolled.state, 'jinyang_banner', 'ghost');
    expect(badOption.ok).toBe(false);
    if (!badOption.ok) {
      expect(badOption.code).toBe('E_INVALID_TARGET');
    }

    const notPlayer = execute(
      rolled.state,
      { type: 'event.choose', eventId: 'jinyang_banner', optionId: 'raise' },
      { actorFactionId: 'zheng', balance: data.balance }
    );
    expect(notPlayer.ok).toBe(false);
    if (!notPlayer.ok) {
      expect(notPlayer.code).toBe('E_NOT_OWNER');
    }
  });

  it('延迟事件在 2 个月后出现，提前 roll 不出现', () => {
    const rolled = rollEvents(base, data.balance, { year: 617, month: 2 });
    const played = { ...rolled.state, date: { year: 617, month: 2 } };
    const chosen = choose(played, 'jinyang_banner', 'raise');
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) {
      return;
    }

    const early = rollEvents(chosen.state, data.balance, { year: 617, month: 3 });
    expect(offers(early.state).some((offer) => offer.payload?.eventId === 'turkic_raid')).toBe(
      false
    );

    const due = rollEvents(chosen.state, data.balance, { year: 617, month: 4 });
    expect(offers(due.state).some((offer) => offer.payload?.eventId === 'turkic_raid')).toBe(true);
    const turkic = choose(due.state, 'turkic_raid', 'resist');
    expect(turkic.ok).toBe(true);
  });

  it('10 个事件可通过初始选项与延迟链全部触发', () => {
    const rolled = rollEvents(base, data.balance, { year: 617, month: 2 });
    let state = { ...rolled.state, date: { year: 617, month: 2 } };
    const initialIds = offers(state)
      .map((offer) => offer.payload?.eventId)
      .filter((id): id is string => typeof id === 'string');

    for (const eventId of initialIds) {
      const option = data.balance.events.find((event) => event.id === eventId)?.options[0];
      expect(option).toBeTruthy();
      if (option === undefined) {
        continue;
      }
      const result = choose(state, eventId, option.id);
      expect(result.ok).toBe(true);
      if (result.ok) {
        state = result.state;
      }
    }

    const due = rollEvents(state, data.balance, { year: 617, month: 4 });
    expect(offers(due.state).some((offer) => offer.payload?.eventId === 'turkic_raid')).toBe(true);
    const finalChoice = choose(due.state, 'turkic_raid', 'resist');
    expect(finalChoice.ok).toBe(true);
    if (finalChoice.ok) {
      for (const event of data.balance.events) {
        expect(finalChoice.state.flags[eventFiredKey(event.id)]).toBeDefined();
      }
    }
  });

  it('回合结算会生成事件 offer 与 event.show', () => {
    const turn = resolveTurn(base, data.balance);
    expect(offers(turn.state)).toHaveLength(9);
    expect(turn.events.filter((event) => event.type === 'event.show').length).toBe(9);
  });
});
