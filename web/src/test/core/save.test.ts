import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildSaveMeta,
  deserializeSave,
  fnv1a,
  SAVE_FORMAT,
  SAVE_VERSION,
  serializeSave,
  type SaveMeta
} from '../../core/save';
import type { GameState } from '../../core/types';
import { initGame } from '../../core/state';
import { nextFloat } from '../../core/rng';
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

let state = initGame(data, SUI_617_SCENARIO, 42);

beforeEach(() => {
  state = initGame(data, SUI_617_SCENARIO, 42);
});

afterEach(() => {
  // 隔离各用例的 flags 污染
  state = initGame(data, SUI_617_SCENARIO, 42);
});

function serializeDefault(): string {
  const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 120, '');
  return JSON.stringify(serializeSave(state, meta, '2026-10-22T08:00:00.000Z'));
}

describe('save 序列化与反序列化（纯函数）', () => {
  it('serialize → deserialize 往返后状态与 RNG 序列完全一致', () => {
    const [beforeA] = nextFloat(state.rng);
    const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 60, '');
    const file = serializeSave(state, meta, '2026-10-22T08:00:00.000Z');
    const parsed: unknown = JSON.parse(JSON.stringify(file));
    const result = deserializeSave(parsed, { balance: data.balance });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    // JSON 层面完全一致（含 rng.seed/counter/forks、pendingEvents、log）
    expect(JSON.stringify(result.state)).toBe(JSON.stringify(state));

    // 读档后随机序列与存档前同源：同一 counter 取出的值一致
    const [afterA] = nextFloat(result.state.rng);
    expect(afterA).toBe(beforeA);

    // 读档状态被冻结
    expect(Object.isFrozen(result.state)).toBe(true);
    expect(Object.isFrozen(result.state.cities.taiyuan)).toBe(true);
  });

  it('文件包含 format/version/createdAt/updatedAt/meta/state/checksum', () => {
    const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 0, '');
    const file = serializeSave(state, meta, '2026-10-22T08:00:00.000Z');

    expect(file.format).toBe(SAVE_FORMAT);
    expect(file.version).toBe(SAVE_VERSION);
    expect(file.createdAt).toBe('2026-10-22T08:00:00.000Z');
    expect(file.updatedAt).toBe(file.createdAt);
    expect(file.meta.scenarioId).toBe('sui617');
    expect(file.checksum).toMatch(/^[0-9a-f]{8}$/);
    expect(file.state.date).toEqual({ year: 617, month: 1 });
  });

  it('手改 meta 或 state 后校验和不符被拒绝', () => {
    const file = JSON.parse(serializeDefault()) as Record<string, unknown>;
    (file.meta as Record<string, unknown>).playtimeSec = 9999;
    const result = deserializeSave(file, { balance: data.balance });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
      expect(result.message).toContain('校验和');
    }
  });

  it('format 或 version 不符被拒绝', () => {
    const wrongFormat = JSON.parse(serializeDefault()) as Record<string, unknown>;
    wrongFormat.format = 'other-game';
    expect(deserializeSave(wrongFormat, { balance: data.balance }).ok).toBe(false);

    const wrongVersion = JSON.parse(serializeDefault()) as Record<string, unknown>;
    // 包络版本与内层 state.version 不一致（单侧手改），命中“内外版本不一致”
    wrongVersion.version = 2;
    (wrongVersion.state as Record<string, unknown>).version = 1;
    const result = deserializeSave(wrongVersion, { balance: data.balance });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
      expect(result.message).toContain('存档版本');
    }
  });

  it('缺少关键字段的存档 fail-closed', () => {
    const cases: Array<Record<string, unknown>> = [
      {},
      { format: SAVE_FORMAT, version: 1 },
      { format: SAVE_FORMAT, version: 1, meta: {}, state: {} },
      {
        format: SAVE_FORMAT,
        version: 1,
        meta: { factionId: 'tang', date: { year: 617, month: 1 } },
        state: { version: 1, date: { year: 617, month: 1 }, cities: {} }
      }
    ];
    for (const raw of cases) {
      const result = deserializeSave(raw, { balance: data.balance });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('E_SAVE_VERSION');
      }
    }
  });

  it('state 引用损坏（孤立城池）被 assertValid 拦截', () => {
    const tampered = JSON.parse(serializeDefault()) as {
      meta: SaveMeta;
      state: GameState;
      checksum: string;
    };
    tampered.state.cities.taiyuan = {
      ...tampered.state.cities.taiyuan,
      factionId: 'ghost'
    };
    tampered.checksum = fnv1a(JSON.stringify({ meta: tampered.meta, state: tampered.state }));

    const result = deserializeSave(tampered, { balance: data.balance });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
      expect(result.message).toContain('不变式');
    }
  });

  it('state 形状损坏时报出具体实体路径（死档诊断）', () => {
    // 复现 P5-04 死档现场：morale 被写成浮点，能序列化但读不回来。
    const tampered = JSON.parse(serializeDefault()) as {
      meta: SaveMeta;
      state: GameState;
      checksum: string;
    };
    (tampered.state.cities.taiyuan as unknown as { morale: number }).morale = 62.5;
    tampered.checksum = fnv1a(JSON.stringify({ meta: tampered.meta, state: tampered.state }));

    const result = deserializeSave(tampered, { balance: data.balance });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
      // 关键：不只说「形状校验失败」，要指出坏的是哪座城。
      expect(result.message).toContain('cities.taiyuan');
    }
  });

  it('buildSaveMeta 填充势力、日期、回合数', () => {
    const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 30, 'AAAA');

    expect(meta.factionId).toBe('tang');
    expect(meta.factionName).toBe('唐');
    expect(meta.date).toEqual({ year: 617, month: 1 });
    expect(meta.scenarioId).toBe('sui617');
    expect(meta.turnCount).toBe(1);
    expect(meta.playtimeSec).toBe(30);
    expect(meta.thumbnail).toBe('AAAA');
  });

  it('fnv1a 对相同输入稳定、不同输入不同', () => {
    expect(fnv1a('sui-end')).toBe(fnv1a('sui-end'));
    expect(fnv1a('sui-end')).not.toBe(fnv1a('sui-end2'));
    expect(fnv1a('')).toBe('811c9dc5');
  });

  it('旧档行军军团缺少 route 仍可读', () => {
    const withArmy: GameState = {
      ...state,
      armies: {
        'army-old': {
          id: 'army-old',
          factionId: 'tang',
          leaderId: 'li_shimin',
          deputyIds: [],
          troops: { infantry: 1000, cavalry: 0, archer: 0, navy: 0 },
          food: 1000,
          morale: 80,
          training: 60,
          fromCityId: 'taiyuan',
          toCityId: 'mingzhou',
          daysLeft: 1,
          stance: 'march'
        }
      }
    };
    const meta = buildSaveMeta(withArmy, SUI_617_SCENARIO.id, 60, '');
    const file = serializeSave(withArmy, meta, '2026-10-22T08:00:00.000Z');
    const result = deserializeSave(JSON.parse(JSON.stringify(file)), { balance: data.balance });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.armies['army-old']?.route).toBeUndefined();
    }
  });

  it('带 route 的行军状态可存档往返', () => {
    const withArmy: GameState = {
      ...state,
      armies: {
        'army-route': {
          id: 'army-route',
          factionId: 'tang',
          leaderId: 'li_shimin',
          deputyIds: [],
          troops: { infantry: 1000, cavalry: 0, archer: 0, navy: 0 },
          food: 1000,
          morale: 80,
          training: 60,
          fromCityId: 'taiyuan',
          toCityId: 'luoyang',
          daysLeft: 2,
          stance: 'march',
          route: ['taiyuan', 'hedong', 'luoyang'],
          formation: 'wedge',
          tactics: ['charge'],
          duel: true,
          siegeOnFailure: true
        }
      }
    };
    const meta = buildSaveMeta(withArmy, SUI_617_SCENARIO.id, 60, '');
    const file = serializeSave(withArmy, meta, '2026-10-22T08:00:00.000Z');
    const result = deserializeSave(JSON.parse(JSON.stringify(file)), { balance: data.balance });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.armies['army-route']?.route).toEqual(['taiyuan', 'hedong', 'luoyang']);
      expect(result.state.armies['army-route']?.formation).toBe('wedge');
      expect(result.state.armies['army-route']?.tactics).toEqual(['charge']);
      expect(result.state.armies['army-route']?.duel).toBe(true);
      expect(result.state.armies['army-route']?.siegeOnFailure).toBe(true);
    }
  });

  it('官职与太守随存档往返', () => {
    const appointed: GameState = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, governorId: null }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          li_shimin: { idleMonths: 0, rewardCount: 0, officeId: 'chancellor' }
        }
      }
    };
    const meta = buildSaveMeta(appointed, SUI_617_SCENARIO.id, 60, '');
    const file = serializeSave(appointed, meta, '2026-10-22T08:00:00.000Z');
    const result = deserializeSave(JSON.parse(JSON.stringify(file)), { balance: data.balance });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.personnel.officers['li_shimin']?.officeId).toBe('chancellor');
      expect(result.state.cities['taiyuan']?.governorId).toBeNull();
    }
  });

  it('旧档缺少 personnel 时补空切片并可读', () => {
    const file = JSON.parse(serializeDefault()) as {
      version: number;
      meta: SaveMeta;
      state: Record<string, unknown>;
      checksum: string;
    };
    // 构造真实 v1 旧档形态：包络与 state 版本均为 1，且缺 personnel；由迁移补齐
    delete file.state.personnel;
    file.version = 1;
    file.state.version = 1;
    file.checksum = fnv1a(JSON.stringify({ meta: file.meta, state: file.state }));

    const result = deserializeSave(file, { balance: data.balance });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.personnel).toEqual({ officers: {}, captives: [] });
      expect(Object.isFrozen(result.state.personnel)).toBe(true);
    }
  });

  it('personnel 形状损坏时 fail-closed', () => {
    const file = JSON.parse(serializeDefault()) as {
      meta: SaveMeta;
      state: Record<string, unknown>;
      checksum: string;
    };
    file.state.personnel = { officers: 5, captives: [] };
    file.checksum = fnv1a(JSON.stringify({ meta: file.meta, state: file.state }));

    const result = deserializeSave(file, { balance: data.balance });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
    }
  });
});
