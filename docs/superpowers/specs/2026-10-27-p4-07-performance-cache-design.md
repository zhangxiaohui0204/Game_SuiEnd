# P4-07 性能与缓存设计（selector 记忆化 · 地图分层 · 立绘 LRU · 静态缓存 · 懒加载 · 量化报告）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-27 |
| 状态 | 待用户评审 |
| 对应任务 | P4-07 性能与缓存 |
| 上游文档 | `code-design/03-build-and-host.md`（静态资源缓存表）、`GAME_DESIGN.md` §宿主静态资源、`2026-10-26-p3-11-responsive-performance-design.md`（分包与遗留项） |
| 影响范围 | `web/src/app/map/*`、`web/src/app/**`（面板懒加载与 memo）、`web/src/app/personnel/*`（立绘 LRU）、`web/src/app/common/*`、`web/src/perf/*`（新增基准）、`web/scripts/*`（新增探针）、`host/src/server.cpp`、`docs/qa/p4-07-perf-report.md`（新增记录） |
| 不在本次范围 | 真实立绘资源与图集；Web Worker；WASM；服务端预渲染；P5 的 1000 局平衡模拟（P4-03 已覆盖） |

## 1. 目标与验收

任务验收（`04-phase-tasks.md` P4-07）：**月底结算 ≤ 100ms；60fps；内存 ≤ 500MB**。

| # | 验收项 | 目标 | 测量方法与判定 |
| --- | --- | --- | --- |
| 1 | 月底结算耗时 | p95 ≤ **100ms** | `npm run perf:rules`：晚期局面（≥10 年、40 城、AI 开启）连续结算 N 回合，输出 p50/p95/max；`web/src/test/perf/settleBudget.test.ts` 断言软上限 **250ms**（防病态回归，不进 CI 红线） |
| 2 | 交互帧率 | 平均 ≥ **60fps**（帧时间 p95 ≤ 20ms） | `npm run perf:probe`：Firefox headless + geckodriver，rAF 采样地图悬停/切换面板/打开抽屉三条动线，输出平均 FPS 与 p95 帧时间 |
| 3 | 内存 | Firefox 进程树 RSS ≤ **500MB** | 同一探针在采样结束时统计**探针自己拉起的**进程树 RSS（含浏览器开销，属保守上界），记录数值 |
| 4 | 四项缓存/记忆化落地 | 有回归测试 | 见 §3.2~§3.4；地图分层与 selector 记忆化用**渲染计数测试**锁定 |

测量结果统一写入 `docs/qa/p4-07-perf-report.md`（环境、版本、原始数字、结论、复现命令）。

## 2. 现状盘点

| 交付项 | 现状 | 缺口 |
| --- | --- | --- |
| selector 记忆化 | 各面板订阅整个 `state.game`；派生数据部分用 `useMemo`；无 `React.memo` | 任一 dispatch 都重渲染所有挂载面板；`MilitaryOverview` 对**每支军团**（含行军/围城）都执行 `Object.keys(game.cities).some(cityId => can(...))`，即 O(军团 × 40 城 × plan) 次校验（P3-03 审查已标记） |
| 地图分层 | `GameMap` 已分层渲染（底纹/河流/道路/节点），`buildMapView` 有 `useMemo` | 静态层与节点层在同一组件内，状态变化时全部重渲染；`MapNode` 未 memo，回调每次新建引用 |
| 立绘 LRU | `PlaceholderProvider` 本地渲染占位，零图片请求 | 图片分支完全无缓存；接入图集后每次重渲染都会重新解码 |
| 静态缓存 | 宿主只注册 `/api/*`，静态文件走 CivetWeb 默认 `document_root` | **文档规定的 Cache-Control 策略未实现**：`index.html` 不缓存、`/assets/*` 长缓存 |
| 面板懒加载 | 5 个视图面板 + 抽屉全部静态 import | 首屏 JS 含未访问面板；P3-11 遗留项 |

环境事实：仅有 `/usr/bin/firefox` 与 `/snap/bin/geckodriver`（无 Chromium、无 Playwright/Selenium 依赖），Node v22。P3-11 曾用「Firefox headless + WebDriver」测量视口但没有留下可复现脚本。

## 3. 设计

### 3.1 规则层基准（月底结算）

- 新增 `web/src/perf/benchTurn.ts` + `npm run perf:rules`：
  1. `initGame(seed 617)` 后按模拟器同路径推进，构造**晚期局面**（默认 10 年）；AI 参战方式与真实对局一致——`flags['settings.ai.enabled'] = 1` 后 `turn.end` 会在结算前内联执行 `runAiFactions`（见 `core/commands/index.ts:180`），因此计时覆盖 AI 决策 + `resolveTurn` 全链路；
  2. 在晚期局面上连续结算 N=60 回合，逐回合计时（`performance.now()` 只允许出现在 `web/src/perf` 与 UI 层，**规则层不得引入计时**，见 `01-architecture.md` §随机数约束）；
  3. 输出 JSON：`{ date, cities, armies, officers, p50, p95, max, perTurnMs[] }`。
