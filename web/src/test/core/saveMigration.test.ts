/**
 * P4-06 存档迁移（core 层）测试。
 *
 * fixture 生成方法（可复现）：
 *   1. 在 web/ 下临时新建脚本 `tmp-gen-v1-fixture.ts`：
 *        npx vite-node tmp-gen-v1-fixture.ts
 *   2. 脚本以 `initGame(validateGameData(public/data/*), SUI_617_SCENARIO, 42)` 为源，
 *      推进 2 个回合（日志非空），删除 P4 新增字段（city.manpower / city.garrisonMix /
 *      city.garrisonQuality / faction.horses / army.quality），把 state.version 置 1、
 *      log 裁剪到 3 条、pendingEvents 清空，再以
 *      `fnv1a(JSON.stringify({ meta, state }))` 重算 checksum 并包络 version: 1，
 *      落盘 `src/test/fixtures/save-v1-p3.json`。
 *   3. 生成后删除临时脚本，不提交。
 * 本文件直接读取该 fixture，不依赖脚本存在。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { armyQuality, cityGarrisonMix, cityGarrisonQuality, troopTotal } from '../../core/battle';
import { manpowerCap } from '../../core/economy';
import { nextFloat } from '../../core/rng';
import {
  buildSaveMeta,
  deserializeSave,
  fnv1a,
  SAVE_VERSION,
  serializeSave,
  type SaveMeta
} from '../../core/save';
import { initGame } from '../../core/state';
import type { Army, GameState } from '../../core/types';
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
const context = { balance: data.balance };

/** 包络的可变视图：测试内改字段后按旧规则重算校验和。 */
interface FileLike {
  format: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  meta: SaveMeta;
  state: Record<string, unknown> & { version: number };
  checksum: string;
}

const FIXTURE_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/save-v1-p3.json'
);

function loadV1Fixture(): FileLike {
  return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as FileLike;
}

/** 由状态造出 JSON 往返后的 v2 包络，模拟真实文件。 */
function makeV2File(state: GameState): FileLike {
  const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 60, '');
  return JSON.parse(
    JSON.stringify(serializeSave(state, meta, '2026-10-27T00:00:00.000Z'))
  ) as FileLike;
}

/** 降级为 v1 形态：内外版本置 1，并按 v1 规则重算校验和。 */
function toV1(file: FileLike): FileLike {
  file.version = 1;
  file.state.version = 1;
  file.checksum = fnv1a(JSON.stringify({ meta: file.meta, state: file.state }));
  return file;
}

function citiesOf(file: FileLike): Record<string, Record<string, unknown>> {
  return file.state.cities as Record<string, Record<string, unknown>>;
}

function factionsOf(file: FileLike): Record<string, Record<string, unknown>> {
  return file.state.factions as Record<string, Record<string, unknown>>;
}

function reChecksum(file: FileLike): void {
  file.checksum = fnv1a(JSON.stringify({ meta: file.meta, state: file.state }));
}

describe('P4-06 新档 v2 往返', () => {
  it('serialize → deserialize 状态与 RNG 同源，读档深冻结', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const [before] = nextFloat(state.rng);
    const file = makeV2File(state);
    expect(file.version).toBe(SAVE_VERSION);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(JSON.stringify(result.state)).toBe(JSON.stringify(state));
    const [after] = nextFloat(result.state.rng);
    expect(after).toBe(before);
    expect(Object.isFrozen(result.state)).toBe(true);
    expect(Object.isFrozen(result.state.cities['taiyuan'])).toBe(true);
  });
});

