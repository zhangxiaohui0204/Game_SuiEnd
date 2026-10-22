# P2-03 军团与行军 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:test-driven-development task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**状态:** 已实施（2026-10-22，299 passed；未执行 git commit）。

**Goal:** 在 P1-09 闭环上补多跳路线/ETA、月底移动、驻防、撤回、运粮与补给线。

**Architecture:** `Army` 增加可选 `route`，移动按“路线 + daysLeft”推导当前城；月度结算逐跳推进；补给线按已走路段是否归本势力判定；所有数值走 `balance.logistics`。

**Tech Stack:** TypeScript 5、Vitest、Zod。

**约束:** 未经用户授权不执行 `git commit` / `push`；每个任务先写失败测试，再写实现。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `web/public/data/balance.json` | 新增 `logistics` |
| `web/src/data/schemas.ts` | `BalanceSchema.logistics` |
| `web/src/core/types.ts` | `Army.route`、`army.retreat`、`army.resupply` |
| `web/src/core/military.ts` | 路线、行军、驻防、撤回、运粮、补给线 |
| `web/src/core/commands/index.ts` | 注册两条命令与 `can()` |
| `web/src/core/state.ts` | `route` 不变式 |
| `web/src/core/save.ts` | `isArmy` 接受可选 `route` |
| `web/src/test/core/military.test.ts` | 行军/驻防/撤回/运粮/补给 |

---

### Task 1: 类型与平衡系数

**Files:**
- Modify: `web/public/data/balance.json`
- Modify: `web/src/data/schemas.ts`
- Modify: `web/src/core/types.ts`
- Test: `web/src/test/data/schemas.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('后勤配置缺失补给保留月数时校验失败', () => {
  const broken = structuredClone(validBalance) as unknown as {
    logistics?: { supplyReserveMonths?: number };
  };
  if (broken.logistics !== undefined) {
    delete broken.logistics.supplyReserveMonths;
  }
  expect(BalanceSchema.safeParse(broken).success).toBe(false);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/data/schemas.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`balance.json` 新增：

```json
"logistics": {
  "transportLossPerHop": 0.1,
  "supplyReserveMonths": 1,
  "supplyCutMoralePenalty": 5
}
```

`BalanceSchema` 新增 `logistics`（数值范围：损耗 0–1、保留月数 ≥0、士气惩罚 0–100）。

`types.ts`：

```ts
export interface Army {
  // ...
  route?: string[];
}
```

命令：

```ts
| { type: 'army.retreat'; armyId: string }
| { type: 'army.resupply'; armyId: string; cityId: string; food: number }
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/data/schemas.test.ts`
Expected: PASS。

---

### Task 2: 路线/ETA 与出征

**Files:**
- Modify: `web/src/core/military.ts`
- Modify: `web/src/test/core/military.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('太原到洺州 ETA 为 1，经河东到洛阳 ETA 为 2', () => {
  const state = createTaiyuanArmy(base);
  const army = Object.values(state.armies)[0]!;
  expect(findMarchRoute(state, army, 'mingzhou')).toEqual({
    path: ['taiyuan', 'mingzhou'],
    etaMonths: 1
  });
  expect(findMarchRoute(state, army, 'luoyang')).toEqual({
    path: ['taiyuan', 'hedong', 'luoyang'],
    etaMonths: 2
  });
  expect(findMarchRoute(state, army, 'hulao')).toBeNull();
});

it('多跳出征写入 route 与 daysLeft', () => {
  // march luoyang → daysLeft 2, route ['taiyuan','hedong','luoyang']
});

it('友城目标允许驻防行军，已有军团时拒绝', () => {
  // march hedong → ok; 再在 hedong 编成一支后向 hedong 行军 → E_PREREQUISITE
});
```

同步修改 P1 旧用例“太原→洛阳不相邻”：改为“太原→虎牢关无安全路线”。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/military.test.ts`
Expected: FAIL（`findMarchRoute` 不存在/旧逻辑拒绝友城）。

- [ ] **Step 3: 实现**

```ts
export interface MarchRoute {
  path: string[];
  etaMonths: number;
}

export function findMarchRoute(
  state: GameState,
  army: Army,
  targetCityId: string
): MarchRoute | null;

export function routeOf(army: Army): string[];

export function currentCityOf(army: Army): string;
```

