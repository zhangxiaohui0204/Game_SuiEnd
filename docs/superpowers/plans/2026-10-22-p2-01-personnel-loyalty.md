# P2-01 人事与忠诚 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在核心层实现招募、赏赐、忠诚月度结算、低忠诚出走/叛变与俘虏处理，并保持固定种子可复现与旧存档兼容。

**Architecture:** 在 `GameState` 增加独立 `personnel` 切片保存职业动态状态与俘虏；月度结算挂入 `resolveTurn` 的经济之后；五条命令经 `commands` 总线执行，校验与执行共用 plan 函数。所有系数进 `balance.json`，随机数走 `personnel` fork。

**Tech Stack:** TypeScript、Vitest、Zod、现有 `core`/`data` 分层；不新增 UI。

**Spec:** `docs/superpowers/specs/2026-10-22-p2-01-personnel-loyalty-design.md`

---

## 文件结构

| 文件 | 责任 |
| --- | --- |
| `web/src/core/types.ts` | `PersonnelState`、`OfficerCareer`、`Captive`；五条命令与人事事件 |
| `web/src/core/state.ts` | 初始化 career、`assertValid` 人事引用校验 |
| `web/src/core/personnel.ts` | 忠诚拆解、相性/闲置公式、`careerOf`、`rollFork` |
| `web/src/core/personnelSettle.ts` | 月度忠诚结算、出走/叛变 |
| `web/src/core/personnelCommands.ts` | 招募/赏赐/招降/释放/处决、`takeCaptive` |
| `web/src/core/commands/index.ts` | 注册五条命令与 `can` 分支 |
| `web/src/core/turn.ts` | 经济后接入人事结算，返回事件 |
| `web/src/core/save.ts` | `personnel` 形状校验与旧档补空 |
| `web/src/data/schemas.ts` | `BalanceSchema` 新增忠诚/人事系数 |
| `web/public/data/balance.json` | 系数值 |
| `web/src/test/core/personnel.test.ts` | 忠诚拆解 |
| `web/src/test/core/personnelSettle.test.ts` | 月度结算与出走 |
| `web/src/test/core/personnelCommands.test.ts` | 五条命令与俘虏 |
| `web/src/test/core/turn.test.ts` | 流水线接入 |
| `web/src/test/core/save.test.ts` | 新旧档兼容 |
| `web/src/test/data/balance.test.ts` | 新系数字段校验 |

---

### Task 1: 状态模型、初始化与不变式

**Files:**
- Modify: `web/src/core/types.ts`
- Modify: `web/src/core/state.ts`
- Test: `web/src/test/core/state.test.ts`

- [ ] **Step 1: 写失败测试**

在 `state.test.ts` 的 `initGame` describe 中加入：

```ts
it('为每名武将初始化人事职业状态', () => {
  const state = initGame(data, scenario, 42);
  expect(Object.keys(state.personnel.officers)).toHaveLength(10);
  expect(state.personnel.officers['li_shimin']).toEqual({
    idleMonths: 0,
    rewardCount: 0,
    officeId: null
  });
  expect(state.personnel.captives).toEqual([]);
});
```

在 `assertValid` describe 中加入：

```ts
it('拒绝不存在的职业状态引用与负闲置月数', () => {
  const state = initGame(data, scenario, 42);
  const ghost = {
    ...state,
    personnel: {
      ...state.personnel,
      officers: {
        ...state.personnel.officers,
        ghost: { idleMonths: 0, rewardCount: 0, officeId: null }
      }
    }
  };
  expect(() => assertValid(ghost)).toThrow(/ghost/);

  const negative = {
    ...state,
    personnel: {
      ...state.personnel,
      officers: {
        ...state.personnel.officers,
        li_shimin: { idleMonths: -1, rewardCount: 0, officeId: null }
      }
    }
  };
  expect(() => assertValid(negative)).toThrow(/idleMonths/);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/core/state.test.ts`

Expected: FAIL，`state.personnel` 不存在。

- [ ] **Step 3: 扩展类型**

在 `types.ts` 的 `GameState` 前加入：

```ts
// ---------- 人事动态状态（P2-01） ----------

export interface OfficerCareer {
  idleMonths: number;
  rewardCount: number;
  officeId: string | null;
}

export interface Captive {
  officerId: string;
  holderFactionId: string;
  cityId: string;
  originalFactionId: string | null;
  capturedAt: GameDate;
}

export interface PersonnelState {
  officers: Record<string, OfficerCareer>;
  captives: Captive[];
}
```

在 `GameState` 中加入字段：

```ts
  personnel: PersonnelState;
```

在 `DomainEvent` 中加入：

```ts
  | { type: 'officer.recruited'; officerId: string; factionId: string }
  | { type: 'officer.left'; officerId: string; factionId: string }
  | { type: 'officer.betrayed'; officerId: string; factionId: string }
  | { type: 'officer.released'; officerId: string; factionId: string }
  | { type: 'officer.executed'; officerId: string; factionId: string }
```

在 `Command` 中加入：

```ts
  | { type: 'personnel.recruit'; officerId: string; cityId: string; gold: number }
  | { type: 'personnel.reward'; officerId: string; cityId: string }
  | { type: 'personnel.persuade'; officerId: string; cityId: string; gold: number }
  | { type: 'personnel.release'; officerId: string }
  | { type: 'personnel.execute'; officerId: string }
```

- [ ] **Step 4: 初始化 career**

在 `state.ts` 的 `initGame` 中，`officers` 建立后加入：

```ts
  const careers = Object.fromEntries(
    Object.keys(officers).map((officerId) => [
      officerId,
      { idleMonths: 0, rewardCount: 0, officeId: null }
    ])
  );
```

在 `state` 对象中加入：

```ts
    personnel: { officers: careers, captives: [] },
```

- [ ] **Step 5: 增加不变式校验**

在 `assertValid` 的 `rng` 校验之前加入：

```ts
  const personnel = state.personnel;
  if (personnel === undefined || personnel === null) {
    errors.push('personnel 缺失');
  } else {
    for (const [officerId, career] of Object.entries(personnel.officers)) {
      if (!officerIds.has(officerId)) {
        errors.push(`personnel.officers 引用了不存在的武将 "${officerId}"`);
      }
      if (!Number.isInteger(career.idleMonths) || career.idleMonths < 0) {
        errors.push(`武将 "${officerId}" 的 idleMonths 必须是非负整数`);
      }
      if (!Number.isInteger(career.rewardCount) || career.rewardCount < 0) {
        errors.push(`武将 "${officerId}" 的 rewardCount 必须是非负整数`);
      }
      if (career.officeId !== null && typeof career.officeId !== 'string') {
        errors.push(`武将 "${officerId}" 的 officeId 必须是字符串或 null`);
      }
    }

    const captiveIds = new Set<string>();
    for (const captive of personnel.captives) {
      if (captiveIds.has(captive.officerId)) {
        errors.push(`武将 "${captive.officerId}" 重复成为俘虏`);
      }
      captiveIds.add(captive.officerId);
      const captiveOfficer = state.officers[captive.officerId];
      if (captiveOfficer === undefined || !captiveOfficer.alive) {
        errors.push(`俘虏 "${captive.officerId}" 必须是存活武将`);
      } else {
        if (captiveOfficer.factionId !== null) {
          errors.push(`俘虏 "${captive.officerId}" 不能同时归属势力`);
        }
        if (captiveOfficer.cityId !== captive.cityId) {
          errors.push(`俘虏 "${captive.officerId}" 的所在城与俘虏记录不一致`);
        }
        for (const faction of Object.values(state.factions)) {
          if (faction.rulerId === captive.officerId) {
            errors.push(`君主 "${captive.officerId}" 不能成为俘虏`);
          }
        }
      }
      if (state.factions[captive.holderFactionId] === undefined) {
        errors.push(`俘虏 "${captive.officerId}" 的扣留势力不存在`);
      }
      if (state.cities[captive.cityId] === undefined) {
        errors.push(`俘虏 "${captive.officerId}" 的所在城不存在`);
      }
      for (const army of Object.values(state.armies)) {
        if (army.leaderId === captive.officerId || army.deputyIds.includes(captive.officerId)) {
          errors.push(`俘虏 "${captive.officerId}" 不能在军团任职`);
        }
      }
    }
  }
```