describe('P4-06 v1 → v2 迁移', () => {
  it('真实 v1/P3 fixture 载入成功，P4 字段回填值与运行时兜底一致', () => {
    const result = deserializeSave(loadV1Fixture(), context);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const state = result.state;
    expect(state.version).toBe(2);

    for (const city of Object.values(state.cities)) {
      expect(city.manpower).toBe(Math.max(0, manpowerCap(city, data.balance) - city.garrison));
      expect(city.garrisonMix).toEqual(cityGarrisonMix(city, data.balance));
      expect(city.garrisonQuality).toEqual(cityGarrisonQuality(city));
    }
    for (const [factionId, faction] of Object.entries(state.factions)) {
      expect(faction.horses).toBe(data.balance.factionTraits?.[factionId]?.initialHorses ?? 0);
    }
    // P3 形态本就含 personnel，迁移不改写其内容
    expect(state.personnel).toBeDefined();
    expect(Object.keys(state.personnel.officers).length).toBeGreaterThan(0);
  });

  it('v1 档缺 personnel 时补空切片', () => {
    const file = loadV1Fixture();
    delete file.state.personnel;
    reChecksum(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.personnel).toEqual({ officers: {}, captives: [] });
    }
  });

  it('v1/P4-04b 形态（字段齐全、版本号仍为 1）载入成功且数值不被改写', () => {
    const file = loadV1Fixture();
    for (const city of Object.values(citiesOf(file))) {
      const garrison = city.garrison as number;
      city.manpower = 777;
      city.garrisonMix = { infantry: garrison, cavalry: 0, archer: 0, navy: 0 };
      city.garrisonQuality = { rookie: garrison, veteran: 0, elite: 0 };
    }
    for (const faction of Object.values(factionsOf(file))) {
      faction.horses = 999;
    }
    toV1(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.version).toBe(2);
    for (const city of Object.values(result.state.cities)) {
      expect(city.manpower).toBe(777);
      expect(city.garrisonMix).toEqual({
        infantry: city.garrison,
        cavalry: 0,
        archer: 0,
        navy: 0
      });
      expect(city.garrisonQuality).toEqual({ rookie: city.garrison, veteran: 0, elite: 0 });
    }
    for (const faction of Object.values(result.state.factions)) {
      expect(faction.horses).toBe(999);
    }
  });

  it('迁移会改动 state 的旧档仍能通过校验和（顺序回归）', () => {
    const file = makeV2File(initGame(data, SUI_617_SCENARIO, 42));
    // 删掉一座城的 manpower，令迁移必然改写 state
    delete citiesOf(file)['taiyuan']?.manpower;
    toV1(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.version).toBe(2);
    const taiyuan = result.state.cities['taiyuan']!;
    expect(taiyuan.manpower).toBe(
      Math.max(0, manpowerCap(taiyuan, data.balance) - taiyuan.garrison)
    );
  });

  it('v1 档缺 army.quality 的军团载入后按 armyQuality 回填', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const army: Army = {
      id: 'army-mig',
      factionId: 'tang',
      leaderId: 'li_shimin',
      deputyIds: [],
      troops: { infantry: 600, cavalry: 300, archer: 100, navy: 0 },
      food: 1000,
      morale: 80,
      training: 60,
      fromCityId: 'taiyuan',
      toCityId: null,
      daysLeft: 0,
      stance: 'defend'
    };
    const withArmy: GameState = { ...state, armies: { 'army-mig': army } };
    const file = toV1(makeV2File(withArmy));

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const loaded = result.state.armies['army-mig']!;
    expect(troopTotal(loaded.troops)).toBe(1000);
    expect(loaded.quality).toEqual(armyQuality(loaded));
    expect(loaded.quality).toEqual({ rookie: 0, veteran: 1000, elite: 0 });
  });
});

describe('P4-06 损坏档拒绝矩阵', () => {
  function v2File(): FileLike {
    return makeV2File(initGame(data, SUI_617_SCENARIO, 42));
  }

  it('内外版本不一致 → corrupt，信息含“存档版本”', () => {
    const file = v2File();
    file.state.version = 1;
    reChecksum(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
      expect(result.kind).toBe('corrupt');
      expect(result.message).toContain('存档版本');
    }
  });

  it('校验和不符 → corrupt', () => {
    const file = v2File();
    file.meta.playtimeSec += 1;

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('corrupt');
      expect(result.message).toContain('校验和');
    }
  });

  it('形状损坏（personnel: 5）→ corrupt', () => {
    const file = v2File();
    file.state.personnel = 5;
    reChecksum(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('corrupt');
      expect(result.message).toContain('形状');
    }
  });

  it('不变式失败（孤立城池）→ corrupt', () => {
    const file = v2File();
    citiesOf(file)['taiyuan']!.factionId = 'ghost';
    reChecksum(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('corrupt');
      expect(result.message).toContain('不变式');
    }
  });

  it('JSON 破损 → corrupt', () => {
    const result = deserializeSave('{ 不是 JSON', context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('corrupt');
      expect(result.message).toContain('JSON');
    }
  });

  it('版本高于当前（3）→ too-new', () => {
    const file = v2File();
    file.version = 3;
    file.state.version = 3;
    reChecksum(file);

    const result = deserializeSave(file, context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_SAVE_VERSION');
      expect(result.kind).toBe('too-new');
      expect(result.message).toContain('高于当前');
    }
  });

  it('版本高于当前且校验和算法已变 → 仍报 too-new 而非损坏', () => {
    const file = v2File();
    file.version = 3;
    file.state.version = 3;
    // 故意不重算校验和：模拟新版本改写校验和规则后的档
    const result = deserializeSave(file, context);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('too-new');
    }
  });
});
