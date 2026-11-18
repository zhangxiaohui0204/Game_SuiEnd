# 开发进度与交接

| 项目       | 内容                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 最后更新   | 2026-11-12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 当前分支   | `feat/p0-scaffold`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 编写基线   | 工作区未提交（立绘第二批 20 人 + 年龄/生平改动；最近提交 `7bfc17b`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 当前阶段   | **P5 平衡与发布进行中**；P0 ~ P4 代码全部完成，P3-09 人工签收 0/3 留发布前。P5-01 1000 局基线 + P5-02 数值回补 DONE。**P5-03 首轮试玩反馈：第一批（F5/F1/F3/F2）DONE；第二批（F7 访贤纳士 + 20 人贤才池 / F4 文案）DONE**；第三批 F6 事件扩充需存档 v3，未开工。**P5-05 发布文档 DONE**；**架构治理 DONE**。**P5-04 DONE（2026-11-02）**；**人物立绘累计 30 人 DONE（2026-11-11，两批，§6.59/§6.61）**；**人物年龄基准与生平简介 DONE（2026-11-12/13，§6.62）**，含魏征、秦叔宝两张重画；**立绘第三批 20 人 DONE（2026-11-13，§6.63），累计 50/100，贤才池 20/20**；**生平全量化 100/100（§6.64）**；**立绘第四批 20 人 DONE（§6.65），累计 70/100**；**立绘第五批 30 人 DONE（2026-11-16，§6.66），100/100 全量完成**。⚠ **首轮试玩的平衡反馈因 AI 未参战而作废，需重跑**。下一步：重跑完整试玩 + P3-09 人工签收 + 立绘第四批 |
| 测试基线   | **701 passed**；typecheck / lint / check:arch / check:docs 全通过；结算 p95 6.17ms；warm p95 帧时间 17.16ms；游戏内存增量 202–207MB；双平台打包冒烟通过。200 局模拟统一率 **31.5%**（魏33/唐17/夏13，0 错误；修正君主出生年前基线 29.0%）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 交接前检查 | `git status`、`git log -1`，确认分支与未提交改动                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

> 本文件用于跨环境交接。任务定义与验收标准以 `docs/code-design/04-phase-tasks.md` 为准；本文件只记录“做到哪、怎么跑、下一步做什么、有哪些坑”。

## 1. 一眼看懂

- 单机、回合制、历史模拟 SLG；C++17 + CivetWeb 宿主托管 React 18 前端。
- 游戏规则在 `web/src/core`，纯 TypeScript，不依赖 React/DOM；浏览器内运行，也可在 Node 中无头测试。
- 当前可玩路径：主菜单 → 选择存档槽位（空槽开新局 / 有档继续）→ SVG 主地图 40 城 → 点击城池打开右侧抽屉（五页签）→ 结束回合自动存档。
- 新局固定种子 42（唐，617 年正月）；活跃槽在返回主菜单后清空，读档会恢复状态与游玩时长。
- 内政页已可完整操作：9 条指令、默认太守、预览、确认执行、本月已执行禁用；情报页签为占位。
- 人事页已可查看本城武将：立绘（100 人，全部）、年龄、生平（100 人）、五维、适性、特技、忠诚拆解，支持排序与筛选；敌方城池提示情报不足。P5-03/F7 起城池人事页另有「访贤纳士」，与本城内政共用每月 1 个行动位。
- 军事页已可编成/解散军团；P3-03 起从军务面板进入地图目标模式，多跳选择敌城/友城出征，确认前显示路线与粮耗预览。
- 宿主存档 API 已落地：`/api/saves` 3 槽位列表、`/api/saves/:slot` 读写删、双文件与 8MB 上限。
- 选槽与自动存档已接入：主菜单 3 张槽位卡（势力/年月/时长/缩略图占位）、空槽开新局立即写入、有档续玩、摘要缺失可二次确认删除。
- 结束回合已闭环：检查清单（缺粮/欠饷/未执行内政/太守空缺）→ 确认结算 → 下月 → toast + 日志 + 战报 → 自动写活跃槽。
- 历史惯性档位（关闭/弱/中/强，默认中）写入 `flags['settings.historyInertia']`，随存档持久化，供 P2 AI 使用。
- P2-01 人事与忠诚已在规则层落地：月度忠诚结算（回归/魅力/相性/声望/闲置）、低忠诚出走与叛变、招募/赏赐/招降/释放/处决；人事面板入口留待 P3-06。
- P2-02 官职与任命已在规则层落地：中央官职/太守槽位、任命/罢免、太守内政加成、空缺查询、每月俸禄与欠薪忠诚惩罚；任命 UI 留待 P3-06。
- P2-03 军团与行军已在规则层落地：多跳路线/ETA、月底逐跳移动、友城驻防、撤回、运粮、补给线与断粮降士气；目标选择已由 P3-03 接入地图目标模式。
- P2-04 战斗深化已在规则层落地：阵法/战法/单挑/俘获/围攻与战力预估，100 场固定种子测试通过；战前与战报 UI 留待 P3-04。
- P2-05 外交已在规则层落地：关系值、9 类动作、次月答复、条约 tick/撕毁、宣战敌意与和平吞并；外交面板留待 P3-05。
- P2-06 政策已在规则层落地：3 槽位、14 项政策、颁布/替换/废止、月度进度与欠费暂停、modifier 聚合；政策面板留待 P3-01。
- P2-07 事件引擎已在规则层落地：10 个样例事件、受限条件 DSL、选项/效果、延迟事件与去重；事件弹窗留待 P3-07。
- P2-08a 势力 AI 骨架已在规则层落地：三国策、战略评估、城市开发/招募/编军/出征/撤退、每势力确定性预算与 20 回合可复现；默认关闭，P3-08 接入。
- P2-08b 历史锚点已在规则层落地：6 条锚点、窗口/条件/权重、active/broken 永久状态、警惕值、事件调度与 AI 目标偏置；不刷兵、不传送。
- P2-09 40 城已接入：40 城全连通、无孤立、邻接双向一致，地图 40 节点/55 道路可渲染。
- P2-10 6 势力/80 将已接入：唐/郑/夏/隋/魏/吴，40 城重分配为 14/8/1/8/5/4；79 名势力将 + 1 名在野，40 城均有合法太守。P5-03/F7 追加 20 名贤才（`factionId`/`cityId` 双 `null`），当前共 **100 将**。
- P2-11 情报最小版已落地：势力对等级 0–3、斥候/潜入、可见度裁剪、6 个月降级、离间门槛与 AI 区间估计；情报 UI 留待 P3 后续面板。
- P2-12 继承与君主寿命已落地：年度病故、立储/撤销、AI 自动即位、声望/忠诚/相性切换、无继承人分裂与固定种子复现；继承 UI 留待 P3-06。
- P3-01 政策面板已接入：朝政导航、3 槽位、14 政策分类卡、详情、4 次点击颁布/替换、废止二次确认、冲突/冷却/欠费提示。
- P3-02 军务面板已接入：军务导航、全势力军团列表、行军路线/ETA、编成弹窗、主将/副将点选槽位、四项兵种配比滑块、粮草滑块、月耗/可支撑预估、超统率拦截。
- P3-04 战前/战报/俘虏已接入：阵型/战法/单挑/围城军令、战报增强、俘虏招降/收押/释放/处决与危险色二次确认。
- P3-05 外交面板已接入：接壤/交战/条约筛选、势力详情、9 类动作、低/中/高成功率区间、条约与 6×6 关系矩阵。
- P3-06 人事面板已接入：本势力/在野/俘虏/官职四页签、筛选、赏赐、任命/罢免、招募、立储与俘虏入口。
- P3-07 事件弹窗已接入：事件队列、君主立绘（已出图或占位）、2–4 选项、后果预览、二次确认与稍后处理。
- P3-08 鼠标审计已完成：禁用按钮原因补齐、紧凑按钮 ≥32px、输入/键盘依赖清单；文本输入仅保留命名例外（当前未开放）。
- P3-09 自动化鼠标走查完成：内政导航打开君主城、完成开垦、五面板切换；人工签收包 `docs/qa/p3-09-human-signoff.md` 已建立，0/3 待真实测试者执行。
- P3-10 通用组件已接入：Button/Tabs/Modal/Tooltip/Toast/StatBar/EmptyState、动效 token 与 reduced-motion；无 alert。
- P3-11 响应式/性能已完成：真实 Firefox 1366/1920/1024/911 无横向溢出；HUD 3 列资源卡；Vite 分包后主 JS 241KB、无 >500KB 警告。
- P4-01 事件工具已完成：事件 schema 严格白名单、重复 ID/选项、schedule/fallback 引用校验、`npm run check:events` 与 CI 拦截。
- P4-02 事件样例已完成：10 历史 + 5 随机 + 1 专用 fallback、每回合 1 个随机、突厥链 fallback、事件分类标签与日志。
- P4-03 平衡模拟器已完成：`npm run sim`、全 AI 无头、JSON/CSV、4 worker；1000 局 3m17s。
- P4-04a 战斗核心已完成：质量/兵种克制/三阶段/概率城破/AI 门槛。
- P4-05a AI 补员/多军团已完成：低驻军征兵、边境优先编军、最多 2 军团、持续进攻。
- P4-05b AI 推进/统一已完成：编军候选回退、断粮残军解散、腹地军团边境集结；100 局 15 年统一率 32%。
- P4-06 存档迁移已完成：存档版本升 v2，新增真实可执行的 v1→v2 迁移链（校验和先于迁移、字段回填与运行时兜底同源）；宿主版本白名单 `[1, 2]`；主菜单对"版本过高/损坏档"给出差异化提示与删除引导；真实 v1 fixture 回归 + 宿主端到端冒烟通过。
- P4-07 性能与缓存已完成：结算 p95 6.17ms、warm p95 帧时间 17.16ms、游戏内存增量 202–207MB；修复两处真实卡顿（overlay `backdrop-filter` 与地图节点缩放），地图静态层/节点 memo、军务 `can` 扫描收敛、面板懒加载（主 chunk 264.7→193.0KB）、立绘 LRU、宿主静态缓存分层；实测报告 `docs/qa/p4-07-perf-report.md`。

## 2. 当前进度

### 阶段

| 阶段          | 状态         | 说明                                                                                                                                       |
| ------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| P0 工程骨架   | DONE         | 宿主、前端外壳、数据 schema、构建链路；CI 配置已提交，未在本机复跑                                                                         |
| P1 垂直切片   | DONE         | P1-01 ~ P1-10c DONE；选槽/读档/自动存档闭环已通过组件测试，浏览器走查待复跑                                                                |
| P2 核心系统   | DONE         | P2-01 ~ P2-12 全部 DONE；规则层与 40 城/6 势力/100 将已接入                                                                                |
| P3 五套面板   | DONE（代码） | P3-01 ~ P3-11 代码 DONE；P3-09 人工签收 0/3 留发布前                                                                                       |
| P4 内容与打磨 | DONE（代码） | P4-01 ~ P4-13 全部 DONE（P4-05c/P4-05c-b/P4-05c-d/P4-05c-e 为子项 PARTIAL，已并入 P4-05 验收）；P3-09 人工签收与干净 VM 验收留 P5          |
| P5 平衡与发布 | IN PROGRESS  | P5-01 基线 + P5-02 回补 DONE；P5-03 第一批 + 第二批 DONE（F5/F1/F3/F2/F7/F4）；**P5-05 发布文档 DONE**；第三批 F6 待存档 v3；P5-04/06 待做 |

### P1 任务

| ID     | 任务               | 状态 | 备注                                                                  |
| ------ | ------------------ | ---- | --------------------------------------------------------------------- |
| P1-01  | 类型与初始状态     | DONE | `GameState`、617 正月、`assertValid`                                  |
| P1-02  | 随机数与命令总线   | DONE | mulberry32、`fork`、`execute`、错误码                                 |
| P1-03  | 回合与经济         | DONE | 日期、季节、粮/金/人口/民心、日志                                     |
| P1-04  | 城池指令           | DONE | 9 条内政、每月一次、预览=结算                                         |
| P1-05  | 地图               | DONE | `map.json`、投影、Zustand store、`#/menu`/`#/game`、SVG 地图          |
| P1-06  | 城池面板           | DONE | Radix 抽屉、五页签、9 指令卡、执行人、预览、确认                      |
| P1-07  | HUD 与结束回合     | DONE | 六项资源、警告、检查清单、toast、可展开日志                           |
| P1-08  | 武将列表与占位立绘 | DONE | 本城列表、排序筛选、详情、忠诚拆解、`PlaceholderProvider`             |
| P1-09  | 最小战斗           | DONE | 编成/解散、相邻出征、月底战斗、战报、易主与灭国                       |
| P1-10a | 宿主存档 API       | DONE | `/api/saves` 列表与读写删、双文件、白名单、8MB 上限                   |
| P1-10b | 存档序列化         | DONE | `core/save.ts`、FNV-1a、迁移链、形状与不变式校验                      |
| P1-10c | 选槽与自动存档     | DONE | `app/save/saveApi.ts`、3 槽位卡、历史惯性 4 档、turn.end 自动写活跃槽 |

### P2 任务

| ID     | 任务           | 状态 | 备注                                                                     |
| ------ | -------------- | ---- | ------------------------------------------------------------------------ |
| P2-01  | 人事与忠诚     | DONE | `GameState.personnel`、月度忠诚结算、招募/赏赐/招降/释放/处决、出走/叛变 |
| P2-02  | 官职与任命     | DONE | `office` 配置、任命/罢免、太守加成、空缺查询、俸禄与忠诚分项             |
| P2-03  | 军团与行军     | DONE | 多跳路线/ETA、月底移动、驻防、撤回、运粮、补给线                         |
| P2-04  | 战斗深化       | DONE | 阵法/战法/单挑/俘获/围攻、战力预估、100 场固定种子                       |
| P2-05  | 外交           | DONE | 关系值、9 类动作、条约/tick/撕毁、次月答复、和平吞并                     |
| P2-06  | 政策           | DONE | 3 槽位、14 项政策、颁布/替换/废止、月推进、modifier 聚合                 |
| P2-07  | 事件引擎       | DONE | 10 个样例事件、条件 DSL、选项/效果、延迟事件、去重                       |
| P2-08a | 势力 AI 骨架   | DONE | 三国策、战略评估、运营/军事命令、确定性预算与 20 回合复现                |
| P2-08b | 历史锚点       | DONE | 6 条锚点、active/broken、目标权重、警惕、事件调度                        |
| P2-09  | 40 城数据接入  | DONE | 40 城、地形、初始归属、连通/对称校验、地图 40 节点/55 道路               |
| P2-10  | 6 势力/80 将   | DONE | 唐/郑/夏/隋/魏/吴、40 城重分配、80 将、每城合法太守                      |
| P2-11  | 情报系统最小版 | DONE | `intel.recon`、等级 0–3、可见度、6 个月降级、离间门槛                    |
| P2-12  | 继承与君主寿命 | DONE | 年度病故、立储/撤销、AI 自动即位、声望/忠诚/相性、无继承人分裂           |

### 最近提交

| 提交      | 内容                                     |
| --------- | ---------------------------------------- |
| `0e1d001` | P1-10b：存档序列化、FNV-1a、迁移链与校验 |
| `4295fcd` | P1-10a：宿主存档 API                     |
| `bbe2a3c` | P1-09：最小战斗闭环                      |
| `7277721` | P1-08：武将列表与占位立绘                |
| `beb890f` | P1-07：HUD 与结束回合闭环                |

## 3. 已落地模块

| 层       | 位置                  | 状态                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C++ 宿主 | `host/src/`、`cmake/` | P0 完成：端口探测、单实例、静态文件、`/api/health`、`/api/version`；P1-10a 新增 `/api/saves` 双文件存取                                                                                                                                                                                                                                                                               |
| 规则层   | `web/src/core/`       | `types`、`rng`、`state`、`commands`、`city`、`economy`、`turn`、`turnChecklist`、`personnel`、`personnelSettle`、`personnelCommands`、`talent`（P5-03/F7 访贤）、`offices`、`battle`、`military/`、`diplomacy`、`policy`、`modifiers`、`events`、`ai`、`history`、`save`、`log`、`geo`、`map`、`threat`、`outcome`、`succession`、`intel`、`batch`                                    |
| 数据层   | `web/src/data/`       | Zod schema、`loader`、`mapLoader`、`scenario`；实体契约在 `web/src/contracts/`                                                                                                                                                                                                                                                                                                        |
| 应用层   | `web/src/app/`        | Zustand store、Hash 路由、主菜单（3 槽位卡 + 势力选择）、`save/saveApi`、HUD（历史惯性档位、结算遮罩、敌军来袭预警）、结束回合清单、toast、日志条、SVG 地图（含告警环）、城池抽屉、内政/人事（含访贤纳士）/军事面板、武将详情（年龄 + 生平）、战报、政策面板、军务面板与编成/军令/俘虏弹窗、外交面板与关系矩阵、事件弹窗、通用组件、立绘 provider/manifest（v2 带内容版本）、占位立绘 |
| 内容     | `web/public/data/`    | 40 城、6 势力、100 将（含 20 名未出仕贤才）、`balance.json`（含官职/AI/历史锚点/访贤配置）、`map.json`；生平文案在 `web/src/app/personnel/officerBios.json`                                                                                                                                                                                                                           |
| 测试     | `web/src/test/`       | **701 个用例**（core / data / app / sim），含 P2-01 至 P2-12 全部规则、P3-01 ~ P3-11 面板/交互、P4-01 事件 schema/lint、P4-02 事件内容/fallback、P4-03 模拟器、P4-04a 质量/克制/三阶段、P4-04b 兵役/马匹、P4-05a AI 补员/多军团、P4-05b AI 推进、P4-05c 公平模拟/历史版图/多胜者/唐回摆、P5-03/F7 访贤纳士、立绘 manifest 年龄一致性与生平数据，以及存档、选槽、历史惯性              |

尚未创建：`history.json`、`ai.json`；新势力 AI 国策与历史锚点待 P4 细化。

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
宿主首次启动会在用户数据目录创建 `saves/`（Windows `%LOCALAPPDATA%\SuiEnd\saves`），`--portable` 可改回可执行文件旁；冒烟测试可用 `--saves <临时目录>` 隔离存档。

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

## 6. P1-10c 已完成：选槽与自动存档

已实现“选槽 → 续玩/开新局 → 自动存档”的 P1 闭环：

- 主菜单：`GET /api/saves` 渲染 3 张槽位卡（势力/年月/时长/缩略图占位）；空槽“开新局”，有档“继续”，摘要缺失可二次确认删除。
- 进入游戏：有档槽 `GET :slot` → `deserializeSave` → 替换 store 并重置 UI；空槽 → `startNewGame` → 立即 PUT 该槽。
- 自动存档：每次 `turn.end` 成功后 PUT 活跃槽；手动“保存”同写活跃槽，严格保持 3 份。
- 历史惯性档位：关闭/弱/中/强，默认中，命令 `settings.historyInertia` 写入 `flags['settings.historyInertia']`，随存档持久化（AI 在 P2 使用）。
- 相关文件：`web/src/app/save/saveApi.ts`、`web/src/app/store/gameStore.ts`、`web/src/app/menu/MainMenu.tsx`、`web/src/app/game/GameShell.tsx`、`web/src/core/commands/index.ts`。