- BFS：邻接排序；中间城必须是本势力；目标可为敌/友。
- `planMarch` 允许友城目标，拒绝同城、无路线、目标已有军团。
- `march` 写 `route`、`daysLeft = etaMonths`、`stance = 'march'`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/military.test.ts`
Expected: PASS。

---

### Task 3: 月底多跳移动与驻防

**Files:**
- Modify: `web/src/core/military.ts`
- Modify: `web/src/test/core/military.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('多跳行军第一回合只走一跳，第二回合才开战', () => {
  // 削弱洛阳守军；march luoyang；resolveTurn 一次 → reports 为空、daysLeft 1；
  // 再 resolveTurn → reports 有 1 条，城池易主
});

it('抵达友城后转为驻防并更新驻地', () => {
  // march hedong；resolveTurn → army.fromCityId === 'hedong'，stance defend，route []
});

it('中途城易主时军团撤回出发城', () => {
  // march luoyang；把 hedong 改属 zheng；resolveTurn → army.fromCityId taiyuan，no reports
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/military.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

- `resolveMovement` 按路线下标逐跳推进；仅 `daysLeft` 归零时结算目标。
- 友城抵达：`stationArmy` 更新 `fromCityId`、清空路线；目标已有军团则并入守军。
- 中途下一城非友军：`routeInterrupted` 撤回出发城；出发城已失则移除军团并写日志。
- 战斗结算继续复用 `applyCapture` / `applyDefense`，二者清理 `route`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/military.test.ts`
Expected: PASS。

---

### Task 4: 撤回、运粮与补给线

**Files:**
- Modify: `web/src/core/military.ts`
- Modify: `web/src/core/commands/index.ts`
- Modify: `web/src/test/core/military.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('行军中撤回立即回到出发城，驻防军团不能撤回', () => {});
it('出发城已失时拒绝撤回', () => {});
it('同城运粮无损耗，相邻运粮按系数损耗', () => {});
it('运粮来源不相邻/粮不足被拒绝', () => {});
it('补给线开启时从出发城补粮', () => {});
it('补给线切断士气 -5，粮草耗尽额外 -10', () => {});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/military.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

```ts
export function supplyOpenOf(state: GameState, army: Army): boolean;
export function planRetreat(state, actorFactionId, armyId): ...;
export function retreat(state, actorFactionId, armyId): CommandResult;
export function planResupply(state, actorFactionId, request): ...;
export function resupply(state, actorFactionId, request, balance): CommandResult;
```

- 补给线：出发城 + 已走路段（不含未抵达的敌目标）均归本势力。
- 自动补粮目标：`troopFoodCost(total) × supplyReserveMonths`；损耗按已走跳数。
- 补给切断：士气 `-supplyCutMoralePenalty`；再走 P1 扣粮/缺粮 −10。
- 撤回：仅 march，出发城仍属本势力；立即重置。
- 运粮：来源城为当前城或相邻友城；同城无损耗。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/military.test.ts src/test/core/commands.test.ts`
Expected: PASS。

---

### Task 5: 不变式与存档

**Files:**
- Modify: `web/src/core/state.ts`
- Modify: `web/src/core/save.ts`
- Test: `web/src/test/core/state.test.ts`
- Test: `web/src/test/core/save.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('拒绝路线首城与出发城不一致的军团', () => {});
it('拒绝路线中不相邻的城池', () => {});
it('旧档行军军团缺少 route 仍可通过校验', () => {});
it('带 route 的行军状态可存档往返', () => {});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/test/core/state.test.ts src/test/core/save.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

- `isArmy`：`route` 缺失或字符串数组。
- `assertValid`：路线存在时校验首城、相邻、目标、`daysLeft`；驻防路线必须为空。
- 旧档缺 `route` 不报错，由 `routeOf` 兜底。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/test/core/state.test.ts src/test/core/save.test.ts`
Expected: PASS。

---

### Task 6: 文档与全量验证

**Files:**
- Modify: `docs/PROGRESS.md`
- Modify: `docs/code-design/04-phase-tasks.md`
- Modify: `README.md`
- Modify: `docs/code-design/02-module-spec.md`

- [ ] **Step 1: 更新文档**

P2-03 DONE、测试数、下一步 P2-04；补充已知缺口（无运输队、撤回为立即回城、无地形减速）。

- [ ] **Step 2: 全量验证**

```bash
cd web && npm run typecheck && npm test && npm run lint && npm run build
```

Expected: 全部通过，测试数写入 PROGRESS。

---

## Self-Review

- 规格覆盖：路线/ETA、月底移动、驻防、撤回、运粮、补给线、士气、存档均有任务。
- 类型一致：`route`、`routeOf`、`currentCityOf`、`supplyOpenOf` 在后续任务中签名一致。
- 未授权提交：计划中不含 `git commit`。
