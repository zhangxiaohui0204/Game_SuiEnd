import { describe, expect, it } from 'vitest';
import { AI_ENABLED_FLAG } from '../../core/ai';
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

describe('势力 AI 开关（P5-04）', () => {
  it('写入 flags 且不改动其他字段', () => {
    const result = execute(state, { type: 'settings.ai', enabled: true }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.flags[AI_ENABLED_FLAG]).toBe(1);
      expect(result.state.date).toEqual(state.date);
      expect(result.events).toEqual([]);
    }

    const off = execute(
      result.ok ? result.state : state,
      { type: 'settings.ai', enabled: false },
      ctx()
    );
    expect(off.ok).toBe(true);
    if (off.ok) {
      expect(off.state.flags[AI_ENABLED_FLAG]).toBe(0);
    }
  });

  it('开启后 turn.end 会让非玩家势力行动', () => {
    const enabled = execute(state, { type: 'settings.ai', enabled: true }, ctx());
    expect(enabled.ok).toBe(true);
    if (!enabled.ok) {
      return;
    }
    const turn = execute(enabled.state, { type: 'turn.end' }, ctx());
    expect(turn.ok).toBe(true);
    if (!turn.ok) {
      return;
    }
    // AI 出手的痕迹：要么有战报，要么有军团/城池内政标记。
    const aiActed =
      turn.events.some((event) => event.type === 'battle.finished') ||
      Object.values(turn.state.armies).some((army) => army.factionId !== 'tang') ||
      Object.keys(turn.state.flags).some((flag) => flag.startsWith('city.acted.'));
    expect(aiActed).toBe(true);
  });

  it('非玩家势力修改开关返回 E_NOT_OWNER，状态不变', () => {
    const before = JSON.stringify(state);
    const result = execute(state, { type: 'settings.ai', enabled: false }, ctx('xia'));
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
