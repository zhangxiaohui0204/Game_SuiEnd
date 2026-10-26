# P3-04 战前 / 战报 / 俘虏 Implementation Plan

**状态:** 已实施（2026-10-26，423 passed；CodeReview 通过）。

**Goal:** 战前军令 UI、战报增强、俘虏四动作与持久入口。

## 任务

1. `ArmyOrdersDialog`：阵法/战法/单挑/围城。
2. 军务面板与城市军事页接入军令入口。
3. `BattleReportDialog` 展示阵法/战法/单挑/士气/围城/俘获。
4. `CaptiveDialog`：招降/收押/释放/处决与二次确认。
5. `GameShell` 接入俘虏弹窗与战报回调。
6. CSS 与组件测试。
7. 文档、全量验证、CodeReview、提交推送。

## 验收

- 战前军令可写回；
- 战报可读且含俘获；
- 四动作可用，处决红色二次确认；
- 423 项测试、typecheck/lint/build 通过。
