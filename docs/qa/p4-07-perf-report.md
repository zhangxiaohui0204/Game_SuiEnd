# P4-07 性能与缓存实测报告

日期：2026-10-27
任务：P4-07 性能与缓存（`docs/superpowers/specs/2026-10-27-p4-07-performance-cache-design.md`）
基线提交：`daddba7`（P4-06）

## 1. 结论摘要

| # | 验收项 | 目标 | 实测 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | 月底结算耗时 | p95 ≤ 100ms | **p95 6.17ms**（p50 5.36 / max 7.43，60 回合） | **PASS** |
| 2 | 交互帧率 | 平均 ≥ 60fps | **58.3–59.1fps**（warm 两轮）；p50 17.06ms | **接近达标**（差 0.9–1.7fps） |
| 3 | 帧时间 | p95 ≤ 20ms | **17.16ms**（两轮一致） | **PASS** |
| 4 | 内存 | ≤ 500MB | **增量 202.4 / 207.0 MB**（浏览器基座 ~995MB 另计） | **PASS** |

一句话：结算余量充足（约为红线的 6%）；帧时间与内存达标；平均帧率仍差 1–2fps，剩余长帧集中在面板/抽屉**首次进入时的挂载**，悬停路径已从 54fps 恢复到 60fps。

## 2. 测量环境

| 项 | 值 |
| --- | --- |
| 系统 | Ubuntu 22.04.5 LTS x64 |
| 浏览器 | Firefox 158.0.1 headless（geckodriver 0.37.1，snap 包） |
| Node | v22.19.0 |
| 宿主 | `build/host/sui-end-host`，`--no-browser --port 9014 --saves /tmp/p4-07-saves` |
| 前端 | `web/dist`（懒加载分包后主 chunk 192.95 kB） |
| 局面 | 唐，617 年正月新局；探针自动开槽并进入对局 |

## 3. 方法

### 3.1 规则层结算（`npm run perf:rules`）

- `initGame(seed 617)` → 开启 `settings.ai.enabled` → 按模拟器同路径推进 120 个月构造晚期局面（632-01；40 城 / 3 军团 / 80 将）→ 连续 `execute(turn.end)` 60 次，逐回合 `performance.now()` 计时。
- 计时覆盖 **AI 决策 + 结算全链路**：`turn.end` 在 AI 开关打开时会先内联 `runAiFactions`，再 `resolveTurn`。
- 口径说明：浏览器里玩家的**事件选项属于 UI 时间**，不计入结算耗时，因此基准不调用 `autoResolveEvents`。

### 3.2 浏览器探针（`npm run perf:probe`）

- 零新依赖，直连 W3C WebDriver：拉起 geckodriver → 创建 headless 会话 → 打开 `#/` → 开新局 → 注入 rAF 采样器。
- 动线：**悬停 40 城**、**依次切换 5 个面板**、**打开并关闭城池抽屉**；另加 **idle**（2 秒零交互）与 **idleFocused**（`window.focus()` 后 2 秒零交互）作为环境对照。
- cold = 首遍（含首次 chunk 加载与首次挂载），warm = 紧接重跑（页面不刷新）。
- 内存：同一会话内先在 `about:blank` 采 `baselineRss`，游戏跑完后采 `gameRss`，两者都统计**探针自己拉起的进程树**（geckodriver → firefox 及其 content/GPU 子进程），`delta = game - baseline`。

## 4. 结果

### 4.1 结算耗时

| 指标 | 值 |
| --- | --- |
| 局面 | 632-01 · 40 城 · 3 军团 · 80 将 |
| p50 / p95 / max | **5.36ms / 6.17ms / 7.43ms** |
| 60 回合合计 | 0.32s |
| 回归阈值 | `p95 ≤ 250ms`（`PERF_TURN_BUDGET_MS` 可覆盖），实测约为阈值 2.5% |

### 4.2 帧率与帧时间（修复后，两轮）

