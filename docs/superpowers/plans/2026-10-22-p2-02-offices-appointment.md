# P2-02 官职与任命 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:test-driven-development task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**状态:** 已实施（2026-10-22，276 passed；未执行 git commit）。

**Goal:** 落地官职槽、任命/罢免、太守内政加成、空缺查询，并补齐忠诚的官职/俸禄分项。

**Architecture:** 复用 `personnel.officers[id].officeId` 存中央官职、`city.governorId` 存太守，不新增 `GameState` 切片；数值全部来自 `balance.office`；命令走 `commands.execute`，校验与执行共用 `plan*`。

**Tech Stack:** TypeScript 5、Vitest、Zod、React（本次不改 UI）。

**约束:** 未经用户授权不执行 `git commit` / `push`；每个任务先写失败测试，再写实现。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `web/public/data/balance.json` | 新增 `office` 配置 |
| `web/src/data/schemas.ts` | `BalanceSchema.office` |
| `web/src/core/types.ts` | `PostRef`、两条命令、两个事件 |
| `web/src/core/personnel.ts` | 职务解析、忠诚 office/salary 分项 |
| `web/src/core/personnelCommands.ts` | `planAppoint/appoint`、`planDismiss/dismiss` |
| `web/src/core/offices.ts` | `listVacantPosts` 与槽位查询 |
| `web/src/core/city.ts` | `validGovernorOf`、太守加成、`developEfficiency` 第三参数 |
| `web/src/core/personnelSettle.ts` | 俸禄扣金与 office/salary 入账 |
| `web/src/core/state.ts` | `assertValid` 官职/太守一致性 |
| `web/src/core/commands/index.ts` | 注册与 `can()` |
| `web/src/test/core/offices.test.ts` | 任命/罢免/空缺 |
| `web/src/test/core/city.test.ts` | 太守加成 |
| `web/src/test/core/personnel.test.ts` | 忠诚分项 |
| `web/src/test/core/personnelSettle.test.ts` | 俸禄与月度结算 |
| `web/src/test/core/state.test.ts` | 不变式 |
| `web/src/test/core/save.test.ts` | 存档往返 |

---

### Task 1: balance 官职配置

**Files:**
- Modify: `web/public/data/balance.json`
- Modify: `web/src/data/schemas.ts`
- Test: `web/src/test/data/schemas.test.ts`

- [ ] **Step 1: 写失败测试**

在 `schemas.test.ts` 增加：合法 `office` 配置通过；缺少 `governor.salary` 时 `BalanceSchema.safeParse` 失败。

```ts
it('官职配置缺失俸禄时校验失败', () => {
  const broken = structuredClone(balanceJson) as Record<string, any>;
  delete broken.office.governor.salary;
  expect(BalanceSchema.safeParse(broken).success).toBe(false);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/data/schemas.test.ts`
Expected: FAIL（`office` 未定义或缺失字段未拦截）。

- [ ] **Step 3: 实现**

`balance.json` 新增：

```json
"office": {
  "governor": {
    "name": "太守",
    "loyaltyBonus": 3,
    "salary": 100,
    "efficiencyBonus": 0.15
  },
  "central": {
    "chancellor": { "name": "丞相", "loyaltyBonus": 6, "salary": 300 },
    "grand_general": { "name": "大将军", "loyaltyBonus": 8, "salary": 300 }
  }
}
```

`BalanceSchema` 新增：

```ts
office: z.object({
  governor: z.object({
    name: z.string().min(1),
    loyaltyBonus: z.number().int().min(0),
    salary: z.number().int().min(0),
    efficiencyBonus: z.number().min(0).max(1)
  }),
  central: z.record(
    z.string().min(1),
    z.object({
      name: z.string().min(1),
      loyaltyBonus: z.number().int().min(0),
      salary: z.number().int().min(0)
    })
  )
})
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/data/schemas.test.ts`
Expected: PASS。

---

### Task 2: 类型、职务解析与空缺查询

