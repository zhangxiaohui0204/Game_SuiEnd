# P4-05c-f 唐胜率回摆 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让唐回到胜者名单，同时保留魏胜者，统一率维持 25%–40%。

**Architecture:** 恢复唐战斗修正到 1.5/1.3，降低唐攻击门槛到 0.3，并允许按势力覆盖军团上限（唐 4）；用 20 局验收唐/魏双胜者，再用 100 局确认分布。

**Tech Stack:** TypeScript / Vitest / `npm run sim`。

---

### Task 1: 唐回摆

- [x] 唐 attack 1.5 / defense 1.3
- [x] 唐 attackThreshold 0.3
- [x] 新增 `ai.factions.<id>.maxArmies` 配置
- [x] 唐 maxArmies 4
- [x] 修复 `balance.json` 重复 `factionModifiers` 键

### Task 2: 测试

- [x] 配置锁定：唐 1.5/1.3、门槛 0.3、4 军团
- [x] 20 局 15 年：唐/魏至少两个胜者
- [x] 20 局无错误、有攻城/灭国

### Task 3: 100 局验收

- [x] 统一 32/100（32%）
- [x] 胜者：唐 21、魏 11
- [x] 唐胜率 21%，落在 20%–50%
- [x] 0 错误
