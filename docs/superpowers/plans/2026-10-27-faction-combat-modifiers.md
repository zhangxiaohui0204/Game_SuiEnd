# P4-05c-d 势力战斗修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 用配置化势力战斗修正和攻击门槛，打破唐一家独大，让夏成为第二极。

**Architecture:** 在 `combat.factionModifiers` 配置攻/防修正，`attackerPower` / `defenderPower` 读取；调整唐/郑/夏 AI 攻击门槛；先加单元测试和模拟验收，再跑 100 局。

**Tech Stack:** TypeScript / Vitest / `npm run sim`。

---

### Task 1: 配置与测试

- [x] `combat.factionModifiers` schema：attack / defense
- [x] 唐 0.75 / 0.95
- [x] 夏 1.8 / 1.5
- [x] 魏 1.25 / 1.15
- [x] 唐/郑/夏攻击门槛 0.7 / 0.5 / 0.45
- [x] 测试：势力 attack/defense 修正改变攻守战力
- [x] 测试：配置值锁定
- [x] 测试：10 局 15 年无错误、非唐胜者、有攻城/灭国

### Task 2: 模拟验收

- [x] 20 局 × 15 年：6/20（30%）统一，全部夏
- [x] 100 局 × 15 年：**40/100（40%）统一，全部夏**
- [ ] **未完成**：仍是单一胜者；多势力胜率留 P4-05c-e
- [ ] **未完成**：唐从 100% 降到 0%，但矫枉过正，需要回摆

### Task 3: 全量回归

- [x] `npm run typecheck`
- [x] `npm test`：477 passed / 54 files
- [x] `npm run lint`
- [x] `npm run build`
