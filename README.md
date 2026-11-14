# 隋末·天下

单机、回合制、历史模拟 SLG。玩家扮演隋末群雄之一，在 40 城地图上经营城池、招募人才、管理官员、征伐外交，最终统一天下。

当前状态：**P5 平衡与发布**。P0 ~ P4 全部完成（代码），进入发布收尾。

- **P5-01 / P5-02**：1000 局基线（统一率 21.5%）+ 数值回补（→26.9%，魏/唐/夏三胜者）。
- **P5-03 三次完整试玩（进行中）**：首轮反馈已处置两批——第一批 F5 势力选择 / F1 结算进度遮罩 / F3 敌军来袭预警 / F2 出征两步确认与召回；第二批 F7 访贤纳士（贤才池 20 人，武将池 80 → 100）/ F4 回合制文案。第三批 F6 事件扩充需存档 v3，未开工。
- **架构治理**：`npm run check:arch` 五条架构不变量入 CI（core 纯度、确定性、data 底向依赖、core 独立、contracts 中立），并补跑测试套件；`military` / `commands` 已按职责拆分。
- **质量基线**：全量 **701 passed**；typecheck / lint / format:check / check:arch / check:docs 全绿；结算 p95 6.17ms、帧时间 p95 17.16ms；主包 207.85 kB；200 局模拟统一率 31.5%。
- **待办**：P5-03 第 2/3 位试玩者、P3-09 人工签收（0/3）、P5-04 缺陷修复、P5-05 文档、P5-06 发布归档。

进度与跨环境交接：`docs/PROGRESS.md`；玩家向说明：`docs/release/player-guide.md`、`docs/release/troubleshooting.md`。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 本地宿主 | C++17 + CivetWeb 1.15 + CMake |
| 前端 | React 18 + TypeScript + Vite |
| 规则层 | TypeScript 纯函数（P1 起实现） |
| 平台 | Windows 10+ / Linux |

CivetWeb 源码包位于 `lib/civetweb-1.15.tar.gz`，MIT 许可，构建时自动解包并静态链接。

## 环境要求

- CMake 3.20+
- C++17 编译器（MSVC 2019+ / GCC 11+ / Clang 14+）
- Node.js 20+、npm 10+

## 构建与运行（Linux）

```bash
cd web
npm ci
npm run build
cd ..

cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j

./build/host/sui-end-host
```

浏览器会自动打开 `http://127.0.0.1:8080/`。如果端口被占用，宿主会尝试 8081–8090。

常用参数：

```bash
./build/host/sui-end-host --no-browser --port 9000
./build/host/sui-end-host --root ./web/dist
./build/host/sui-end-host --saves ./saves
./build/host/sui-end-host --log-level debug
```

## 构建与运行（Windows）

```powershell
cd web
npm ci
npm run build
cd ..

cmake -S . -B build -A x64
cmake --build build --config Release

.\build\host\Release\sui-end-host.exe
```

没有 Visual Studio 时，可用 MinGW-w64 + Ninja（单配置生成器，产物路径不带 `Release/`）：

```powershell
$env:Path = "$env:LOCALAPPDATA\mingw64\bin;" + $env:Path
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build

.\build\host\sui-end-host.exe
```

MinGW 构建会自动加 `-static`（见 `host/CMakeLists.txt`），产出的 exe 不依赖 `libstdc++-6.dll` / `libwinpthread-1.dll`，可直接放进绿色包。

## 开发模式

前端热更新：

```bash
cd web
npm run dev
```

Vite 运行在 `http://127.0.0.1:5173/`，`/api` 代理到宿主的 `8080` 端口。开发时 API 需要另开一个宿主：

```bash
./build/host/sui-end-host --no-browser --port 8080
```

生产验证必须走“`npm run build` + CMake 宿主”，不要只测 Vite。

## 发布包

```bash
# Linux：需已 build web 与 host
bash scripts/package_linux.sh build dist
# 产物 dist/sui-end-0.1.2-linux-x64.tar.gz + .sha256

# Windows（Windows PowerShell / pwsh）
pwsh scripts/package_windows.ps1 -BuildDir build -OutDir dist
```

包内布局：`sui-end-host(.exe)` + `web/` + `saves/` + `README.txt`。
解压后直接运行宿主；默认访问 `http://127.0.0.1:8080/`。


```bash
# 前端类型检查与单元测试
cd web
npm run typecheck
npm test

# 宿主冒烟：启动、health、version、首页、404
cd ..
bash tests/host_smoke.sh ./build/host/sui-end-host 18080
```

## 目录