| 段 | avgFps | p50 | p95 | max | 样本 |
| --- | --- | --- | --- | --- | --- |
| cold | 57.7 / 57.2 | 17.06 | 17.16 | 83.5 / 83.6 | 459 / 456 |
| warm | **59.1 / 58.3** | 17.06 | **17.16** | 66.4 / 83.1 | 449 / 444 |
| idle（对照） | 60.4 / 60.1 | 17.14 | 17.16 | 17.18 | 120 |
| idleFocused（对照） | 60.2 / 60.4 | 17.14 | 17.16 | 17.16 | 121 |

warm 分动线（avgFps / p95 / max）：

| 动线 | 第 1 轮 | 第 2 轮 |
| --- | --- | --- |
| 悬停 40 城 | 60.1 / 17.14 / 17.18 | 58.9 / 17.16 / 33.24 |
| 切换 5 面板 | 58.7 / 17.16 / 66.06 | 58.1 / 17.16 / 83.08 |
| 开合抽屉 | 58.3 / 17.16 / 66.36 | 57.4 / 17.16 / 67.38 |

- idle 对照 60.1–60.4fps、p95 17.14ms，说明本环境**可以**跑到 ~60fps，"60Hz 天花板"不成立；warm 的 58–59fps 是交互开销。
- 剩余差距来自面板/抽屉**首次进入**的一次 66–83ms 挂载帧（每段 1 次），不是持续掉帧。

### 4.3 内存

| 指标 | 第 1 轮 | 第 2 轮 |
| --- | --- | --- |
| baselineRss（blank，12 进程） | 999.7 MB | 993.5 MB |
| gameRss | 1202.1 MB | 1200.5 MB |
| **delta（游戏增量）** | **202.4 MB** | **207.0 MB** |

口径：total 含 Firefox 基座（单主进程约 460–530MB），不能作为游戏内存；delta 才是游戏带来的增量，且仍含它触发的 content/渲染进程增长，属**保守上界**。

## 5. 优化前后对比与归因

| 指标（warm） | 优化前 | 优化后 |
| --- | --- | --- |
| avgFps | 47.1–50.6 | **58.3–59.1** |
| p95 帧时间 | 33.2–34.2ms | **17.16ms** |
| max 帧 | 249.4–250.5ms | 66.4–83.1ms |
| 切换 5 面板 max | 249.4–250.3ms | 66.1–83.1ms |
| 开合抽屉 max | 183.7–199.7ms | 66.4–67.4ms |
| delta RSS | 255.4–312.1MB | 202.4–207.0MB |

归因过程（A/B 全部通过探针**注入覆盖**完成，不改源码）：

| 实验 | 结果 | 结论 |
| --- | --- | --- |
| 去掉 overlay `backdrop-filter` | 切面板 max 250→50/83ms；抽屉 166–183→51–66ms；warm p95 33→17.16ms | **满屏 blur 在软件合成下触发整屏重绘**，是 250ms 阻塞的唯一主因 |
| 去掉节点 hover `scale(1.12)` | 悬停段 54.2–55.1fps → **60.1fps / p95 17.14 / max 17.18** | **SVG `<g>` 缩放触发重栅格化**，是悬停掉帧主因 |
| 去掉 tooltip | 悬停 57.5fps / p95 17.16 | tooltip 为次要因素（约 2.6fps），未做进一步处理 |
| 抽屉独立 Suspense | max 无显著变化 | 无收益，但保留（首次加载 chunk 不再替换地图，UX 更好） |
| 路由合并为单一 `GameShell` 实例 | max 无显著变化 | 非本问题根因；保留（避免 `#/game`↔`#/city/:id` 切换时卸载重建外壳，属正确性修复） |

## 6. 落地改动

