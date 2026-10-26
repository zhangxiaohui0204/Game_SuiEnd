import { describe, expect, it } from 'vitest';
import { can, execute, validate, type CommandContext } from '../../core/commands';
import { initGame } from '../../core/state';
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

const state = initGame(data, scenario, 42);

function ctx(actorFactionId = 'tang'): CommandContext {
  return { actorFactionId, balance: data.balance };
}

describe('历史惯性命令', () => {
  it('写入 flags 且不改动其他字段', () => {
    const result = execute(state, { type: 'settings.historyInertia', level: 'strong' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.flags['settings.historyInertia']).toBe(3);
      expect(result.state.date).toEqual(state.date);
      expect(result.events).toEqual([]);
    }
  });

  it('非玩家势力修改返回 E_NOT_OWNER，状态不变', () => {
    const before = JSON.stringify(state);
    const result = execute(state, { type: 'settings.historyInertia', level: 'off' }, ctx('xia'));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NOT_OWNER');
    }
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('命令总线', () => {
  it('未注册命令：返回 E_UNKNOWN_COMMAND 且状态不变', () => {
    const before = JSON.stringify(state);
    const result = execute(state, { type: 'ghost.command' } as never, ctx());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_UNKNOWN_COMMAND');
    }
    expect(JSON.stringify(state)).toBe(before);
  });

  it('turn.end 合法：推进月份并返回新状态与 turn.ended 事件', () => {
    const result = execute(state, { type: 'turn.end' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state).not.toBe(state);
      expect(result.state.date).toEqual({ year: 617, month: 2 });
      expect(result.events[0]).toEqual({
        type: 'turn.ended',
        date: { year: 617, month: 2 }
      });
      expect(result.events.filter((event) => event.type === 'event.show')).toHaveLength(10);
    }
  });

  it('turn.end 由非玩家势力发起：E_NOT_OWNER 且状态不变', () => {
    const before = JSON.stringify(state);
    const result = execute(state, { type: 'turn.end' }, ctx('xia'));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NOT_OWNER');
    }
    expect(JSON.stringify(state)).toBe(before);
  });

  it('turn.end 连续 12 次：日期推进一年且城池资源不为负', () => {
    let current = state;
    for (let i = 0; i < 12; i += 1) {
      const result = execute(current, { type: 'turn.end' }, ctx());
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }
      current = result.state;
    }
    expect(current.date).toEqual({ year: 618, month: 1 });
    for (const city of Object.values(current.cities)) {
      expect(city.gold).toBeGreaterThanOrEqual(0);
      expect(city.food).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('can / validate', () => {
  it('合法城池指令返回 ok，且不改变状态', () => {
    const before = JSON.stringify(state);
    const availability = can(
      state,
      { type: 'city.develop', cityId: 'taiyuan', action: 'reclaim' },
      ctx()
    );
    expect(availability).toEqual({ ok: true });
    expect(JSON.stringify(state)).toBe(before);
  });

  it('本月已执行：can 返回 E_ALREADY_ACTED', () => {
    const result = execute(
      state,
      { type: 'city.develop', cityId: 'taiyuan', action: 'reclaim' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const availability = can(
      result.state,
      { type: 'city.develop', cityId: 'taiyuan', action: 'patrol' },
      ctx()
    );
    expect(availability.ok).toBe(false);
    if (!availability.ok) {
      expect(availability.code).toBe('E_ALREADY_ACTED');
    }
  });

  it('validate 与 can 行为一致', () => {
    const command = { type: 'city.develop', cityId: 'luoyang', action: 'reclaim' } as const;
    expect(validate(state, command, ctx())).toEqual(can(state, command, ctx()));
  });
});