P1 退出条件已满足，下一步进入 P2 核心系统（AI、人事、军事、外交、政策、事件、40 城）。

## 6.1 P2-01 已完成：人事与忠诚

设计稿 `docs/superpowers/specs/2026-10-22-p2-01-personnel-loyalty-design.md`，实施计划 `docs/superpowers/plans/2026-10-22-p2-01-personnel-loyalty.md`。

- 状态：`GameState.personnel = { officers: Record<id, OfficerCareer>, captives: Captive[] }`；`OfficerCareer` 含 `idleMonths/rewardCount/officeId`。
- 月度结算：`core/personnelSettle.ts` 挂在经济之后、日期推进之前；公式为回归 + 君主魅力 + 相性 + 声望 − 闲置惩罚，随机数走 `personnel.leave.<id>` fork。
- 低忠诚：`< 30` 按确定性概率出走，`< 15` 标记叛变；离开后清空势力/官职/太守位，留在原城成为在野。
- 命令：`personnel.recruit` / `reward` / `persuade` / `release` / `execute` 注册进命令总线；校验与执行共用 `plan*`；同月重复返回 `E_ALREADY_ACTED`。
- 俘虏：`takeCaptive` 供 P2-04 战后调用；俘虏不能直接被招募或赏赐。
- 存档：旧档缺少 `personnel` 时补空切片，不提升 `SAVE_VERSION`，宿主零改动。

## 6.2 P2-02 已完成：官职与任命

设计稿 `docs/superpowers/specs/2026-10-22-p2-02-offices-appointment-design.md`，实施计划 `docs/superpowers/plans/2026-10-22-p2-02-offices-appointment.md`。

- 槽位：中央官职写 `personnel.officers[id].officeId`（同势力唯一），太守继续写 `city.governorId`；不新增 `GameState` 切片，旧档零迁移。
- 配置：`balance.json` 新增 `office` 组，首版含太守、丞相、大将军；`BalanceSchema` 强校验，缺字段加载失败。
- 命令：`personnel.appoint` / `personnel.dismiss` 注册进命令总线，校验与执行共用 `plan*`；占槽返回 `E_SLOT_OCCUPIED`。
- 规则：君主不能另授官职；一人只能有一个职务；太守必须在本城；换人需先罢免。
- 太守加成：`validGovernorOf` 统一判定，`planDevelop` 读取 `office.governor.efficiencyBonus`，任命前后预览效率即时变化。
- 俸禄：月度人事结算按 `officerId` 字典序，从中央官职持有人所在城、太守所治城扣金；金不足记欠薪并扣忠诚。
- 忠诚：`office` / `salary` 分项接入，`pendingCount` 降为 1（仅剩战败/离间，P2-04）。
- 查询：`core/offices.ts` 提供 `listVacantPosts`、`heldPostOf`、`officeHolderOf`、`governorCityOf`，确定性排序。
- 存档：`officeId` 沿用现有形状；`assertValid` 增加重复官职、君主任官、官职与太守兼任、太守不在本城等校验。

## 6.3 P2-03 已完成：军团与行军

设计稿 `docs/superpowers/specs/2026-10-22-p2-03-army-march-logistics-design.md`，实施计划 `docs/superpowers/plans/2026-10-22-p2-03-army-march-logistics.md`。

- 路线：`findMarchRoute` 以出发城为起点 BFS，中间城必须是本势力，目标可敌可友；ETA = 跳数 = 月数。
- 状态：`Army.route` 可选字段保存完整路线；`routeOf` 兼容旧档，`currentCityOf` 按已走跳数推导当前城。
- 行军：`army.march` 支持多跳；`daysLeft` 逐月递减，仅归零时战斗或驻防。
- 驻防：抵达友城后 `fromCityId` 改为该城、清空路线；已有军团则并入守城军。
- 撤回：`army.retreat` 立即回到出发城；出发城已失时拒绝，路线中断时自动溃散/回城。
- 运粮：`army.resupply` 从同城或相邻友城补粮，相邻损耗由 `logistics.transportLossPerHop` 控制。
- 补给线：`supplyOpenOf` 检查出发城与已走路段；开启时从出发城补到保留月数，切断时士气 −5，断粮再 −10。
- 存档：`route` 可选，旧档无需迁移；`assertValid` 校验首城、相邻、终点与 `daysLeft`。
- 城破：随军武将（主将/副将）迁入新城的原太守位全部清空；主将就任太守时自动卸任中央官职，保持“一人一职”。
- 驻防：抵达友城后同步迁移主将/副将的 `cityId`，并清空他们在其他城的太守位，避免“远程太守”。

## 6.4 P2-04 已完成：战斗深化

设计稿 `docs/superpowers/specs/2026-10-22-p2-04-battle-depth-design.md`，实施计划 `docs/superpowers/plans/2026-10-22-p2-04-battle-depth.md`。

- 配置：`balance.combat` 新增阵法/战法/单挑/俘获/围攻系数；阵法 4 种、战法 4 种。
- 战前指令：`army.orders` 设置阵法/战法/单挑/围城开关；战法按特技与弓兵适性解锁，最多 2 个。
- 战力：`battlePowers` 统一入口，阵法/战法/守方方圆/围城等级都进入公式；`estimateBattle` 输出 0/0.5/1 区间。
- 单挑：`battle.duel.<armyId>` fork；胜负调整双方士气并落盘，不改变主 `rng.counter`。
- 俘获：攻方获胜后按武力差/围城等级判定，`battle.capture.<officerId>` fork；过滤君主/军团任职/既有俘虏，命中后调用 `takeCaptive`。
- 围攻：`siegeOnFailure` 战败且仍有兵粮士气时转入 `siege`，城池 `siege + 1`；每月再战，粮尽/士气 <30 撤回。
- 战报：新增阵法、战法、单挑、俘获、围城等级与双方士气字段；仅瞬时数据，不写存档。
- 稳定性：`battle.test.ts` 用 100 个固定种子验证伤亡/存活/胜负/俘获不变式与同 seed 一致性。

## 6.5 P2-05 已完成：外交

设计稿 `docs/superpowers/specs/2026-10-22-p2-05-diplomacy-design.md`，实施计划 `docs/superpowers/plans/2026-10-22-p2-05-diplomacy.md`。

- 关系：`relations` 键按势力 id 字典序，−100~+100；月度向 0 衰减。
- 动作：送礼/同盟/停战/联姻/称臣/劝降/借兵/离间/宣战，统一走 `diplomacy.action` 与 `planDiplomacyAction`。
- 次月答复：条约类动作写入 `pendingEvents`（`diplomacy.reply`），结束回合在日期推进后处理。
- 条约：`treaties` 月度倒计时，到期移除并产生 `treaty.expired`；宣战撕毁全部双方条约并产生 `treaty.broken`。
- 宣战：关系 −40、声望扣 `declareWarPrestigeLoss`，每份被撕条约再扣 `breakTreatyPrestigeLoss`；写入 `diplomacy.war.<pair>`，`attitudeOf` 返回 hostile；停战/同盟清除。
- 和平吞并：劝降接受后目标城池/武将/军团/政策/仓库/俘虏持有关系转入主动方，删除目标势力。
- 限制：每势力每月 1 次外交动作；答复为确定性阈值；称臣只做“目标向主动方称臣”。

## 6.6 P2-06 已完成：政策

设计稿 `docs/superpowers/specs/2026-10-22-p2-06-policy-design.md`，实施计划 `docs/superpowers/plans/2026-10-22-p2-06-policy.md`。

- 配置：`balance.policy` 含 3 槽位与 14 项政策（成本、维护费、月进度、冷却、冲突、效果）。
- 命令：`policy.enact`（支持 `replace`）与 `policy.repeal`；`can()` 复用 `planEnactPolicy` / `planRepealPolicy`。
- 校验：槽位越界、槽位占用、重复政策、双向冲突、冷却期内再颁布、金不足均被拦截。
- 月度推进：`advancePolicies` 按势力/槽位排序扣维护费；足额则进度 +`progressPerMonth`，到 100 转为 active；欠费只暂停进度并产生 `policy.arrears`。
- 聚合：`modifiers.aggregatePolicyModifiers` 只累加 active 政策效果，同类效果可叠加；`collectPolicyModifiers` 为架构名别名。
- 接入：回合顺序为 经济 → 政策推进 → 人事；人事忠诚公式已接入政策的 `loyalty` 修正。
- 存档：`PolicyState` 形状不变；`assertValid` 增加槽位/进度/active 一致性与重复校验。

## 6.7 P2-07 已完成：事件引擎

设计稿 `docs/superpowers/specs/2026-10-23-p2-07-events-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-07-events.md`。

- 配置：`balance.events` 含 10 个样例事件，每个至少 2 个选项。
- 条件：`minCities/maxCities/minGold/minFood/minPrestige/maxMorale/relationBelow/flag/notFlag` 受限字段比较，不执行脚本。
- 触发：`rollEvents` 在回合日期推进后扫描；未 fired 且条件满足时生成 `event.offer`，写 `event.fired.<id>`，发 `event.show`。
- 选择：`event.choose {eventId, optionId}` 校验玩家与 offer，应用金/粮/民心/治安/忠诚/声望/正统/关系/flag，移除 offer，记录 `event.choice.<id>` 与 `event.resolved`。
- 延迟：选项效果 `schedule` 写入 `event.schedule`；到期后转成 offer。样例事件“晋阳誓师”延迟触发“突厥南下”。
- 去重：同一事件只生成一次 offer；重复 roll 不重复。
- 存档：复用 `pendingEvents`，不新增 GameState 字段。

## 6.8 P2-08a 已完成：势力 AI 骨架

设计稿 `docs/superpowers/specs/2026-10-23-p2-08a-ai-skeleton-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-08a-ai-skeleton.md`。

- 配置：`balance.ai` 含预算（命令 50 / 评估 200）、默认档与唐/郑/夏三国策。
- 评估：`assessFaction` 返回城池/金/粮/兵力/邻敌威胁/最弱目标城。
- 命令：固定顺序运行国策、每城内政、招募、编军、军团指令、出征、撤退；所有命令先 `can` 后 `execute`。
- 预算：每势力独立计数，达到上限立即停止；不使用墙钟截断。
- 确定性：势力/城市/武将按 id 排序，无 `Math.random`/`Date.now`；固定种子 20 回合命令序列与最终状态可复现。
- 接线：`ai.run` 命令仅玩家触发；`turn.end` 在 `settings.ai.enabled=1` 时先跑 AI 再结算，默认关闭。
- 安全：AI 不直接改状态，非法命令只消耗评估次数，不进入命令记录。

## 6.9 P2-08b 已完成：历史锚点

设计稿 `docs/superpowers/specs/2026-10-23-p2-08b-history-anchors-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-08b-history-anchors.md`。

- 配置：`balance.history.anchors` 6 条，唐/郑/夏各 2 条；窗口、条件、目标城、权重、破灭效果。
- 状态：`history.anchor.<id>.active/broken/scheduled` 与 `history.grudge.<city>` flags，随存档保存。
- 规则：条件满足激活并加权重；已激活后条件破坏立即 broken 并写警惕值；窗口结束永久失效；broken 不复活。
- 事件：锚点首次激活通过 `event.schedule` 延迟调度事件，复用 P2-07；不刷兵/不传送。
- AI：`runFaction` 先观察锚点；出征目标在邻接敌城中有锚点/警惕目标时按权重优先，否则退回最弱邻城。
- 回合：`resolveTurn` 日期推进后观察所有势力，玩家锚点也维护 active/broken。
- 测试：激活、破灭不复活、窗口失效、事件调度、AI 目标偏置、回合观察、无刷兵/传送。

## 6.10 P2-09 已完成：40 城数据接入

设计稿 `docs/superpowers/specs/2026-10-23-p2-09-40-cities-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-09-40-cities.md`。

- 城池：40 城，保留原 5 城资源/归属，新增 35 城；地形覆盖 plain/hill/mountain/river/pass/desert。
- 归属：P2-09 初版暂为唐 14 / 郑 25 / 夏 1；P2-10 已重分配为唐 14 / 郑 8 / 夏 1 / 隋 8 / 魏 5 / 吴 4。
- 邻接：56 条边去重后 55 条双向边；无孤立节点，BFS 全连通。
- 地图：投影扩到 lon 101.5–121.5、lat 22–41.5；40 个节点、55 条道路、2 条河流；新增道路 `land`，原 5 条 waypoints 保留。
- 校验：`validateGameData` 新增相邻关系对称性与 BFS 连通校验；`validateMapData` 继续保证道路/坐标双向一致。
- 测试：40 城 BFS、断开/单向报错、地图 40 节点/道路数、应用渲染 40 节点；全量 381 passed。

## 6.11 P2-10 已完成：6 势力/80 将接入

设计稿 `docs/superpowers/specs/2026-10-23-p2-10-factions-officers-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-10-factions-officers.md`。

- 势力：唐/郑/夏/隋/魏/吴 6 家；新增隋（杨广）、魏（李密）、吴（杜伏威）。
- 城池：40 城重分配为唐 14 / 郑 8 / 夏 1 / 隋 8 / 魏 5 / 吴 4；夏保留 1 城以维持 P2-05 单城测试。
- 武将：80 名，79 名势力将 + 1 名在野李靖；唐 26 / 郑 16 / 夏 3 / 隋 14 / 魏 10 / 吴 10。
- 太守：40 城全部设置合法太守（在本城、属本势力）；君主可不任太守。
- 校验：`validateGameData` 新增“非在野武将所在城必须属本势力”；数据测试覆盖 ID/姓名唯一、君主、太守、在野、城归属。
- 兼容：保留原 10 将 ID/姓名/关键数值，既有战斗、人事、地图测试不换夹具。
- 内容边界：新将数值按角色模板生成，生平/立绘/差异化留 P4；隋/魏/吴暂用默认 AI 国策，历史锚点仍只有唐/郑/夏。

## 6.12 P2-11 已完成：情报系统最小版

设计稿 `docs/superpowers/specs/2026-10-23-p2-11-intel-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-11-intel.md`。

- 等级：势力对 0–3，存 `flags['intel.<A|B>']`；接壤默认 1，斥候 2，潜入 3。
- 命令：`intel.recon`，斥候智力 ≥70、潜入 ≥85；费用 100–300；只能侦察接壤势力；潜入需先到 2 级。
- 可见度：0 未知；1 归属+驻军区间；2 精确驻军/太守/城防；3 武将名单+忠诚区间。
- 到期：成功写 `intel.expire`，6 个月后降回 1；重复侦察清理同势力对旧到期事件。
- 暴露：潜入失败声望 −2，发 `intel.exposed`，不升 3 级；目标治安 ≥70 成功率减半。
- 外交：离间要求情报等级 ≥2。
- AI：目标评分/威胁值改用 `garrisonEstimate`，1 级只读区间，不直接读精确隐藏驻军。
- 测试：等级/可见度、斥候成功、潜入成功/暴露、到期、非法路径、离间门槛、AI 区间估计。

## 6.13 P2-12 已完成：继承与君主寿命

设计稿 `docs/superpowers/specs/2026-10-23-p2-12-succession-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p2-12-succession.md`。

- 寿命：每年 1 月判定；≤45 岁 0，46–60 岁每岁 0.3%，61+ 每岁 1%；按势力/年份 fork，固定种子可复现。
- 立储：`succession.setHeir`（null 撤销）；要求本势力、存活、非君主、血缘、≥16 岁；AI 死亡时按相性→能力→id 自动选择。
- 继承：旧君主死亡并清理官职/太守/军团任职；新君主即位；声望 −10；全体忠诚 −5 并按魅力修正 ±5；新君主忠诚 100；条约/城池/政策保持；发 `ruler.died`/`ruler.succeeded`。
- 分裂：玩家无合法储君时写 `succession.split.<faction>` 并 `faction.split`，之后跳过年度判定。
- 数据：6 势力各至少 1 名血缘武将；Faction/Officer 可选字段，旧档零迁移；储君随存档往返。
- 测试：概率、立储合法/非法/撤销、正常继承、AI 自动、无继承分裂、仅 1 月判定、固定种子、存档往返。

## 6.14 P3-01 已完成：政策面板

设计稿 `docs/superpowers/specs/2026-10-23-p3-01-policy-panel-design.md`，实施计划 `docs/superpowers/plans/2026-10-23-p3-01-policy-panel.md`。

- 入口：左侧“朝政”启用，主区域切换政策面板；地图/朝政可来回切换。
- 槽位：3 个槽位卡显示政策、进度条、研议/生效/欠费、维护费与废止按钮。
- 分类：经济/军事/治理/文教；14 张政策卡。
- 详情：费用、维护、月进度、冷却、效果、冲突、槽位选择。
- 流程：选政策 → 选槽位 → 颁布/替换 → 确认，共 4 次点击；替换/废止二次确认。
- 禁用：按钮走 `can()`，显示槽位占用、冲突、冷却、金不足等原因。
- 欠费：`advancePolicies` 写 `policy.arrears.<faction>.<policy>`，面板显示“欠费 · 进度暂停”。
- 修正：底部汇总当前 active 政策效果。
- 测试：入口/槽位/14 卡、4 次点击颁布、冲突禁用、废止确认、欠费标签。

## 6.15 P3-02 已完成：军务面板与编成

- 导航“军务”接入 `MilitaryOverview`：全势力军团列表、状态、兵力/粮草、行军路线与 ETA。
- 编成弹窗 `ArmyFormDialog`：城池选择、主将/副将点选槽位（不依赖拖拽）、四项兵种配比滑块、粮草滑块、月耗/可支撑预估。
- 校验统一走 `can()`：无主将、超统率、驻军/粮草不足都会禁用确认并显示原因。
- 列表内可对驻守军团解散、对行军军团撤回；出征目标选择由 P3-03 接入地图目标模式。
- 相关文件：`web/src/app/military/MilitaryOverview.tsx`、`ArmyFormDialog.tsx`、`web/src/app/game/GameShell.tsx`。

## 6.16 P3-03 已完成：出征目标与路线