- `web/src/test/perf/settleBudget.test.ts`：同一条构造路径，断言 `p95 <= 250ms`，并把实测值 `console.log` 出来，便于回归时对比；阈值可被 `PERF_TURN_BUDGET_MS` 环境变量覆盖。
- 不把 100ms 红线写进 CI 断言：CI 机器性能未知，硬阈值会变成假红。红线只在报告里以实测值对比。
- 成本约束：晚期局面构造 + 60 回合结算必须控制在**单次测试 5 秒内**；超出就把默认年数降到 8 年或把回合数降到 30，取舍记入报告。

### 3.2 视图层：地图分层与 selector 记忆化

**地图分层**（`web/src/app/map/`）：

- 拆出 `MapStaticLayers`（`React.memo`）：底纹、网格、河流、道路四层；props 只有 `rivers`/`roads` 路径数据与两个图层开关，**与 GameState 无关**，状态变化时不再重渲染。
- 节点层单独渲染 `view.nodes`；`MapNode` 用 `React.memo` 包裹。
- `GameMap` 内所有传给子组件的回调用 `useCallback` 固定引用（`handleNodeSelect`、`setHoveredCityId` 包装、`onSelectCity` 透传），否则 memo 失效。
- 行军路线折线保持 `useMemo`（依赖 route + nodeById）。

**selector 记忆化**（应用层）：

- `MilitaryOverview`：
  - `marchAvailable` 只在 `army.stance === 'defend'` 时才计算（当前对全部军团都算）；
  - 全量 `can()` 结果用一次 `useMemo` 按 `game` 计算，避免每次渲染重复扫描 40 城；
  - 军团卡片抽成 `ArmyCard`（`React.memo`），列表用 `useMemo` 排序。
- 其余面板：仅在**有派生计算或列表项较多**处加 `useMemo` / `React.memo`（人事 80 将列表、外交 6×6 矩阵、朝政政策卡）。不做无依据的全量 memo —— 目标是去掉重复计算，不是堆 API。
- 约束：所有 memo 的依赖必须来自不可变数据（`GameState` 每次 dispatch 整体替换，引用比较天然有效），不得引入深比较。

**回归测试**（`web/src/test/app/renderBudget.test.tsx`）：

- 注入渲染计数器，断言：状态变更（如 `settings.historyInertia`）后**静态层与城池节点的渲染次数为 0**；
- 选中城池变化时仅 `selected` 相关节点重渲染；
- `MilitaryOverview` 在混编军团（1 驻守 + 1 行军）下 `can` 调用次数等于"驻守军团数"× 城数上限，而不是"军团数"× 城数。

### 3.3 立绘 LRU

- 新增 `web/src/app/common/lruCache.ts`：泛型 `LruCache<K, V>`，按**条目上限**淘汰（`maxEntries`，默认 120），暴露 `get/set/has/delete/clear/size`；get 命中会刷新 LRU 次序。
- 新增 `web/src/app/personnel/portraitCache.ts`：`getPortraitImage(officerId, variant, url)` —— 命中返回缓存的 `HTMLImageElement`（浏览器已解码，重挂载不重新请求/解码），未命中则 `new Image()` 预载并入缓存；`clear()` 供读档/换局时调用，避免跨局残留。
- `OfficerPortrait` 图片分支改用该缓存；占位分支不变（当前 provider 仍返回 placeholder，缓存只在注入真实图片 provider 时生效）。
- 单测：命中/未命中、超上限淘汰最久未用、`clear()`、同一 key 不重复创建 `Image`。

### 3.4 静态缓存（宿主）

`host/src/server.cpp`：在注册 `/api/*` 之外，新增静态资源 handler，用 `mg_send_mime_file2(conn, path, mime, extraHeaders)` 输出文档规定的缓存头（该 API 在随包 CivetWeb 1.15 中可用，`build/_deps/civetweb-1.15/src/civetweb.c:10208`）：

| 路径 | Cache-Control | 说明 |
| --- | --- | --- |
| `/`、`/index.html`、其他非 API 路径 | `no-cache, must-revalidate` | 版本更新立即生效；同时兼容 Hash 路由 |
| `/assets/*`（文件名带 hash） | `public, max-age=31536000, immutable` | 一年长缓存 |
| `/data/*.json` | `public, max-age=604800` | 配置数据，随版本号变化；一周短缓存 |
| `/portraits/*` | `public, max-age=31536000, immutable` | 图集按内容 hash 命名（与 P4-07 的 LRU 配套） |

- **必须保留路径安全**：解析后的绝对路径必须仍在 `document_root` 之内（`std::filesystem::weakly_canonical` + 前缀比较），否则 404；不新增目录列举。
- ETag/Last-Modified 由 CivetWeb 自动附带，行为不变；文件不存在返回 404，`/api/*` 之外的非静态路径回落到 `index.html`（Hash 路由兼容）。
- 验证：`curl -I` 四条路径断言 Cache-Control；`/assets/../../etc/passwd`、`/assets/%2e%2e%2f` 等穿越尝试断言 404/400。

