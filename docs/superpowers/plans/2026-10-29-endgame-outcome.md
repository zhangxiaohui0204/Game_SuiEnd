# 终局判定与结算画面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 玩家统一天下或被灭国时给出终局结算画面，并封盘拒绝后续命令；零存档迁移。

**Architecture:** `core/outcome.ts` 用纯函数从 `GameState` 派生结局（不写状态）；应用层在 `GameShell` 渲染终局弹窗、在 `gameStore.dispatch`/`can` 前置闸门。存活势力口径与 `core/military.ts` 的 `stillAlive` 一致（仍有城池）。

**Tech Stack:** TypeScript 5.6 / React 18 / Zustand / Radix Dialog / Vitest + Testing Library。

---

## 文件结构

| 文件 | 责任 |
| --- | --- |
| `web/src/core/outcome.ts`（新建） | 派生终局：`aliveFactionIds` / `deriveOutcome` / `Outcome` |
| `web/src/core/types.ts`（改） | `ErrorCode` 增加 `E_GAME_OVER`（仅词表） |
| `web/src/app/game/EndgameDialog.tsx`（新建） | 终局展示与「返回主菜单」，纯 props 驱动、无关闭按钮 |
| `web/src/app/game/GameShell.tsx`（改） | 计算 outcome、插入弹窗优先级、终局时不再弹事件 |
| `web/src/app/store/gameStore.ts`（改） | `dispatch` / `can` 前置闸门 |
| `web/src/app/styles.css`（改） | `.endgame-dialog` 系列样式，复用既有 token |
| `web/src/test/core/outcome.test.ts`（新建） | 7 例派生判定 |
| `web/src/test/app/EndgameDialog.test.tsx`（新建） | 5 例界面与闸门 |

---

### Task 1: 规则层派生

**Files:** Create `web/src/core/outcome.ts`; Modify `web/src/core/types.ts:267-278`; Test `web/src/test/core/outcome.test.ts`

- [ ] **Step 1: 写失败测试** — 用 `initGame` 造局面后手工清空城池，覆盖：只剩玩家→victory；玩家 0 城→defeat；多势力→null；残留空势力不计存活；玩家 id 不存在→null；`monthsPlayed` 617-01=1 / 618-01=13；同 state 两次调用深度相等。
- [ ] **Step 2: 跑测试确认失败** — `npm test -- src/test/core/outcome.test.ts`，预期模块不存在。
- [ ] **Step 3: 实现**

```ts
export type OutcomeKind = 'victory' | 'defeat';

export interface Outcome {
  kind: OutcomeKind;
  factionId: string;
  factionName: string;
  date: GameDate;
  monthsPlayed: number;
  cityCount: number;
  officerCount: number;
  aliveFactionCount: number;
}

/** P1-01：全剧本固定 617 年正月开局。 */
const START_YEAR = 617;
const START_MONTH = 1;

export function aliveFactionIds(state: GameState): string[] { /* cities 去重 → 过滤 factions → 字典序 */ }

export function deriveOutcome(state: GameState): Outcome | null { /* 缺失→null；0 城→defeat；唯一存活且是玩家→victory；否则 null */ }
```

- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `feat(P4-13): 终局派生判定`

### Task 2: 应用层闸门

**Files:** Modify `web/src/app/store/gameStore.ts:185-218`; Test 并入 `EndgameDialog.test.tsx`

- [ ] **Step 1: 写失败测试** — 终局局面下 `dispatch({type:'turn.end'})` 与 `can({type:'turn.end'})` 均返回 `code === 'E_GAME_OVER'`，且 `game` 引用不变。
- [ ] **Step 2: 跑测试确认失败**（当前返回 `ok: true`）
- [ ] **Step 3: 实现** — `dispatch`/`can` 在 `execute`/`canCommand` 之前插入：

```ts
const outcome = deriveOutcome(game);
if (outcome !== null) {
  return {
    ok: false,
    code: 'E_GAME_OVER',
    message: outcome.kind === 'victory' ? '天下已定，无需再发号施令' : '势力已亡，无法继续行动'
  };
}
```

- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `feat(P4-13): 终局封盘闸门`

### Task 3: 结算画面

**Files:** Create `web/src/app/game/EndgameDialog.tsx`; Modify `web/src/app/styles.css`（追加在 `.battle-dialog` 系列之后）

- [ ] **Step 1: 实现组件** — Radix `Dialog.Root open`（不可关闭）、无关闭按钮、`role="dialog"` 标题为「天下归一」/「势力覆亡」；统计行显示共历、城池、武将、存活势力；footer 唯一按钮「返回主菜单」回调 `onLeave`。
- [ ] **Step 2: 样式** — 复用 `--paper/--gold/--line/--shadow`，胜利金色描边、败亡赤色描边；`prefers-reduced-motion` 下不播放动画。
- [ ] **Step 3: 提交** `feat(P4-13): 终局结算画面`

### Task 4: 外壳接线

**Files:** Modify `web/src/app/game/GameShell.tsx`

- [ ] **Step 1: 写失败测试** — 构造终局局面渲染 `GameShell`，断言弹窗出现、战绩正确；点「返回主菜单」后 `#/menu` 且 `game === null`。
- [ ] **Step 2: 实现** — `const outcome = useMemo(() => (game ? deriveOutcome(game) : null), [game])`；渲染顺序改为 检查清单 → 战报 → 终局 → 事件，且事件条件追加 `outcome === null`；`onLeave={handleLeave}`。
- [ ] **Step 3: 跑测试确认通过**
- [ ] **Step 4: 提交** `feat(P4-13): 外壳接入终局弹窗`

### Task 5: 文档与回归

- [ ] **Step 1:** `npm run typecheck && npm test && npm run lint && npm run build`
- [ ] **Step 2:** 更新 `docs/PROGRESS.md`（§6.42、测试基线）、`docs/code-design/04-phase-tasks.md`（P4-13 DONE）
- [ ] **Step 3:** `bc-code-review` 复审至无 critical/high
- [ ] **Step 4:** 提交并推送

---

## 验收对照

| 设计稿验收项 | 落点 |
| --- | --- |
| 1 统一可判定 | Task 1 测试 1 |
| 2 败亡可判定 | Task 1 测试 2 |
| 3 终局可见 | Task 3 + Task 4 测试 1 |
| 4 终局封盘 | Task 2 测试 1 |
| 5 战报优先 | Task 4 渲染顺序 |
| 6 零迁移 | 不触碰 `SAVE_VERSION`/`MIGRATIONS`，全量回归 |
