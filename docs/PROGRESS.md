# 开发进度与交接

| 项目 | 内容 |
| --- | --- |
| 最后更新 | 2026-10-21 |
| 当前分支 | `feat/p0-scaffold` |
| 编写基线 | `6fbb604`（本文档提交后提交号会前进一位） |
| 当前阶段 | P1 垂直切片；P1-08 完成，下一步 P1-09 |
| 测试基线 | 168 passed；typecheck / lint / build 通过 |
| 交接前检查 | `git status`、`git log -1`，确认分支与未提交改动 |

> 本文件用于跨环境交接。任务定义与验收标准以 `docs/code-design/04-phase-tasks.md` 为准；本文件只记录“做到哪、怎么跑、下一步做什么、有哪些坑”。

## 1. 一眼看懂

- 单机、回合制、历史模拟 SLG；C++17 + CivetWeb 宿主托管 React 18 前端。
- 游戏规则在 `web/src/core`，纯 TypeScript，不依赖 React/DOM；浏览器内运行，也可在 Node 中无头测试。
- 当前可玩路径：主菜单 → 开始新游戏（唐，617 年正月，固定种子 42）→ SVG 主地图 5 城 → 点击城池打开右侧抽屉（五页签）。
- 内政页已可完整操作：9 条指令、默认太守、预览、确认执行、本月已执行禁用；军事/情报页签为占位。
- 人事页已可查看本城武将：占位立绘、五维、适性、特技、忠诚拆解，支持排序与筛选；敌方城池提示情报不足。
- 结束回合已闭环：检查清单（缺粮/欠饷/未执行内政/太守空缺）→ 确认结算 → 下月 → toast + 日志。
- **P1-08 武将列表与占位立绘已完成**；下一步 P1-09 最小战斗。

## 2. 当前进度

### 阶段

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| P0 工程骨架 | DONE | 宿主、前端外壳、数据 schema、构建链路；CI 配置已提交，未在本机复跑 |
| P1 垂直切片 | IN PROGRESS | P1-01 ~ P1-08 DONE；P1-09 ~ P1-10c TODO |
| P2 核心系统 | TODO | AI、人事、军事、外交、政策、事件、40 城 |
| P3 五套面板 | TODO | 政策/军事/外交/人事/城池面板 |
| P4 内容与打磨 | TODO | 事件、平衡、打包、性能 |
| P5 平衡与发布 | TODO | 试玩、缺陷修复、发布 |

### P1 任务

| ID | 任务 | 状态 | 备注 |
| --- | --- | --- | --- |
| P1-01 | 类型与初始状态 | DONE | `GameState`、617 正月、`assertValid` |
| P1-02 | 随机数与命令总线 | DONE | mulberry32、`fork`、`execute`、错误码 |
| P1-03 | 回合与经济 | DONE | 日期、季节、粮/金/人口/民心、日志 |
| P1-04 | 城池指令 | DONE | 9 条内政、每月一次、预览=结算 |
| P1-05 | 地图 | DONE | `map.json`、投影、Zustand store、`#/menu`/`#/game`、SVG 地图 |
| P1-06 | 城池面板 | DONE | Radix 抽屉、五页签、9 指令卡、执行人、预览、确认 |
| P1-07 | HUD 与结束回合 | DONE | 六项资源、警告、检查清单、toast、可展开日志 |
| P1-08 | 武将列表与占位立绘 | DONE | 本城列表、排序筛选、详情、忠诚拆解、`PlaceholderProvider` |
| P1-09 | 最小战斗 | **TODO（下一步）** | 编成、出征、月底结算、战报、易主 |
| P1-10a | 宿主存档 API | TODO | C++ `savesHandler`、双文件、槽位白名单 |
| P1-10b | 存档序列化 | TODO | `core/save.ts`、FNV-1a、迁移链 |
| P1-10c | 选槽与自动存档 | TODO | 3 槽位卡、历史惯性档位、自动写活跃槽 |

### 最近提交

| 提交 | 内容 |
| --- | --- |
| `6fbb604` | 文档：AI 历史惯性与条件锚点设计 |
| `38466fb` | P1-05：SVG 主地图与图层交互 |
| `10250b3` | P1-05：Zustand store 与游戏外壳 |
| `06aec0d` | P1-05：地图数据模型与投影层 |
| `3914527` | P1-04：城池内政指令与命令总线补全 |

