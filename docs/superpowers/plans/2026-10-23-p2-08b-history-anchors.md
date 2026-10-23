# P2-08b 历史锚点 Implementation Plan

**状态:** 已实施（2026-10-23，379 passed；CodeReview 通过）。

**Goal:** 6 个锚点、窗口/条件/权重、active/broken、事件调度与 AI 目标偏置。

## 任务

1. `balance.history` 6 条锚点 + `BalanceSchema`。
2. `history.ts`：`observeAnchors` / `observeAllAnchors` / 破灭与警惕 flags / `event.schedule`。
3. `ai.ts`：观察锚点，按锚点权重选择出征目标。
4. `turn.ts`：日期推进后观察所有势力。
5. `history.test.ts`：激活、破灭不复活、窗口、调度、AI 目标、回合观察。
6. 文档与全量验证。
7. CodeReview 通过后提交推送。

## 验收

- 条件满足时目标偏向锚点；
- broken 后权重归零且不复活；
- 不刷兵/不传送；
- 379 项测试、typecheck/lint/build 通过。
