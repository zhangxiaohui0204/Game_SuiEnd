import { describe, expect, it } from 'vitest';
import { runAiFactions } from '../../core/ai';
import { can, execute } from '../../core/commands';
import { rollEvents } from '../../core/events';
import {
  historyActiveKey,
  historyBrokenKey,
  observeAllAnchors,
  observeAnchors
} from '../../core/history';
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
const deps = { can, execute };

function observe(state: GameState, factionId: string, date = { year: 617, month: 1 }) {
  return observeAnchors(state, factionId, date, data.balance.history);
}

describe('history 配置与激活', () => {
  it('每势力 2 个锚点，id 唯一', () => {
    expect(data.balance.history.anchors).toHaveLength(6);
    expect(new Set(data.balance.history.anchors.map((anchor) => anchor.id)).size).toBe(6);
    for (const factionId of ['tang', 'zheng', 'xia']) {
      expect(
        data.balance.history.anchors.filter((anchor) => anchor.factionId === factionId)
      ).toHaveLength(2);
    }
  });

  it('郑国条件满足时锚点激活并给出目标权重，不刷新/传送', () => {
    const before = JSON.stringify({
      cities: base.cities,
      officers: base.officers,
      armies: base.armies,
      factions: base.factions
    });
    const result = observe(base, 'zheng');
    expect(result.state.flags[historyActiveKey('zheng_hold_luoyang')]).toBeDefined();
    expect(result.state.flags[historyActiveKey('zheng_westward')]).toBeDefined();
    expect(result.weights['hedong']).toBe(35);
    expect(result.weights['mingzhou']).toBe(25);
    expect(result.events.filter((event) => event.type === 'history.anchor')).toHaveLength(2);
    expect(
      JSON.stringify({
        cities: result.state.cities,
        officers: result.state.officers,
        armies: result.state.armies,
        factions: result.state.factions
      })
    ).toBe(before);

    const again = observe(result.state, 'zheng');
    expect(again.events).toEqual([]);
  });

  it('条件被破坏后权重归零，恢复条件也不复活', () => {
    const active = observe(base, 'zheng');
    const captured = {
      ...active.state,
      cities: {
        ...active.state.cities,
        luoyang: {
          ...active.state.cities['luoyang']!,
          factionId: 'tang',
          governorId: null
        }
      }
    };
    const broken = observe(captured, 'zheng');
    expect(broken.state.flags[historyBrokenKey('zheng_hold_luoyang')]).toBeDefined();
    expect(broken.weights['hedong']).toBeUndefined();
    expect(broken.weights['mingzhou']).toBe(25);
    expect(broken.grudge['hedong']).toBe(10);
    expect(
      broken.events.some(
        (event) => event.type === 'history.anchor' && event.anchorId === 'zheng_hold_luoyang'
      )
    ).toBe(true);

    const restored = observe(broken.state, 'zheng');
    expect(restored.weights['hedong']).toBeUndefined();
    expect(restored.weights['mingzhou']).toBe(25);
  });

  it('窗口结束后锚点永久失效', () => {
    const result = observe(base, 'zheng', { year: 619, month: 1 });
    expect(result.state.flags[historyBrokenKey('zheng_hold_luoyang')]).toBeDefined();
    expect(result.weights['hedong']).toBeUndefined();
    expect(result.weights['mingzhou']).toBe(25);
  });

  it('tang 锚点通过 event.schedule 延迟调度突厥南下，且不重复', () => {
    const first = observe(base, 'tang');
    expect(first.state.flags[historyActiveKey('tang_into_guanzhong')]).toBeDefined();
    expect(first.state.flags['event.chain.started']).toBe(1);
    const schedules = first.state.pendingEvents.filter(
      (event) => event.eventId === 'event.schedule'
    );
    expect(schedules).toHaveLength(1);
    expect(schedules[0]?.due).toEqual({ year: 617, month: 4 });

    const second = observe(first.state, 'tang');
    expect(
      second.state.pendingEvents.filter((event) => event.eventId === 'event.schedule')
    ).toHaveLength(1);

    const due = rollEvents(second.state, data.balance, { year: 617, month: 4 });
    expect(
      due.state.pendingEvents.some(
        (event) => event.eventId === 'event.offer' && event.payload?.eventId === 'turkic_raid'
      )
    ).toBe(true);
  });
});

describe('history 与 AI/回合', () => {
  it('锚点权重会改变 AI 出征目标', () => {
    const anchors = data.balance.history.anchors.map((anchor) => {
      if (anchor.id === 'zheng_hold_luoyang') {
        return { ...anchor, weight: 1 };
      }
      if (anchor.id === 'zheng_westward') {
        return { ...anchor, weight: 90 };
      }
      return anchor;
    });
    const biased = {
      ...data.balance,
      history: { anchors },
      // 本用例验证历史锚点权重，不验证 P4-05a 的攻击门槛。
      ai: {
        ...data.balance.ai,
        maxArmiesPerFaction: 1,
        factions: {
          ...data.balance.ai.factions,
          zheng: { ...data.balance.ai.factions['zheng']!, attackThreshold: 0 }
        }
      }
    };

    const first = runAiFactions(base, biased, biased.ai, deps);
    expect(Object.values(first.state.armies).some((army) => army.factionId === 'zheng')).toBe(true);
    const marches = first.commands.filter(
      (record) => record.factionId === 'zheng' && record.command.type === 'army.march'
    );
    expect(marches.length).toBeGreaterThan(0);
    expect(
      marches.some(
        (record) =>
          record.command.type === 'army.march' && record.command.targetCityId === 'mingzhou'
      )
    ).toBe(true);
  });

  it('回合结算会观察所有势力锚点', () => {
    const turn = resolveTurn(base, data.balance);
    expect(turn.state.flags[historyActiveKey('zheng_hold_luoyang')]).toBeDefined();
    expect(turn.events.some((event) => event.type === 'history.anchor')).toBe(true);
  });

  it('observeAllAnchors 返回每势力权重', () => {
    const all = observeAllAnchors(base, data.balance, { year: 617, month: 1 });
    expect(all.byFaction['zheng']?.weights['hedong']).toBe(35);
    expect(all.byFaction['xia']?.weights['luoyang']).toBe(35);
    expect(all.byFaction['tang']?.weights['luoyang']).toBe(40);
  });
});
