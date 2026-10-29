# P4-11 新手引导与帮助 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新玩家不看文档能完成首月：首月引导条 + 图鉴帮助面板 + 历史惯性说明，全部走 localStorage，零存档影响。

**Architecture:** 引导文案抽成常量数组，引导条与帮助面板共用同一份数据；引导状态放在 `useOnboarding` hook（localStorage + 内存兜底）；帮助面板走 `React.lazy` 与既有面板一致，入口复用被禁用的「图鉴」导航项。

**Tech Stack:** React 18 / TypeScript / Zustand（只读）/ Radix Dialog / Vitest + Testing Library。

---

### Task 1: 引导条

**Files:** Create `web/src/app/onboarding/onboardingSteps.ts`、`web/src/app/onboarding/useOnboarding.ts`、`web/src/app/onboarding/OnboardingBar.tsx`

- [ ] **Step 1:** `ONBOARDING_STEPS`：4 条 `{ id, title, body }`，文案取自设计稿 §2.1 表格。
- [ ] **Step 2:** `useOnboarding()`：`{ visible, step, total, next, prev, skip, complete, restart }`，`STORAGE_KEY = 'sui-end.onboarding.v1'`，读写包 `try/catch`。
- [ ] **Step 3:** `OnboardingBar`：`role="status"` 文本条 + 「跳过 / 上一步 / 下一步」，末步按钮为「开始游戏」；按钮 ≥32px。
- [ ] **Step 4:** `GameShell` 在 `activeView === 'map'` 且 `visible` 时渲染，位置在地图区标题下方。

### Task 2: 帮助面板与导航

**Files:** Create `web/src/app/help/HelpPanel.tsx`；Modify `web/src/app/game/GameShell.tsx`

- [ ] **Step 1:** `HelpPanel` 三页签（首月四步 / 规则速查 / 历史惯性），复用 `common/Tabs`；首月页用 `ONBOARDING_STEPS` 渲染并带「重看首月引导」。
- [ ] **Step 2:** `NAV_ITEMS` 第 7 项启用：`enabled` 放到 index 6、`active` 加 `activeView === 'help'`、`title` 补文案、`handleNav` 增加分支。
- [ ] **Step 3:** `activeView` 联合类型加 `'help'`，主区域加 `activeView === 'help' ? <HelpPanel />` 分支（`lazy` 加载）。

### Task 3: 历史惯性说明与样式

**Files:** Modify `web/src/app/game/GameShell.tsx`、`web/src/app/styles.css`

- [ ] **Step 1:** HUD「历史惯性」标签包进 `common/Tooltip`，文案见设计稿 §2.3。
- [ ] **Step 2:** 样式：`.onboarding-bar` 系列（横幅、步骤计数、按钮组）、`.help-panel` 系列（页签、条目列表、重看按钮），复用既有 token；窄视口纵向排列。

### Task 4: 测试与文档

**Files:** Create `web/src/test/app/Onboarding.test.tsx`

- [ ] **Step 1:** 5 个用例（见设计稿 §4）：首步与末步、写完标记后消失、已看过不显示、图鉴可用且三页签、重看引导。
- [ ] **Step 2:** `npm run typecheck && npm test && npm run lint && npm run format:check && npm run build`
- [ ] **Step 3:** 更新 `docs/PROGRESS.md`（§6.43、测试基线）、`docs/code-design/04-phase-tasks.md`（P4-11 DONE）
- [ ] **Step 4:** `bc-code-review` 复审至无 critical/high，提交并推送

---

## 验收对照

| 设计稿验收项 | 落点 |
| --- | --- |
| 1 首次可见 | Task 1 Step 4 + 测试 1 |
| 2 纯鼠标走完 | Task 1 Step 3 + 测试 1 |
| 3 不再打扰 | Task 1 Step 2 + 测试 2/3 |
| 4 帮助可用 | Task 2 + 测试 4 |
| 5 可重看 | Task 2 Step 1 + 测试 5 |
| 6 历史惯性说明 | Task 3 Step 1 |
| 7 零存档影响 | 全程不触碰 `GameState`，全量回归 |
