# P4-07 性能与缓存 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把"月底结算 ≤100ms、60fps、内存 ≤500MB"变成可复现的量化结论，并落地四项缓存/记忆化（selector 记忆化、地图分层、立绘 LRU、静态缓存）与面板懒加载。

**Architecture:** 规则层加 headless 基准脚本（`web/src/perf`）；视图层用 `React.memo` + 引用稳定的回调 + `React.lazy` 降低重渲染与首屏体积；立绘走通用 LRU；宿主用 `mg_send_mime_file2` 补齐文档规定的 Cache-Control；浏览器侧用零依赖 WebDriver 探针采 FPS/内存。

**Tech Stack:** TypeScript / React 18 / Vitest / Vite / C++17（CivetWeb 1.15）/ geckodriver（W3C WebDriver）。

**设计稿:** `docs/superpowers/specs/2026-10-27-p4-07-performance-cache-design.md`（实现以此为准）

**Scope:** 不做真实立绘资源、Web Worker、WASM、SSR；`perf:probe` 不进 CI。

---

### Task 1: 视图层——地图分层与 selector 记忆化

**Files:**
- Modify: `web/src/app/map/GameMap.tsx`、`web/src/app/map/MapNode.tsx`
- Create: `web/src/app/map/MapStaticLayers.tsx`
- Modify: `web/src/app/military/MilitaryOverview.tsx`
- Create: `web/src/test/app/renderBudget.test.tsx`

- [ ] 抽出 `MapStaticLayers`（`React.memo`，props 仅 rivers/roads 路径与两个图层开关，不依赖 GameState）
- [ ] `MapNode` 用 `React.memo`；`GameMap` 内 `handleNodeSelect`、hover 回调用 `useCallback` 固定引用
- [ ] `MilitaryOverview`：`marchAvailable` 只在 `stance === 'defend'` 时计算；全量 `can()` 结果按 `game` 用一次 `useMemo` 摊平；军团卡片抽 `ArmyCard`（`React.memo`）
- [ ] 其余面板只在有派生计算处补 `useMemo`（人事 80 将列表、外交矩阵、政策卡），不做无依据的全量 memo
- [ ] 渲染计数测试：无关状态变更（如 `settings.historyInertia`）后静态层与城池节点渲染 **0 次**；选中城池变化只重渲染相关节点；军务面板 `can` 调用次数按**驻守**军团数计

**验证：** `npx vitest run src/test/app` + `npm run typecheck && npm run lint`

### Task 2: 懒加载与立绘 LRU

**Files:**
- Modify: `web/src/app/game/GameShell.tsx`（`React.lazy` + `Suspense`）
- Create: `web/src/app/common/lruCache.ts`、`web/src/app/personnel/portraitCache.ts`
- Modify: `web/src/app/personnel/OfficerPortrait.tsx`
- Create: `web/src/test/app/lruCache.test.ts`、`web/src/test/app/portraitCache.test.ts`

- [ ] `PolicyPanel` / `PersonnelScreen` / `MilitaryOverview` / `DiplomacyPanel` / `CityDrawer` 改 `React.lazy`，`GameShell` 提供统一 `Suspense` 骨架（复用 `.panel` 样式）
- [ ] `LruCache<K,V>`：按条目上限淘汰，`get/set/has/delete/clear/size`，get 命中刷新次序；`maxEntries` 默认 120
- [ ] `portraitCache`：命中返回缓存 `HTMLImageElement`，未命中 `new Image()` 预载入缓存；`clear()` 供读档/换局
- [ ] `OfficerPortrait` 图片分支改用该缓存（占位分支不变）
- [ ] 既有面板测试在 lazy 化后保持全绿（必要时把 `getBy*` 补成 `await findBy*`）
- [ ] 记录 lazy 化前后首屏 JS 体积（`npm run build` 输出）

**验证：** `npx vitest run src/test/app && npm run build`

### Task 3: 宿主静态缓存

**Files:**
- Modify: `host/src/server.cpp`