```
Project_1/
├── CMakeLists.txt
├── cmake/CivetWeb.cmake
├── host/                  # C++ 本地宿主
│   └── src/
│       ├── main.cpp
│       ├── cli.cpp
│       ├── server.cpp
│       ├── api.cpp
│       ├── static_files.cpp
│       ├── platform.cpp
│       └── log.cpp
├── web/                   # React + TypeScript 前端
│   ├── src/app/           # 外壳、主菜单、SVG 地图、城池抽屉、Zustand store
│   ├── src/core/          # 规则层（纯 TS，无 React/DOM）
│   │   ├── commands/      # 命令总线：registry + 按域注册文件
│   │   └── military/      # 军团与行军：route/formations/orders/estimate/preview/movement
│   ├── src/contracts/     # 实体契约层（core 与 data 共享的 Zod schema）
│   ├── src/data/          # schema re-export、loader、scenario
│   ├── src/test/          # 单元与集成测试（含 check:arch 规则测试）
│   ├── public/data/       # cities/factions/officers/balance/map
│   └── dist/              # 构建产物，随宿主分发
├── scripts/               # 打包脚本与 check-arch.mjs
├── tests/host_smoke.sh
├── lib/civetweb-1.15.tar.gz
└── docs/
    ├── PROGRESS.md        # 进度与跨环境交接
    ├── GAME_DESIGN.md
    ├── code-design/
    └── superpowers/specs/ # 存档、AI 历史惯性设计稿
```

## 当前进度

P0 已完成：

- 根 CMake、CivetWeb 解包与静态库。
- 宿主：端口探测、单实例检测、静态文件、`/api/health`、`/api/version`、日志、浏览器打开。
- 前端：Vite + React + TS 外壳、鼠标优先的占位界面、宿主状态检查。
- 构建：CMake 复制 `web/dist`、CI 双平台冒烟。

P1 已完成：

