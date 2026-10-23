# P2-08a 势力 AI 骨架 Implementation Plan

**状态:** 已实施（2026-10-23，370 passed；CodeReview 通过）。

**Goal:** 非玩家势力确定性命令生成、预算、战略评估与 20 回合可复现。

## 任务

1. `balance.ai` + `BalanceSchema`：预算、默认档、三国策。
2. `types.ts`：`ai.run` 命令。
3. `ai.ts`：`assessFaction`、`runAiFactions`、单势力运营/招募/军事。
4. `commands/index.ts`：`ai.run` 与 `turn.end` 开关接线。
5. `ai.test.ts`：预算、合法性、开关、20 回合确定性。
6. 文档与全量验证。
7. CodeReview 通过后提交推送。

## 验收

- AI 命令全部经过 `can`/`execute`，无非法命令；
- 每势力评估 ≤200、命令 ≤50；
- 固定种子 20 回合命令序列与最终状态一致；
- 370 项测试、typecheck/lint/build 通过。