**Files:**
- Modify: `web/src/core/types.ts`
- Modify: `web/src/core/personnel.ts`
- Create: `web/src/core/offices.ts`
- Modify: `web/src/core/commands/index.ts`
- Test: `web/src/test/core/offices.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
describe('官职任命', () => {
  it('唐势力初始有 2 个中央官职空缺', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const vacant = listVacantPosts(state, 'tang', data.balance);
    expect(vacant.filter((post) => post.kind === 'office')).toEqual([
      { kind: 'office', officeId: 'chancellor' },
      { kind: 'office', officeId: 'grand_general' }
    ]);
  });

  it('任命丞相写入 officeId 并返回事件', () => {
    const state = initGame(data, SUI_617_SCENARIO, 42);
    const result = execute(
      state,
      { type: 'personnel.appoint', officerId: 'li_shimin', post: { kind: 'office', officeId: 'chancellor' } },
      ctx
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.personnel.officers['li_shimin']?.officeId).toBe('chancellor');
    expect(result.events[0]?.type).toBe('officer.appointed');
  });

  it('同一势力重复任命同一官职返回 E_SLOT_OCCUPIED', () => { /* 先任命 li_shimin，再任命 liu_wenjing */ });

  it('已任太守者不能再任中央官职', () => { /* liu_wenjing 是 hedong 太守 */ });

  it('任命敌方武将返回 E_NOT_OWNER', () => { /* duan_da 属 zheng */ });

  it('未知官职返回 E_INVALID_TARGET', () => { /* officeId: 'ghost' */ });

  it('罢免后槽位重新空缺', () => {
    /* 任命 → dismiss → officeId === null，listVacantPosts 重新包含 */
  });

  it('任命太守必须在该城，且占用检查生效', () => {
    /* 先罢免 taiyuan 太守 li_shimin，再任命 li_shimin；重复任命 liu_wenjing 到 taiyuan → E_PREREQUISITE/E_SLOT_OCCUPIED */
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/offices.test.ts`
Expected: FAIL（命令未注册 / `listVacantPosts` 不存在）。

- [ ] **Step 3: 实现**

`types.ts`：

```ts
export type PostRef =
  | { kind: 'office'; officeId: string }
  | { kind: 'governor'; cityId: string };
```

命令与事件：

```ts
| { type: 'personnel.appoint'; officerId: string; post: PostRef }
| { type: 'personnel.dismiss'; officerId: string }
```

```ts
| { type: 'officer.appointed'; officerId: string; factionId: string; post: PostRef }
| { type: 'officer.dismissed'; officerId: string; factionId: string; post: PostRef }
```

`offices.ts`：

```ts
export function governorCityOf(state: GameState, officerId: string): City | null;
export function officeHolderOf(state: GameState, factionId: string, officeId: string): string | null;
export function listVacantPosts(state: GameState, factionId: string, balance: Balance): PostRef[];
```

`personnel.ts` 增加：

```ts
export interface OfficeAssignment {
  post: PostRef;
  name: string;
  loyaltyBonus: number;
  salary: number;
  cityId: string | null;
}
export function assignmentOf(
  state: GameState,
  officerId: string,
  balance: Balance,
  cities?: GameState['cities']
): OfficeAssignment | null;
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/offices.test.ts`
Expected: PASS。

---

### Task 3: 任命/罢免命令

**Files:**
- Modify: `web/src/core/personnelCommands.ts`
- Modify: `web/src/core/commands/index.ts`
- Test: `web/src/test/core/offices.test.ts`

- [ ] **Step 1: 写失败测试**

覆盖 Task 2 列出的全部拦截分支，并断言失败时状态引用不变：

```ts
const before = JSON.stringify(state);
const failure = execute(state, command, ctx);
expect(failure.ok).toBe(false);
if (!failure.ok) expect(failure.code).toBe('E_SLOT_OCCUPIED');
expect(JSON.stringify(state)).toBe(before);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/offices.test.ts`
Expected: FAIL（appoint/dismiss 未实现）。

- [ ] **Step 3: 实现**

```ts
export function planAppoint(
  state: GameState,
  actorFactionId: string,
  request: { officerId: string; post: PostRef },
  balance: Balance
): { ok: true; officer: Officer; city: City | null; post: PostRef } | Failure;

export function appoint(state, actorFactionId, request, balance): CommandResult;
export function planDismiss(state, actorFactionId, officerId): { ok: true; officer: Officer; post: PostRef } | Failure;
export function dismiss(state, actorFactionId, officerId, balance): CommandResult;
```