- P1-01：`GameState` 全量类型、617 正月初始化、`assertValid`。
- P1-02：可复现随机数（mulberry32 + fork）、命令总线、错误码。
- P1-03：回合流水线（日期推进、粮/金/人口/民心结算）与 `/api` 无关的核心纯函数。
- P1-04：9 条城池内政指令（每城每月 1 条）、`can()` 可用性查询、预览与结算同源。
- P1-05：`map.json` 坐标/道路/河流、经纬度投影、Zustand store、`#/menu` 与 `#/game` 外壳、SVG 主地图（悬停/选中/图层）。
- P1-06：Radix 城池抽屉、五页签、9 张内政指令卡、默认太守执行人、结果预览、确认弹窗、本月已执行禁用。
- P1-07：六项资源 HUD、缺粮/欠饷警告、结束回合检查清单、结算 toast、可展开日志条。
- P1-08：本城武将列表、排序与筛选 chips、武将详情、五维/适性/特技、忠诚拆解、`PlaceholderProvider` 占位立绘。
- P1-09：军团编成/解散、相邻敌城出征、月底战斗结算、战报弹窗、城池易主与势力灭国。
- P1-10a：宿主 `/api/saves` 3 槽位列表、`/api/saves/:slot` 读写删、双文件原子写入、槽位白名单与 8MB 上限。
- P1-10b：`core/save.ts` SaveFile 序列化、FNV-1a 校验和、迁移链、形状与不变式校验、读档深冻结。
- P1-10c：主菜单 3 槽位卡（势力/年月/时长/缩略图占位）、空槽开新局立即写入、有档续玩、摘要缺失可二次确认删除、`turn.end` 自动写活跃槽、历史惯性 4 档写入 `flags`。
- P2-01：`GameState.personnel`、月度忠诚结算（回归/魅力/相性/声望/闲置）、低忠诚出走与叛变、招募/赏赐/招降/释放/处决、`takeCaptive` 俘虏登记。
- P3-01：政策面板（3 槽位、14 政策、分类卡、详情、颁布/替换/废止）。
- P3-02：军务面板与编成（全势力军团列表、行军路线/ETA、编制弹窗、主副将点选槽位、兵种配比与粮草滑块、月耗预估、超统率拦截）。
- P3-03：出征目标与路线（可达高亮/不可达灰显、悬停路程、右侧路线预览、确认出征、右键/Esc 取消、地图虚线路线）。
- P4-06：存档迁移（`SAVE_VERSION` 升 v2、v1→v2 迁移链、校验和先于迁移、宿主版本白名单 `[1, 2]`、主菜单版本过高/损坏档差异化提示与删除引导）。
- P4-07：性能与缓存（结算基准 `npm run perf:rules`、浏览器 FPS/内存探针 `npm run perf:probe`、selector 记忆化、地图静态层/节点 memo、面板懒加载、立绘 LRU、宿主静态缓存分层；报告 `docs/qa/p4-07-perf-report.md`）。
- P2-02：中央官职/太守槽位、任命/罢免、太守内政加成、空缺查询、月度俸禄与欠薪，忠诚拆解补齐官职/俸禄分项。
- P2-03：多跳路线/ETA、月底逐跳移动、友城驻防、撤回、运粮、补给线与断粮降士气。
- P2-04：阵法/战法/单挑/俘获/围攻、战力预估、100 场固定种子稳定性测试。
- P2-05：关系值、9 类外交动作、次月答复、条约 tick/撕毁、宣战敌意与和平吞并。
- P2-06：3 槽位、14 项政策、颁布/替换/废止、月度进度与欠费暂停、modifier 聚合。
- P2-07：10 个样例事件、受限条件 DSL、选项/效果、延迟事件与去重。
- P2-08a：三国策、战略评估、城市开发/招募/编军/出征/撤退、确定性预算与 20 回合可复现。
- P2-08b：6 条历史锚点、窗口/条件/权重、active/broken、警惕值、事件调度与 AI 目标偏置。
- P2-09：40 城数据、地形与初始归属、邻接对称/全连通校验、40 节点/55 道路地图。
- P2-10：唐/郑/夏/隋/魏/吴 6 势力、80 将、40 城重分配、每城合法太守与所在城校验。
- P2-11：势力对情报等级 0–3、斥候/潜入、可见度裁剪、6 个月降级、离间门槛与 AI 区间估计。
- P2-12：年度病故、立储/撤销、AI 自动即位、声望/忠诚/相性切换、无继承人势力分裂。
- P3-01：朝政政策面板、3 槽位、14 政策分类卡、4 次点击颁布/替换、废止确认与欠费提示。
- P3-04：战前军令、战报增强、俘虏招降/收押/释放/处决与危险色二次确认。
- P3-05：外交面板、势力筛选、9 类动作、低/中/高成功率区间、条约与关系矩阵。
- P3-06：人事面板、四页签、筛选、赏赐、任命/罢免、招募、立储与俘虏入口。
- P3-07：事件弹窗、2–4 选项、单击预览、二次确认、队列与稍后处理。
- P3-08：鼠标审计、禁用原因补齐、紧凑按钮 ≥32px；文本输入仅保留命名例外（当前未开放）。
- P3-09：内政导航、主菜单 40 城文案、纯鼠标开垦与五面板切换自动化走查；人工签收包见 `docs/qa/p3-09-human-signoff.md`，3 人待执行。
- P3-10：Button/Tabs/Modal/Tooltip/Toast/StatBar/EmptyState、动效 token、reduced-motion 与通用组件测试。
- P3-11：真实 Firefox 多视口无横向溢出、HUD 3 列资源卡、Vite 分包后主 JS 241KB。
- P4-01：事件 schema 严格白名单、重复 ID/引用校验、`npm run check:events` 与 CI 拦截。
- P4-02：10 历史 + 5 随机 + 1 专用 fallback 事件、每回合 1 个随机、突厥链 fallback、分类标签与日志。
- P4-03：`npm run sim` 无头 1000 局、全 AI、JSON/CSV 指标、4 worker；本机 3m17s。
- P4-04a：新卒/劲旅/猛士、兵种克制、三阶段战斗、阈值+概率城破、AI 战前门槛。
- P4-05a：AI 低驻军征兵、边境优先编军、持续进攻。
- P4-05b：AI 编军候选回退、断粮残军解散、腹地军团边境集结；100 局 15 年统一率 32%。
- P4-05c：模拟器玩家势力轮换、弱势 AI 优先合攻领先者；公平性修复，唐仍全胜。
- P4-05c-b：历史版图 10/7/4/7/7/5、夏/魏/吴补城、武将归属与 8 个数据/冒烟测试。
- P4-05c-d：势力战斗修正（唐弱化、夏/魏强化、攻击门槛）；100 局 15 年 40% 统一，全部夏。
- P4-05c-e：魏 AI profile、多胜者验收；100 局 15 年 36% 统一，魏 33/夏 3，唐 0。
- P4-05c-f：唐回摆（1.5/1.3、门槛 0.3、4 军团）；100 局 15 年 32% 统一，唐 21/魏 11。
- P4-04b：兵役池、势力马匹、夏骑兵经济、AI 兵种偏好；100 局 34% 统一，唐 22/魏 11/夏 1。

## 文档

- 进度与交接：`docs/PROGRESS.md`
- 总体设计：`docs/GAME_DESIGN.md`
- 代码设计：`docs/code-design/README.md`
- 模块交互与扩展：`docs/code-design/05-backend-interactions.md`
- 阶段任务：`docs/code-design/04-phase-tasks.md`
- 存档设计：`docs/superpowers/specs/2026-10-19-save-system-design.md`
- AI 与历史惯性：`docs/superpowers/specs/2026-10-21-ai-history-inertia-design.md`

## 说明

- 宿主只监听 `127.0.0.1`，不联网、不收集数据。
- 除新游戏命名、存档名等少数输入外，目标交互为纯鼠标操作。
- 首版范围：40 城、6 势力、**100 将**（其中 20 人为未出仕贤才，可经「访贤纳士」寻得）、617 年正月开局。
