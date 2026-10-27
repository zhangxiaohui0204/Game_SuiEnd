# P4-05c-e 多胜者与唐回摆 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让至少两个非唐势力获胜，并把统一率保持在 25%–40%。

**Architecture:** 给魏补一套侵略性 AI profile，提高魏/夏战斗修正，降低郑/魏攻击门槛；用 20 局固定种子验收“两个胜者”，再用 100 局确认总率。

**Tech Stack:** TypeScript / Vitest / `npm run sim`。

---

### Task 1: 魏成为第二极

- [x] 新增 `ai.factions.wei` profile
- [x] 魏 aggression 0.8 / attackThreshold 0.4
- [x] 魏战斗修正 1.8 / 1.5
- [x] 郑攻击门槛 0.4
- [x] 唐/夏保持 0.7 / 0.45

### Task 2: 测试

- [x] 战斗修正单测
- [x] 配置锁定：唐/夏/魏修正与门槛
- [x] 20 局 15 年：至少两个非唐胜者
- [x] 20 局无错误、有攻城/灭国

### Task 3: 100 局验收

- [x] 统一 36/100（36%）
- [x] 胜者：魏 33、夏 3
- [x] 唐胜 0
- [x] 0 错误
- [ ] **未完成**：唐没有回到胜者名单，属于回摆过头，留 P4-05c-f
