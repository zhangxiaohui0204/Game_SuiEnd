# P4-04b 兵役池 / 马匹 / 兵种经济 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让经济真正影响战争：城池有兵役池，势力有马匹池，征兵消耗人力/马匹，夏以骑兵经济形成第二/第三极。

**Architecture:** 用 `City.manpower` 保存可用兵役人口，用 `Faction.horses` 保存势力马匹；月度结算恢复兵役与马匹；征兵按势力兵种偏好生成编成，并受马匹上限约束；AI 编军读取同一兵种偏好。

**Tech Stack:** TypeScript / Zod / Vitest / `npm run sim`。

**Scope:** 本次不做城池等级、装备购买、贸易路线、完整官员编制；这些继续留在 P4-04b 后续。

---

### Task 1: 数据模型与初始状态

**Files:**
- Modify: `web/src/core/types.ts`
- Modify: `web/src/data/schemas.ts`
- Modify: `web/src/core/state.ts`
- Modify: `web/public/data/balance.json`

- [x] `City` 增加可选 `manpower`；`Faction` 增加可选 `horses`
- [x] `balance.factionTraits` 增加：
  - `initialHorses`
  - `horseRegen`
  - `horseCap`
  - `horsesPerCavalry`
  - `recruitMix`（可选）
- [x] `balance.cityAction.manpowerRegen` 增加（默认 0.05）
- [x] `ai.factions.<id>.troopMix` 增加可选兵种偏好
- [x] `initGame` 写入初始兵役池和马匹
- [x] `assertValid` 检查非负
- [x] 存档仍兼容旧档：缺失字段按默认值推导

**测试：** `state.test` 初始值；`save.test` 往返；`samples.test` 通过。

### Task 2: 兵役池

**Files:**
- Modify: `web/src/core/city.ts`
- Modify: `web/src/core/economy.ts`
- Modify: `web/src/core/turn.ts`

- [x] 导出 `manpowerCap(city, balance)`
- [x] 征兵量 = `min(serviceCap × recruitShare, city.manpower)`
- [x] 征兵消耗 `manpower`
- [x] 月度恢复：`manpower = min(cap - garrison, manpower + cap × balance.cityAction.manpowerRegen)`
- [x] `DevelopPreview` 增加 `manpowerBefore/After`
- [x] 旧状态无 `manpower` 时按 `cap - garrison` 推导

**测试：** 征兵后 manpower 减少；池空时征兵为 0；次月恢复；旧状态兼容。

### Task 3: 马匹与兵种编成

**Files:**
- Modify: `web/src/core/city.ts`
- Modify: `web/src/core/state.ts`
- Modify: `web/src/core/turn.ts`
- Modify: `web/src/core/types.ts`

- [x] 势力初始马匹由 `factionTraits.initialHorses` 决定
- [x] 月度恢复 `horseRegen`，上限由配置控制
- [x] 征兵先按 `recruitMix`/地形得到兵种，再按 `horsesPerCavalry` 扣马
- [x] 马匹不足时把多余骑兵转为步兵，不减少总兵数
- [x] `DevelopPreview` 增加 `horseCost`、`recruitMix`
- [x] 征兵前校验并展示马匹不足提示

**测试：** 夏初始马匹 > 唐；骑兵征兵扣马；马匹不足转步兵；预览=结算。

### Task 4: AI 编成

**Files:**
- Modify: `web/src/core/ai.ts`
- Modify: `web/public/data/balance.json`

- [x] `armyTroops` 读取 `profile.troopMix`
- [x] 夏：步 35% / 骑 45% / 弓 20%
- [x] 唐：步 50% / 骑 25% / 弓 25%
- [x] 魏：步 55% / 骑 15% / 弓 30%
- [x] 其他势力使用默认 60/20/20

**测试：** 夏 AI 编军骑兵数量高于唐；总兵力与统率上限不变。

### Task 5: 模拟与回归

- [x] `npm run typecheck`
- [x] `npm test`
- [x] `npm run lint`
- [x] `npm run build`
- [x] 20 局 × 15 年：至少 2 个胜者、统一率 25%–40%
- [x] 100 局 × 15 年：记录胜者分布；夏必须至少获胜 1 局

**验收门禁：**

- 旧档可以加载；
- 征兵不会超过兵役池；
- 马匹不会被扣成负数；
- 夏骑兵比例显著高于唐；
- 总测试通过；
- 100 局统一率仍在 25%–40%。

## 自检清单

- [x] 所有新增字段都是可选的，旧档/旧测试不会因字段缺失崩溃
- [x] `planDevelop` 与 `develop` 共用同一套 manpower/horse 计算
- [x] `assertValid` 与 save shape 同步
- [x] AI 和玩家使用同一套兵种偏好配置
- [x] 没有把“马匹优势”写成新的全局战斗修正
- [x] 不修改 `combat.factionModifiers` 来替代经济机制


## 实施结果（2026-10-27）

- `City.manpower`、`Faction.horses`、`factionTraits`、`manpowerRegen` 已落地；
- 征兵消耗兵役池与马匹；兵役池为空返回 `E_NO_RESOURCE`；
- 马匹不足时骑兵转步兵；
- 夏：2500 马、5000 上限、每月 120、0.05 马/骑、70% 骑兵偏好；
- AI 编军读取 `troopMix`；
- 全量 **483 passed**；
- 100 局 × 15 年：**34/100（34%）统一，唐 22 / 魏 11 / 夏 1，0 错误**。

未做：城池等级、装备购买、贸易路线、完整官员编制，留 P4-04b 后续。