## 3. 已落地模块

| 层 | 位置 | 状态 |
| --- | --- | --- |
| C++ 宿主 | `host/src/`、`cmake/` | P0 完成：端口探测、单实例、静态文件、`/api/health`、`/api/version` |
| 规则层 | `web/src/core/` | `types`、`rng`、`state`、`commands`、`city`、`economy`、`turn`、`turnChecklist`、`personnel`、`log`、`geo`、`map` |
| 数据层 | `web/src/data/` | Zod schema、`loader`、`mapLoader`、`scenario` |
| 应用层 | `web/src/app/` | Zustand store、Hash 路由、主菜单、HUD、结束回合清单、toast、日志条、SVG 地图、城池抽屉、内政与人事面板、占位立绘 |
| 内容 | `web/public/data/` | 5 城、3 势力、10 将、`balance.json`、`map.json` |
| 测试 | `web/src/test/` | 168 个用例（core / data / app） |

尚未创建：`core/ai/`、`core/save.ts`、`history.json`、`ai.json`、40 城/6 势力/80 将完整内容。

## 4. 新环境跑起来

环境要求：Node.js 20+、npm 10+、CMake 3.20+、C++17 编译器。

```bash
# 1. 安装前端依赖
cd web
npm ci

# 2. 基线验证
npm run typecheck
npm test
npm run lint
npm run build

# 3. 构建并启动宿主
cd ..
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j
./build/host/sui-end-host --no-browser
```

浏览器打开 `http://127.0.0.1:8080/`（端口占用会自动尝试 8081–8090）。

开发模式：

```bash
cd web
npm run dev          # Vite 5173，/api 代理到宿主 8080
# 另一个终端启动宿主：
./build/host/sui-end-host --no-browser --port 8080
```

注意：

- 生产验证必须走 `npm run build` + CMake 宿主，不能只测 Vite。
- `origin` 当前指向本机裸仓库 `../Project_1.git`；换环境后需要重新配置 remote。
- 固定种子 42 是 P1 的临时方案；P1-10c 接入选槽后再改。

## 5. 关键决策（换环境必须知道）

1. **单一权威状态**：只有 `GameState` 是事实来源；UI 状态不写存档。
2. **命令驱动**：玩家、AI、事件都只能发 `Command`，`commands.execute` 是唯一写入口。
3. **core 纯逻辑**：不依赖 React/DOM；规则测试全部可在 Node 跑。
4. **Zustand，不用 Immer**：core 已返回不可变状态，store 直接替换 `game`。
5. **地图数据与政治状态分离**：`map.json` 只存投影、坐标、道路、河流；归属和势力色从 `GameState` 派生。
6. **预览 = 结算**：`planDevelop` 只 peek 随机数不推进，`develop` 成功后才写回 `rng.counter`。
7. **确定性**：禁止 `Math.random`/`Date.now` 参与规则；AI 预算使用固定评估次数，不用墙钟截断。
8. **历史惯性**：史实只作限时、带条件的目标权重，不按时间轴播放命令；详见 AI 设计稿。
9. **首版范围**：40 城、6 势力（唐/郑/夏/瓦岗/西秦/梁）、80 将；当前样例仍是 5 城/3 势力/10 将。

## 6. 下一步：P1-09 最小战斗

目标：打通“编成 → 出征 → 月底结算 → 战报 → 城池易主”的最小战斗闭环，5 城场景可灭掉 1 个势力。

- 编成：从本城武将中选主将/副将，按统率与兵种适性给出基础兵力上限；只走命令总线。
- 出征：地图选择相邻敌城，行军与到达在 `turn.end` 的移动/战斗槽位结算，不即时改地图位置。
- 战斗：使用 GAME_DESIGN §5.3 的战力与伤亡公式，随机数只来自 `state.rng`，禁止墙钟。
- 战报：作为瞬时 `DomainEvent` 返回，UI 用弹窗展示；不写存档。
- 易主：城破后城池归属、驻军、民心/治安惩罚按设计落地；灭掉最后一个势力时给出结果。
- 验收：5 城场景可灭掉 1 个势力；战报数据完整；连续结算无负数或孤立城池。
- 相关文件：`web/src/core/types.ts`（`Army` 已预留）、新建 `web/src/core/battle.ts` 与 `military.ts`、`web/src/core/turn.ts`、`web/src/app/military/`。

