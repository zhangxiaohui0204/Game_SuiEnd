# 战斗质量/兵种克制/三阶段结算 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**状态:** P4-04a 核心已实施（2026-10-27，461 passed）；AI 补员/多军团留 P4-05。

**Goal:** 落地全军质量分布、兵种克制、三阶段战斗、阈值+概率城破与 AI 战前门槛。

**Architecture:** 先扩展 `QualityMix`/`City`/`Army` 与配置；再重写 `battle.ts` 为三阶段纯函数；随后同步征兵/编成/伤亡/占领，最后接入 AI/战报/测试。

**Tech Stack:** TypeScript、Zod、Vitest、现有纯函数 core。

---

### Task 1: 质量与配置模型

**Files:** `types.ts`、`schemas.ts`、`balance.json`

- [ ] 新增 `QualityMix {rookie,veteran,elite}`、`Army.quality?`、`BattleStageReport`、`BattleReport` 可选诊断字段。
- [ ] `CitySchema` 增加可选 `garrisonMix`、`garrisonQuality`。
- [ ] `BalanceSchema.combat` 增加可选 `quality/counter/aptitude/stage/break/capture/cityDefenseDivisor/terrain`。
- [ ] `balance.json` 写入 spec 第 3 节默认值。
- [ ] 运行 `npm run typecheck`。

### Task 2: 战斗纯函数

**Files:** `battle.ts`、`test/core/battle.test.ts`

- [ ] 新增质量归一化、质量系数、地形、适性、克制辅助函数。
- [ ] `attackerPower`/`defenderPower` 使用有效兵力，保留旧签名默认值。
- [ ] `resolveBattle` 改为 3 回合消耗 + 崩溃阈值 + 城破概率。
- [ ] 战报写入质量、构成、三阶段、概率。
- [ ] 新测试：质量、克制、三阶段、概率、同种子复现。

### Task 3: 驻军/编成/占领同步

**Files:** `city.ts`、`military.ts`

- [ ] 征兵新增新卒、按地形分配兵种。
- [ ] 编成从城池扣除 `garrisonMix/quality`。
- [ ] 解散/驻防/占领/守城伤亡同步。
- [ ] `scaleQuality` 与 `scaleTroops` 同步。
- [ ] 测试征兵、编成、占领、伤亡。

### Task 4: AI 与战报

**Files:** `ai.ts`、`military.ts`、`BattleReportDialog.tsx`、`ArmyFormDialog.tsx`

- [ ] `estimateBattle` 输出 `winChance/captureChance`。
- [ ] AI 低于 `attackThreshold` 不出兵。
- [ ] 战报显示质量/克制/三阶段/概率。
- [ ] 编成弹窗显示质量构成。

### Task 5: 回归与验收

- [ ] `npm run typecheck && npm test && npm run lint && npm run build`
- [ ] `npm run sim -- --games=20 --max-years=8` 检查攻方胜/易主/灭国不再为 0。
- [ ] 更新 PROGRESS/README/模块文档，提交推送。
