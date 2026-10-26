# P3-10 通用组件与视觉动效 Implementation Plan

**状态:** 已实施（2026-10-26，444 passed；CodeReview 通过）。

**Goal:** 建立 Button/Tabs/Modal/Tooltip/Toast/StatBar/EmptyState 通用组件，统一禁用态与动效。

## 任务

1. 通用组件实现。
2. 接入人事页签、军事/外交空状态、HUD toast、政策按钮、StatBar。
3. 统一动效 token 与 reduced-motion。
4. 测试通用组件。
5. 文档、全量验证、提交推送。

## 验收

- 组件风格/禁用态统一；
- 无 alert；
- 444 项测试、typecheck/lint/build 通过。