P1-09 完成后进入 P1-10a/b/c 存档。

## 7. 已知缺口与风险

- P1-06/P1-07/P1-08 已做真实浏览器走查（城池抽屉、内政执行、结算清单、toast、日志展开、人事筛选与详情）；60fps 实测仍未做。
- 人事页当前只做“本城武将”；全局人事面板与在野/俘虏/官职分页属于 P3，导航“人事”仍为禁用占位。
- 忠诚拆解只计算回归、君主魅力、势力声望三项；官职、俸禄、相性、闲置、战败/离间标注“P2 接入”，且不参与月度结算。
- 敌方城池的人事页固定提示“情报不足”，情报等级系统在 P2-11 接入。
- “欠饷”当前定义为“军粮月耗超过月产、需要动用库存”；官员俸禄扣金在 P2 人事系统接入后再扩展警告口径。
- 检查清单目前只覆盖缺粮、欠饷、未执行内政、太守空缺；可招募人才、未回应外交、敌军进入视野分别在 P2/P3 接入。
- 2 月仍属冬季，欠饷警告会持续到 3 月春季粮产恢复，这是季节系数的预期行为。
- `npm audit` 在当前镜像源不可用，依赖漏洞扫描未完成。
- 没有 E2E（Playwright）；P3-09 鼠标审计阶段再考虑引入。
- 地图投影只覆盖华北 5 城；P2 接入 40 城时需扩到约东经 95–125、北纬 20–45，并重算道路控制点。
- Radix Dialog/Tabs 已启用，Tooltip 仍未使用。
- 军事/情报页签当前为占位，分别等 P3 军事面板、P2 情报系统。
- 存档尚未实现：宿主 `/api/saves/*`、`core/save.ts`、选槽/自动存档都在 P1-10。
- `history.json`、`ai.json`、`core/ai/` 尚未创建；P2-08a/P2-08b 才实施。
- 当前数据是 5 城样例，不能用来评估 40 城平衡。
- 分支名仍是 `feat/p0-scaffold`，已承载 P1 提交；换环境后如果另开分支，先确认合并/推送策略。

## 8. 文档导航

建议阅读顺序：

1. `README.md`：技术栈、构建、目录。
2. `docs/GAME_DESIGN.md`：总体设计、范围、历史惯性、数值锚点。
3. `docs/code-design/01-architecture.md`：进程、模块、状态、命令、AI 时序。
4. `docs/code-design/02-module-spec.md`：模块接口与数据契约。
5. `docs/code-design/04-phase-tasks.md`：任务定义、依赖、验收。
6. `docs/code-design/05-backend-interactions.md`：回合流水线与扩展槽位。
7. `docs/superpowers/specs/2026-10-19-save-system-design.md`：存档。
8. `docs/superpowers/specs/2026-10-21-ai-history-inertia-design.md`：AI 与历史惯性。

## 9. 交接检查清单

- [ ] `git status` 干净，确认分支与最新提交。
- [ ] `cd web && npm ci && npm run typecheck && npm test`，预期 168 passed。
- [ ] `npm run build`，再构建宿主并打开页面。
- [ ] 主菜单能开始新游戏，地图 5 城可点击，城池抽屉可打开/关闭。
- [ ] 内政页可完成一次开垦，执行后本月指令全部灰显。
- [ ] 人事页可排序/筛选武将，详情与忠诚拆解可展开，占位立绘无破图。
- [ ] 结束回合两次点击进入下月，toast 与日志同步；冬季欠饷警告可见。
- [ ] 阅读 `04-phase-tasks.md` 的 P1-09 与本文第 6 节。
- [ ] 完成任务后更新本文件、`04-phase-tasks.md` 状态与测试数。

## 10. 维护规则

- 每个任务完成后更新第 2、3、7 节，并同步 `04-phase-tasks.md` 的状态摘要。
- 阶段切换或交接前更新“编写基线”“测试基线”“下一步”。
- 不在本文件重复模块接口细节；接口以 `02-module-spec.md` 与两份专题设计稿为准。
- 数值平衡、AI 锚点内容等易漂移信息，只记录“在哪里”和“当前状态”，不复制具体数值。
