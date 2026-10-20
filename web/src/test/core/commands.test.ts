import { describe, expect, it } from 'vitest';
import { execute, type CommandContext } from '../../core/commands';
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
  return { actorFactionId, balance: data.balance, rng: state.rng };
}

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

  it('turn.end 合法：ok 且返回新状态（引用不同）', () => {
    const result = execute(state, { type: 'turn.end' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state).not.toBe(state);
      expect(result.events).toEqual([]);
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

  it('合法命令的新状态与原状态内容一致（MVP 骨架不改数据）', () => {
    const result = execute(state, { type: 'turn.end' }, ctx());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(JSON.stringify(result.state)).toBe(JSON.stringify(state));
    }
  });
});