### 3.5 面板懒加载

- `PolicyPanel`、`PersonnelScreen`、`MilitaryOverview`、`DiplomacyPanel`、`CityDrawer` 改为 `React.lazy` + 单个 `<Suspense fallback>`（骨架用现有 `.panel` 样式）；`GameShell` 只保留地图与外壳的静态 import。
- 说明：规则层（`core/*`）已被 `gameStore` 静态引用，无法懒加载；本项只切 UI 代码，收益体现在首屏 JS 体积与解析时间，报告里给出前后对比。
- 测试：现有面板测试多用 `findBy*/waitFor`，lazy 后仍是异步解析；若个别用例直接 `getBy*` 需要补 `await`。

### 3.6 浏览器探针（FPS / 内存）

新增 `web/scripts/perf-probe.mjs`（**零新依赖**，直连 W3C WebDriver HTTP API）：

1. 以固定端口拉起 `geckodriver`（记录 PID），创建 Firefox headless 会话（`moz:firefoxOptions.args=['-headless']`）；
2. 打开 `http://127.0.0.1:<port>/#/`，点击「在槽位 1 开新局」进入对局（宿主用 `--saves <临时目录>` 启动，避免污染真实存档）；
3. `execute/sync` 注入 rAF 采样器（记录每帧 delta 到 `window.__perfFrames`）；
4. 依次执行三条动线：地图悬停 40 城、切换五个导航面板、打开/关闭城池抽屉；
5. `execute/sync` 取回帧数据，计算平均 FPS、p95 帧时间、最长帧；
6. 采样结束后，沿**自身拉起的进程树**（geckodriver → firefox 子进程）汇总 RSS（`/proc/<pid>/status` 或 `ps -o rss=`），避开用户已开的浏览器；
7. 输出 JSON 与可直接粘进报告的表；失败时打印 WebDriver 原始响应以便定位。

- 脚本**不进 CI**（依赖本机 Firefox），跑法写进 `docs/qa/p4-07-perf-report.md` 与 README 的"常用参数/脚本"一带。
- 判定：平均 FPS ≥ 60 且 p95 帧时间 ≤ 20ms 记 PASS；不达标时报告给出具体动线与长帧位置，作为 P5 优化输入。

## 4. 测试计划

| 层 | 用例 | 断言 |
| --- | --- | --- |
| core/perf | `settleBudget.test.ts` | 晚期局面 p95 ≤ 250ms；打印实测 p50/p95/max |
| app 渲染 | `renderBudget.test.tsx` | 无关状态变更时静态层与节点渲染次数为 0；军务 `can` 调用次数按驻守军团计 |
| app 组件 | `lruCache.test.ts`、`portraitCache.test.ts` | 命中/淘汰/清理语义；同 key 不重复建 Image |
| app 面板 | 既有 5 个面板测试 | lazy 化后仍全绿（按需补 `await`） |
| 宿主 | curl 冒烟（人工/脚本） | 四条路径 Cache-Control 正确；穿越与不存在路径 404/400；`/api/*` 行为不变 |
| 构建 | `npm run build` | 首屏 JS 分包后主 chunk 体积记录（前后对比） |

## 5. 兼容与风险

- **行为不变优先**：本轮全部改动不得改变规则层输出（固定种子回放哈希不变）、存档格式与 API 契约；`typecheck/lint/test/build` 必须全绿。
- `React.lazy` 会让面板首次打开有一次性加载（本地文件、几十 KB 级）；`Suspense` 骨架避免白屏。
- 地图 memo 依赖引用稳定性，若后续新增传入新对象 props 会使 memo 失效 —— 用渲染计数测试锁住。
- 探针只在 Linux + Firefox + geckodriver 环境可跑；Windows 打包（P4-08）不受影响，但报告需注明测量环境。
- 本机 geckodriver 来自 snap（`/snap/bin/geckodriver`），存在**snap 沙箱无法拉起 `/usr/bin/firefox`** 的可能：探针失败时先打印 WebDriver 原始响应，再退化为「jsdom 渲染基准 + 人工 Firefox 抽查」，并把限制写进报告（不静默降级为"通过"）。
- 内存指标含浏览器自身开销，属保守上界；若超线，先看是否浏览器基线偏高，再定位 JS 堆（可在报告中加 `about:memory` 人工补充）。
- `perf:rules` 的晚期局面构造依赖 AI，AI 行为变化会改变耗时；报告记录构造参数（种子、年数），保证可复现。

## 6. 计划变更

- P4-07（2 人日）细化为四块：规则层基准 → 视图层（分层/memo/懒加载/LRU）→ 宿主静态缓存 → 探针与量化报告。
- 依赖不变（P3-11 → P4-07）；新增两份可复现脚本（`perf:rules`、`perf:probe`）作为 P5-01/P5-03 的输入。