| 类别 | 改动 |
| --- | --- |
| selector 记忆化 | `MilitaryOverview` 的 `marchAvailable` 只对驻守军团计算，全量 `can()` 按 `game` 摊平一次；`ArmyCard` 抽 memo；面板派生列表（人事 80 将、外交矩阵、政策卡）补 `useMemo` |
| 地图分层 | `core/map.ts` 拆出 `buildMapStaticLayers(map)` / `buildMapNodes(state,map,selected)`；新增 `MapStaticLayers`（memo，不依赖 GameState）；`MapNode` memo；hover/select 回调用 `useCallback` 固定 |
| 立绘 LRU | `common/lruCache.ts`（默认 120 条）+ `personnel/portraitCache.ts`（缓存已解码 `HTMLImageElement`，读档/换局 `clear()`）；`OfficerPortrait` 图片分支接入 |
| 静态缓存 | `host/src/static_files.cpp` 按路径分层输出 Cache-Control（见 §7）；路径规范化与包含性校验自行完成 |
| 懒加载 | 5 个面板 + 城池抽屉改 `React.lazy`；主 chunk 264.74→**192.95 kB**（gzip 81.56→61.88） |
| 性能修复 | 去掉 2 处 overlay `backdrop-filter`；去掉节点 hover 缩放 |
| 基准工具 | `npm run perf:rules`（`web/src/perf/benchTurn.ts`）、`npm run perf:probe`（`web/scripts/perf-probe.mjs`）、`web/src/test/perf/settleBudget.test.ts` |
| 渲染预算 | `web/src/test/app/renderBudget.test.tsx`：无关状态变更后静态层/节点渲染 **0 次**；军务 `can` 扫描 40 次（1 驻守×40 城），旧口径 80 次 |

## 7. 宿主静态缓存实测

| 路径 | Cache-Control | 状态 |
| --- | --- | --- |
| `/`、`/index.html`、SPA 回落 | `no-cache, must-revalidate` | 200（带 `If-None-Match` 时 304） |
| `/assets/*` | `public, max-age=31536000, immutable` | 200 |
| `/data/*.json` | `public, max-age=604800` | 200 |
| `/portraits/*` | `public, max-age=31536000, immutable` | 200（临时样本验证后已清理） |

穿越与异常：`/assets/../../host/src/main.cpp`、`%2e%2e%2f`、二次编码 `%252e%252e%252f`、`..%5c..%5c` 全部 404；`/assets/`（目录）404；`/assets/nope.js` 404；未注册 `/api/unknown` 404；静态路径 `PUT` 405。`/api/health`、`/api/version`、`/api/saves`（PUT/GET/DELETE）行为不变。

实现取舍：CivetWeb 的静态托管会**无条件**写自己的 Cache-Control（`static_file_max_age`，默认 3600），因此 no-cache 类交回 CivetWeb（缓存头由 `static_file_cache_control` 统一提供，保留 ETag/304），长/短缓存类由宿主自行输出唯一头。

## 8. 复现命令

```bash
# 规则层结算基准
cd web && npm run perf:rules            # 可加 --seed=617 --years=10 --turns=60 --out=...
# 结算回归测试（p95 ≤ 250ms，可用 PERF_TURN_BUDGET_MS 覆盖）
npx vitest run src/test/perf

# 浏览器探针（需先构建并同步宿主静态目录）
npm run build
cd .. && rm -rf build/host/web && cmake -E copy_directory web/dist build/host/web
./build/host/sui-end-host --no-browser --port 9014 --saves /tmp/p4-07-saves &
cd web && npm run perf:probe -- --port 9014 --out /tmp/p4-07.json
```

**复现陷阱**：宿主服务的是 `build/host/web`，由 CMake 在构建 host 时从 `web/dist` 拷贝。只跑 `npm run build` 不会更新它——会让探针测到旧包（本次诊断过程中曾因此得出错误结论）。务必按上面的 `copy_directory` 步骤同步，并用 `curl -s http://127.0.0.1:9014/ | grep -o 'assets/index-[^\"]*'` 与 `web/dist/index.html` 核对资产名。

## 9. 限制与后续

- avgFps 58.3–59.1，差 1–2fps；剩余为面板/抽屉首次挂载的一次 66–83ms 帧（未逐步插桩，属推断）。若 P5 仍需压到 60fps，建议对面板首挂做预挂载或分帧挂载。
- 真实 GPU 桌面环境未测：`backdrop-filter` 的代价在软件合成下被放大，本次按最差环境处理（直接移除），视觉上以更高不透明度背景补偿，无功能影响。
- 内存为进程树口径，未做 `about:memory` 的 JS 堆细分。
- 探针不进 CI（依赖本机 Firefox + geckodriver）；报告中的绝对值仅代表本机环境。
- 懒加载只切 UI 代码：规则层被 `gameStore` 静态引用，首屏仍需加载核心规则。
