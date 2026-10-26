# P4-03 平衡模拟器 Implementation Plan

**状态:** 已实施（2026-10-26，457 passed；1000 局 3m17s；CodeReview 通过）。

**Goal:** 无头 1000 局模拟、JSON/CSV 指标、固定种子可复现。

## 任务

1. AI 增加 includePlayer 选项。
2. `simulateGame`：AI → 回合 → 事件 → 结束条件。
3. `run.ts` CLI：参数、并行 worker、JSON/CSV。
4. Node 类型与 package 脚本。
5. 确定性测试与 1000 局实测。
6. 文档、提交推送。

## 验收

- `npm run sim` 默认 1000 局；
- 1000 局 3m17s（4 核）；
- 输出 metrics.json/games.csv；
- 457 项测试通过。