- [ ] **Step 6: 运行测试**

Run: `cd web && npx vitest run src/test/core/state.test.ts`

Expected: PASS。

- [ ] **Step 7: 检查点**

Run: `cd web && npm run typecheck`

Expected: PASS。暂不提交，等待用户统一授权。

---

### Task 2: balance 系数

**Files:**
- Modify: `web/src/data/schemas.ts`
- Modify: `web/public/data/balance.json`
- Test: `web/src/test/data/balance.test.ts`（新建）

- [ ] **Step 1: 写失败测试**

新建 `web/src/test/data/balance.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { BalanceSchema } from '../../data/schemas';
import balanceJson from '../../../public/data/balance.json';

describe('balance 人事系数', () => {
  it('通过 schema 校验并包含 P2-01 字段', () => {
    const balance = BalanceSchema.parse(balanceJson);

    expect(balance.loyalty.affinityRange).toBe(4);
    expect(balance.loyalty.leaveThreshold).toBe(30);
    expect(balance.loyalty.betrayThreshold).toBe(15);
    expect(balance.loyalty.idleMonthsMax).toBe(12);
    expect(balance.personnel.recruit.baseChance).toBe(0.2);
    expect(balance.personnel.recruit.maxGold).toBe(1000);
    expect(balance.personnel.reward.goldCost).toBe(200);
    expect(balance.personnel.persuade.successMax).toBe(0.9);
    expect(balance.personnel.releasePrestige).toBe(3);
    expect(balance.personnel.executePrestige).toBe(-5);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/data/balance.test.ts`

Expected: FAIL，缺少字段或 `personnel`。

- [ ] **Step 3: 扩展 BalanceSchema**

在 `schemas.ts` 的 `loyalty` 对象中加入：

```ts
      affinityRange: z.number().min(0).max(10),
      affinityGapMax: z.number().positive(),
      leaveThreshold: z.number().min(0).max(100),
      betrayThreshold: z.number().min(0).max(100),
      leaveScale: z.number().positive(),
      leaveMinChance: z.number().min(0).max(1),
      leaveMaxChance: z.number().min(0).max(1),
      idleMonthsMax: z.number().int().positive(),
      persuadeFailLoyalty: z.number().min(0)
```

在 `loyalty` 之后加入 `personnel`：

```ts
  personnel: z.object({
    recruit: z.object({
      baseChance: z.number().min(0).max(1),
      charmWeight: z.number().min(0),
      prestigeWeight: z.number().min(0),
      goldWeight: z.number().min(0),
      affinityWeight: z.number().min(0),
      minGold: z.number().int().positive(),
      maxGold: z.number().int().positive(),
      fameThreshold: z.number().int().min(1).max(100),
      prestigeGate: z.number().min(0).max(100),
      successMin: z.number().min(0).max(1),
      successMax: z.number().min(0).max(1)
    }),
    reward: z.object({
      goldCost: z.number().int().positive(),
      baseGain: z.number().int().positive(),
      decayPerUse: z.number().int().min(0),
      minGain: z.number().int().positive()
    }),
    persuade: z.object({
      baseChance: z.number().min(0).max(1),
      loyaltyWeight: z.number().min(0),
      affinityWeight: z.number().min(0),
      goldWeight: z.number().min(0),
      minGold: z.number().int().positive(),
      maxGold: z.number().int().positive(),
      successMin: z.number().min(0).max(1),
      successMax: z.number().min(0).max(1)
    }),
    releasePrestige: z.number().min(-100).max(100),
    executePrestige: z.number().min(-100).max(100)
  }),
```

- [ ] **Step 4: 更新 balance.json**

把 `loyalty` 对象替换为：

```json
  "loyalty": {
    "regressionBase": 50,
    "regressionRate": 0.05,
    "officeBonusMax": 8,
    "salaryPenalty": 5,
    "charmDivisor": 25,
    "prestigeDivisor": 30,
    "idlePenaltyMax": 10,
    "affinityRange": 4,
    "affinityGapMax": 75,
    "leaveThreshold": 30,
    "betrayThreshold": 15,
    "leaveScale": 0.01,
    "leaveMinChance": 0.01,
    "leaveMaxChance": 0.5,
    "idleMonthsMax": 12,
    "persuadeFailLoyalty": 2
  },
  "personnel": {
    "recruit": {
      "baseChance": 0.2,
      "charmWeight": 0.3,
      "prestigeWeight": 0.25,
      "goldWeight": 0.2,
      "affinityWeight": 0.15,
      "minGold": 100,
      "maxGold": 1000,
      "fameThreshold": 85,
      "prestigeGate": 60,
      "successMin": 0.05,
      "successMax": 0.95
    },
    "reward": {
      "goldCost": 200,
      "baseGain": 12,
      "decayPerUse": 3,
      "minGain": 4
    },
    "persuade": {
      "baseChance": 0.2,
      "loyaltyWeight": 0.3,
      "affinityWeight": 0.2,
      "goldWeight": 0.2,
      "minGold": 100,
      "maxGold": 1000,
      "successMin": 0.05,
      "successMax": 0.9
    },
    "releasePrestige": 3,
    "executePrestige": -5
  },
```

- [ ] **Step 5: 运行测试与全量数据测试**

Run: `cd web && npx vitest run src/test/data/balance.test.ts src/test/data/loader.test.ts src/test/data/schemas.test.ts`

Expected: PASS。

- [ ] **Step 6: 检查点**

Run: `cd web && npm run typecheck`

Expected: PASS。

---

### Task 3: 存档兼容

**Files:**
- Modify: `web/src/core/save.ts`
- Test: `web/src/test/core/save.test.ts`

- [ ] **Step 1: 写失败测试**

在 `save.test.ts` 末尾加入：

