# P3-01 政策面板 Implementation Plan

**状态:** 已实施（2026-10-23，405 passed；CodeReview 通过）。

**Goal:** 朝政入口、3 槽位、14 政策分类卡、详情、4 次点击颁布/替换/废止、冲突/冷却/欠费提示。

## 任务

1. `PolicyPanel` 组件与分类/效果文案。
2. `GameShell` 启用“朝政”导航并切换主区域。
3. 政策欠费 flag 持久化，面板读取。
4. 面板 CSS。
5. `PolicyPanel.test.tsx`：入口、颁布、冲突、废止、欠费。
6. 文档与全量验证。
7. CodeReview 通过后提交推送。

## 验收

- 4 次点击完成颁布；
- 冲突/欠费有提示；
- 替换/废止需确认；
- 405 项测试、typecheck/lint/build 通过。
