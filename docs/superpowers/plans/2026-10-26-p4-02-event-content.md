# P4-02 事件样例接入 Implementation Plan

**状态:** 已实施（2026-10-26，455 passed；CodeReview 通过）。

**Goal:** 10 历史 + 5 随机 + 1 专用 fallback 事件、随机节奏、fallback 与日志。

## 任务

1. 事件数据加 category/weight，补 5 个随机样例。
2. `rollEvents` 分离历史/随机，随机每回合最多 1 个并走独立 RNG。
3. `fallbackEventId` 执行与 `event.fallback` 日志。
4. EventDialog 显示事件分类。
5. 测试、文档、全量验证、提交推送。

## 验收

- 16 个事件 schema 通过（10 历史 + 5 随机 + 1 fallback）；
- 首轮 9 历史 + 1 随机；
- 条件破坏触发 fallback；
- 不重复、日志可追溯；
- 455 项测试通过。