```ts
it('旧档缺少 personnel 时补空切片并可读', () => {
  const file = JSON.parse(serializeDefault()) as {
    meta: SaveMeta;
    state: Record<string, unknown>;
    checksum: string;
  };
  delete file.state.personnel;
  file.checksum = fnv1a(JSON.stringify({ meta: file.meta, state: file.state }));

  const result = deserializeSave(file);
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

  const result = deserializeSave(file);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.code).toBe('E_SAVE_VERSION');
  }
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/core/save.test.ts`

Expected: FAIL，`personnel` 缺失时 assertValid 报错或形状未校验。

- [ ] **Step 3: 增加形状校验**

在 `save.ts` 的 `isLogEntry` 之后加入：

```ts
function isOfficerCareer(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.idleMonths === 'number' &&
    Number.isInteger(value.idleMonths) &&
    value.idleMonths >= 0 &&
    typeof value.rewardCount === 'number' &&
    Number.isInteger(value.rewardCount) &&
    value.rewardCount >= 0 &&
    (value.officeId === null || typeof value.officeId === 'string')
  );
}

function isCaptive(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.officerId === 'string' &&
    typeof value.holderFactionId === 'string' &&
    typeof value.cityId === 'string' &&
    (value.originalFactionId === null || typeof value.originalFactionId === 'string') &&
    isGameDate(value.capturedAt)
  );
}

function isPersonnelState(value: unknown): boolean {
  return (
    isRecord(value) &&
    isStringRecord(value.officers) &&
    Object.values(value.officers).every(isOfficerCareer) &&
    Array.isArray(value.captives) &&
    value.captives.every(isCaptive)
  );
}
```

在 `validateStateShape` 的 `return true` 前加入：

```ts
  if (state.personnel !== undefined && !isPersonnelState(state.personnel)) {
    return false;
  }
```

- [ ] **Step 4: 旧档补空**

在 `save.ts` 的 `fail` 函数之后加入：

```ts
/** 旧档没有 personnel 字段；checksum 校验通过后补空切片，再走不变式校验。 */
function withPersonnel(state: GameState): GameState {
  if (state.personnel !== undefined) {
    return state;
  }
  return { ...state, personnel: { officers: {}, captives: [] } };
}
```

把 `deserializeSave` 末尾替换为：

```ts
  const normalized = withPersonnel(current.state as GameState);
  try {
    assertValid(normalized);
  } catch (error) {
    return fail(`存档未通过不变式校验：${error instanceof Error ? error.message : String(error)}`);
  }

  return { ok: true, state: deepFreeze(normalized) };
```

- [ ] **Step 5: 运行存档测试**

Run: `cd web && npx vitest run src/test/core/save.test.ts`

Expected: PASS。

- [ ] **Step 6: 检查点**

Run: `cd web && npm run typecheck`

Expected: PASS。

---

### Task 4: 忠诚拆解

**Files:**
- Modify: `web/src/core/personnel.ts`
- Test: `web/src/test/core/personnel.test.ts`

- [ ] **Step 1: 更新失败测试**

把 `personnel.test.ts` 中文静用例改为：

```ts
it('刘文静的忠诚分项包含相性与闲置', () => {
  const breakdown = explainLoyalty(state, 'liu_wenjing', data.balance);

  expect(breakdown).not.toBeNull();
  if (breakdown === null) {
    return;
  }

  expect(breakdown.current).toBe(90);
  expect(breakdown.factors.find((factor) => factor.key === 'regression')?.value).toBe(-2);
  expect(breakdown.factors.find((factor) => factor.key === 'charm')?.value).toBe(3.6);
  expect(breakdown.factors.find((factor) => factor.key === 'affinity')?.value).toBe(3.7);
  expect(breakdown.factors.find((factor) => factor.key === 'prestige')?.value).toBe(1.8);
  expect(breakdown.factors.find((factor) => factor.key === 'idle')?.value).toBe(0);
  expect(breakdown.availableTotal).toBe(7.1);
  expect(breakdown.pendingCount).toBe(3);
});

it('闲置月数会计入拆解', () => {
  const idleState = {
    ...state,
    personnel: {
      ...state.personnel,
      officers: {
        ...state.personnel.officers,
        liu_wenjing: { idleMonths: 3, rewardCount: 0, officeId: null }
      }
    }
  };
  const breakdown = explainLoyalty(idleState, 'liu_wenjing', data.balance);
  expect(breakdown?.factors.find((factor) => factor.key === 'idle')?.value).toBe(-3);
});
```

把 `pending` 断言改为：

```ts
const pending = breakdown.factors.filter((factor) => !factor.available);
expect(pending.map((factor) => factor.key)).toEqual(['office', 'salary', 'battle']);
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/core/personnel.test.ts`

Expected: FAIL，相性/闲置仍为 null，`pendingCount` 仍为 5。

- [ ] **Step 3: 添加共享公式**

在 `personnel.ts` 顶部导入：

```ts
import { fork, nextFloat } from './rng';
import type { GameState, OfficerCareer, Rng } from './types';
```

在 `round1` 之后加入：

```ts
/** 相性环形距离：0..75。 */
export function affinityGap(a: number, b: number): number {
  const diff = Math.abs(a - b);
  return Math.min(diff, 150 - diff);
}

/** 取武将职业状态；旧档或新增武将没有记录时返回默认值。 */
export function careerOf(state: GameState, officerId: string): OfficerCareer {
  return (
    state.personnel.officers[officerId] ?? {
      idleMonths: 0,
      rewardCount: 0,
      officeId: null
    }
  );
}

/** 月份戳：用于同月一次限制。 */
export function monthStamp(date: GameState['date']): number {
  return date.year * 100 + date.month;
}

/**
 * 从独立 fork 取一个 [0,1) 随机数，并把 fork 计数器写回主 rng。
 * 不消耗主 rng.counter，保证固定种子回放稳定。
 */
export function rollFork(rng: Rng, label: string): [number, Rng] {
  const forked = fork(rng, label);
  const [value, advanced] = nextFloat(forked);
  return [value, { ...rng, forks: { ...rng.forks, [label]: advanced.counter } }];
}
```

- [ ] **Step 4: 扩展 explainLoyalty**

把 `const factors` 中的 `office`、`affinity`、`idle` 替换为：

```ts
    { key: 'office', label: '官职加成', value: null, available: false },
    { key: 'salary', label: '俸禄', value: null, available: false },
    {
      key: 'charm',
      label: '君主魅力',
      value: ruler === undefined ? null : round1(ruler.stats.charm / balance.loyalty.charmDivisor),
      available: ruler !== undefined
    },
    {
      key: 'affinity',
      label: '相性',
      value:
        ruler === undefined
          ? null
          : round1(
              balance.loyalty.affinityRange *
                (1 - (2 * affinityGap(officer.affinity, ruler.affinity)) / balance.loyalty.affinityGapMax)
            ),
      available: ruler !== undefined
    },
    {
      key: 'prestige',
      label: '势力声望',
      value:
        faction === undefined ? null : round1(faction.prestige / balance.loyalty.prestigeDivisor),
      available: faction !== undefined
    },
    {
      key: 'idle',
      label: '闲置惩罚',
      value: round1(-Math.min(careerOf(state, officerId).idleMonths, balance.loyalty.idlePenaltyMax)),
      available: true
    },
    { key: 'battle', label: '战败/离间', value: null, available: false }
```

