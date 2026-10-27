# P4-05c 平衡公平性与反领先者 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修正模拟器默认让唐独占玩家事件的问题，并让弱势 AI 优先合攻城池最多的领先势力。

**Architecture:** 给 `simulateGame` 增加 `playerFactionId`；CLI 默认 `--player=rotate` 按种子轮换玩家；AI 目标选择在无历史锚点时优先领先势力的邻城。

**Tech Stack:** TypeScript / Vitest / `npm run sim`。

---

### Task 1: 玩家势力轮换

- [x] `SimGameOptions.playerFactionId`
- [x] `SimGameResult.playerFactionId`
- [x] `run.ts --player=rotate|tang|zheng|...`
- [x] CSV 输出 `playerFactionId`
- [x] worker 传递 `--player`
- [x] 测试：指定 xia、固定种子复现
- [x] 测试：六势力各跑 1 年不报错

### Task 2: 领先势力优先合攻

- [x] `leadingFactionId`（排除自己）
- [x] 历史锚点优先，其次领先势力邻城，最后最弱邻城
- [x] 测试：郑军从洛阳优先攻唐河东，而不是夏洺州

### Task 3: 基线验证

- [x] `npm run typecheck && npm test`（466 passed）
- [x] `npm run lint && npm run build`
- [x] 100 局 × 15 年：18% 统一，0 错误
- [ ] **未完成**：18 次统一仍全部为唐；P4-05c 势力数据/机制平衡未闭环