- [ ] 注册静态资源 handler：`/`、`/index.html`、其他非 API 路径 → `no-cache, must-revalidate`；`/assets/*` → `public, max-age=31536000, immutable`；`/data/*.json` → `public, max-age=604800`；`/portraits/*` → `public, max-age=31536000, immutable`
- [ ] 用 `mg_send_mime_file2` 输出，保留 ETag/Last-Modified；**解析后路径必须仍位于 document_root 内**，否则 404；不新增目录列举
- [ ] 未匹配的非 API 路径回落 `index.html`（Hash 路由兼容）
- [ ] curl 冒烟：四条路径的 Cache-Control、`/assets/../host/src/main.cpp` 与 `%2e%2e%2f` 穿越尝试 404/400、`/api/health` 行为不变

**验证：** `cmake --build build -j` + curl 冒烟（启动 `--no-browser --port 9013 --saves /tmp/p4-07-saves`）

### Task 4: 规则层基准（月底结算）

**Files:**
- Create: `web/src/perf/benchTurn.ts`、`web/src/test/perf/settleBudget.test.ts`
- Modify: `web/package.json`（`perf:rules` 脚本，已在计划外由主控预置）

- [ ] `perf:rules`：`initGame(seed 617)` → 开 `settings.ai.enabled` → 推进到 ≥10 年晚期局面 → 连跑 60 回合逐回合计时 → 输出 `{date, cities, armies, officers, p50, p95, max, perTurnMs[]}` JSON
- [ ] 计时只出现在 `web/src/perf`（规则层禁止 `performance.now()`）
- [ ] `settleBudget.test.ts`：同构造路径，`p95 <= 250ms`（可由 `PERF_TURN_BUDGET_MS` 覆盖），并打印实测 p50/p95/max
- [ ] 单次测试控制在 5s 内；超时则降年数/回合数并记录取舍

**验证：** `npm run perf:rules`、`npx vitest run src/test/perf`

### Task 5: 浏览器探针（FPS / 内存）

**Files:**
- Create: `web/scripts/perf-probe.mjs`（零新依赖，直连 W3C WebDriver HTTP）
- Modify: `web/package.json`（`perf:probe` 脚本，已预置）

- [x] 拉取 geckodriver（记录 PID）→ 建 headless Firefox 会话 → 打开 `http://127.0.0.1:<port>/#/` → 点「在槽位 1 开新局」
- [x] 注入 rAF 采样器，跑三条动线（悬停 40 城 / 切换五个面板 / 开合城池抽屉），输出平均 FPS、p95 帧时间、最长帧；另加 idle / idleFocused 对照段
- [x] 沿自身拉起的进程树统计 RSS（不触碰用户已开的浏览器），并用 `about:blank` 基线算出游戏增量
- [x] 失败时打印 WebDriver 原始响应；**不静默降级为通过**
- [x] 归因 A/B：overlay `backdrop-filter`（250ms 主因）与节点 hover `scale(1.12)`（悬停掉帧主因），均已修复
- [x] 结果落 `docs/qa/p4-07-perf-report.md`（含复现命令、环境与 `build/host/web` 同步陷阱）

**验证：** 宿主跑 `web/dist` + 临时存档目录，`npm run perf:probe` 输出 JSON 与报告表

### Task 6: 报告、文档与全量验证

**Files:**
- Create: `docs/qa/p4-07-perf-report.md`
- Modify: `docs/PROGRESS.md`、`docs/code-design/04-phase-tasks.md`、`README.md`

- [x] 报告：环境、四项验收的实测值（含 250ms 软阈值 vs 100ms 红线的对比）、四条动线 FPS、RSS、首屏 JS 前后对比、限制与复现命令
- [x] `PROGRESS.md`：当前阶段/测试基线、§6.39「P4-07 已完成」、风险清单（探针环境限制、内存口径）
- [x] `04-phase-tasks.md` P4-07 → DONE；`README.md` 当前状态行 + P4-07 条目 + 新脚本说明
- [x] `npm run typecheck && npm run lint && npx prettier --check src && npm test && npm run build`
- [x] `bc-code-review` 复检，达到"允许合并"后等待用户授权提交

---

## 完成定义（DoD）

- 四条验收项都有**实测数字**（不是"看起来没问题"）：结算 p50/p95、平均 FPS 与 p95 帧时间、进程树 RSS、首屏 JS 前后。
- 渲染计数测试锁住 memo（无关状态变更 0 次重渲染）；军务 `can` 不再按全军团扫描。
- 宿主四条路径缓存头正确且穿越尝试被拒；`/api/*` 与存档行为不变。
- 规则层零改动（固定种子回放哈希不变）、全量测试/typecheck/lint/build 全绿。