- [ ] **Step 5: 运行测试**

Run: `cd web && npx vitest run src/test/core/personnel.test.ts src/test/app/PersonnelPanel.test.tsx`

Expected: PASS（面板仍能找到“P2 接入”）。

- [ ] **Step 6: 检查点**

Run: `cd web && npm run typecheck && npm run lint`

Expected: PASS。

---

### Task 5: 月度结算与流水线

**Files:**
- Create: `web/src/core/personnelSettle.ts`
- Modify: `web/src/core/turn.ts`
- Modify: `web/src/core/commands/index.ts`
- Test: `web/src/test/core/personnelSettle.test.ts`（新建）
- Test: `web/src/test/core/turn.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `web/src/test/core/personnelSettle.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { settlePersonnel } from '../../core/personnelSettle';
import { initGame } from '../../core/state';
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

describe('personnel.settle', () => {
  it('太守忠诚按公式变化', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = settlePersonnel(state, data.balance);

    expect(result.state.officers['liu_wenjing']?.loyalty).toBe(97);
    expect(result.state.personnel.officers['liu_wenjing']).toEqual({
      idleMonths: 0,
      rewardCount: 0,
      officeId: null
    });
    expect(result.events).toEqual([]);
  });

  it('闲置月数累计并产生惩罚', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const idleState = {
      ...state,
      cities: {
        ...state.cities,
        hedong: { ...state.cities['hedong']!, governorId: null }
      }
    };
    const result = settlePersonnel(idleState, data.balance);

    expect(result.state.personnel.officers['liu_wenjing']?.idleMonths).toBe(1);
    expect(result.state.officers['liu_wenjing']?.loyalty).toBe(96);
  });

  it('低忠诚武将会出走，且同 seed 可复现', () => {
    const base = initGame(data, SUI_617_SCENARIO, 42);
    const low = {
      ...base,
      cities: {
        ...base.cities,
        mingzhou: { ...base.cities['mingzhou']!, governorId: null }
      },
      officers: {
        ...base.officers,
        liu_heita: { ...base.officers['liu_heita']!, loyalty: 0 }
      }
    };

    const a = settlePersonnel({ ...low, rng: { seed: 3, counter: 0, forks: {} } }, data.balance);
    const b = settlePersonnel({ ...low, rng: { seed: 3, counter: 0, forks: {} } }, data.balance);

    expect(a.events[0]?.type).toBe('officer.betrayed');
    expect(a.state.officers['liu_heita']?.factionId).toBeNull();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
```

在 `turn.test.ts` 加入：

```ts
it('月度结算会执行人事忠诚变化', () => {
  const next = endTurn(initGame(data, scenario, 42), data.balance);
  expect(next.officers['liu_wenjing']?.loyalty).toBe(97);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/core/personnelSettle.test.ts src/test/core/turn.test.ts`

Expected: FAIL，`personnelSettle` 不存在。

- [ ] **Step 3: 实现月度结算**

新建 `web/src/core/personnelSettle.ts`：

```ts
/**
 * 人事月度结算（P2-01）：忠诚、闲置、低忠诚出走/叛变。
 * 随机数只从 personnel fork 派生；遍历顺序固定，固定种子可复现。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import { affinityGap, careerOf, rollFork } from './personnel';
import type { DomainEvent, GameState } from './types';

export interface PersonnelSettlement {
  state: GameState;
  events: DomainEvent[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function settlePersonnel(state: GameState, balance: Balance): PersonnelSettlement {
  let cities = state.cities;
  let officers = state.officers;
  let rng = state.rng;
  let log = state.log;
  const careers = { ...state.personnel.officers };
  const events: DomainEvent[] = [];
  let changed = false;

  for (const officerId of Object.keys(officers).sort()) {
    const officer = officers[officerId];
    if (officer === undefined || !officer.alive || officer.factionId === null) {
      continue;
    }
    const faction = state.factions[officer.factionId];
    if (faction === undefined || faction.rulerId === officerId) {
      continue;
    }
    const ruler = officers[faction.rulerId];
    if (ruler === undefined) {
      continue;
    }

    const career = careerOf(state, officerId);
    const inArmy = Object.values(state.armies).some(
      (army) => army.leaderId === officerId || army.deputyIds.includes(officerId)
    );
    const isGovernor = Object.values(cities).some(
      (city) => city.governorId === officerId && city.factionId === faction.id
    );
    const idleMonths =
      isGovernor || inArmy || career.officeId !== null
        ? 0
        : Math.min(career.idleMonths + 1, balance.loyalty.idleMonthsMax);

    const gap = affinityGap(officer.affinity, ruler.affinity);
    const delta = round1(
      (balance.loyalty.regressionBase - officer.loyalty) * balance.loyalty.regressionRate +
        ruler.stats.charm / balance.loyalty.charmDivisor +
        balance.loyalty.affinityRange * (1 - (2 * gap) / balance.loyalty.affinityGapMax) +
        faction.prestige / balance.loyalty.prestigeDivisor -
        Math.min(idleMonths, balance.loyalty.idlePenaltyMax)
    );
    const loyalty = clamp(Math.round(officer.loyalty + delta), 0, 100);
    changed = changed || loyalty !== officer.loyalty;

    let nextOfficer = { ...officer, loyalty };
    let nextCareer = { ...career, idleMonths };

    if (loyalty < balance.loyalty.leaveThreshold && !inArmy) {
      const chance = clamp(
        (balance.loyalty.leaveThreshold - loyalty) * balance.loyalty.leaveScale,
        balance.loyalty.leaveMinChance,
        balance.loyalty.leaveMaxChance
      );
      const [roll, nextRng] = rollFork(rng, `personnel.leave.${officerId}`);
      rng = nextRng;
      if (roll < chance) {
        events.push({
          type: loyalty < balance.loyalty.betrayThreshold ? 'officer.betrayed' : 'officer.left',
          officerId,
          factionId: officer.factionId
        });
        nextOfficer = { ...nextOfficer, factionId: null };
        nextCareer = { ...nextCareer, officeId: null };
        if (isGovernor) {
          cities = Object.fromEntries(
            Object.entries(cities).map(([cityId, city]) => [
              cityId,
              city.governorId === officerId ? { ...city, governorId: null } : city
            ])
          );
        }
        log = appendLog(
          { ...state, log },
          `${officer.name}离开${faction.name}，成为在野`,
          state.date
        );
      }
    }

    officers = { ...officers, [officerId]: nextOfficer };
    careers[officerId] = nextCareer;
  }

  if (!changed) {
    log = appendLog({ ...state, log }, '人事：本月忠诚无变化', state.date);
  }

  return {
    state: {
      ...state,
      cities,
      officers,
      personnel: { ...state.personnel, officers: careers },
      rng,
      log
    },
    events
  };
}
```

- [ ] **Step 4: 接入 turn 流水线**

在 `turn.ts` 导入：

```ts
import { settlePersonnel } from './personnelSettle';
import type { DomainEvent } from './types';
```

把 `TurnResolution` 改为：

```ts
export interface TurnResolution {
  state: GameState;
  reports: BattleReport[];
  eliminatedFactionIds: string[];
  events: DomainEvent[];
}
```

把 `resolveTurn` 中 `nextState` 之前改为：

```ts
  const settled = settlePersonnel({ ...movement.state, cities }, balance);
  const nextState: GameState = { ...settled.state, date: nextDate };
```

返回值改为：

```ts
  return {
    state: {
      ...nextState,
      log: appendLog(settled.state, `${nextDate.year}年${nextDate.month}月结算完成`, nextDate)
    },
    reports: movement.reports,
    eliminatedFactionIds: movement.eliminatedFactionIds,
    events: settled.events
  };
```

- [ ] **Step 5: 命令层转发人事事件**

在 `commands/index.ts` 的 `turn.end` handler 里，把：

```ts
  const events: DomainEvent[] = [{ type: 'turn.ended', date: turn.state.date }];
```

改为：

```ts
  const events: DomainEvent[] = [
    { type: 'turn.ended', date: turn.state.date },
    ...turn.events
  ];
```

- [ ] **Step 6: 运行测试**

Run: `cd web && npx vitest run src/test/core/personnelSettle.test.ts src/test/core/turn.test.ts src/test/core/commands.test.ts`

Expected: PASS。

- [ ] **Step 7: 检查点**

Run: `cd web && npm run typecheck`

Expected: PASS。

---

### Task 6: 招募与赏赐

**Files:**
- Create: `web/src/core/personnelCommands.ts`
- Modify: `web/src/core/commands/index.ts`
- Test: `web/src/test/core/personnelCommands.test.ts`（新建）

- [ ] **Step 1: 写失败测试**

新建 `web/src/test/core/personnelCommands.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { execute } from '../../core/commands';
import { recruitChance } from '../../core/personnelCommands';
import { initGame } from '../../core/state';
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

function ctx(actorFactionId = 'tang', balance = data.balance) {
  return { actorFactionId, balance };
}

/** 固定招募成功率，避免测试依赖随机种子。 */
function forcedRecruit(min: number, max: number) {
  return {
    ...data.balance,
    personnel: {
      ...data.balance.personnel,
      recruit: {
        ...data.balance.personnel.recruit,
        successMin: min,
        successMax: max
      }
    }
  };
}

function stateWithPrestige(prestige = 60) {
  const state = initGame(data, SUI_617_SCENARIO, 42);
  return {
    ...state,
    factions: {
      ...state.factions,
      tang: { ...state.factions['tang']!, prestige }
    }
  };
}

describe('personnel.recruit', () => {
  it('招募成功率由魅力/声望/礼金/相性组成', () => {
    const state = stateWithPrestige();
    const chance = recruitChance(state, 'tang', 'li_jing', 1000, data.balance);
    expect(chance).not.toBeNull();
    if (chance !== null) {
      expect(chance).toBeGreaterThan(0.9);
      expect(chance).toBeLessThanOrEqual(0.95);
    }
  });

  it('声望不足时拒绝招募名将', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx()
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_PREREQUISITE');
    }
  });

  it('成功招募扣金、入城并写事件', () => {
    const state = stateWithPrestige();
    const result = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', forcedRecruit(1, 1))
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 1000);
      expect(result.state.officers['li_jing']?.factionId).toBe('tang');
      expect(result.state.officers['li_jing']?.cityId).toBe('taiyuan');
      expect(result.events[0]?.type).toBe('officer.recruited');
      expect(result.state.flags['personnel.attempt.li_jing']).toBe(61701);
    }
  });

  it('招募失败仍扣金且不加入势力', () => {
    const state = stateWithPrestige();
    const result = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', forcedRecruit(0, 0))
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 1000);
      expect(result.state.officers['li_jing']?.factionId).toBeNull();
      expect(result.events).toEqual([]);
    }
  });

  it('同月重复招募被拦截', () => {
    const state = stateWithPrestige();
    const balance = forcedRecruit(0, 0);
    const after = execute(
      state,
      { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
      ctx('tang', balance)
    );
    expect(after.ok).toBe(true);
    if (after.ok) {
      const again = execute(
        after.state,
        { type: 'personnel.recruit', officerId: 'li_jing', cityId: 'taiyuan', gold: 1000 },
        ctx('tang', balance)
      );
      expect(again.ok).toBe(false);
      if (!again.ok) {
        expect(again.code).toBe('E_ALREADY_ACTED');
      }
    }
  });
});