- 入口：军务面板驻守军团点“出征”，切回地图进入目标模式；无任何可达目标时按钮禁用并说明原因。
- 目标模式：可达城池金色虚线外环高亮，不可达城池降透明度灰显并带 `aria-disabled`，出发城单独标记。
- 悬停提示：目标模式补充“路程 X 月 · 驻军 N”，不可达城池显示首条阻塞原因。
- 路线预览：右侧面板显示路线城池、行程月数、预计粮耗/月耗、随军粮可支撑月数、补给线、守军/城防、围城等级与敌城战力区间。
- 确认出征：走 `can('army.march')` 与 `dispatch`，成功后退出目标模式并 toast；地图绘制虚线行军路线。
- 取消：右键地图、Esc、模式条“取消出征”、预览面板“取消”均可退出，不发命令。
- 规则层新增 `marchTargetOptions` 与 `marchPreview`（`web/src/core/military.ts`），与 `planMarch` 共用校验，保证灰显原因与执行一致。
- 相关文件：`web/src/app/map/GameMap.tsx`、`MapNode.tsx`、`MarchRoutePanel.tsx`、`web/src/app/game/GameShell.tsx`、`web/src/app/military/MilitaryOverview.tsx`。
- 测试：可达/灰显/出发城标记、路线预览与确认出征、右键取消不发兵、灰显点击无效；核心目标枚举与预览 5 例。

## 6.17 P3-04 已完成：战前/战报/俘虏

设计稿 `docs/superpowers/specs/2026-10-26-p3-04-battle-report-captives-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-04-battle-report-captives.md`。

- 战前军令 `ArmyOrdersDialog`：4 阵法、已解锁战法 0–2、单挑、战败围城；军务面板与城市军事页均可打开。
- 校验：`army.orders` + `can()`；战法未解锁/超上限/重复、低武力单挑会禁用并显示原因。
- 战报：新增阵法/战法/单挑/士气/围城/俘获名单与“处理战俘”入口；仍为瞬时事件，不写存档。
- 俘虏 `CaptiveDialog`：招降（付款城+礼金+成功率）、收押、释放、处决；释放/处决二次确认，处决危险色。
- 持久入口：战报关闭后可从军务面板“俘虏 N”继续处理；P3-06 人事面板复用。
- 测试：战前军令写回、战报字段与俘虏入口、四动作、释放确认、处决红色确认与状态变更。

## 6.18 P3-05 已完成：外交面板

设计稿 `docs/superpowers/specs/2026-10-26-p3-05-diplomacy-panel-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-05-diplomacy-panel.md`。

- 入口：左侧“外交”启用，主区域切换外交面板。
- 势力列表：按关系排序，显示徽记色条、君主/城池数、关系值、态度与关系条。
- 筛选：全部/接壤/交战中/有条约。
- 详情：关系、态度、边境城、在途使者、条约剩余月数。
- 动作：9 类；动作卡显示金耗/声望提示与 `can()` 原因；送礼可调礼金，离间可选目标武将。
- 派遣：选势力 → 选动作 → 派遣使者 → 确认派遣，共 4 次点击；宣战危险色。
- 成功率：条约/借兵/劝降给低/中/高区间；送礼/离间/宣战显示立即。
- 关系矩阵：6×6 网格，可展开/收起。
- 测试：入口/列表/动作、4 次点击送礼、关系不足禁用原因、矩阵单元格。

## 6.19 P3-06 已完成：人事面板

设计稿 `docs/superpowers/specs/2026-10-26-p3-06-personnel-panel-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-06-personnel-panel.md`。

- 入口：左侧“人事”启用，主区域切换人事面板。
- 四页签：本势力 / 在野 / 俘虏 / 官职。
- 本势力：排序/城池/忠诚/特技筛选；详情含五维、适性、特技、职务、储君；赏赐、任命/罢免、立储/撤销。
- 在野：李靖等无势力武将；可招募，按钮原因来自 `can()`。
- 俘虏：列出本势力扣留俘虏，复用 P3-04 `CaptiveDialog`。
- 官职：中央官职与太守列，空缺候选人按 `can('personnel.appoint')` 过滤，已任可二次确认罢免。
- 忠诚“为何”复用 `OfficerDetailDialog`。
- 测试：四页签/筛选、忠诚拆解/赏赐、中央官职任命、立储/撤销、在野、俘虏入口、官职列表。

## 6.20 P3-07 已完成：事件弹窗

设计稿 `docs/superpowers/specs/2026-10-26-p3-07-event-dialog-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-07-event-dialog.md`。

- 入口：`pendingEvents` 中 `event.offer` 自动弹窗；战报优先，关闭战报后显示事件。
- 结构：君主占位立绘、事件名/描述、2–4 选项、后果预览、数值/flag/延迟事件 chip。
- 交互：单击选项只高亮，再点“确认选择”才发 `event.choose`；不会单击误选。
- 队列：多个 offer 按 `pendingEvents` 顺序逐个处理，顶部显示待处理数量。
- 稍后处理：关闭不丢 offer，HUD 出现“事件 N”按钮可重新打开。
- 测试：单击不执行/确认执行、后果预览、队列、稍后处理与 HUD 重开。

## 6.21 P3-08 已完成：鼠标审计

设计稿 `docs/superpowers/specs/2026-10-26-p3-08-mouse-audit-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-08-mouse-audit.md`。

- 输入清点：当前只有范围滑块/复选框/下拉框，没有文本输入；
- 命名例外：势力名/君主名/存档名/显示名保留为唯一允许的文本输入，UI 留待 P4 设置/开局；
- 键盘依赖：Esc/Enter 均为可选加速键，鼠标右键、取消按钮、关闭按钮等价；
- 禁用原因：主菜单、HUD 保存、结束回合、事件确认、人事俘虏/任命/赏赐/招募等补齐；
- 点击目标：`.chip-button`、日志、政策废止、官职按钮、战报俘虏、外交动作、事件按钮统一 ≥32px；
- 测试：初始 HUD/人事禁用按钮原因审计；全量 438 项通过。

## 6.22 P3-09 自动化走查完成：纯鼠标

设计稿 `docs/superpowers/specs/2026-10-26-p3-09-mouse-walkthrough-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-09-mouse-walkthrough.md`，记录 `docs/qa/p3-09-mouse-walkthrough.md`，人工签收包 `docs/qa/p3-09-human-signoff.md`。

- 左侧“内政”启用：点击打开君主所在城，解决导航禁用问题。
- 主菜单“五城/P1”过期文案改为 40 城/6 势力/80 将/P3；页脚同步。
- 新增纯鼠标走查测试：内政导航 → 开垦完成 → 人事/军务/外交/朝政五面板切换。
- 已复用的鼠标路径：政策 4 击、外交 4 击、编成/出征、战前军令、俘虏四动作、事件确认。
- 未完成：3 名真实测试者签收；10 城委任（P4-12）；完整通关/结局；真实浏览器 1366×768/1920×1080（P3-11）。

## 6.23 P3-10 已完成：通用组件与视觉动效

设计稿 `docs/superpowers/specs/2026-10-26-p3-10-common-components-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-10-common-components.md`。

- 新增 `Button`（变体/禁用原因/loading）、`Tabs`、`Modal`、`Tooltip`、`Toast`、`EmptyState`；
- `StatBar` 增加 meter 语义；
- 接入：人事四页签、军事/外交空状态、HUD toast、结算警告 tooltip、政策颁布按钮；
- 动效：统一 140/220ms token、Modal 淡入、卡片/按钮过渡、`prefers-reduced-motion` 降级；
- 无 `alert`/`confirm`/`prompt`；
- 测试：通用组件行为与角色；全量 444 项通过。

## 6.24 P3-11 已完成：响应式与性能

设计稿 `docs/superpowers/specs/2026-10-26-p3-11-responsive-performance-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p3-11-responsive-performance.md`，记录 `docs/qa/p3-11-responsive-audit.md`。

- 真实 Firefox headless：1366×768、1920×1080、1024×768（125% 近似）、911×608（150% 近似）；
- 四个视口 `scrollWidth <= clientWidth`，无横向滚动；
- 修复 1366/1920 下 HUD 六列资源卡数值重叠：改为 3 列×2 行，`dd` 允许换行；
- 窄视口重排：HUD 单列/两列、弹窗宽度、长文案换行、min-width:0；
- 截图抽查主地图/军务/外交/人事/朝政；
- 性能：Vite 手动分包 react/radix/zod/vendor，主 JS 532KB → **241KB**，构建无 >500KB 警告；
- 限制：125%/150% 用视口近似；无截图回归基线；P3-09 人工签收仍未执行。

## 6.25 P4-01 已完成：事件工具

设计稿 `docs/superpowers/specs/2026-10-26-p4-01-event-tools-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p4-01-event-tools.md`。

- 事件条件/效果/选项/事件对象全部 `.strict()`，未知字段被拒绝；事件/选项 ID 限制为小写 snake_case；选项限制 2–4 个。
- 校验：事件 ID 唯一、事件内选项 ID 唯一、`minCities <= maxCities`、schedule/fallback 指向存在事件、fallback 不能指向自身。
- `fallbackEventId` 为 P4-02 降级链预留。
- 新增 `web/src/test/data/events.test.ts`（9 例）与 `npm run check:events`。
- CI 在 build 后执行 `check:events`，非法事件会拦住构建。
- 真实事件的关系目标势力由事件测试校验；`validateGameData` 的精简 fixture 不被事件引用破坏。

## 6.26 P4-02 已完成：事件样例接入

设计稿 `docs/superpowers/specs/2026-10-26-p4-02-event-content-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p4-02-event-content.md`。

- 16 个事件：10 历史 + 5 随机 + 1 专用 fallback；`category`/`weight` 字段。
- 随机事件每回合最多 1 个；已有未处理随机 offer 时不再抽；使用独立 `events` RNG 流。
- 突厥链：晋阳誓师 → 2 月后突厥南下；条件破坏时 fallback 到边境小警。
- fallback 写 `event.fallback` 域事件与日志；fired/choice flag 保持不重复。
- EventDialog 显示“历史事件/随机事件”标签。
- 测试：首轮 9 历史 + 1 随机、重复 roll 不重复、fallback、随机节奏、历史链全触发。

## 6.27 P4-03 已完成：平衡模拟器

设计稿 `docs/superpowers/specs/2026-10-26-p4-03-balance-simulator-design.md`，实施计划 `docs/superpowers/plans/2026-10-26-p4-03-balance-simulator.md`。

- `npm run sim`：无头、全势力 AI（含玩家势力）、自动选事件首选项。
- 默认 1000 局、8 年视野、4 worker；输出 `sim-output/metrics.json` + `games.csv`。
- 固定种子可复现；不同种子产生不同资源曲线。
- 1000 局实测 **3m17s**，0 错误。
- 基线信号：6 势力全存活、40 城不变、totalBattles 380,000、totalEliminations 0；需要 P4-04 调整战斗/经济。
- 诊断指标已补充：`cityCaptures`、`attackerWins`、攻守战力/兵力比；4 个种子 1,520 场与 20 个种子 14,320 场均为 0 攻方胜/0 易主/0 灭国。
- 诊断记录：`docs/qa/p4-03-combat-diagnosis.md`。
- `sim-output/` 已加入 `.gitignore`。

## 6.28 P4-04a 已完成：战斗质量/兵种/三阶段

设计稿 `docs/superpowers/specs/2026-10-27-battle-quality-counters-design.md`，实施计划 `docs/superpowers/plans/2026-10-27-battle-quality-counters.md`。

- `QualityMix`：新卒/劲旅/猛士，全军统一分布；
- 城市驻军记录 `garrisonMix`/`garrisonQuality`，旧档按地形与劲旅推导；
- 兵种克制：骑 > 弓 > 步 > 骑，水军按地形；
- 三阶段：接战 → 3 回合消耗 → 阈值+概率城破；
- 武将：统率、武力、智力、适性进入战力；
- 征兵产出新卒、练兵按阈值升级；
- 编成/解散/驻防/占领/战败同步质量；
- AI 战前看 `captureChance`，低于阈值不出兵，并提高出击兵力；
- 编成显示质量构成，战报显示三阶段与城破概率；
- 20 局 × 15 年：63 次攻城、0 灭国；攻城链路已通，战略推进留给 P4-05。

## 6.29 P4-05a 已完成：AI 补员/多军团

设计/计划 `docs/superpowers/plans/2026-10-27-ai-replenishment-multi-army.md`。

- AI 低驻军优先征兵；
- 编军优先边境城，再按驻军排序；
- 按主将统率上限裁剪兵团；
- 每势力最多 3 支军团，逐支处理（P4-05b 校准为 2）；
- 下调 AI 最低守军，出击使用全部可用兵力；
- 20 局 × 8 年：415 次攻城、40 次灭国、0 错误；
- 20 局 × 15 年仍未统一，下一步 P4-05b 继续调 AI 战略推进。

## 6.30 P4-05b 已完成：AI 推进与统一

计划 `docs/superpowers/plans/2026-10-27-ai-unification-strategy.md`。

- 编军候选逐个回退：最高驻军城无武将/粮草时继续试下一城；
- 断粮、低士气、兵力过少的驻守军团执行解散，释放军团名额；
- 腹地军团无目标时向最近友方边境城集结；
- `maxArmiesPerFaction` 从 3 调到 2；
- 20 局 × 15 年：7/20（35%）统一；
- 100 局 × 15 年：32/100（32%）统一，全部为唐；
- 8 年仍为 0 统一、85 次灭国，说明统一主要发生在 8–15 年。

## 6.31 P4-05c 第一步：公平模拟与反领先者

计划 `docs/superpowers/plans/2026-10-27-balance-fairness.md`。

- 模拟器新增 `playerFactionId`，CLI 默认 `--player=rotate`，避免历史事件只服务唐；
- CSV/JSON 记录每局玩家势力；
- 弱势 AI 在无历史锚点时优先合攻城池最多的领先势力；
- 新增指定玩家、六势力各跑 1 年、领先者目标测试；
- 100 局 × 15 年：18% 统一、0 错误，但 18 次仍全部为唐。

**结论**：公平模拟与反领先者机制已落地，但势力数据/AI 综合强度仍偏向唐，P4-05c 未闭环。

## 6.32 P4-05c-b 已完成第一步：历史版图与武将分布

计划 `docs/superpowers/plans/2026-10-27-historical-scenario.md`。

- 选择窦建德/夏作为第二极；
- 40 城分布：唐 10 / 郑 7 / 夏 4 / 隋 7 / 魏 7 / 吴 5；
- 关键城池：唐太原/长安/河东，郑洛阳/虎牢，夏洺州/邺城/冀州/上党，魏成都/汉中/秦州，吴长沙；
- 划转城池同步武将归属与太守；
- 新增 8 个历史版图数据/冒烟测试；
- 20 局 × 15 年：4/20（20%）统一，0 错误，但 4 次仍全部为唐。

**结论**：历史版图与数据测试完成，势力胜率仍未分散，P4-05c 未闭环。

## 6.33 P4-05c-c 已完成：唐强度消融，不落无效数据

记录 `docs/qa/p4-05c-tang-strength.md`。

- 基线：20 局 × 15 年 4/20 统一，全部唐；
- 测试唐军团上限、攻击门槛、武将属性、资源/城池削减；
- 所有单项或组合调整都未产生非唐胜者；
- 唐 1 军团、其他 4 军团时统一降为 0；
- 结论：问题是“唯一能完成收尾的 AI”，不是单点数值；
- 未把实验数据写入主线，保持历史版图与 474 passed。

## 6.34 P4-05c-d 已完成第一步：势力战斗修正

计划 `docs/superpowers/plans/2026-10-27-faction-combat-modifiers.md`。

- `combat.factionModifiers` 配置 attack/defense；
- 唐 0.75/0.95，夏 1.8/1.5，魏 1.25/1.15；
- 唐/郑/夏攻击门槛 0.7/0.5/0.45；
- 新增势力修正单测、配置锁定测试、10 局非唐胜者验收；
- 100 局 × 15 年：**40/100（40%）统一，全部夏**，0 错误；
- 唐胜率从 100% 降到 0%，但仍是单一胜者；
- 结论：第二极已出现，多胜者仍需 P4-05c-e。

## 6.35 P4-05c-e 已完成第一步：多胜者

计划 `docs/superpowers/plans/2026-10-27-multi-winner-balance.md`。

- 新增魏 AI profile（aggression 0.8，threshold 0.4）；
- 魏/夏战斗修正 1.8/1.5，郑门槛 0.4；
- 20 局验收：至少两个非唐胜者；
- 100 局 × 15 年：**36/100（36%）统一**，魏 33、夏 3、唐 0，0 错误；
- 多胜者目标达成，但唐回摆过头，仍是 PARTIAL。

## 6.36 P4-05c-f 已完成：唐回摆

计划 `docs/superpowers/plans/2026-10-27-tang-return-balance.md`。

- 唐修正 1.5/1.3、攻击门槛 0.3、按势力军团上限 4；
- 新增 `ai.factions.<id>.maxArmies` 配置；
- 修复 `balance.json` 重复 `factionModifiers` 键；
- 测试改为 20 局唐/魏至少两个胜者；
- 100 局 × 15 年：**32/100（32%）统一**，唐 21、魏 11，0 错误；
- 唐胜率 21%，落在 20%–50%，多胜者目标完成。

## 6.37 P4-04b 已完成第一版：兵役池、马匹与兵种经济

计划 `docs/superpowers/plans/2026-10-27-manpower-horses-economy.md`。

- 城池新增兵役池，征兵消耗人力；池空拒绝征兵；
- 势力新增马匹池，月初恢复；骑兵征兵消耗马匹；
- 马匹不足时骑兵转步兵；
- 夏骑兵经济：2500 马、每月 120、0.05 马/骑、70% 骑兵偏好；
- AI 编军读取势力 `troopMix`；
- 内政预览显示兵役池与马匹消耗；
- 100 局 × 15 年：**34/100（34%）统一**，唐 22 / 魏 11 / 夏 1，0 错误；
- 全量 **483 passed**。

未做：城池等级、装备购买、贸易路线、完整官员编制。

## 6.38 P4-06 已完成：存档迁移（v1 → v2）

设计稿 `docs/superpowers/specs/2026-10-27-p4-06-save-migration-design.md`，实施计划 `docs/superpowers/plans/2026-10-27-p4-06-save-migration.md`。