- 中央官职：写 `career.officeId`，校验城市归本势力。
- 太守：写 `city.governorId`，校验武将在该城。
- 日志：`任命 X 为 Y` / `罢免 X 的 Y`。
- 命令总线注册两条命令，并在 `can()` 中复用 `planAppoint` / `planDismiss`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/offices.test.ts`
Expected: PASS。

---

### Task 4: 太守加成接入城池效率

**Files:**
- Modify: `web/src/core/city.ts`
- Modify: `web/src/core/turnChecklist.ts`
- Test: `web/src/test/core/city.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('有效太守让同一执行人的效率提升 governor.efficiencyBonus', () => {
  const state = initGame(data, SUI_617_SCENARIO, 42);
  const city = state.cities['taiyuan']!;
  const noGovernor = { ...state, cities: { ...state.cities, taiyuan: { ...city, governorId: null } } };
  const withGovernor = planDevelop(noGovernor, 'tang', { cityId: 'taiyuan', action: 'reclaim', officerId: 'li_shimin' }, data.balance);
  // 再把 governorId 恢复后重算，断言差值
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/city.test.ts`
Expected: FAIL（效率相同）。

- [ ] **Step 3: 实现**

```ts
export function validGovernorOf(state: GameState, city: City): Officer | null;
export function governorEfficiencyBonus(state: GameState, city: City, balance: Balance): number {
  return validGovernorOf(state, city) === null ? 0 : balance.office.governor.efficiencyBonus;
}
export function developEfficiency(officer: Officer | null, balance: Balance, extraEfficiency = 0): number {
  const config = balance.cityAction;
  const politics = officer?.stats.politics ?? 0;
  return config.efficiencyBase + politics / config.politicsDivisor + extraEfficiency;
}
```

`planDevelop` 中：

```ts
const efficiency = developEfficiency(
  officerResult.officer,
  balance,
  governorEfficiencyBonus(state, city, balance)
);
```

`turnChecklist.hasValidGovernor` 改为 `validGovernorOf(state, city) !== null`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/city.test.ts src/test/core/turnChecklist.test.ts`
Expected: PASS。

---

### Task 5: 俸禄与忠诚分项

**Files:**
- Modify: `web/src/core/personnel.ts`
- Modify: `web/src/core/personnelSettle.ts`
- Test: `web/src/test/core/personnel.test.ts`
- Test: `web/src/test/core/personnelSettle.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('刘文静的官职与俸禄分项可用，pendingCount 为 1', () => {
  const breakdown = explainLoyalty(state, 'liu_wenjing', data.balance)!;
  expect(breakdown.factors.find((f) => f.key === 'office')?.value).toBe(3);
  expect(breakdown.factors.find((f) => f.key === 'salary')?.value).toBe(0);
  expect(breakdown.pendingCount).toBe(1);
});

it('足额俸禄扣城金且忠诚含官职加成', () => {
  const state = initGame(data, SUI_617_SCENARIO, 42);
  const result = settlePersonnel(state, data.balance);
  expect(result.state.cities['hedong']?.gold).toBe(15000 - 100);
  expect(result.state.officers['liu_wenjing']?.loyalty).toBe(100);
});

it('金不足时不扣金且俸禄分项为负', () => {
  const poor = { ...state, cities: { ...state.cities, hedong: { ...state.cities['hedong']!, gold: 0 } } };
  const result = settlePersonnel(poor, data.balance);
  expect(result.state.cities['hedong']?.gold).toBe(0);
  expect(result.state.officers['liu_wenjing']?.loyalty).toBe(90 + 7 - 5);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/personnel.test.ts src/test/core/personnelSettle.test.ts`
Expected: FAIL（office/salary 仍为 null）。

- [ ] **Step 3: 实现**

`explainLoyalty`：

```ts
const assignment = assignmentOf(state, officerId, balance);
const office = Math.min(assignment?.loyaltyBonus ?? 0, balance.loyalty.officeBonusMax);
const salaryCity = assignment?.cityId === null || assignment === null ? undefined : state.cities[assignment.cityId];
const salary = assignment === null || salaryCity === undefined || salaryCity.gold < assignment.salary
  ? -balance.loyalty.salaryPenalty
  : 0;
```

无职务时 `office = 0`、`salary = 0`。

`settlePersonnel`：

- 先解析 `assignment`（传入当前 `cities`）。
- 有职务且城池金足够：扣金、`paid = true`；否则 `paid = false` 并写欠薪日志。
- `delta` 增加 `officeBonus` 与 `salaryDelta`。
- 欠薪日志：`${officer.name}欠薪`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/personnel.test.ts src/test/core/personnelSettle.test.ts src/test/core/turn.test.ts`
Expected: PASS（同步更新 97 → 100 的旧断言）。

---

### Task 6: 不变式、存档与文档

**Files:**
- Modify: `web/src/core/state.ts`
- Test: `web/src/test/core/state.test.ts`
- Test: `web/src/test/core/save.test.ts`
- Modify: `docs/PROGRESS.md`
- Modify: `docs/code-design/04-phase-tasks.md`
- Modify: `README.md`

- [ ] **Step 1: 写失败测试**

```ts
it('拒绝同势力重复官职', () => {
  const state = initGame(data, scenario, 42);
  const duplicated = {
    ...state,
    personnel: {
      ...state.personnel,
      officers: {
        ...state.personnel.officers,
        li_shimin: { ...state.personnel.officers['li_shimin']!, officeId: 'chancellor' },
        liu_wenjing: { ...state.personnel.officers['liu_wenjing']!, officeId: 'chancellor' }
      }
    }
  };
  expect(() => assertValid(duplicated)).toThrow(/chancellor/);
});

it('官职持有人必须是本势力存活武将且不能兼任太守', () => {
  /* 构造 officeId + factionId null / 太守兼任，均应抛错 */
});

it('存档可往返 officeId 与 governorId', () => {
  /* serializeSave → deserializeSave，断言 officeId 保留 */
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/state.test.ts src/test/core/save.test.ts`
Expected: FAIL（重复官职未拦截）。

- [ ] **Step 3: 实现**

`assertValid` 增加：

```ts
const officeHolders = new Map<string, string>();
for (const [officerId, career] of Object.entries(personnel.officers)) {
  if (career.officeId === null) continue;
  const officer = state.officers[officerId];
  if (officer === undefined || !officer.alive || officer.factionId === null) {
    errors.push(`武将 "${officerId}" 的官职缺少合法归属`);
    continue;
  }
  const key = `${officer.factionId}:${career.officeId}`;
  if (officeHolders.has(key)) {
    errors.push(`势力 "${officer.factionId}" 的官职 "${career.officeId}" 重复任命`);
  }
  officeHolders.set(key, officerId);
  for (const city of Object.values(state.cities)) {
    if (city.governorId === officerId) {
      errors.push(`武将 "${officerId}" 同时担任太守与中央官职`);
    }
  }
}
```

太守校验改为：

```ts
if (city.governorId !== null) {
  const governor = state.officers[city.governorId];
  if (governor === undefined) {
    errors.push(`城池 "${cityId}" 的 governorId "${city.governorId}" 不存在（字段 governorId）`);
  } else if (!governor.alive || governor.factionId !== city.factionId || governor.cityId !== city.id) {
    errors.push(`城池 "${cityId}" 的太守 "${city.governorId}" 不在本城或不属于本势力`);
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/state.test.ts src/test/core/save.test.ts`
Expected: PASS。

- [ ] **Step 5: 更新文档**

- `PROGRESS.md`：P2-02 DONE、测试数、已知缺口、下一步 P2-03。
- `04-phase-tasks.md`：任务状态行加入 P2-02 DONE。
- `README.md`：当前状态改为 P2-02 完成、下一步 P2-03。

- [ ] **Step 6: 全量验证**

Run:
```bash
cd web && npm run typecheck && npm test && npm run lint && npm run build
```

Expected: 全部通过，测试数写入 PROGRESS。

---

## Self-Review

- 规格覆盖：官职槽/任命/罢免/太守加成/空缺查询/俸禄/忠诚分项/不变式/存档均有对应任务。
- 类型一致：`PostRef`、`assignmentOf`、`developEfficiency` 第三参数在后续任务中签名一致。
- 未授权提交：计划中不含 `git commit`，完成后仅保留工作区改动。
