# P3-07 事件弹窗 Implementation Plan

**状态:** 已实施（2026-10-26，437 passed；CodeReview 通过）。

**Goal:** 事件自动弹出、选项高亮与后果预览、二次确认、队列与稍后处理。

## 任务

1. `EventDialog`：立绘、文本、2–4 选项、预览、确认。
2. GameShell 从 `pendingEvents` 派生事件队列。
3. 与战报的显示顺序、HUD 重开按钮。
4. 稍后处理，不丢失 offer。
5. CSS、组件测试与既有回合测试兼容。
6. 文档、全量验证、提交推送。

## 验收

- 单击选项不误执行；
- 确认后才写状态；
- 多事件队列可连续处理；
- 437 项测试、typecheck/lint/build 通过。
