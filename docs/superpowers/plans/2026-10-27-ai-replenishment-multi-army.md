# P4-05a AI 补员/多军团/持续进攻 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 AI 低驻军时征兵、从边境城编军、最多三军团、败退后继续组织进攻。

**Architecture:** 扩展 AI 配置；在 `runFaction` 中优先征兵、按边境/驻军选择编军城市、按统率上限裁剪兵力、循环处理所有军团。

**Tech Stack:** TypeScript / Vitest / 现有命令总线。

---

### Task 1: 配置

- [x] `ai.maxArmiesPerFaction`（P4-05a 默认 3，P4-05b 校准为 2）
- [x] `attackThreshold` 进入势力 profile
- [x] 降低 AI 最低守军，出征使用 `available` 兵力

### Task 2: 补员与编军

- [x] 驻军低于 `minGarrison * 2` 时优先 `recruit`
- [x] 候选城优先边境，再按驻军排序
- [x] 按主将 `统率 × 100` 裁剪兵团，避免 `E_PREREQUISITE`

### Task 3: 多军团与持续进攻

- [x] 处理 `factionArmies` 全部军团
- [x] 每势力最多 `maxArmiesPerFaction`
- [x] 败退/粮尽/低士气分别处理
- [x] 历史权重测试隔离攻击门槛

### Task 4: 验证

- [x] `npm run typecheck && npm test`（462 passed）
- [x] `npm run lint && npm run build`
- [x] 20 局 × 8 年：415 次攻城、40 次灭国
- [ ] 统一率仍为 0，留 P4-05b/后续 AI 调优