describe('personnel.reward', () => {
  it('扣金并提升忠诚，月内不可重复', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = execute(
      state,
      { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 200);
      expect(result.state.officers['liu_wenjing']?.loyalty).toBe(100);
      expect(result.state.personnel.officers['liu_wenjing']?.rewardCount).toBe(1);

      const again = execute(
        result.state,
        { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
        ctx()
      );
      expect(again.ok).toBe(false);
      if (!again.ok) {
        expect(again.code).toBe('E_ALREADY_ACTED');
      }
    }
  });

  it('金不足时拒绝', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const poor = {
      ...state,
      cities: {
        ...state.cities,
        taiyuan: { ...state.cities['taiyuan']!, gold: 0 }
      }
    };
    const result = execute(
      poor,
      { type: 'personnel.reward', officerId: 'liu_wenjing', cityId: 'taiyuan' },
      ctx()
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NO_RESOURCE');
    }
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/core/personnelCommands.test.ts`

Expected: FAIL，模块与命令不存在。

- [ ] **Step 3: 实现招募与赏赐**

新建 `web/src/core/personnelCommands.ts`：

```ts
/**
 * 人事命令（P2-01）：招募、赏赐、俘虏处理。
 * 校验与执行共用 plan 函数；成功才替换状态，失败不改状态。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import { affinityGap, careerOf, monthStamp, rollFork } from './personnel';
import type { City, CommandResult, ErrorCode, GameState, Officer } from './types';

type Failure = { ok: false; code: ErrorCode; message: string };

function fail(code: ErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function affinityFit(officer: Officer, ruler: Officer, balance: Balance): number {
  return 1 - affinityGap(officer.affinity, ruler.affinity) / balance.loyalty.affinityGapMax;
}

function joinedLoyalty(fit: number): number {
  return clamp(Math.round(45 + fit * 15), 40, 60);
}

export function recruitChance(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  gold: number,
  balance: Balance
): number | null {
  const officer = state.officers[officerId];
  const faction = state.factions[actorFactionId];
  if (officer === undefined || faction === undefined) {
    return null;
  }
  const ruler = state.officers[faction.rulerId];
  if (ruler === undefined) {
    return null;
  }
  const fit = affinityFit(officer, ruler, balance);
  const raw =
    balance.personnel.recruit.baseChance +
    (ruler.stats.charm / 100) * balance.personnel.recruit.charmWeight +
    (faction.prestige / 100) * balance.personnel.recruit.prestigeWeight +
    (gold / balance.personnel.recruit.maxGold) * balance.personnel.recruit.goldWeight +
    fit * balance.personnel.recruit.affinityWeight;
  return clamp(raw, balance.personnel.recruit.successMin, balance.personnel.recruit.successMax);
}

interface RecruitPlan {
  ok: true;
  officer: Officer;
  city: City;
  chance: number;
}

export function planRecruit(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): RecruitPlan | Failure {
  const officer = state.officers[request.officerId];
  if (officer === undefined || !officer.alive || officer.factionId !== null || officer.cityId === null) {
    return fail('E_INVALID_TARGET', '目标不是可招募的在野武将');
  }
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (
    !Number.isInteger(request.gold) ||
    request.gold < balance.personnel.recruit.minGold ||
    request.gold > balance.personnel.recruit.maxGold
  ) {
    return fail('E_NO_RESOURCE', '礼金不在允许范围内');
  }
  if (city.gold < request.gold) {
    return fail('E_NO_RESOURCE', `${city.name}金不足`);
  }
  if (state.flags[`personnel.attempt.${request.officerId}`] === monthStamp(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已尝试招募该武将');
  }
  const faction = state.factions[actorFactionId];
  if (faction === undefined) {
    return fail('E_INVALID_TARGET', '势力不存在');
  }
  const fame = Math.max(...Object.values(officer.stats));
  if (fame >= balance.personnel.recruit.fameThreshold && faction.prestige < balance.personnel.recruit.prestigeGate) {
    return fail('E_PREREQUISITE', `${officer.name}名望过高，当前声望不足`);
  }
  const chance = recruitChance(state, actorFactionId, request.officerId, request.gold, balance);
  if (chance === null) {
    return fail('E_INVALID_TARGET', '缺少君主或势力');
  }
  return { ok: true, officer, city, chance };
}

export function recruit(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): CommandResult {
  const plan = planRecruit(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, city, chance } = plan;
  const [roll, rng] = rollFork(state.rng, `personnel.recruit.${officer.id}`);
  const success = roll < chance;
  const faction = state.factions[actorFactionId]!;
  const ruler = state.officers[faction.rulerId]!;
  const loyalty = joinedLoyalty(affinityFit(officer, ruler, balance));
  const officers = success
    ? {
        ...state.officers,
        [officer.id]: {
          ...officer,
          factionId: actorFactionId,
          cityId: city.id,
          loyalty
        }
      }
    : state.officers;

  return {
    ok: true,
    state: {
      ...state,
      rng,
      officers,
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - request.gold }
      },
      flags: {
        ...state.flags,
        [`personnel.attempt.${officer.id}`]: monthStamp(state.date)
      },
      log: appendLog(
        state,
        success
          ? `${officer.name}应募加入${faction.name}`
          : `${officer.name}拒绝${faction.name}的招募`,
        state.date
      )
    },
    events: success ? [{ type: 'officer.recruited', officerId: officer.id, factionId: actorFactionId }] : []
  };
}

interface RewardPlan {
  ok: true;
  officer: Officer;
  city: City;
  gain: number;
}

export function planReward(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string },
  balance: Balance
): RewardPlan | Failure {
  const officer = state.officers[request.officerId];
  if (officer === undefined || !officer.alive || officer.factionId !== actorFactionId) {
    return fail('E_INVALID_TARGET', '目标不是本势力存活武将');
  }
  if (state.personnel.captives.some((captive) => captive.officerId === officer.id)) {
    return fail('E_PREREQUISITE', '俘虏不能直接赏赐');
  }
  const city = state.cities[request.cityId];
  if (city === undefined) {
    return fail('E_INVALID_TARGET', `城池不存在：${request.cityId}`);
  }
  if (city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', `${city.name}不属于当前势力`);
  }
  if (city.gold < balance.personnel.reward.goldCost) {
    return fail('E_NO_RESOURCE', `${city.name}金不足`);
  }
  if (state.flags[`personnel.rewarded.${officer.id}`] === monthStamp(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已赏赐该武将');
  }
  const gain = Math.max(
    balance.personnel.reward.minGain,
    balance.personnel.reward.baseGain -
      careerOf(state, officer.id).rewardCount * balance.personnel.reward.decayPerUse
  );
  return { ok: true, officer, city, gain };
}

export function reward(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string },
  balance: Balance
): CommandResult {
  const plan = planReward(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, city, gain } = plan;
  const career = careerOf(state, officer.id);
  return {
    ok: true,
    state: {
      ...state,
      officers: {
        ...state.officers,
        [officer.id]: { ...officer, loyalty: Math.min(100, officer.loyalty + gain) }
      },
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - balance.personnel.reward.goldCost }
      },
      personnel: {
        ...state.personnel,
        officers: {
          ...state.personnel.officers,
          [officer.id]: { ...career, rewardCount: career.rewardCount + 1 }
        }
      },
      flags: {
        ...state.flags,
        [`personnel.rewarded.${officer.id}`]: monthStamp(state.date)
      },
      log: appendLog(state, `${officer.name}受赏，忠诚 +${gain}`, state.date)
    },
    events: []
  };
}
```

- [ ] **Step 4: 注册命令**

在 `commands/index.ts` 顶部导入：

```ts
import { planRecruit, planReward, recruit, reward } from '../personnelCommands';
```

在 `turn.end` 注册之后加入：

```ts
register('personnel.recruit', (state, command, ctx) =>
  recruit(state, ctx.actorFactionId, command, ctx.balance)
);

register('personnel.reward', (state, command, ctx) =>
  reward(state, ctx.actorFactionId, command, ctx.balance)
);
```

在 `can` 的 `switch` 中加入：

```ts
    case 'personnel.recruit': {
      const plan = planRecruit(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.reward': {
      const plan = planReward(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
```

- [ ] **Step 5: 运行测试**

Run: `cd web && npx vitest run src/test/core/personnelCommands.test.ts src/test/core/commands.test.ts`

Expected: PASS。

- [ ] **Step 6: 检查点**

Run: `cd web && npm run typecheck && npm run lint`

Expected: PASS。

---

### Task 7: 俘虏处理

**Files:**
- Modify: `web/src/core/personnelCommands.ts`
- Modify: `web/src/core/commands/index.ts`
- Test: `web/src/test/core/personnelCommands.test.ts`

- [ ] **Step 1: 写失败测试**

在 `personnelCommands.test.ts` 追加：

```ts
describe('俘虏处理', () => {
  function captiveState() {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    return takeCaptive(state, 'duan_da', 'tang', 'luoyang', 'zheng');
  }

  it('登记俘虏会清空势力与太守', () => {
    const state = captiveState();
    expect(state.officers['duan_da']?.factionId).toBeNull();
    expect(state.officers['duan_da']?.cityId).toBe('luoyang');
    expect(state.personnel.captives).toHaveLength(1);
    expect(state.cities['luoyang']?.governorId).toBeNull();
  });

  it('招降成功加入付款城', () => {
    const result = execute(
      captiveState(),
      { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'taiyuan', gold: 1000 },
      { actorFactionId: 'tang', balance: { ...data.balance, personnel: { ...data.balance.personnel, persuade: { ...data.balance.personnel.persuade, successMin: 1, successMax: 1 } } } }
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBe('tang');
      expect(result.state.officers['duan_da']?.cityId).toBe('taiyuan');
      expect(result.state.personnel.captives).toEqual([]);
      expect(result.events[0]?.type).toBe('officer.recruited');
    }
  });

  it('招降失败仍扣金、忠诚下降且继续扣留', () => {
    const state = captiveState();
    const balance = {
      ...data.balance,
      personnel: {
        ...data.balance.personnel,
        persuade: { ...data.balance.personnel.persuade, successMin: 0, successMax: 0 }
      }
    };
    const result = execute(
      state,
      { type: 'personnel.persuade', officerId: 'duan_da', cityId: 'taiyuan', gold: 500 },
      ctx('tang', balance)
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBeNull();
      expect(result.state.officers['duan_da']?.loyalty).toBe(83);
      expect(result.state.personnel.captives).toHaveLength(1);
      expect(result.state.cities['taiyuan']?.gold).toBe(state.cities['taiyuan']!.gold - 500);
    }
  });

  it('非扣留势力不能处理俘虏', () => {
    const result = execute(
      captiveState(),
      { type: 'personnel.release', officerId: 'duan_da' },
      ctx('xia')
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E_NOT_OWNER');
    }
  });

  it('释放回原势力并提升声望', () => {
    const state = captiveState();
    const result = execute(
      state,
      { type: 'personnel.release', officerId: 'duan_da' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.factionId).toBe('zheng');
      expect(result.state.officers['duan_da']?.cityId).toBe('luoyang');
      expect(result.state.factions['tang']?.prestige).toBe(state.factions['tang']!.prestige + 3);
      expect(result.events[0]?.type).toBe('officer.released');
    }
  });

  it('处决后武将被标记死亡', () => {
    const state = captiveState();
    const result = execute(
      state,
      { type: 'personnel.execute', officerId: 'duan_da' },
      ctx()
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.officers['duan_da']?.alive).toBe(false);
      expect(result.state.officers['duan_da']?.cityId).toBeNull();
      expect(result.state.factions['tang']?.prestige).toBe(state.factions['tang']!.prestige - 5);
      expect(result.events[0]?.type).toBe('officer.executed');
    }
  });
});
```

在文件顶部导入补充：

```ts
import { takeCaptive } from '../../core/personnelCommands';
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && npx vitest run src/test/core/personnelCommands.test.ts`

Expected: FAIL，`takeCaptive` 与俘虏命令不存在。

- [ ] **Step 3: 实现俘虏函数**

先把 `personnelCommands.ts` 的 type import 改为：

```ts
import type { Captive, City, CommandResult, ErrorCode, GameState, Officer } from './types';
```

再在文件末尾加入：

```ts
export function takeCaptive(
  state: GameState,
  officerId: string,
  holderFactionId: string,
  cityId: string,
  originalFactionId?: string | null
): GameState {
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive) {
    throw new Error(`俘虏目标不存在或已死亡：${officerId}`);
  }
  if (state.personnel.captives.some((captive) => captive.officerId === officerId)) {
    throw new Error(`武将已经是俘虏：${officerId}`);
  }
  if (state.factions[holderFactionId] === undefined) {
    throw new Error(`扣留势力不存在：${holderFactionId}`);
  }
  if (state.cities[cityId] === undefined) {
    throw new Error(`俘虏所在城不存在：${cityId}`);
  }
  for (const faction of Object.values(state.factions)) {
    if (faction.rulerId === officerId) {
      throw new Error(`君主不能成为俘虏：${officerId}`);
    }
  }
  for (const army of Object.values(state.armies)) {
    if (army.leaderId === officerId || army.deputyIds.includes(officerId)) {
      throw new Error(`军团任职武将不能直接成为俘虏：${officerId}`);
    }
  }

  const cities = Object.fromEntries(
    Object.entries(state.cities).map(([id, city]) => [
      id,
      city.governorId === officerId ? { ...city, governorId: null } : city
    ])
  );
  const captive: Captive = {
    officerId,
    holderFactionId,
    cityId,
    originalFactionId:
      originalFactionId === undefined ? officer.factionId : originalFactionId,
    capturedAt: { ...state.date }
  };

  return {
    ...state,
    cities,
    officers: {
      ...state.officers,
      [officerId]: { ...officer, factionId: null, cityId }
    },
    personnel: {
      ...state.personnel,
      captives: [...state.personnel.captives, captive]
    }
  };
}

function findCaptive(state: GameState, actorFactionId: string, officerId: string):
  | { ok: true; captive: Captive; officer: Officer }
  | Failure {
  const captive = state.personnel.captives.find((item) => item.officerId === officerId);
  if (captive === undefined) {
    return fail('E_INVALID_TARGET', '俘虏不存在');
  }
  if (captive.holderFactionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '该俘虏不由当前势力扣留');
  }
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive) {
    return fail('E_INVALID_TARGET', '俘虏武将状态非法');
  }
  return { ok: true, captive, officer };
}

export function planPersuade(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): { ok: true; captive: Captive; officer: Officer; city: City; chance: number } | Failure {
  const found = findCaptive(state, actorFactionId, request.officerId);
  if (!found.ok) {
    return found;
  }
  const city = state.cities[request.cityId];
  if (city === undefined || city.factionId !== actorFactionId) {
    return fail('E_NOT_OWNER', '付款城池不属于当前势力');
  }
  if (
    !Number.isInteger(request.gold) ||
    request.gold < balance.personnel.persuade.minGold ||
    request.gold > balance.personnel.persuade.maxGold ||
    city.gold < request.gold
  ) {
    return fail('E_NO_RESOURCE', '礼金不足或越界');
  }
  if (state.flags[`personnel.persuaded.${request.officerId}`] === monthStamp(state.date)) {
    return fail('E_ALREADY_ACTED', '本月已尝试招降该俘虏');
  }
  const faction = state.factions[actorFactionId];
  const ruler = faction === undefined ? undefined : state.officers[faction.rulerId];
  if (ruler === undefined) {
    return fail('E_INVALID_TARGET', '缺少君主');
  }
  const fit = affinityFit(found.officer, ruler, balance);
  const chance = clamp(
    balance.personnel.persuade.baseChance +
      ((100 - found.officer.loyalty) / 100) * balance.personnel.persuade.loyaltyWeight +
      fit * balance.personnel.persuade.affinityWeight +
      (request.gold / balance.personnel.persuade.maxGold) * balance.personnel.persuade.goldWeight,
    balance.personnel.persuade.successMin,
    balance.personnel.persuade.successMax
  );
  return { ok: true, captive: found.captive, officer: found.officer, city, chance };
}

export function persuade(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; cityId: string; gold: number },
  balance: Balance
): CommandResult {
  const plan = planPersuade(state, actorFactionId, request, balance);
  if (!plan.ok) {
    return plan;
  }
  const { officer, city, chance } = plan;
  const [roll, rng] = rollFork(state.rng, `personnel.persuade.${officer.id}`);
  const success = roll < chance;
  const faction = state.factions[actorFactionId]!;
  const ruler = state.officers[faction.rulerId]!;
  const nextCaptives = success
    ? state.personnel.captives.filter((item) => item.officerId !== officer.id)
    : state.personnel.captives;

  return {
    ok: true,
    state: {
      ...state,
      rng,
      cities: {
        ...state.cities,
        [city.id]: { ...city, gold: city.gold - request.gold }
      },
      officers: {
        ...state.officers,
        [officer.id]: success
          ? {
              ...officer,
              factionId: actorFactionId,
              cityId: city.id,
              loyalty: joinedLoyalty(affinityFit(officer, ruler, balance))
            }
          : { ...officer, loyalty: Math.max(0, officer.loyalty - balance.loyalty.persuadeFailLoyalty) }
      },
      personnel: { ...state.personnel, captives: nextCaptives },
      flags: {
        ...state.flags,
        [`personnel.persuaded.${officer.id}`]: monthStamp(state.date)
      },
      log: appendLog(
        state,
        success ? `${officer.name}归降${faction.name}` : `${officer.name}拒绝招降`,
        state.date
      )
    },
    events: success
      ? [{ type: 'officer.recruited', officerId: officer.id, factionId: actorFactionId }]
      : []
  };
}

export function planRelease(
  state: GameState,
  actorFactionId: string,
  officerId: string
): { ok: true; captive: Captive; officer: Officer } | Failure {
  return findCaptive(state, actorFactionId, officerId);
}

export function release(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  balance: Balance
): CommandResult {
  const plan = planRelease(state, actorFactionId, officerId);
  if (!plan.ok) {
    return plan;
  }
  const { captive, officer } = plan;
  const original = captive.originalFactionId;
  const originalCities =
    original === null
      ? []
      : Object.values(state.cities)
          .filter((city) => city.factionId === original)
          .sort((a, b) => a.id.localeCompare(b.id));
  const faction = state.factions[actorFactionId]!;
  const destination =
    original !== null && originalCities.length > 0
      ? (() => {
          const originalFaction = state.factions[original];
          const rulerCity =
            originalFaction === undefined
              ? null
              : state.officers[originalFaction.rulerId]?.cityId ?? null;
          return originalCities.some((city) => city.id === rulerCity)
            ? rulerCity!
            : originalCities[0].id;
        })()
      : captive.cityId;

  return {
    ok: true,
    state: {
      ...state,
      officers: {
        ...state.officers,
        [officer.id]: {
          ...officer,
          factionId: original !== null && originalCities.length > 0 ? original : null,
          cityId: destination
        }
      },
      factions: {
        ...state.factions,
        [actorFactionId]: {
          ...faction,
          prestige: Math.min(100, faction.prestige + balance.personnel.releasePrestige)
        }
      },
      personnel: {
        ...state.personnel,
        captives: state.personnel.captives.filter((item) => item.officerId !== officer.id)
      },
      log: appendLog(state, `${officer.name}被释放`, state.date)
    },
    events: [{ type: 'officer.released', officerId: officer.id, factionId: actorFactionId }]
  };
}

export function planExecute(
  state: GameState,
  actorFactionId: string,
  officerId: string
): { ok: true; captive: Captive; officer: Officer } | Failure {
  return findCaptive(state, actorFactionId, officerId);
}

export function executeOfficer(
  state: GameState,
  actorFactionId: string,
  officerId: string,
  balance: Balance
): CommandResult {
  const plan = planExecute(state, actorFactionId, officerId);
  if (!plan.ok) {
    return plan;
  }
  const { officer } = plan;
  const faction = state.factions[actorFactionId]!;
  return {
    ok: true,
    state: {
      ...state,
      officers: {
        ...state.officers,
        [officer.id]: { ...officer, alive: false, factionId: null, cityId: null }
      },
      factions: {
        ...state.factions,
        [actorFactionId]: {
          ...faction,
          prestige: Math.max(0, faction.prestige + balance.personnel.executePrestige)
        }
      },
      personnel: {
        ...state.personnel,
        captives: state.personnel.captives.filter((item) => item.officerId !== officer.id)
      },
      log: appendLog(state, `${officer.name}被处决`, state.date)
    },
    events: [{ type: 'officer.executed', officerId: officer.id, factionId: actorFactionId }]
  };
}
```

- [ ] **Step 4: 注册俘虏命令**

在 `commands/index.ts` 导入补充：

```ts
import {
  executeOfficer,
  persuade,
  planExecute,
  planPersuade,
  planRelease,
  planRecruit,
  planReward,
  recruit,
  release,
  reward
} from '../personnelCommands';
```

在 `personnel.reward` 注册之后加入：

```ts
register('personnel.persuade', (state, command, ctx) =>
  persuade(state, ctx.actorFactionId, command, ctx.balance)
);

register('personnel.release', (state, command, ctx) =>
  release(state, ctx.actorFactionId, command.officerId, ctx.balance)
);

register('personnel.execute', (state, command, ctx) =>
  executeOfficer(state, ctx.actorFactionId, command.officerId, ctx.balance)
);
```

在 `can` 的 `switch` 中加入：

```ts
    case 'personnel.persuade': {
      const plan = planPersuade(state, ctx.actorFactionId, command, ctx.balance);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.release': {
      const plan = planRelease(state, ctx.actorFactionId, command.officerId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
    case 'personnel.execute': {
      const plan = planExecute(state, ctx.actorFactionId, command.officerId);
      return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
    }
```

- [ ] **Step 5: 运行测试**

Run: `cd web && npx vitest run src/test/core/personnelCommands.test.ts src/test/core/commands.test.ts`

Expected: PASS。

- [ ] **Step 6: 检查点**

Run: `cd web && npm run typecheck && npm run lint`

Expected: PASS。

---

### Task 8: 文档与全量验证

**Files:**
- Modify: `docs/PROGRESS.md`
- Modify: `docs/code-design/04-phase-tasks.md`
- Modify: `README.md`

- [ ] **Step 1: 更新进度文档**

把 P2-01 标为 DONE，记录：

- `GameState.personnel`、月度忠诚结算、五条人事命令、俘虏处理。
- 测试数量改为实际数量（运行 `npm test` 后填写）。
- 已知缺口：官职/俸禄（P2-02）、战后俘获（P2-04）、人事面板（P3-06）。

- [ ] **Step 2: 更新阶段任务与 README**

- `04-phase-tasks.md`：P2-01 状态改为 DONE，补一行实现摘要。
- `README.md`：当前状态与 P2 进度加入 P2-01。

- [ ] **Step 3: 全量验证**

Run:

```bash
cd web
npm run typecheck
npm test
npm run lint
npm run build
```

Expected: 全部 PASS；记录实际测试数。

- [ ] **Step 4: 最终检查**

Run: `git status --short && git diff --stat`

Expected: 只包含 P2-01 相关文件。提交与推送需用户明确授权。

---

## Self-Review

- [x] 规格中的状态模型、五条命令、月度结算、俘虏处理、存档兼容均有对应任务。
- [x] 所有任务给出精确文件路径、测试代码、实现代码与验证命令。
- [x] 类型与函数命名前后一致：`PersonnelState`、`OfficerCareer`、`Captive`、`settlePersonnel`、`planRecruit`、`planPersuade`、`planRelease`、`planExecute`、`takeCaptive`。
- [x] 不包含 TBD/TODO 或“稍后补充”。
- [x] 明确不新增 UI、不改 C++ 宿主、不提升存档版本。