- **版本链**：`SAVE_VERSION` 1 → 2；`MIGRATIONS = { 1: migrateV1ToV2 }` 首次真正可执行；包络 `version` 与内层 `state.version` 必须一致。
- **顺序修正（核心）**：`deserializeSave` 改为「JSON → format → 内外版本一致 → meta → **校验和** → 迁移 → 形状 → 不变式 → 深冻结」。校验和必须在迁移之前，否则迁移一旦改动 state，所有合法旧档都会被判成损坏。
- **回填口径单一**：`city.manpower` 用 `manpowerCap - garrison`；`city.garrisonMix` / `city.garrisonQuality` / `army.quality` 直接调用运行时兜底同一函数（`battle.cityGarrisonMix` / `cityGarrisonQuality` / `armyQuality`）；`faction.horses` 按 `initialHorses` 一次性发放；缺 `personnel` 补空切片。只补齐不改写，不删字段。
- **失败分类**：`kind: 'too-new' | 'corrupt'`（错误码仍为 `E_SAVE_VERSION`）；"版本高于当前"在**版本字段校验之后立即判定**，避免新版本存档因校验和算法变化被误报为损坏；迁移整体 try/catch，任何异常都按 corrupt 返回，`deserializeSave` 永不抛异常。
- **宿主**：`saves.cpp` 新增 `kMinSaveVersion/kMaxSaveVersion` 白名单 `[1, 2]`，`parseEnvelope` 用 `isAcceptedVersion`（引号可选、纯十进制、防溢出）；PUT 与列表摘要共用同一函数，宿主仍不解析 state。
- **主菜单**：摘要 `version` 高于当前时禁用"继续"并提示升级/删除；读档失败按 too-new / corrupt / 非存档类失败（宿主不可用、写档失败）三种口径在对应卡片内联提示，只有存档自身问题才引导删除重开；读档失败不再占用全局错误行。
- **测试**：真实 v1 fixture `web/src/test/fixtures/save-v1-p3.json`（65KB，生成方法写在测试头注释）+ `saveMigration.test.ts` 13 例（回填值等于兜底函数输出、P4 形态不被改写、顺序回归、too-new 与校验和顺序、六类拒绝矩阵）；MainMenu 新增 4 例；全量 **500 passed**。
- **宿主冒烟**：真实序列化器产出的 v2 档（47509 字节）PUT 204、列表 `summary.version=2`、GET 200、DELETE 204；`version:3` / `"x"` 被 400 拒绝。

**下一步**：P4-07 性能与缓存。

## 6.39 P4-07 已完成：性能与缓存

设计稿 `docs/superpowers/specs/2026-10-27-p4-07-performance-cache-design.md`，实施计划 `docs/superpowers/plans/2026-10-27-p4-07-performance-cache.md`，实测报告 `docs/qa/p4-07-perf-report.md`。

