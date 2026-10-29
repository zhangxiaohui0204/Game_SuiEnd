# P4-12 批量指令与军团预设 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 一条命令对多城执行同一内政指令、为全部空缺太守位一键补任、把编成兵种配比存成可复用模板。

**Architecture:** 批量与补任都在规则层新增命令，逐城复用 `develop` / `planAppoint`，保证与手点完全等价；模板存 localStorage（设备偏好），只保存配比。

**Tech Stack:** TypeScript / Zustand / Radix Dialog / Vitest + Testing Library。

---

### Task 1: 批量同令

**Files:** Create `web/src/core/batch.ts`；Modify `web/src/core/types.ts`、`web/src/core/commands/index.ts`

- [x] `planBatchDevelop` / `batchDevelop`：按城池 id 排序、逐城 `develop`、跳过不中断
- [x] 返回 `batch.completed` 瞬时事件；日志回退到批量前再写一条汇总
- [x] `Command` 增加 `city.batchDevelop`，`can` 覆盖（无目标时 `E_PREREQUISITE`）
- [x] `test/core/batch.test.ts` 5 例

### Task 2: 一键补任太守

**Files:** `web/src/core/batch.ts`、`web/src/core/types.ts`、`web/src/core/commands/index.ts`

- [x] `planAppointGovernors` / `appointGovernors`：只补空缺、候选限本城、君主除外、走 `planAppoint`
- [x] `Command` 增加 `personnel.appointGovernors`，`can` 覆盖并给差异化原因
- [x] 测试并入 `batch.test.ts`（只填空缺 + 幂等 + 无空缺失败）

### Task 3: UI

**Files:** Create `web/src/app/city/BatchDevelopDialog.tsx`、`web/src/app/military/armyTemplates.ts`；Modify `GameShell.tsx`、`PersonnelScreen.tsx`、`ArmyFormDialog.tsx`、`styles.css`

- [x] HUD「批量」按钮 + `BatchDevelopDialog`（9 指令 chips、实时预览、一次确认、toast）
- [x] 人事·官职页「一键补任」按钮（禁用原因取 `can`）
- [x] 编成弹窗「编成模板」区块：套用 + 存为模板（自动命名，上限 6）
- [x] 样式：`.batch-actions` / `.office-head` / `.army-templates*`，按钮 ≥32px

### Task 4: 测试与文档

- [x] `test/app/BatchDevelop.test.tsx` 2 例、`test/app/armyTemplates.test.ts` 4 例
- [x] `npm run typecheck && npm test && npm run lint && npm run format:check && npm run build`（544 passed）
- [x] 更新 `docs/PROGRESS.md`（§6.45）、`docs/code-design/04-phase-tasks.md`（P4-12 DONE）
- [ ] `bc-code-review` 复审至无 critical/high，提交并推送

---

## 验收对照

| 设计稿验收项 | 落点 |
| --- | --- |
| 1 一次确认完成 | `BatchDevelopDialog` 单次 `dispatch` + core 测试 1 |
| 2 与逐城等价 | 复用 `develop`，core 测试断言事件数与完成数一致 |
| 3 跳过原因可见 | 弹窗预览 + 确认按钮 `title` + UI 测试 2 |
| 4 一键补任 | `appointGovernors` + core 测试 4/5 |
| 5 模板 ≤5 次点击 | 编成弹窗模板 chips，3 次点击 |
| 6 零存档影响 | 模板在 localStorage，批量不新增状态字段 |
