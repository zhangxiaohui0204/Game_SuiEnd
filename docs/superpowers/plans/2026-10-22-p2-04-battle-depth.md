# P2-04 战斗深化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:test-driven-development task-by-task.

**状态:** 已实施（2026-10-22，318 passed；未执行 git commit）。

**Goal:** 在 P1-09 战力/伤亡/易主上补齐阵法、战法、单挑、俘获、围攻与战力预估。

**Architecture:** `battle.ts` 保持纯函数，新增统一的 `battlePowers` 入口；`military.ts` 负责战前指令、俘获落盘、围城状态与月结算；所有系数走 `balance.combat`。

**Tech Stack:** TypeScript 5、Vitest、Zod。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `web/public/data/balance.json` | `combat` 新增阵法/战法/单挑/俘获/围攻系数 |
| `web/src/data/schemas.ts` | `BalanceSchema.combat` 扩展 |
| `web/src/core/types.ts` | Army 四个可选字段、`army.orders`、BattleReport 新字段 |
| `web/src/core/battle.ts` | 战力、阵法、战法、单挑、俘获 |
| `web/src/core/military.ts` | 战前指令、预估、俘获落盘、围城 |
| `web/src/core/commands/index.ts` | `army.orders` 注册与 `can()` |
| `web/src/core/state.ts` / `save.ts` | 新字段不变式与存档形状 |
| `web/src/test/core/battle.test.ts` | 战力/单挑/俘获/100 场 |
| `web/src/test/core/military.test.ts` | 指令、预估、围城 |

---

### Task 1: 配置、类型与指令骨架

- [ ] 写失败测试：`BalanceSchema` 缺 `combat.formations` 失败；`army.orders` 未知阵法 `E_INVALID_TARGET`。
- [ ] `balance.json`/`schemas.ts` 扩展；`types.ts` 加四个可选字段、`army.orders`、战报新字段。
- [ ] `createArmy` 写默认值；`assertValid`/`isArmy` 接受新字段。
- [ ] 跑测试确认通过。

### Task 2: 战力与预估

- [ ] 写失败测试：

```ts
it('阵法/战法改变攻方战力', () => {
  // 同一军队 fish_scale + charge vs square，攻方战力更高
});
it('预估区间包含实际结算战力', () => {
  // estimateBattle 的 [min,max] 包含 resolveBattle 的 attackerPower
});
```

- [ ] 实现 `attackerPower` / `defenderPower` / `battlePowers`；`resolveBattle` 调用 `battlePowers`。
- [ ] `military.estimateBattle` 复用 `battlePowers`，roll=0/0.5/1。
- [ ] 跑测试确认通过。

### Task 3: 单挑与俘获

- [ ] 写失败测试：

```ts
it('单挑胜负只改变士气且同 seed 可复现', () => {});
it('攻方获胜后弱守将被俘，君主不被俘', () => {});
it('俘获武将进入 personnel.captives 并清空原官职', () => {});
```

- [ ] `battle.resolveBattle` 用 `battle.duel.<armyId>` 与 `battle.capture.<officerId>` fork。
- [ ] `military` 过滤可俘目标并调用 `takeCaptive`。
- [ ] 跑测试确认通过。

### Task 4: 围攻

- [ ] 写失败测试：

```ts
it('开启 siegeOnFailure 后战败转入围城并提升 siege', () => {});
it('围城等级降低守方战力', () => {});
it('围城粮尽或士气过低时撤回', () => {});
it('围城胜利后占城', () => {});
```

- [ ] `resolveMovement` 增加 siege 分支；失败时按条件转入围城或撤回。
- [ ] `planRetreat` 允许 siege；`currentCityOf`/`supplyOpenOf` 支持 siege。
- [ ] `MilitaryPanel` 状态标签补“围城中”。
- [ ] 跑测试确认通过。

### Task 5: 不变式、存档与 100 场

- [ ] 写失败测试：非法 formation/tactics 类型、siege 缺 toCityId、旧档缺字段可读。
- [ ] `assertValid`/`isArmy` 补校验。
- [ ] `battle.test.ts` 100 个固定种子：伤亡/存活/胜负/俘获不变式 + 同 seed 一致。
- [ ] 跑测试确认通过。

### Task 6: 文档与全量验证

- [ ] 更新 `PROGRESS.md`、`04-phase-tasks.md`、`02-module-spec.md`、`README.md`。
- [ ] `npm run typecheck && npm test && npm run lint && npm run build`。

---

## Self-Review

- 覆盖：阵法/战法/单挑/俘获/围攻/预估/100 场均有任务。
- 类型一致：`formationOf`、`tacticsOf`、`battlePowers`、`estimateBattle` 签名统一。
- 未授权提交：不包含 `git commit`。