- **结算耗时**：`npm run perf:rules` 在 632-01 晚期局面（40 城 / 3 军团 / 80 将）连跑 60 回合，**p50 5.36ms / p95 6.17ms / max 7.43ms**（红线 100ms）；CI 侧 `settleBudget.test.ts` 断言 p95 ≤ 250ms（`PERF_TURN_BUDGET_MS` 可覆盖），防病态回归。
- **帧率/帧时间**：`npm run perf:probe`（Firefox headless + geckodriver，零依赖）跑冷/热两遍 + idle 对照。warm **avgFps 58.3–59.1、p95 17.16ms**；idle 60.1–60.4fps/p95 17.14ms 证明环境可达 60fps，剩余差距是面板/抽屉首挂的一次 66–83ms 帧。
- **内存**：同一会话 `about:blank` 采样基线、游戏后采样同进程树，**增量 202–207MB**（≤500MB）；total ~1.2GB 含 Firefox 基座，不作为游戏内存口径。
- **两处真实卡顿修复**（A/B 注入验证，非猜测）：overlay `backdrop-filter` 在软件合成下整屏重绘（切面板 250ms→66ms，p95 33→17ms）；地图节点 hover `scale(1.12)` 触发 SVG 重栅格化（悬停 54fps→60fps）。
- **selector 记忆化**：`MilitaryOverview.marchAvailable` 只对驻守军团计算、全量 `can()` 按 `game` 摊平一次（扫描 80→40 次）；`ArmyCard` memo；人事/外交/政策派生列表补 `useMemo`。
- **地图分层**：`core/map.ts` 拆 `buildMapStaticLayers` / `buildMapNodes`；`MapStaticLayers` 不依赖 GameState（无关状态变更渲染 0 次）；`MapNode` memo + 回调用 `useCallback`。
- **面板懒加载**：5 个面板 + 抽屉 `React.lazy`，主 chunk 264.74→**192.95KB**（gzip 81.56→61.88）；抽屉独立 Suspense，首次加载不再替换地图。
- **立绘 LRU**：通用 `LruCache`（默认 120 条）+ `portraitCache`（缓存已解码 Image，读档/换局清理），`OfficerPortrait` 图片分支接入；当前占位 provider 不触发，接图集即生效。
- **宿主静态缓存**：`static_files.cpp` 按路径输出 `no-cache`（index/SPA 回落）/ 一年 immutable（assets、portraits）/ 一周（data/*.json）；路径规范化 + 包含性校验，穿越与目录请求全部 404；`/api/*` 优先级与存档契约不变。
- **顺带修复**：`App.tsx` 的 `#/game` 与 `#/city/:id` 合并为同一 `GameShell` 实例（原实现会在两个 JSX 槽位间卸载重建外壳）；页脚文案改为 P4。
- 全量 **515 passed**；typecheck / lint / prettier / build 通过。

## 6.40 P4-08/P4-09 第一阶段：双平台打包

计划 `docs/superpowers/plans/2026-10-28-packaging.md`，记录 `docs/qa/p4-08-packaging-report.md`。

- CMake 安装布局：宿主 + web + saves + README；
- Windows 图标与版本资源（`host/resources/app.ico`、`version.rc.in`）；
- `scripts/package_linux.sh`：tar.gz + SHA256 + 解压冒烟；
- `scripts/package_windows.ps1`：zip + SHA256 + Windows 启动冒烟；
- CI ubuntu/windows 矩阵增加 package + upload-artifact；
- Linux 包 `dist/sui-end-0.1.0-linux-x64.tar.gz` 实测通过；
- Windows 包因本机无 MSVC/MinGW/PowerShell，未生成 exe，标记 PARTIAL。

**下一步**：P4-10 缺陷修复；Windows 包在 Windows/CI 复跑。

## 6.41 P4-08 已完成：Windows 包本机实测（MinGW 路线）

记录 `docs/qa/p4-08-packaging-report.md`。本机无 MSVC/CMake/pwsh，用**用户级工具链**打通：

- 工具链：CMake 4.4.4 + Ninja 1.13.2（`pip install --user`）+ WinLibs MinGW-w64 GCC 16.2.0（UCRT/SEH，解压到 `%LOCALAPPDATA%\mingw64`，SHA256 与 winget 清单一致）。winget 安装在本机卡死且未落地，改用 pip + 官方 zip。
- 构建：`cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release` → `build/host/sui-end-host.exe`（3396KB）。
- 自包含验证：`objdump -p` 仅依赖 `KERNEL32/SHELL32/WS2_32/api-ms-win-crt-*`，**无 libstdc++-6 / libgcc_s_seh-1 / libwinpthread-1**。
- 宿主冒烟：`bash tests/host_smoke.sh ./build/host/sui-end-host.exe 18080` 通过（health/version/SPA 回落/404/3 槽位/双文件/元摘要/非法槽位/穿越/405/415/413/DELETE 幂等）。
- 发布包：`dist/sui-end-0.1.0-windows-x64.zip`（0.97MB，23 条目），解压到独立目录后启动，`/api/health`、`/api/version`、首页、`/assets/*` 200 且 `Cache-Control: public, max-age=31536000, immutable` 全部通过。

**本轮修掉的 4 个 Windows 缺陷**（前两个阻断构建，后两个阻断打包）：

| #   | 缺陷                                                                                              | 位置                             | 修法                                                                 |
| --- | ------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------- |
| 1   | `if(WIN32)` 分支给 GCC 传 MSVC 的 `/W0`，MinGW 当文件名报错                                       | `cmake/CivetWeb.cmake:27`        | 改为按编译器分支（`MSVC` → `/W0`，其余 → `-w`）                      |
| 2   | `file(ARCHIVE_EXTRACT)` 在 CP936 代码页下整包失败（包内含 `test/nonlatin/这是中文示例文本.html`） | `cmake/CivetWeb.cmake:12`        | Windows 分支改用系统 `tar`，并以 `src/civetweb.c` 是否存在做最终校验 |
| 3   | `package_windows.ps1` 为 UTF-8 无 BOM，Windows PowerShell 5.1 按 ANSI 解析导致语法错误            | `scripts/package_windows.ps1`    | 写入 UTF-8 BOM（5.1 与 7 均可用）                                    |
| 4   | `Compress-Archive` 写出的 zip 条目名用反斜杠，不符合 ZIP 规范                                     | `scripts/package_windows.ps1:73` | 改为 `ZipFile.Open` + 显式正斜杠条目                                 |

另加一处平台适配：`host/CMakeLists.txt` 新增 `if(MINGW) target_link_options(... -static)`，让发布包不含 MinGW 运行库 DLL。

**未覆盖**：MSVC 产物（CI `windows-latest` 负责）、真实干净 Windows VM（本机为同机解压；exe 无第三方 DLL 依赖，风险低）。

**下一步**：P4-10 缺陷修复（QA 清单仍缺）、P4-11 新手引导、P4-12 批量指令。

## 6.42 P4-13 已完成：终局判定与结算画面

设计稿 `docs/superpowers/specs/2026-10-28-endgame-outcome-design.md`，实施计划 `docs/superpowers/plans/2026-10-29-endgame-outcome.md`。

- **纯派生、零迁移**：新增 `web/src/core/outcome.ts`（`aliveFactionIds` / `monthsPlayedOf` / `deriveOutcome` / `outcomeHoldMessage`）。势力存活口径与 `military.ts` 的 `stillAlive` 一致（仍有城池），因此和平吞并后残留的 `factions` 记录不计入存活；`SAVE_VERSION` 保持 2，未触碰迁移链与宿主白名单。
- **判定顺序**：玩家势力记录缺失 → `null`（脏档防御，不臆造结局）；玩家城池 0 → `defeat`；存活势力仅剩玩家 → `victory`；其余 `null`。
- **结算画面**：`web/src/app/game/EndgameDialog.tsx`，Radix 直连（`common/Modal` 自带关闭按钮，不适用于终止态），不可关闭、不可 Esc/点遮罩退出，唯一按钮「返回主菜单」复用 `leaveGame`。统计展示共历、终局年月、城池、武将、存活势力；胜利金色、败亡赤色，`prefers-reduced-motion` 下不播放动画。
- **弹窗优先级**：检查清单 → 战报 → 终局 → 事件。最后一战先解释，终局后不再打扰事件（`pendingEvents` 原样留在存档，不清理、不写状态）。
- **封盘闸门**：`gameStore` 的 `dispatch` 与 `can` 在调用 core 之前共用 `gameOverResult`，返回 `E_GAME_OVER`（`ErrorCode` 新增一项，仅词表）；HUD「结束回合」按 `outcome` 禁用并给出同一文案，符合 P3-08 禁用原因规范。
- **测试**：`outcome.test.ts` 7 例（统一/败亡/多势力/残留空势力/玩家缺失/月数/确定性）+ `EndgameDialog.test.tsx` 5 例（胜负文案、闸门同时覆盖 dispatch 与 can、终局独占弹窗栈、返回主菜单清空对局）；全量 **527 passed**，typecheck / lint / prettier / build 通过。

**下一步**：P4-10 缺陷修复（QA 清单仍缺）、P4-12 批量指令。

## 6.43 P4-11 已完成：新手引导与帮助

设计稿 `docs/superpowers/specs/2026-10-29-p4-11-onboarding-help-design.md`，实施计划 `docs/superpowers/plans/2026-10-29-p4-11-onboarding-help.md`。

- **首月引导条**：`app/onboarding/OnboardingBar.tsx`，4 步（选城 → 做内政 → 结束回合 → 自动存档），「跳过 / 上一步 / 下一步」，末步按钮为「开始游戏」；只在地图视图渲染，不遮挡画布，不阻断操作。
- **引导状态**：`app/onboarding/useOnboarding.ts`，`localStorage['sui-end.onboarding.v1']`，读写全部 `try/catch`（隐私模式退化为内存态，不崩）。「看过引导」是设备偏好，不写 `GameState`。
- **图鉴帮助面板**：`app/help/HelpPanel.tsx`，左侧第 7 项「图鉴」由禁用转为可用（`GameShell` 的 `enabled/active/title/handleNav` 四处），`React.lazy` 加载；三页签（首月四步 / 规则速查 / 历史惯性），首月页与引导条共用 `ONBOARDING_STEPS`，底部「重看首月引导」。
- **历史惯性说明**：HUD「历史惯性」标签改为 `Tooltip`，说明「史实只作限时目标权重、破锚永久失效、不刷兵不传送」；四个档位按钮保留各自 `title`。
- **测试**：`Onboarding.test.tsx` 5 例（首步/末步、跳过写标记、已看过不显示、图鉴三页签关键词、重看引导）；全量 **532 passed**，typecheck / lint / prettier / build 通过（主 chunk 197.51 KB）。

**下一步**：P4-12 批量指令。

## 6.44 P4-10 已完成：缺陷修复

清单与修复记录 `docs/qa/p4-10-defects.md`（P4-10 的输入——QA 缺陷清单——此前并不存在，本轮从 `§7 已知缺口`、P4-07/P4-08 实测、P4-13/P4-11 评审结论中整理并逐条在代码里核实）。

- **规模**：16 项，P0 = 0、P1 = 1、P2 = 9、P3 = 6；`04-phase-tasks.md` 的验收「无开放 P0/P1」成立。
- **已修 4 项**（QA-04 见下条单独说明）：
  - QA-01（P1）`web/index.html` 的 `description` 仍写「工程骨架 P0」→ 改为与实际内容一致的 40 城/6 势力/80 将描述。
  - QA-02（P2）README 的 Windows 构建只有 MSVC 的 `-A x64`，纯 MinGW 环境照做必失败（本机实测踩到）→ 补 MinGW + Ninja 命令、产物路径与 `-static` 说明。
  - QA-03（P2）README「当前状态」停更 → 同步到 P4-11/P4-13 之后。
- **QA-04 按方案 B 落地**：城破时未被俘的守方武将转为在野、留在本城、可被胜方招降；君主留守（`rulerId` 不变式）、军团任职者不动（否则「军团主将不属于该势力」）、储君失所则清空 `heirId`。`applyCapture` 内实现，日志记「失去所部，流落某城」。
- **平衡代价（必须知道）**：QA-04 把 100 局 15 年统一率从 **34% 拉到 21%**（唐 5 / 魏 11 / 夏 5，0 错误），低于 P4-05 的 25%–40% 验收区间；数值回补归 **P5-02**。同时把 `sim/balance.test.ts` 里「20 局内唐必胜」换成「多胜者 + 无错误 + 有攻城/灭国」——单势力胜率降到 5% 后，20 局样本出现 0 胜的概率约 36%，原断言会随机变红。
- **测试**：`military.test.ts` 新增 QA-04 用例（洺州：君主留守 + 守将转在野 + 官职卸任）；全量 **533 passed**。
- **接受/延后 11 项**：`ai.run` 双跑属潜伏（UI 无入口）、政策 modifier 仅接忠诚、情报页签占位、MSVC `/MD` 运行库、干净 VM 未验证等，均在清单中写明原因与归属阶段。
- **未覆盖（如实记录）**：P3-09 的 3 人人工签收仍 0/3；本轮无 Playwright 级 E2E，也无一次真人完整通关。

**下一步**：P5-01 1000 局模拟（先补 QA-04 造成的统一率回补评估）。

## 6.45 P4-12 已完成：批量指令与军团预设

设计稿 `docs/superpowers/specs/2026-10-29-p4-12-batch-templates-design.md`，实施计划 `docs/superpowers/plans/2026-10-29-p4-12-batch-templates.md`。

- **批量同令（规则层）**：`core/batch.ts` 的 `city.batchDevelop`，按城池 id 字典序逐城复用 `develop`，失败的城只记跳过不中断；返回瞬时事件 `batch.completed`；日志回退到批量前快照后只写一条 `批量<指令>：N 城完成，M 城跳过`。
- **一键补任太守**：`personnel.appointGovernors`，只补 `governorId === null` 的城，候选限本城/本势力/非君主，按政略→魅力→id 排序，每个候选都过 `planAppoint`（一人一职等规则零重复）。
- **编成模板**：`app/military/armyTemplates.ts` 存 localStorage（`sui-end.army-templates.v1`，上限 6，超出丢最旧），只存兵种配比；id/名称由序号推导，不用 `Date.now()`，可复现。
- **UI**：HUD「批量」→ `BatchDevelopDialog`（9 指令 chips + 实时「可执行 N 城 · 跳过 M 城」+ 一次确认 + toast）；人事·官职页「一键补任」；编成弹窗顶部模板 chips + 「存为模板」。
- **测试**：`batch.test.ts` 5 例、`BatchDevelop.test.tsx` 2 例、`armyTemplates.test.ts` 4 例；全量 **544 passed**，typecheck / lint / prettier / build 通过（主 chunk 203.32 KB）。
- **不动平衡**：AI 不使用批量命令，战斗/经济/RNG 完全未变；批量只是「同一批单城命令的编排」，逐城结果与手点一致。

**下一步**：P5-01 1000 局模拟。

## 6.46 P5-01/P5-02 已完成：平衡基线与数值回补

记录 `docs/qa/p5-01-baseline.md`（含复现命令与逐组扫描数据）。

- **基线（QA-04 之后）**：`npm run sim -- --games=1000 --max-years=15`，**统一率 21.5%**（215/1000），胜者 魏 100 / 唐 77 / 夏 38，0 错误，平均存活 3.31 势力，中位统一年限顶到 15。低于 P4-05 的 25–40% 区间。
- **瓶颈定位**：中位统一年限顶格 + 平均 3.3 势力存活，说明卡在「多线推进」而非单场攻城胜率。
- **参数扫描（200 局/组）**：军团上限 3→4 得 28.5%；降低城破门槛反而 19.5%（更难收尾）；两者叠加 20.0%；攻击门槛 −0.08 无增益（与 A 完全相同）。按「不落无效数据」只采纳 A。
- **回补结果（1000 局）**：`ai.maxArmiesPerFaction` **3 → 4**，统一率 **26.9%**（269/1000），胜者 魏 150 / 唐 76 / 夏 43，0 错误 —— 进入 25–40% 且保持三胜者。
- **代价**：魏的胜场占比由 46.5% 升到 55.8%；26.9% 贴近下沿（1000 局抽样误差约 ±1.4pp）。细调魏强度留给 P5-03 试玩反馈。
- **配置锁定用例**：`historicalBalance.test.ts` 的「军团上限 = 3」随之更新为 4，并注明是 P5-02 基线校准（用例数不变，全量 544 passed）。
- **未改**：`combat`、经济、RNG、QA-04 规则本身。

**下一步**：P5-03 三次完整试玩（P3-09 人工签收 0/3 也一并做）。

## 6.47 P5-03 第一批已完成：试玩反馈 F5 / F1 / F3 / F2

计划 `docs/superpowers/plans/2026-10-29-p5-03-batch1-ux.md`，反馈来源 `docs/qa/p5-03-playtest-feedback.md`。
四项均**不改 `GameState` 形状、不升 `SAVE_VERSION`**：

- **F5 势力选择**：`StartOptions.playerFactionId` 覆盖剧本势力（缺省仍 `tang`）；主菜单新增「选择势力」区，6 张卡片（势力名 / 君主 / 城池数 / 声望）全部由 `factions + cities + officers` 派生，默认高亮唐；空槽开新局带入选定势力，读档仍以存档内势力为准。
- **F1 结算进度**：按计划的回退方案实现——确认结束后先置 `settling` 并上「正在结算本月…」遮罩 + 旋转指示，让出一帧（`app/game/settleYield.ts`）后再执行**一次** `turn.end`；结算期间 HUD 的结束回合 / 保存 / 批量 / 返回主菜单 / 历史惯性 / 事件 / 警告入口全部禁用并带原因。**不伪造 1/4 分段进度**：流水线仍是一次同步 execute，拆段要改规则层，留给 §5 的 Worker 评估。
- **F3 敌军来袭预警**：新增纯派生 `core/threat.ts`（`deriveThreats` 按剩余 `daysLeft` 升序，排除已抵达 / 围城 / 己方），HUD 显示「⚠ 敌军来袭：势力 → 城，N 月后抵达（兵力 X）」，多条只取最近一条并附「另 N 路」，完整列表放 `title`；目标城地图节点叠加赤色虚线告警环（复用选中环动画）与悬停提示。
- **F2 出征确认与召回**：`MarchRoutePanel` 的「确认出征」改为两步，第二步列出兵力 / 随军粮 / 跳数 / 预计粮耗 / 目标守军估值 / 城破概率，点「确认发兵」才 dispatch，「再想想」可退回；`MarchPreview` 增派生字段 `troops` / `armyFood`。军务面板行军中军团的按钮由「撤回」改为「召回」，可用性仍走 `can('army.retreat')`，出发城失守时禁用并提示「退路已断」。`army.create` 原本就在编成弹窗内确认，未改。
- **测试**：新增 `threat.test.ts` 4 例、`ThreatWarning.test.tsx` 3 例、`SettleProgress.test.tsx` 2 例；`MainMenu` +3、`gameStore` +1、`GameShell` +1、`MarchTargeting` +1（两击确认改写原用例）、`MilitaryOverview` +2。全量 **561 passed**（基线 544），typecheck / lint / format:check 全绿。
- **提交**：`e1d0290`（F5）、`ed32d75`（F1）、`61f8ed6`（F3）、`79c1c0b`（F2）。

**下一步**：第二批 F7 搜索贤才。

## 6.48 已完成：架构治理（护栏 / 规则修订 / 拆分）

设计 `docs/superpowers/specs/2026-10-29-arch-governance-design.md`，计划 `docs/superpowers/plans/2026-10-29-arch-governance.md`。

- **check:arch 护栏**：新增 `web/scripts/check-arch.mjs`（零依赖），断言四条不变量——R1 core 纯度（禁 React/DOM/zustand/浏览器 API）、R2 确定性（`Math.random`/`Date.now` 仅 `rng.ts`）、R3 data 禁 import app、R4 core 禁 import app 且 data 仅允许 type-only。fixture 单测 9 例（`src/test/scripts/check-arch.test.ts`）。首跑即抓到存量债务：`core/save.ts` 反序列化形状校验直接用 Zod schema（运行时值导入 data），按范围纪律记入脚本白名单待后续外移。
- **CI 补强**：`build.yml` 此前未跑测试套件，现补 `npm test` 与 `npm run check:arch` 两步；全量基线 561 → **570 passed**。
- **规则修订**：`01-architecture.md` 硬性依赖规则表与代码事实对齐——`data` 不 import `app`；`data` ↔ `core` 仅允许 type-only 引用；应用层可直接读数据层（`UI → 应用 → {core, 数据}`）。
- **military 拆分**：`core/military.ts`（49KB）→ `core/military/` 六文件（route/formations/orders/estimate/preview/movement）+ `internal.ts` 共享辅助 + barrel `index.ts`；外部 `from '.../military'` 导入零改动。
- **commands 拆分**：`core/commands/index.ts`（14.8KB）→ `registry.ts`（handler + 可用性双注册表，`can/validate/execute` 内核）+ 10 个域文件 + `historyInertia.ts`；对外 API 完全不变。`ai.run`/`turn.end` 对 `can/execute` 的内部依赖经 registry 单向引用，无环。
- **验证**：typecheck / lint / 570 测试 / check:arch 全绿；`vite build` 主包 207.84 kB（优于 241.46 kB 基线）；GameShell/commands/military 抽查 56 例通过。
- **提交**：`4c045c2`（脚本）、`82cc008`（单测）、`ad83a7a`（CI）、`a5fa93c`（规则）、`8ad81ac`（military 拆分）、`4d30507`（commands 拆分）。

## 6.49 已完成：架构治理后续动作（评审跟进）

Code Review（4 发现，无阻塞项）后的三项跟进：

- **注释剥离预处理**（`df94c94`）：`check:arch` 扫描前剥离注释（块注释保行号、`(^|[^:])` 保护 URL 的 `//`），消除 JSDoc 示例代码的假阳性；新增 3 例单测。
- **实体 schema 上移 contracts 共享契约层**（`570bc66`）：`CitySchema`/`FactionSchema`/`OfficerSchema` 及 Terrain/Aptitude 等基础枚举移入 `web/src/contracts/entities.ts`（中立层，core 与 data 单向依赖），`data/schemas.ts` re-export 保持 API 不变；`core/save.ts` 改从契约层取形状校验，**core → data 运行时依赖归零**，脚本白名单删除；护栏新增 R5（契约层禁依赖 core/data/app）。测试基线 570 → **573 passed**，主包 207.85 kB。
- **图谱增量复跑验证**：替换 186 节点、修剪已删 `military.ts` 的 53 个旧节点，**0 幽灵节点**；新目录节点（military/ 8 文件、commands/ 13 文件、contracts/ 14 节点）全部就位。1948 节点 / 5299 边 / 107 社区；唯一自环为 `check-arch.mjs` 的 `listFiles` 真实递归自调用（良性）。

## 6.50 P5-03 第二批已完成：F7 访贤纳士 + 贤才池 / F4 文案

计划 `docs/superpowers/plans/2026-11-02-p5-03-batch2-talent.md`，反馈来源 `docs/qa/p5-03-playtest-feedback.md`。
两项均**不改 `GameState` 形状、不升 `SAVE_VERSION`**：

- **贤才池 20 人（80 → 100 将）**：`officers.json` 追加魏征、岑文本、颜师古、孔颖达、虞世南、高士廉、张亮、侯君集、段志玄、牛进达、公孙武达、薛万均、薛万彻、刘师立、李君羡、褚亮、薛收、温彦博、李百药、于志宁。**「尚未被发现」直接复用 `factionId === null && cityId === null`**，零新字段；数值上限 92（低于李世民 95），特技取自既有词表，`loyalty` 统一 50。
- **`personnel.searchTalent`（访贤纳士）**：新增 `core/talent.ts`；成功率 = `baseChance + 执行人智力/100×0.3 + 治安/100×0.15 + 民心/100×0.1 + 声望/100×0.1`，夹在 5%–85%，系数在 `balance.personnel.searchTalent`（耗金 300）。**与内政共用 `city.acted.<cityId>` 月戳**——访贤后本月不能再执行内政指令，反之亦然。成功时从池中随机取一名把 `cityId` 指向搜索城（仍 `factionId: null`），随后走既有 `personnel.recruit`；新增 `officer.discovered` 事件。池空返回 `E_PREREQUISITE`。
- **随机数与确定性**：一次命令用独立 fork 流取 2 个数（成败 + 选谁），不消耗主 `rng.counter`；`can()` 复用 `planSearchTalent`，禁用原因与执行拒绝原因一致。
- **UI**：城池抽屉「人事」页新增「访贤纳士」区（耗金 / 成功率 / 待寻访人数 / 行动位说明 + 结果提示），按钮禁用时带原因；全局人事面板头部显示「贤才池 N」，在野页空态提示去城池寻访。`PersonnelPanel` 随城池加 `key={city.id}`，切城重建，本地提示不跨城残留。
- **F4 文案**：图鉴「规则速查」新增「时间」（回合制，只有结束回合推进一月）与「人事」（每城每月 1 个行动位，内政与访贤共用；访贤只把人找到本城，仍需招募）。
- **测试**：新增 `talent.test.ts` 10 例、`PersonnelPanel.test.tsx` +3（含「切城不残留访贤提示」回归）、`Onboarding.test.tsx` +2 断言、`samples.test.ts` 新增贤才池用例；数量断言 80 → 100（`samples`/`state`）。全量 **587 passed**（基线 573），typecheck / lint / check:arch 全绿。
- **平衡复核**：`npm run sim -- --games=200 --max-years=15` → **统一 57/200（28.5%）**、0 错误，仍在 25–40% 区间；AI 不使用访贤，规则与经济未被扰动。
- **遗留**：`npm run format:check` 仍报 11 个**存量**文件（`scripts/check-arch.mjs`、`core/commands/{diplomacy,personnel,succession}.ts`、`core/military/*.ts`），本次改动文件已格式化；已用 `git stash` 验证这批警告在改动前即存在。

**下一步**：第三批 F6 事件扩充（需存档 v3）或再跑两次完整试玩 + P3-09 人工签收。

## 6.51 P5-05 已完成：发布文档（玩家向 + 打包集成）

不依赖试玩结果，先做以解除发布文档缺口，并让后续试玩者可直接自助。

- **新增 `docs/release/player-guide.md`**：面向玩家的操作说明（0.1.0 / 617 正月 / 40 城 6 势力 100 将）。覆盖开新局选势力、界面速查（含敌袭提示）、核心循环（内政与访贤共用行动位、出征两步确认、结算遮罩、结束回合自动存档）、9 条关键规则表、3 槽位存档与迁移不可逆说明、体验版已知限制（10 条）、命令行参数、反馈模板。
- **新增 `docs/release/troubleshooting.md`**：故障排查，按「启动 / 页面与资源 / 存档 / 游戏内异常」分类共 20 条，含单实例检测、端口回退、中文路径限制（`--root`/`--saves` 仅 ASCII）、存档九步校验与损坏判定、版本过高不可逆、`summaryMissing`、返回主菜单不自动存档、结算遮罩长时间不消失、按钮灰显无原因、访贤不可用的三种原因；末尾附开发者验证链与「存档四处登记」提醒。
- **打包集成**：`package_windows.ps1` 与 `package_linux.sh` 均把两份文档拷进包内 `docs/`；`package_README.txt` 补充选势力、访贤纳士、出征两步确认、召回、时间说明、新限制项与 `docs/` 目录清单；`scripts/README.md` 补 `check-arch.mjs` 与玩家文档说明。
- **同步过时内容**：根 `README.md` 的「当前状态」从 P4 进行中更新为 P5，补 P5-01/02/03 处置与架构治理；测试基线 532 → 587；将数 80 → 100；目录结构补 `contracts/`、`commands/`、`military/`、`scripts/check-arch.mjs`。
- **验证**：实测 `package_windows.ps1` 全流程（含启动冒烟 / `api/health` / 首页断言）通过，包内 12 个条目 + 16 个 assets 就位，`docs/player-guide.md`（7.8KB）与 `docs/troubleshooting.md`（5.8KB）确认入包。

**下一步**：P5-03 第三批 F6（存档 v3）、第 2/3 位试玩者、P3-09 人工签收、P5-04/06。

## 6.52 P5-04 缺陷修复：势力 AI 从未在真实对局运行（P0）+ 战斗士气浮点导致死档（P0）

**发现**：P5-03 试玩反馈处置完毕后复核「还有哪些事可做」，逐条核对 `PROGRESS.md` §7 的已知缺口时发现：
`settings.ai.enabled` 这个开关**全仓没有任何写入点**——`turn.end` 读它、`initGame` 里 `flags: {}`、
`startNewGame` 只写 `settings.historyInertia`。实测 6 个回合：敌城兵力一个兵没变、`armies` 恒为空。

**影响面**（比缺陷本身更大）：

- 玩家在真实对局里是唯一会动的人，其余 5 势力全程静止。
- P4-05 全系列平衡结论（26.9% / 28.5% 统一率）只在模拟器成立——`sim/simulate.ts` 直接调 `runAiFactions`、
  传 `includePlayer: true`，**绕过了这个 flag**，所以模拟数据好看、真实对局无效。
- P5-03/F3 敌军来袭预警永远不会触发；首轮试玩者打到 621 年第 50 回合全程没有对手，
  **那次试玩的平衡反馈全部失真**，P5-01/P5-02 的数值校准也从未被真正验证过。

**修复一：接通 AI 开关（`settings.ai` 命令 + 开局默认开启）**

- 新增 `settings.ai` 命令（`enabled: boolean` → `flags['settings.ai.enabled'] = 1|0`），与 `settings.historyInertia` 同构：
  仅玩家势力可改、`can`/`execute` 同口径、非玩家势力返回 `E_NOT_OWNER`。
- `startNewGame` 在写入历史惯性后写入 AI 开关，`StartOptions.aiEnabled` 缺省 `true`；两个开关互相独立，任一失败只回退自己。
- **不放进 HUD**：关闭 AI 不是难度选项而是对照实验口，避免误触。
- 影响面实测：直接改 `initGame` 默认值会让 10 个规则测试失败（`military`/`diplomacy` 等直接 `initGame` 的隔离用例被 AI 干扰）；
  改为在 app 层开局写入后降到 3 个，规则层测试全部保持隔离。

**修复二：战斗士气浮点（接通 AI 后暴露的真 P0 死档）**

- 现象：AI 开启后 `deserializeSave` 返回 `E_SAVE_VERSION / 存档 state 形状校验失败`，`CitySchema` 报
  `morale: Expected integer, received float`（洛阳、襄阳）。**`assertValid` 只查范围不查整数**，
  所以状态能玩、能存，但读档 fail-closed → 玩家存档变成死档。
- 根因：`battle.ts` 的回合士气损失 `moraleLoss = moraleLossBase + moraleLossPerCasualty × loserLossRatio`
  是浮点，经 `report.defenderMorale` 写回 `city.morale`。
- **修法选择**（重要）：先试在 `moraleLoss` 处 `Math.round`，导致 20 局平衡用例从「≥2 胜者」塌成单胜者
  ——浮点士气会在多轮内累加，改计算过程等于改平衡。最终改为**只在 BattleReport 出口处取整**
  （`attackerMorale`/`defenderMorale`），战斗内部仍保留浮点精度，`battle.test.ts` 与 20 局/200 局模拟口径均不变。

**测试**（596 passed，基线 587）：

- 新增 `aiSaveCompat.test.ts` 4 例：AI 跑 24 回合后实体 schema 仍全通过且存档可往返、士气恒为整数、
  每回合结束都能立即往返、关闭 AI 时确实无人行动。**已验证有效**：回退 `Math.round` 后其中 3 例失败。
- `commands.test.ts` +3：`settings.ai` 写入 flags、开启后 `turn.end` 确实产生 AI 行动、越权返回 `E_NOT_OWNER`。
- `gameStore.test.ts` +2：开局默认写入两个开关、默认开局 3 回合内非玩家势力兵力/军团必有变化。
  **已验证有效**：回退 `startNewGame` 的 AI 写入后 2 例失败。
- 过时断言修正：`MilitaryPanel`「战报 1 场」→「战报 N 场」（AI 首回合产生 5 场）、
  洺州易主不再必然（AI 可能抢先攻下）；`TurnControls` 日志用例先关战报弹窗。

**平衡复核**：`npm run sim -- --games=200 --max-years=15` → 统一 50/200（**25.0%**），胜者 魏32/唐10/夏8，
0 错误。较修复前 28.5% 下降至下沿，但 200 局抽样误差约 ±3pp，且三胜者结构未破坏；
以 `balance.test.ts` 的 20 局用例（出口取整后仍 ≥2 胜者）作为口径守门。

**验证 AI 真的会主动进攻**（避免再次误判「AI 是摆设」）：

- 真实开局路径（`startNewGame` → 连续 `dispatch(turn.end)`），玩家**全程不操作**：
  24 回合内 AI 主动攻唐 **13 次**，唐从 10 城掉到 7 城。
- 规则层多 seed 36 回合：攻唐 25 / 35 / 44 次（seed 42/617/2026），来自郑、魏、夏，唐失城 3–5 座。
- 结论：AI 不是「等玩家去打」的靶子，会主动进攻、灭国、攻城。此前「没有对手」的观测是开关
  从未被写入导致的缺陷现象，**已修复**，不是设计意图。

**遗留**：`assertValid` 现已校验整数性（见下节「根因修复」）。

### 根因修复（第二轮）：把整数性提到结算出口

第一轮只修了已暴露的那一处浮点，但**防线仍然缺失**：`execute` 后用轻量 `assertValid`（只查范围），
存档时用严格 Zod schema（查 `.int()`），**两者不对称**是这类事故的结构性成因。补三层：

1. **`assertValid` 增加整数性校验**（`core/state.ts`）：城池 `population/garrison/food/gold/siege/manpower`
   与 `morale/order/agriculture/commerce/defense/culture/training`（0–100 整数）、武将
   `loyalty/affinity/birthYear` 与五维、军团 `morale/training/food/daysLeft` 与兵种兵力。
   **效果**：浮点会在产生它的那一回合被 `execute` 直接拒绝（`E_INTERNAL`），根本走不到自动存档。
   口径与 `CitySchema`/`OfficerSchema` 的 `.int()` 对齐，避免两套校验各说各话。
2. **读档诊断可定位**（`core/save.ts`）：`firstInvalidEntityPath` 让失败信息从
   「存档 state 形状校验失败」变成「…：cities.taiyuan 不符合实体契约」，死档排查不用再靠猜。
3. **全量浮点扫描**：5 个 seed × 60 回合逐 10 回合递归扫描全 state（排除战报内合法的浮点字段），
   **未发现任何残留非法浮点**——说明当前规则层确实不产浮点，防线是给将来兜底。

**验证**：`aiSaveCompat.test.ts` 扩到 8 例，新增 4 例直接构造浮点 `morale`/`loyalty`/`lead`/`daysLeft` 断言被拒；
**已回退验证**（把 `assertIntegers`/`assertStats` 变空操作后这 4 例全部失败）。`save.test.ts` +1 例断言诊断路径。
全量 **606 passed**，200 局模拟 25.0% 与修复前完全一致（平衡零漂移）。

### 校验器统一（第三轮）：从「两份清单」到「一处来源」

上一轮把整数检查加进 `assertValid`，但**清单仍是手写的**——新增实体字段若忘了同步，漂移会重新出现。
而且军团根本没有 Zod schema，形状校验散在 `core/save.ts` 的 `isArmy` 里，是第三个副本。

**为什么不直接把 Zod 搬进 assertValid**：实测 `assertValid` 0.107ms/次、Zod 全量 parse 1.348ms/次（**12.6x**），
一回合 AI 可能触发 300 次命令 → 404ms，直接突破 250ms 软阈值。性能红线挡住了最直觉的方案。

**最终方案：单一事实源 + 编译期派生 + 运行期轻量比较**

| 层                                | 职责                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `contracts/entities.ts`           | 实体形状与 `.int()/.min()/.max()` 的**唯一出处**；新增 `ArmySchema`（军团此前没有 schema）                                  |
| `contracts/numericConstraints.ts` | 模块加载时遍历 schema 一次，抽出整数/范围清单（含 `label` 预计算）；`checkNumericConstraints` 只做数字比较                  |
| `core/state.ts` `assertValid`     | 调 `assertNumericShape` 校验数值形状；**引用完整性与业务不变式仍手写**（太守在本城、政策槽位冲突、路线连通等 Zod 表达不了） |
| `core/save.ts`                    | `isArmy` 改为 `ArmySchema.safeParse`，删除手写逐字段判断与 `isStat`/`isTroopMix`                                            |

**性能**：0.164ms/次（手写版 0.107，Zod 全量 1.348），一回合 300 次命令 49ms，在阈值内。
代价是比手写慢 53%，换来 4 类实体的全部整数与范围约束永不漂移。

**决定性验证（漂移探针）**：往 `FactionSchema` 临时加一个 `probeField: z.number().int().min(0).max(10).optional()`，
**不改 `state.ts` 任何一行**，结果：派生清单自动包含 `probeField`、浮点值被拦下、超范围（99）被拦下。
之后已还原探针。这证明「加字段即被校验」是结构性质，不依赖人的记性。

**测试**：新增 `contracts/numericConstraints.test.ts` 4 例（派生覆盖、四类实体抽样交叉验证 schema 与约束表结论一致、
可选字段缺失不报错）；`aiSaveCompat.test.ts` +1（属性超 0–100 被拒）。全量 **606 passed**。
`check:arch` 五条不变量仍全绿（契约层只依赖 zod 与同层 entities）；200 局模拟 25.0% 零漂移。

**下一步**：重跑真实试玩（此前的平衡反馈已作废）；政策效果仅接忠诚、情报 UI 占位、缺 LICENSE 仍待处理。

## 6.53 P5-04 续：政策效果接入（12 个修正键从空转变生效）

**背景**：`aggregatePolicyModifiers` 从 P2-06 起就存在并被测试覆盖，但全仓只有 `loyalty` 一个键被消费。
玩家颁布「均田制」「盐铁专卖」后金/粮收入分毫不变——配置写了、结算没读，属功能空转（`§7` 长期记录）。

**接入点**（每个键都有明确的消费位置，不再有「聚合了但没人读」的键）：

| 修正键                      | 接入位置                                                       | 语义                                                  |
| --------------------------- | -------------------------------------------------------------- | ----------------------------------------------------- |
| `goldIncome` / `foodIncome` | `economy.forecastCityMonth`                                    | 按比例乘到金/粮收入（×1+modifier）                    |
| `morale`                    | `economy.settleCity`                                           | 月度民心直接加减（仁政 +5、盐铁专卖 -3）              |
| `order`                     | `economy.forecastCityMonth`                                    | 并入治安项（影响金收入）                              |
| `populationGrowth`          | `economy.settleCity`                                           | 按比例乘到人口自然增长                                |
| `buildSpeed`                | `city.developEfficiency`                                       | 加到内政执行效率（预览与结算共用）                    |
| `recruitChance`             | `personnelCommands.recruitChance`                              | 直接加到招募成功率                                    |
| `attack` / `defense`        | `battle.attackerPower` / `defenderPower`（经 `BattleContext`） | 战力乘算                                              |
| `supplyCost`                | `military/movement` 行军月耗                                   | 按比例降低粮耗                                        |
| `loyalty`                   | `personnelSettle`（P2-01 已接）                                | 忠诚分项                                              |
| `moveSpeed`                 | **未接**                                                       | 行军 ETA 按跳数计，无「月内速度」概念；留待需要时再接 |

**两条硬约束**（决定这次改动能安全落地）：

1. **未接政策时数值必须分毫不变**：所有入口的 `modifiers` 参数缺省为 `NO_MODIFIERS`（全 0），
   `applyRatio(value, 0)` 原样返回。全量 606 用例在接入后**一条不改**即通过，反向证明兼容性。
2. **预览必须等于结算**：`forecastCityMonth` 与 `settleCity` 共用同一 `modifiers`；
   战前预估（`military/estimate.ts`）与真实结算（`military/movement.ts`）传同一组政策值，
   否则「城破概率」会骗人。

**测试**：新增 `policyEffects.test.ts` 13 例。关键设计——**用端到端路径而非直接传参**：
早期版本把 `modifiers` 直接塞进函数，回退接入后测试仍全绿（**测试无效**）；
改为「设置政策 → `modifiersOf` 聚合 → 进业务函数」后，回退 `foodIncome` 与 `buildSpeed`
接入均能准确失败（已验证）。

**平衡影响**：200 局模拟统一率 25.0% → **29.0%**，胜者分布 魏25/夏17/唐16
（原 魏32/唐10/夏8）。政策真正生效后，弱势势力的增益型政策（仁政/均田）相对收益更大，
**魏一家独大的局面反而收敛**，三强更均衡。仍在 25–40% 区间内。

**测试基线**：606 → **619 passed**。

## 6.54 已完成：文档一致性护栏（`check:docs`）+ Cursor 规则

**背景**：§6.52/§6.53 那轮修文档时发现，`01-architecture.md` 的命令清单从 P1 漂到 P5 都没人察觉——
里面写着 4 个不存在的命令、缺 13 个已实现命令。原因很清楚：
**`check:arch` 守住了代码分层，但没有任何机制阻止文档与代码漂移**。
看文档的人不会去数命令，写代码的人不看文档，于是双方谁都没发现。

**护栏分两层**（事前提醒 + 事后悔）：

### 第一层：`check:docs` 可执行断言

`web/scripts/check-docs.mjs`，与 `check-arch.mjs` 同范式（纯函数 + CLI 入口 + fixture 单测）：

- 从 `core/types.ts` 的 `Command` 联合提取命令清单；
- 从 `01-architecture.md` §7.1（TS 片段）与 §7.3（表格）提取文档清单；
- 双向比对：**missing**（代码有文档无）+ **extra**（文档有代码无），任一非空即失败。

**两个实现陷阱（都已修，并各有回归用例）**：

1. **误报**：文档里 `state.rng` 这类路径被反引号正则误判为命令。解法：文档侧加域名白名单
   （`city/turn/army/personnel/policy/diplomacy/event/intel/settings/succession/ai`）。
2. **盲区（更危险）**：早期版本在**代码侧**也做域名过滤，导致 `probe.fakeCommand` 这类
   **新域名命令静默绕过守卫**——护栏看起来在跑，实际放过了它本该抓的情况。
   解法：代码侧不过滤，文档侧用「代码集合优先」判定（`actualSet.has(name) || isCommandName(name)`）。

**接入**：`package.json` 加 `check:docs`；CI `build.yml` 在 `check:arch` 之后执行。
新增/删除命令而未同步文档 → CI 直接失败。

**验证**：`check-docs.test.ts` 9 例（提取、双向检测、新域名回归、`state.rng` 误报回归、
章节缺失抛错、多目标顺序）；并实测「加 `army.fakeNewCommand` 与 `probe.fakeCommand` 均被拦截」。

### 第二层：`.cursor/rules/project-rules.mdc`

项目此前**没有任何 Cursor 规则**（无 `.cursor/rules/`、无 `AGENTS.md`）。
新增规则文件，把已固化的约定写进 AI 上下文：分层依赖 R1–R5、数值约束单一事实源、
命令与文档同步、命令层约定（唯一写入口/`can`≡`execute`/共享 `planXxx`）、
政策修正接入方式（必须有消费点、缺省 `NO_MODIFIERS`、预览=结算）、
测试有效性要求（「回退修复后用例必须失败」）、文档更新纪律（§7 过期条目必须清）。

每条规则都附「为什么」并指向 `PROGRESS.md` 的具体事故，避免变成空泛的风格建议。

**测试基线**：619 → **628 passed**。

## 6.55 已完成：官职空缺提示 + 城池内就地任命太守 + 存档兼容规则

**背景**：玩家提出两个体验问题——「有空缺但我不知道」「点城池看不到能在本地做什么」。
核查后确认两者都是真缺口，而不是玩法理解问题：

- 太守空缺只出现在「结束回合」检查清单的**可隐藏 warning** 里（`core/turnChecklist.ts:81`），
  勾一次「本月不再提示」就彻底消失；HUD 警告条只统计缺粮/欠饷（`GameShell.tsx`），
  左侧导航无徽标，人事面板 chips 只有本势力/在野/俘虏/贤才池 ——
  **中央官职（丞相/大将军）空缺完全没有任何主动提示**。
- 城池抽屉的「人事」页签确实有本城武将列表（属性/忠诚/特技/筛选/访贤纳士），
  但点开的 `OfficerDetailDialog` 是**纯只读**（props 只有 `officer/state/balance/onClose`，无回调、无 dispatch）。
  想任命必须自己想起去全局「人事 → 官职」页签，还得先理解「太守必须人在该城」这条隐含约束。

**改动**：

1. **人事面板**（`app/personnel/PersonnelScreen.tsx`）：官职页签带空缺计数（复用 `Tabs.count`，
   与既有「俘虏 N」同一约定）；顶部新增可点击 chip「可任命空缺 N」，点击直接切到官职页；
   无空缺时显示「官职齐备」。
2. **左侧导航**（`app/game/GameShell.tsx`）：人事项加数字徽标，title 补「（N 个可任命空缺）」。
3. **城池内就地任命**（`app/personnel/PersonnelPanel.tsx`）：城池作用域下太守空缺时，
   每行武将旁出现「任太守」按钮；空缺但该武将不可任命时渲染为 disabled + `can()` 的原始原因；
   太守已有人时整体不渲染，避免满屏灰按钮。
4. **规则**：`.cursor/rules/project-rules.mdc` 新增 §9「存档兼容：不得破坏玩家已有存档」——
   玩家的存档是唯一不可再生资产，`SAVE_VERSION` 只增不减，破坏性变更必须递增版本 +
   注册相邻迁移 + 迁移后过 `validateStateShape`/`assertValid`，并必须带兼容性用例。

**两个口径刻意不合并（重要）**：

- `listVacantPosts`（`core/offices.ts:64`）只判 `governorId === null`，回答「这里能不能任命」，
  用于徽标 / 计数 / 一键补任；
- `turnChecklist.vacantGovernor` 走 `validGovernorOf`，还要求太守存活且在本城，
  回答「这座城健不健康」，用于结算告警。

`assertValid` 已保证「`governorId` 非空 ⇒ 存活、属本势力、就在本城」，所以在**合法状态**下
两者等价；清单侧用 `validGovernorOf` 是对结算中间态的防御口径。结论是**不要互相替换**，
也不要为了"看起来统一"去改其中一处——三处源码都留了这条注释。

**实现陷阱（都已处理）**：

1. `<button class="officer-row">` 内嵌按钮是非法 HTML（浏览器纠错 + 点击穿透）。
   改为 `<li class="officer-row-item">` 内两个**平级** button，行的 `aria-label` 与行为保持不变。
2. 导航徽标若进入可访问名，按钮名字会变成「人事 2」，打断 3 处既有 `name: '人事'` 选择器。
   故徽标 `aria-hidden="true"`，空缺含义由按钮 `title` 承担。
3. 官职页签加计数后名字变为「官职 2」，2 处既有精确选择器改为正则——与「俘虏 N」的既有写法一致。

**测试**：新增 3 例（面板空缺 chip 与跳转、城池就地任命生效且任满后入口消失、导航徽标数值与 title）。
**测试基线**：628 → **631 passed**。

## 6.56 P6-01 第一阶段已完成：场景背景图层（main + city 地形）

按 `docs/superpowers/specs/2026-11-05-background-scene-layer-design.md` 落地，把 `05-backend-interactions.md` §10 的「预留」变成可运行的一层背景。

- **代码**：新增 `web/src/app/background/`（`manifestSchema` / `resolveBackground` / `backgroundUrl` / `backgroundProvider` / `SceneBackground`）；`MainMenu` 与 `GameShell` 各挂一次；`styles.css` 加 `.scene-background*`（0.35 压暗 + 48px 网格，网格做在组件内，因为 `#root` 的 `overflow-x: hidden` 自成叠层会挡住 `body::before`）。
- **解析链**：`byEvent`/`byEnding` → `byTerrainWeather` → `bySeason`/`byTerrain` → 场景 `default` → `manifest.default` → 无图（露出 `body` 渐变）。P1 只挂 `main`/`city`，其余分支由单测锁住，P2 补图不改组件。
- **清单**：`web/public/backgrounds/manifest.json`；`city.byTerrain` 写全六种地形，`pass` → `city_mountain`、`desert` → `city_plain` 为本期别名（`cities.json` 实测有 `desert`，原 §10.2 缺该键）。
- **资产**：5 张 AI 文生图（`main_default` + `city_{plain,hill,river,mountain}`），原图在 `assets/backgrounds/raw/`（不进包），`scripts/optimize-backgrounds.mjs`（`sharp`，devDependency）转 1920×1080 WebP q80，实测 134–217KB，未触发降质。署名与 prompt 见 `web/public/backgrounds/CREDITS.md`（随包发布）。生成器在右下角带「AI 生成」水印，未去除，正常玩法下被面板与压暗层覆盖。
- **缓存**：`/backgrounds/*` 走宿主既有 no-cache 分支（`no-cache, must-revalidate` + ETag）。文件名稳定、无内容 hash，不能进 `/assets/` 的一年 `immutable`；不改 `static_files.cpp`。
- **预取**：进 `GameShell` 立即载当前地形，其余 3 张 `requestIdleCallback` 空闲预取（本机分发，4 张合计 ≤1.2MB）。这是对 §10.4 原「只预取当前场景」的明确偏离，已写回 §10.4。
- **测试**：新增 27 个用例（解析优先级 / URL 拼接 / schema / 组件），基线 631 → **658 passed**；`check:arch` 5 条不变量与 `check:docs` 保持通过；`tsc --noEmit` 通过。
- **P2 待补**：`battle_*`、`event/diplomacy/ending` 默认图、`city_pass`/`city_desert` 独立图、`main` 四季（已于 §6.57 补齐）；立绘第一阶段 10 人见 §6.59。

## 6.57 P6-01 第二阶段已完成：13 张差分图与六场景挂载

- **资产**：补齐 `main` 四季、`city_pass`/`city_desert`、`battle_default` + `plain_clear/rain/snow`、`event_default`、`diplomacy_default`、`ending_default`，共 18 张 WebP；`scripts/optimize-backgrounds.mjs` 的 `ALLOWED_SCENES` 扩到六场景、`EXPECTED_COUNT` 改为 18。实测 134–262KB/张、合计 3.51MB，全部 ≤300KB；`event_default` 压到 q70，其余 q80。
- **manifest**：`city.byTerrain.pass/desert` 改为独立图，不再用 `mountain/plain` 别名。
- **挂载**：`MainMenu` 按最近更新存档的月份选择 `main` 四季；`GameShell` 按「战报 > 终局 > 事件 > 外交 > 城池」切换场景。`battle` 取战报城市地形 + 固定 `clear` 天气（天气模块尚未落地，非平原/非 clear 会回落 `battle_default`）；`event` 传 `eventId`、`ending` 传 `outcome.kind`，当前无 `byEvent`/`byEnding` 条目，走场景 default。
- **缓存/预取**：解码缓存从 16 提到 24（18 张 + 余量）；`city` 空闲预取从 4 张变为 6 张，合计约 1.2MB。
- **署名**：`web/public/backgrounds/CREDITS.md` 更新为 P1+P2 共 18 张逐图登记，原图扩展名改为 `png/jpg`，注明本次压质。
- **测试**：背景解析/schema 断言保持；新增 `resolveGameBackground` 场景优先级 5 例（含战报地形/clear 天气、终局、事件、外交、城池）、`MainMenu` 季节选择 1 例、manifest 引用文件存在性 1 例。基线 671 → **678 passed**。

## 6.58 P2 第二轮已完成：平原/丘陵/山地/河流四张城池图重绘

- **资产**：重绘 `city_plain` / `city_hill` / `city_mountain` / `city_river`，统一 1920×1080 WebP；实测 187.2–271.0KB（`city_hill` 压到 q70，其余 q80），18 张合计 3.69MB，仍低于 4.5MB 预算。
- **原图**：`assets/backgrounds/raw/` 中四张 P1 PNG 已替换为 P2 JPG；旧原件可从 git 历史追溯，当前 raw 目录只保留一份同名原图，避免转码重复。
- **效果**：manifest 路径不变，旧存档载入后自动使用新图，无需迁移或修改存档；`pass` / `desert` 保持既有 P2 图。
- **主地图**：页面级 `SceneBackground`（`z-index:-1`）会被不透明 `html/body` 底色挡住，只靠降低 `map-vignette` 透明度看不到图。改为 `SceneBackground` 通过 `onLoaded` 回调把解析结果交给 `GameShell`，`GameMap` 在 `.map-canvas` 内单独铺一层 `img.map-background-image`（`object-fit:cover`、`z-index:0`，SVG 在其上 `z-index:1`）；`map-vignette` 中心 0.14 / 边缘 0.42 轻压暗，城名增加半透明深色底板（`.map-node-label-plate`）解决浅色水彩底图与文字重合的问题，HUD、导航、底栏保持原深色不变。内政/外交等非地图视图仍由页面级场景层显示。
- **署名**：`CREDITS.md` 更新四张的 prompt、来源与替换备注，并写明旧存档自动生效。
- **验证**：manifest 资源存在性测试保持通过；完整套件 **678 passed**；`typecheck`、`build` 通过。

## 6.59 人物立绘第一阶段已完成：10 人（6 君主 + 4 核心人物）

- **名单**：6 位可开局君主（李渊、王世充、窦建德、杨广、李密、杜伏威）+ 李世民、李靖、魏征、秦叔宝；优先满足「所有君主都有立绘」，剩余名额给核心历史人物。
- **资产**：`assets/portraits/raw/*.jpg` 10 张 1600×2400 原图；生成器右下角水印统一裁掉底部 6.7%。`base.webp` 1024×1536（128.6–174.7KB，≤180KB），`avatar.webp` 256×256（4.1–8.2KB），合计约 1.5MB。
- **转码**：新增 `scripts/optimize-portraits.mjs`，负责水印裁切、base/avatar 双规格、q80→q70 压质、manifest 生成；清单写入 `web/src/app/personnel/portraitManifest.json`。
- **代码**：`portraitProvider` 新增 `staticPortraitProvider`，命中 10 人返回图片、其余回落占位；`OfficerPortrait` 小尺寸用头像、大尺寸用 2:3 立绘，失败按 URL 粒度回落。详情/事件立绘尺寸从 150×190 调整为 156×234，避免 `cover` 裁掉头部或衣摆。
- **形式**：绢帛底纹立绘卡，不做透明抠图；与场景背景图同属水墨淡彩体系，规避浅色衣袍抠图毛边。第二阶段接图集/透明立绘时只换 manifest 与 provider，UI 不改。
- **缓存注意**：`/portraits/*` 走宿主一年 immutable；第一阶段文件名固定，后续替换同一人物立绘需改文件名或在 manifest 加版本号，否则玩家浏览器会继续用旧图。
- **文档**：`GAME_DESIGN.md` §8.2 增加第一阶段名单与规格；新增 `web/public/portraits/CREDITS.md` 逐图登记 prompt、后处理与水印说明；`player-guide.md` 的占位立绘限制改为「核心 10 人已有立绘」。
- **验证**：新增 manifest 覆盖君主与文件存在性 2 例、`OfficerPortrait` 头像/立绘/回落 4 例；完整套件 **690 passed**；`typecheck`、`build`、`lint` 通过；真实浏览器确认人事列表头像、详情 2:3 立绘正常加载。

## 6.60 君主忠诚显示修正（仅 UI）

- **现象**：君主在人事列表也显示「忠 100」，详情还能展开「忠诚拆解」。
- **原因**：`loyalty` 是所有 `Officer` 的通用字段；君主已被月结（`personnelSettle` 跳过 `rulerId`）、事件忠诚增减、离间、俘获、任命等规则排除，值恒为 100，没有实际机制。
- **修改**：人事列表与城池人事页对君主显示金色「君主」标识；选中摘要与详情不再显示忠诚数值；详情隐藏忠诚拆解。规则层未改，君主仍不参与忠诚结算。
- **测试**：`PersonnelPanel` 新增 1 例（列表显示君主、详情无忠诚拆解）；人事相关 20 例通过。

## 6.61 人物立绘第二批已完成：20 人（累计 30 人）

- **名单**：唐初名臣房玄龄、杜如晦、长孙无忌、刘文静、高士廉、温彦博、岑文本；唐初名将尉迟敬德、侯君集、段志玄、薛万彻；魏系徐世勣、程咬金、罗士信、单雄信、王伯当；其他苏定方、裴蕴、薛收、房彦藻。
- **资产**：新增 20 张 1600×2400 原图；累计 30 人、60 张 WebP 共 4.16MB。`base` 63.6–178.4KB（薛万彻铠甲细节多，降到 q40 后 165.9KB），`avatar` 2.4–11.3KB。
- **脚本**：`optimize-portraits.mjs` 改为按原图目录增量生成 manifest，不再硬编码名单；压质阶梯扩到 q80→q40，`effort: 6`；头像裁切从「顶部 3% / 边长 33%」调整为「顶部 2% / 边长 42%」，解决第二批部分人物头部靠下、只截到盔顶的问题。
- **接入**：manifest 自动扩到 30 人，provider/UI 不需要改；第二批人物在人事列表、详情、事件弹窗中自动生效。
- **文档**：`CREDITS.md` 增加第二批 20 人 prompt 表；`GAME_DESIGN.md` §8.2 补充第二批名单与规格；`player-guide.md` 更新为 30 人。
- **验证**：manifest 覆盖测试改为「至少 10 人且包含全部君主」；完整套件 **690 passed**；`typecheck`、`lint`、`build` 通过；真实浏览器确认房玄龄、尉迟敬德等第二批人物头像与详情立绘正常加载。

## 6.62 人物年龄基准与生平简介已完成：第一批 10 人（2026-11-12）

设计稿 `docs/superpowers/specs/2026-11-12-portrait-age-and-officer-bio-design.md`，计划 `docs/superpowers/plans/2026-11-12-portrait-age-and-officer-bio.md`。

- **审计**：`docs/qa/portrait-age-audit.md` 覆盖 100 人；已出图 30 人中 16 人画像年龄偏差 >5 岁，56 人无史实生年可考。审计口径：年龄 = 617 − birthYear，±5 岁宽容。
- **数据修正**：李密 565→582（617 年 35 岁）、杜伏威 550→585（32 岁）、秦叔宝 574→576（41 岁，生年无确载按「从年轻」原则取 576）；魏征 580 未改（37 岁），画面待重画。前两条把魏/吴君主的年病故率从 2.1% / 22% 降为 0。
- **平衡复测**：200 局 15 年统一率 29.0% → **31.5%**（魏33/唐17/夏13，0 错误），+2.5pp 在阈值内。
- **立绘 manifest v2**：每人记录 `born`、`ageAtStart`、`rev`（两产物拼接后 sha1 前 8 位）；`staticPortraitProvider` 输出 `/portraits/{id}/{base|avatar}.webp?v={rev}`。已用现网宿主实测带查询串请求返回 200 + `public, max-age=31536000, immutable`；换图即换 URL，绕开固定文件名 + 一年 immutable 的旧缓存问题。
- **年龄显示**：详情标题行显示 `{势力} · {城池} · N 岁 · 忠诚/君主`，年龄只由 `core/succession.ageOf` 按当前游戏日期计算；617 年李渊 51 岁，620 年 54 岁。
- **生平简介**：`web/src/app/personnel/officerBios.json` + `officerBios.ts`（Zod 校验、缺失返回 undefined）；首批 10 条 60–120 字；详情在标题后、五维前渲染「生平」区块，缺文案不渲染。**不进 GameState 与存档**，v2 旧档读入后仍能显示。
- **测试**：新增 manifest 年龄一致性/版本号、生平数据（覆盖、长度、id、缺失）、provider URL、详情年龄与生平（含 620 年、无文案人物）共 11 例；全量 **690 → 701 passed**。
- **重画完成（2026-11-13）**：魏征 37 岁、秦叔宝 41 岁两张按开局年龄重画，原图 1024×1536（生成器输出上限）。转码后 base 162.9KB / 161.9KB（q80 / q70）、avatar 8.6KB / 12.1KB，`rev` 更新为 `0b450079` / `bad56368`，旧缓存自动失效。试画阶段另有一张魏征稿因面部年龄偏大（约 50 岁）未采用，未进管线。
- **第三批准备（2026-11-13）**：20 人名单、年龄表与 prompt 草稿见 `docs/superpowers/plans/2026-11-13-portrait-batch3.md`；出图前先修正李建成（559→589）、李孝恭（550→591）、张亮（570→590）的出生年，三者非君主，不影响病故与平衡。

## 6.63 立绘第三批已完成：20 人（累计 50/100，贤才池 20/20）

准备清单 `docs/superpowers/plans/2026-11-13-portrait-batch3.md`。

- **名单**：12 名在野贤才（颜师古、孔颖达、虞世南、褚亮、李百药、于志宁、张亮、牛进达、公孙武达、薛万均、刘师立、李君羡）+ 8 名势力代表（李建成、李孝恭、段达、杨公卿、来护儿、宇文述、屈突通、刘黑闼）。
- **数据前置**：李建成 559→589（58→28 岁）、李孝恭 550→591（67→26 岁）、张亮 570→590（47→27 岁）。三人均为非君主，`successionTick` 只判定君主，因此无需重跑平衡模拟。
- **资产**：20 张 raw 1024×1536（生成器输出上限）；转码后 base 133.4–160.3KB、avatar 平均 9.2KB；累计 50 人、7.33MB。`rev` 全部更新，旧缓存自动失效。虞世南首次生成偏老（约 68 岁），已按「须发以黑为主、仅两鬓微白」重画后采用。
- **文案**：`officerBios.json` 由 10 条扩到 30 条（第三批 20 条，60–120 字），测试改为覆盖首批 10 + 第三批 20 共 30 人；`duan_da` 等已登记人物不再作为「无文案」夹具。
- **文档**：`CREDITS.md` 增第三批 20 人表（出生年/开局年龄/描述）；`GAME_DESIGN §8.2` 名单与「剩余 50 人」；`player-guide` 改为 50 张立绘、30 条生平；准备文档状态同步。
- **验证**：全量 **701 passed**；typecheck / lint / check:arch / check:docs / format:check 全绿；`npm run build` 通过（主 chunk 227.42 kB，gzip 73.46 kB）。

## 6.64 人物生平全量化：100/100（2026-11-13）

- **新增 70 条**：20 名第二批立绘人物（刘文静、房玄龄、杜如晦、长孙无忌、尉迟敬德、程咬金、罗士信、徐世勣、单雄信、王伯当、苏定方、裴蕴、房彦藻、岑文本、高士廉、侯君集、段志玄、薛万彻、薛收、温彦博）+ 50 名无立绘人物；累计 100 条，与武将总数一致。
- **口径**：史实人物写籍贯、身份、617 年前后处境；无传者以「史书无传 / 生平失考 / 史传阙载 / 名不见于正史」起首，正文写明「本作设定为……」，不伪造史料。
- **质量处理**：20 名有立绘人物按专述重写，去掉通用填充句；脚本校验全文无 8 字以上重复短语、同条内无重复。
- **测试**：`officerBios.test.ts` 改为全量断言——100/100 覆盖、45–120 字（核心人物 60–120）、无 HTML、id 必须存在于 `officers.json`；未登记 id 返回 undefined。
- **文档**：`player-guide` 改为全部 100 人有生平；`GAME_DESIGN §8.2` 补充虚构人物标注口径；`04-phase-tasks` 增 P6-04。

## 6.65 立绘第四批已完成：20 人（累计 70/100）

- **名单**：唐 8（裴寂、刘弘基、李道宗、王珪、张公谨、史大奈、长孙顺德、李神通）、魏 4（翟让、张须陀、裴仁基、邴元真）、隋 4（虞世基、杨义臣、麦铁杖、陈棱）、吴 4（辅公祏、李子通、沈法兴、王雄诞）。
- **出生年修正（8 条，均为非君主，不影响病故与平衡）**：裴寂 556→573（44 岁）、刘弘基 565→582（35）、李道宗 592→600（17）、王珪 553→571（46）、张公谨 559→590（27）、张须陀 583→565（52）、麦铁杖 589→556（61）、虞世基 550→558（59）。
- **资产**：20 张 raw 1024×1536；base 134.3–177.3KB、avatar 平均 10.5KB；累计 70 人、10.51MB。`rev` 全部更新。
- **试画修正**：李道宗首次生成偏女性化，重画为男性少年；虞世基首次偏老（约 70 岁），按「须发以黑为主、两鬓微白」重画。
- **文档**：`CREDITS.md` 增第四批表与 8 条出生年登记；`GAME_DESIGN §8.2` 名单与「剩余 30 人」；`player-guide` 改为 70 张；`04-phase-tasks` 增 P6-05；审计文档补第四批说明。
- **验证**：manifest 年龄一致性通过；全量 **701 passed**；typecheck / lint / check:arch / check:docs / format:check 全绿；`npm run build` 通过（主 chunk 230.33 kB，gzip 74.21 kB）。
- **当前缺口**：剩余 30 人（郑 12、吴 6、夏 5、隋 4、唐 3），其中约 16 人为模板填充角色，建议先做内容考据再出图。

## 6.66 立绘第五批已完成：30 人（累计 100/100，全量完成）

- **名单**：郑 12（王仁则、王玄、郭善、王世、卢行知、郑虔、张通、崔贤、段确、王雄、郑仁基、薛定）、夏 5（李玄霸、刘政会、王弘、张衡、郭衍）、唐 3（宇文士及、苏威、李仲文）、隋 4（宇文华、沈光、段文振、罗艺）、吴 6（罗义、张琦、陈当、张善安、陈果、阚棱）。
- **出生年修正（2 条，非君主）**：李玄霸 562→599（18 岁）、苏威 589→542（75 岁）。
- **构成**：其中约 15 名史实人物、15 名模板填充角色；后者的生平统一以「史书无传 / 生平失考 / 史传阙载 / 名不见于正史 + 本作设定」登记，立绘按数据年龄绘制。
- **资产**：30 张 raw 1024×1536；base 136.1–179.4KB、avatar 平均 10.1KB；全量 100 人、15.18MB。`rev` 全部更新。
- **文档**：`CREDITS.md` 增第五批 30 人表与出生年登记；`GAME_DESIGN §8.2` 名单与「全部 100 人已出图」；`player-guide` 改为全部武将均有立绘；`04-phase-tasks` 增 P6-06；审计文档补第五批说明。
- **后续**：立绘不再有缺口；模板角色若做内容考据（改名/补设定），重画对应单张即可。
- **文案口径收尾（2026-11-18）**：全量核对 100 条生平，均有且长度 49–73 字（核心人物 60–73）、无 HTML/占位词/重复。宇文华、罗义、张琦、陈当、陈果 5 条此前未按 FR-008 口径起首，已改为「名不见于正史，本作设定为…」；`officerBios.test.ts` 增护栏「含『本作设定』的条目必须以四类口径词起首」，改前精确命中这 5 条、改后全绿。

## 6.67 存档外置与无感升级（2026-11-16，0.1.7）

- **存档位置**：默认改为用户数据目录（Windows `%LOCALAPPDATA%\SuiEnd\saves`、Linux `~/.local/share/sui-end/saves`、macOS `~/Library/Application Support/SuiEnd/saves`），与游戏目录分离；`--portable` 保留 exe 同级，`--saves` 仍为最高优先级。
- **自动导入**：默认目录内没有 `slot*.json` 时，首次启动从 `exe/saves` 或同层 `sui-end-*-windows-x64/saves` 取最新一份复制进来，只复制、不覆盖、不删除；日志记录来源与文件数。
- **可见性**：`/api/health` 新增 `saveDir`，主菜单底部显示版本与存档路径。
- **分发**：打包默认只产出单个 zip，不再生成独立 `.sha256`；包内新增 `BUILD_INFO.txt`（版本、构建时间、exe 与 web/index 的 SHA256）。需要发布页校验和时用 `package_windows.ps1 -WithChecksum`。
- **升级流程**：关闭游戏 → 解压新包覆盖原目录 → 重启；存档在用户目录，覆盖不会影响。`save-migration.md`、`player-guide`、`README.txt`、`troubleshooting` 已按新路径改写。
- **验证**：全量 701 passed；typecheck / lint / check:arch / check:docs / format 全绿；0.1.7 包解压后与 0.1.6 同层，自动导入 slot1 并成功读取；`/api/health` 返回 `version=0.1.7` 与用户目录路径。

## 7. 已知缺口与风险

- P1-06 ~ P1-09 已做真实浏览器走查（抽屉、内政、结算、日志、人事、军事编成/出征/战报）；P1-10c 选槽/自动存档目前只有组件测试，真实浏览器走查待复跑；60fps 已在 P4-07 实测（见下）。
- P4-07 探针口径：avgFps 58.3–59.1（差 1–2fps），剩余为面板/抽屉首次挂载的一次 66–83ms 帧；未逐步插桩，属推断，留给 P5。
- 内存为 Firefox 进程树增量（含浏览器渲染/合成进程增长），不是纯 JS 堆；未做 `about:memory` 细分。
- 两处卡顿修复基于 headless 软件合成环境：`backdrop-filter` 在真实 GPU 下代价更小，本次按最差环境移除，视觉以更高不透明度背景补偿。
- **`build/host/web` 是 CMake POST_BUILD 从 `web/dist` 拷贝**：只跑 `npm run build` 不会更新宿主静态目录，探针/冒烟会测到旧包（P4-07 诊断中曾因此误判）；需 `rm -rf build/host/web && cmake -E copy_directory web/dist build/host/web`。
- `perf:probe` 不进 CI（依赖本机 Firefox + geckodriver），绝对数字仅代表本机；面板懒加载只切 UI 代码，规则层仍随首屏加载。
- P2-04 已实现阵法/战法/单挑/俘获/多回合围攻；战前/战报 UI 已由 P3-04 接入；兵种相克、地形系数与 AI 战术选择仍留待 P2-09/P2-08a/P4。
- 战败方武将中，命中俘获的进入 `personnel.captives`；未命中的仍留在被占城池、保留原势力标记，这是 P1 起的既有行为，俘虏招降 UI 在 P3-04/P3-06。
- 单挑只调整士气，不产生受伤/死亡；围攻不建独立营寨或工事实体，粮道与撤退复用 P2-03。
- 外交面板已接入；AI 主动外交与态度权重仍未接入；当前每势力每月只能执行 1 次外交动作。面板不提供独立“撕毁条约”命令，撕毁通过宣战实现。
- 外交答复为确定性阈值，不使用随机数；称臣只做“目标向主动方称臣”，拥立/反向称臣、联姻子嗣与贸易留待后续。
- 劝降吞并会删除目标势力，并清理条约/关系/待答复事件；历史锚点 flags 等跨系统引用尚未清理，P2-08b 接入时需补。
- 政策效果 12 个修正键已接入（P5-04 §6.53）：金/粮/民心/治安/人口/建设/招募/攻防/补给。**`moveSpeed` 仍未接**——行军 ETA 以跳数计月、没有「月内速度」概念，接它需要先引入行军速度模型。
- 政策面板已接入；分类与效果中文文案是 UI 常量，配置新增政策时需同步。政策仍放在 `balance.json`，未单独建 `policies.json`。
- 事件配置放在 `balance.json` 的 `events` 组，未单独建 `events.json`；P3-07 已接入事件弹窗，事件 offer 可通过 UI 选择。
- 事件只面向玩家势力，AI 事件与 AI 选项在 P2-08a；条件为确定性字段比较，暂无随机权重/降级事件。
- 首回合可能同时生成 9 个事件 offer；P3-07 已做逐个队列与稍后处理；延迟事件条件在到期时重算，不满足则丢弃。
- AI 配置暂放 `balance.json` 的 `ai` 组，未单独建 `ai.json`；历史锚点同样放 `balance.history`，未单独建 `history.json`，P2-09/P4 统一数据层时再迁移。6 势力中仅唐/郑/夏/魏有专属 AI 档，隋/吴用默认档。
- 历史锚点首版仅 6 条，未接历史惯性系数/时代衰减（P4-05 调优）；broken 后只写警惕权重，未生成复仇/外交命令。
- 历史锚点无 UI 展示 active/broken；P3-08/P4 补。锚点调度的延迟事件在锚点破灭后不会自动取消。
- 情报 UI 未接（P3 后续面板）；当前只有规则与测试。AI 不会主动派斥候，长期停留在接壤默认 1 级。
- 情报等级 2/3 到期写显式 1 级；若之后失去接壤，仍会保留 1 级。反间谍/假情报/情报共享未做。
- 继承未做君主亲征战死；立储/撤销已接入 P3-06 人事面板；分裂只写失败 flag/事件，不做领土瓜分与结算画面。
- 血缘标记为最小数据，部分人物为占位；年度判定从下一年的 1 月开始，首局 617 年不判定。
- 6 势力中仅唐/郑/夏有 AI 国策与历史锚点；隋/魏/吴暂用默认 AI 档，P4-05 细化。
- 新将数值为角色模板，人物差异/生平/立绘留 P4；夏 4 城（P5-03/F5 起可任选势力开局）。
- 40 城标签在 1200×800 投影下可能局部拥挤；P3-03 目标模式已可直接点选，缩放/标签偏移留到 P3-11。地名/坐标为首版占位，P4 内容阶段考据。
- 每城最多 1 支军团；已提供解散、召回（`army.retreat`，军务面板「召回」）与运粮，但暂无多军团编队、运输队实体与截粮玩法。
- 行军路线只允许穿过本势力城池，目标可为敌城或友城；首版 ETA 只按跳数计，尚无地形/兵种速度差异与关隘绕行。
- 撤回按“立即回城”处理，不建返程路线；补给线按出发城与已走路段判定，切断时只掉士气，不会自动断粮或投降。
- 自动补粮会消耗出发城库存，运输损耗按已走跳数累计；目标模式只预览补给线是否通畅，尚无独立粮道图层与运输队实体。
- 战报是瞬时事件，关闭即丢弃、不写存档；P3-04 已展示阵法/战法/单挑/俘获/围城字段，但仍是文字报告，不做逐回合回放（P4）。
- 地图暂不绘制常驻军团标记；只在目标模式绘制所选路线，行军中的军团状态仍以军务面板为准；P5-03/F3 起对敌军来袭的目标城叠加赤色告警环。
- 宿主存档 API 只校验顶层 `format/version/updatedAt/meta`（`version` 白名单 `[1, 2]`）并原样保存 `state`；前端 `core/save.ts` 负责形状、校验和、迁移链与 `assertValid`，读档后深冻结。
- 存档版本链目前只有一级（v1 → v2）：v1 档首次载入在内存中迁移、不改文件，之后再存档才写成 v2；**写成 v2 后旧版本游戏无法读取该槽位**（预期，不可逆）。
- 迁移对 `faction.horses` 按 `initialHorses` 一次性发放、不按缺失月份补齐；`personnel.officers` 仍补空映射，不生成逐将 career 记录（避免向旧档注入"履历已结算"的假事实）。
- 旧宿主 × 新前端属混合版本：宿主白名单为 `[1, 2]`，前端写 v2 需配套升级宿主，否则写档返回 HTTP 400；本仓前后端同构建可规避。
- 新增存档版本时需同时登记：`SAVE_VERSION`、`MIGRATIONS[n]`、宿主 `kMaxSaveVersion`、`saveMigration.test.ts` 矩阵，四处缺一即版本链断裂。
- `GET /api/saves` 返回 `summary`（即 `.meta.json` 内容）；若全量档存在但摘要缺失/损坏，返回 `summaryMissing:true`，前端需允许删除重写。
- 存档默认在用户数据目录（Windows `%LOCALAPPDATA%\SuiEnd\saves`），与游戏目录分离；`--portable` 改回 exe 同级，测试/多实例用 `--saves` 指向独立目录。
- 槽位缩略图当前固定为空字符串，卡片用势力色首字占位；WebP 截图生成留到 P4 打磨。
- 游玩时长以 `Date.now()` 在 UI 层累计（不参与规则与随机数）；读档沿用 `meta.playtimeSec`，重存保留原 `createdAt`。
- 删除槽位只允许在主菜单（未开局）操作；对局中返回主菜单不会自动写档，未结算的改动可能丢失。
- 全局人事面板已接入四页签；城市内的人事页仍只显示本城武将。
- **P5-03/F7 访贤纳士**：贤才池是全局共享的「无主」武将，任何势力访贤都可能寻得同一批人（AI 目前不访贤）；无「某贤才只认某势力」的相性门槛，也不在寻访后保留被拒记录；贤才池 20 人取尽后该指令永久不可用（`E_PREREQUISITE`），尚无「新人登场」补充机制。与内政共用行动位意味着**访贤会挤掉当月的内政收益**，属刻意设计，UI 已在城池人事页明示。
- 忠诚拆解已接入回归、君主魅力、相性、势力声望、闲置、官职、俸禄七项；仅战败/离间标注“P2 接入”，由 P2-04 补齐。
- 招募/赏赐/招降/释放/处决/任命/罢免已有 UI 入口；调任、批量任命与履历/关系网尚未接入。
- 州牧/都督依赖 P2-09 的州制，尚未建槽；中央官职目前只有忠诚与俸禄效果，国家内政效率与全军士气分别留给 P2-06、P2-03。
- 战后俘获尚未接入：`takeCaptive` 已提供，但战斗流程不会自动生成俘虏，属于 P2-04。
- 低忠诚出走只影响武将与太守位，不带走城池或军团；带城/带兵叛变留给 P2-04。
- 敌方城池的人事页固定提示“情报不足”，情报等级系统在 P2-11 接入。
- “欠饷”仍只按军粮口径（月耗超过月产、需要动用库存）；俸禄已按月扣金，欠薪只影响忠诚与日志，暂不进入结束回合检查清单。
- 官职数值放在 `balance.json` 的 `office` 组（沿用 `cityAction.actions` 先例），未单独建 `offices.json`；扩充到 40 城/更多官职时再评估拆分。
- 检查清单目前只覆盖缺粮、欠饷、未执行内政、太守空缺；可招募人才、未回应外交、敌军进入视野分别在 P2/P3 接入。
- 2 月仍属冬季，欠饷警告会持续到 3 月春季粮产恢复，这是季节系数的预期行为。
- `npm audit` 在当前镜像源不可用（`NOT_IMPLEMENTED`），依赖漏洞扫描未完成。
- 没有 E2E（Playwright）；P3-09 鼠标审计阶段再考虑引入。
- 仓库**没有 LICENSE 文件**，而 P5 退出条件要求「许可证齐全」；发布前需补许可证并汇总 React/zod/Radix/CivetWeb 等第三方许可。
- 数值约束已统一到 `contracts/`（P5-04 第三轮）：`entities.ts` 是唯一出处，`numericConstraints.ts` 派生清单，
  `assertValid` 与读档校验共享。**新增实体字段时无需改 `assertValid`**，但：
  ① 若新增的是**跨实体引用/业务不变式**，仍需手写进 `assertValid`；
  ② 新实体若要纳入数值校验，需在 `numericConstraints.ts` 加一行 `derive(新Schema)` 并在 `assertNumericShape` 消费。
- 分支名仍是 `feat/p0-scaffold`，已承载 P1 起的全部提交；`main` 仍停在 P0 骨架，合并策略待定。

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
9. `docs/superpowers/specs/2026-10-22-p2-01-personnel-loyalty-design.md`：人事与忠诚。
10. `docs/superpowers/specs/2026-10-22-p2-02-offices-appointment-design.md`：官职与任命。
11. `docs/superpowers/specs/2026-10-22-p2-03-army-march-logistics-design.md`：军团与行军。
12. `docs/superpowers/specs/2026-10-22-p2-04-battle-depth-design.md`：战斗深化。
13. `docs/superpowers/specs/2026-10-22-p2-05-diplomacy-design.md`：外交。
14. `docs/superpowers/specs/2026-10-22-p2-06-policy-design.md`：政策。
15. `docs/superpowers/specs/2026-10-23-p2-07-events-design.md`：事件引擎。
16. `docs/superpowers/specs/2026-10-23-p2-08a-ai-skeleton-design.md`：势力 AI 骨架。
17. `docs/superpowers/specs/2026-10-23-p2-08b-history-anchors-design.md`：历史锚点。
18. `docs/superpowers/specs/2026-10-23-p2-09-40-cities-design.md`：40 城数据接入。
19. `docs/superpowers/specs/2026-10-23-p2-10-factions-officers-design.md`：6 势力/80 将接入。
20. `docs/superpowers/specs/2026-10-23-p2-11-intel-design.md`：情报系统最小版。
21. `docs/superpowers/specs/2026-10-23-p2-12-succession-design.md`：继承与君主寿命。
22. `docs/superpowers/specs/2026-10-23-p3-01-policy-panel-design.md`：政策面板。
23. `docs/superpowers/specs/2026-10-26-p3-04-battle-report-captives-design.md`：战前/战报/俘虏。
24. `docs/superpowers/specs/2026-10-26-p3-05-diplomacy-panel-design.md`：外交面板。
25. `docs/superpowers/specs/2026-10-26-p3-06-personnel-panel-design.md`：人事面板。
26. `docs/superpowers/specs/2026-10-26-p3-07-event-dialog-design.md`：事件弹窗。
27. `docs/superpowers/specs/2026-10-26-p3-08-mouse-audit-design.md`：鼠标审计。
28. `docs/superpowers/specs/2026-10-26-p3-09-mouse-walkthrough-design.md`：纯鼠标走查。
29. `docs/qa/p3-09-mouse-walkthrough.md`：P3-09 走查记录。
30. `docs/superpowers/specs/2026-10-26-p3-10-common-components-design.md`：通用组件与视觉动效。
31. `docs/superpowers/specs/2026-10-26-p3-11-responsive-performance-design.md`：响应式与性能。
32. `docs/qa/p3-11-responsive-audit.md`：P3-11 真实浏览器记录。
33. `docs/qa/p3-09-human-signoff.md`：P3-09 人工签收包（0/3 待执行）。
34. `docs/superpowers/specs/2026-10-26-p4-01-event-tools-design.md`：事件工具。
35. `docs/superpowers/specs/2026-10-26-p4-02-event-content-design.md`：事件样例接入。
36. `docs/superpowers/specs/2026-10-26-p4-03-balance-simulator-design.md`：平衡模拟器。
37. `docs/qa/p4-03-combat-diagnosis.md`：攻城/经济/兵种诊断。
38. `docs/superpowers/specs/2026-10-27-battle-quality-counters-design.md`：战斗质量/兵种/三阶段。
39. `docs/superpowers/plans/2026-10-27-battle-quality-counters.md`：P4-04a 实施计划。
40. `docs/superpowers/plans/2026-10-27-ai-replenishment-multi-army.md`：P4-05a 实施计划。
41. `docs/superpowers/plans/2026-10-27-ai-unification-strategy.md`：P4-05b 实施计划。
42. `docs/superpowers/plans/2026-10-27-balance-fairness.md`：P4-05c 公平模拟计划。
43. `docs/superpowers/plans/2026-10-27-historical-scenario.md`：P4-05c-b 历史版图计划。
44. `docs/qa/p4-05c-tang-strength.md`：唐强度消融记录。
45. `docs/superpowers/plans/2026-10-27-faction-combat-modifiers.md`：P4-05c-d 势力战斗修正计划。
46. `docs/superpowers/plans/2026-10-27-multi-winner-balance.md`：P4-05c-e 多胜者计划。
47. `docs/superpowers/plans/2026-10-27-tang-return-balance.md`：P4-05c-f 唐回摆计划。
48. `docs/superpowers/plans/2026-10-27-manpower-horses-economy.md`：P4-04b 兵役/马匹计划。
49. `docs/superpowers/plans/2026-10-28-packaging.md`：P4-08/P4-09 打包计划。
50. `docs/qa/p4-08-packaging-report.md`：双平台打包验收记录。
51. `docs/superpowers/plans/2026-10-29-p5-03-batch1-ux.md`：P5-03 第一批（F5/F1/F3/F2）计划。
52. `docs/superpowers/plans/2026-11-02-p5-03-batch2-talent.md`：P5-03 第二批（F7 访贤纳士 + F4 文案）计划。

## 9. 交接检查清单

- [ ] `git status` 干净，确认分支与最新提交。
- [ ] `cd web && npm ci && npm run typecheck && npm test`，预期 631 passed。
- [ ] `npm run build`，再构建宿主并打开页面。
- [ ] `bash tests/host_smoke.sh ./build/host/sui-end-host 18080`，含存档 PUT/GET/DELETE 往返。
- [ ] 主菜单显示 3 个槽位；空槽可开新局并立即写入，有档可继续，摘要缺失可二次确认删除。
- [ ] 地图 5 城可点击，城池抽屉可打开/关闭；结束回合后活跃槽自动更新（刷新主菜单可见新日期/时长）。
- [ ] 内政页可完成一次开垦，执行后本月指令全部灰显。
- [ ] 人事页可排序/筛选武将，详情与忠诚拆解可展开，占位立绘无破图。
- [ ] 结束回合一到两次后，人事详情中相性、闲置、官职、俸禄分项有数值，仅战败/离间显示“P2 接入”。
- [ ] 规则层抽查：`personnel.appoint` 任命中央官职后重复任命返回 `E_SLOT_OCCUPIED`；太守任命后内政预览效率提高。
- [ ] 规则层抽查：结束回合后太守所在城金扣除俸禄；金不足时日志出现“欠薪”。
- [ ] 规则层抽查：多跳出征第一回合只走一跳，第二回合才战斗；抵达友城后转为驻防。
- [ ] 规则层抽查：行军中撤回回到出发城；断粮或补给线切断时士气下降。
- [ ] 规则层抽查：`army.orders` 可设置阵法/战法/单挑/围城；战报包含阵法、单挑、俘获与围城等级。
- [ ] 规则层抽查：开启围城的战败军团进入 `siege` 且 `city.siege` 增加；围攻胜利后占城。
- [ ] `battle.test.ts` 100 场固定种子测试通过。
- [ ] 规则层抽查：`diplomacy.action` 送礼扣金加关系；同盟/停战/联姻/称臣次月生成条约。
- [ ] 规则层抽查：宣战后 `treaties` 清空、声望下降、`attitudeOf` 为 hostile；停战答复后清除战争状态。
- [ ] 规则层抽查：劝降接受后目标势力被吞并，`assertValid` 通过。
- [ ] 规则层抽查：颁布两项冲突政策被拦截；替换/废止后冷却期内不能再颁布。
- [ ] 规则层抽查：政策欠费时进度暂停；进度到 100 后 `aggregatePolicyModifiers` 累加效果。
- [ ] 规则层抽查：结束回合生成 9 个事件 offer；重复结束回合不重复触发。
- [ ] 规则层抽查：选择“晋阳誓师”后 2 个月出现“突厥南下”；10 个样例事件均可触发。
- [ ] 规则层抽查：`ai.run` 后非玩家势力产生合法命令，预算不超；固定种子 20 回合命令序列一致。
- [ ] 开新局后 `flags` 含 `settings.ai.enabled=1`；连续结束 3 回合，非玩家势力兵力/军团必有变化（AI 默认开启，P5-04）。
- [ ] 规则层抽查：条件满足时锚点 active 且 AI 出征目标偏向锚点；城池失守后 broken 且不复活。
- [ ] 规则层抽查：锚点事件调度到期生成 `turkic_raid` offer；地图/武将/军团未被直接改写。
- [ ] 数据抽查：40 城从任一城 BFS 可达全部 40 城；断开/单向邻接会被 loader 拒绝。
- [ ] 地图抽查：渲染 40 个城池节点与 55 条道路，无孤立节点。
- [ ] 数据抽查：6 势力、80 将，ID/姓名唯一；每城太守在本城且属本势力；在野武将 1 名。
- [ ] 数据抽查：隋/魏/吴各有城池与君主；非在野武将所在城均属本势力。
- [ ] 规则层抽查：接壤默认 1 级；斥候成功升 2 并 6 个月后降 1；潜入失败暴露扣声望。
- [ ] 规则层抽查：1 级看不到精确驻军；离间在情报 <2 时被拦截。
- [ ] 规则层抽查：立储后强制君主病故，势力由储君延续且声望/忠诚变化正确；无储君触发 `faction.split`。
- [ ] 规则层抽查：同一固定种子年度病故结果一致；非 1 月不判定。
- [ ] 界面抽查：朝政打开 3 槽位/14 政策；选政策→槽位→颁布→确认 4 次点击完成。
- [ ] 界面抽查：冲突政策按钮禁用并显示原因；废止需二次确认；欠费槽位显示暂停。
- [ ] 军事页可编成/解散军团，出征相邻敌城后结束回合弹出战报。
- [ ] 界面抽查：军务军团卡“战前军令”可改阵法/战法/单挑/围城，确认后军务卡片显示新军令。
- [ ] 界面抽查：战报显示阵法/战法/单挑/俘获；有俘获时可“处理战俘”。
- [ ] 界面抽查：俘虏弹窗四动作；释放/处决二次确认，处决为危险色。
- [ ] 界面抽查：外交选势力→动作→派遣→确认 4 次点击完成送礼；关系与金变化。
- [ ] 界面抽查：关系不足动作禁用并显示原因；关系矩阵 6×6 可展开。
- [ ] 界面抽查：人事四页签、城池筛选、忠诚拆解、赏赐、中央官职任命。
- [ ] 界面抽查：在野招募、俘虏入口、官职空缺候选人、立储/撤销储君。
- [ ] 界面抽查：事件弹窗单击只高亮，确认后才执行；多事件队列与“稍后处理”可用。
- [ ] 鼠标审计：0 个必须键盘的流程；紧凑按钮 ≥32px；禁用按钮有原因。
- [ ] 输入抽查：当前无文本输入；未来命名输入仅限势力名/君主名/存档名/显示名。
- [ ] 响应式抽查：1366×768、1920×1080、125%/150% 无横向滚动，HUD 数值不重叠。
- [ ] 性能抽查：主 JS <500KB、构建无 chunk 警告；首屏分包正确加载。
- [ ] 鼠标走查：左侧“内政”打开君主城，内政开垦与五面板切换全程鼠标。
- [ ] 人工验收：按 `docs/qa/p3-09-human-signoff.md` 由 3 名测试者签收（当前 0/3）；完整通关需 P4 委任/结局。
- [ ] 通用组件抽查：按钮禁用原因、Tabs aria-selected、Modal 关闭、Tooltip、Toast、EmptyState、StatBar meter。
- [ ] 动效抽查：正常模式有 140/220ms 过渡；系统 reduced-motion 时近零动画。
- [ ] 事件工具抽查：`npm run check:events` 通过；未知条件/重复 ID/悬空 schedule 均被拒绝。
- [ ] 护栏抽查：`npm run check:arch`（5 条不变量）与 `npm run check:docs`（命令清单与文档一致）均通过；给 `types.ts` 临时加一条命令而不改文档，`check:docs` 必须失败。
- [ ] CI 抽查：workflow 在 build 后执行事件校验；非法事件提交会失败。
- [ ] 事件内容抽查：16 个事件（10 历史 + 5 随机 + 1 fallback）；每回合最多 1 个随机；突厥链条件破坏时转突厥游骑。
- [ ] 模拟器抽查：`npm run sim -- --games=100 --max-years=8` 输出 metrics.json/games.csv；同种子重复结果一致。
- [ ] 模拟器验收：1000 局默认 8 年视野 ≤5 分钟；当前基线零统一/零灭国需 P4-04 处理。
- [ ] 结束回合两次点击进入下月，toast 与日志同步；冬季欠饷警告可见。
- [ ] 阅读 `04-phase-tasks.md` 的 P2 任务与本文第 6 节。
- [ ] 完成任务后更新本文件、`04-phase-tasks.md` 状态与测试数。

## 10. 维护规则

- 每个任务完成后更新第 2、3、7 节，并同步 `04-phase-tasks.md` 的状态摘要。
- 阶段切换或交接前更新“编写基线”“测试基线”“下一步”。
- 不在本文件重复模块接口细节；接口以 `02-module-spec.md` 与两份专题设计稿为准。
- 数值平衡、AI 锚点内容等易漂移信息，只记录“在哪里”和“当前状态”，不复制具体数值。
