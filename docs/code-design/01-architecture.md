# 01 架构设计

## 1. 进程模型

发布态只有 **2 个进程**，不做多服务拆分：

| 进程 | 数量 | 职责 | 生命周期 |
| --- | --- | --- | --- |
| `sui-end-host` | 1 | C++ 本地宿主：静态文件、健康检查、可选文件存档、打开浏览器 | 玩家双击启动，关闭窗口或 Ctrl+C 结束 |
| 浏览器 | 1（由系统管理） | 运行 React UI 与 TypeScript 规则引擎 | 随宿主打开，玩家关闭标签页结束 |

开发期额外进程：

| 进程 | 用途 | 是否发布 |
| --- | --- | --- |
| Vite dev server | 前端热更新 | 否 |
| `sim-cli`（Node） | 无头批量模拟、平衡测试 | 否 |

**明确不做**：独立游戏服务器、数据库进程、消息队列、Electron 主/渲染双进程。C++ 宿主不解析游戏状态，只做存档文件存取；游戏状态在浏览器内存中，持久化通过 `/api/saves/*` 落到宿主 `saves/` 目录（3 槽位，不使用 IndexedDB）。

```
┌─────────────────────────────┐        HTTP (127.0.0.1)        ┌──────────────────────────────┐
│ sui-end-host (C++17)        │  ───────────────────────────►  │ 浏览器                        │
│  main thread                │   GET /, /assets, /api/*       │  React UI                    │
│  CivetWeb worker ×4         │  ◄───────────────────────────  │  TypeScript core (GameState) │
│  static / health / saves    │        JSON / 静态资源          │  存档经 /api/saves/* 落盘     │
└─────────────────────────────┘                                └──────────────────────────────┘
```

## 2. 线程模型

### 2.1 宿主进程

| 线程 | 数量 | 工作 |
| --- | --- | --- |
| 主线程 | 1 | 参数解析、端口探测、启动/停止 CivetWeb、打开浏览器、等待退出 |
| CivetWeb 工作线程 | 4 | 处理静态文件与 API 请求 |

- 宿主侧没有共享游戏状态，因此不需要锁。
- 存档 API 的写入用“临时文件 + rename”保证原子性；同一槽位写入加互斥锁。
- 不在请求线程里做耗时操作；静态文件由 CivetWeb 直接发送。

### 2.2 浏览器进程

- 首版：React + core 全部在浏览器主线程运行。
- 40 城 / 80 将 / 约 10 支军团的单次命令耗时目标 < 2ms，月底结算 < 100ms，不需要 Web Worker。
- 若后续 120 城出现 > 16ms 的长任务，再把 `core/ai` 与 `core/battle` 移入 Web Worker；接口仍用 `Command → CommandResult`，不改变 UI。

## 3. 分层与依赖规则

```
┌──────────────────────────────────────────────┐
│ UI 层（React）                                │
│ shell / interaction / map / city / personnel │
│ military / diplomacy / policy / event ...    │
└───────────────────┬──────────────────────────┘
                    │ dispatch(Command) / select(state)
┌───────────────────▼──────────────────────────┐
│ 应用层（Zustand）                             │
│ store / 面板状态 / 弹窗栈 / 目标选择模式       │
└───────────────────┬──────────────────────────┘
                    │ executeCommand / endTurn
┌───────────────────▼──────────────────────────┐
│ 规则层 core（纯 TypeScript）                  │
│ turn / economy / city / personnel / policy   │
│ military / battle / diplomacy / events / ai  │
└───────────────────┬──────────────────────────┘
                    │ 只读数据 + 注入 balance
┌───────────────────▼──────────────────────────┐
│ 数据层（JSON + Zod）                          │
│ cities / factions / officers / policies      │
│ events / balance / portraits manifest        │
└──────────────────────────────────────────────┘
```

**硬性依赖规则**

| 规则 | 说明 |
| --- | --- |
| `core` 不 import React / DOM / `fetch` / `window` | 保证可在 Node 无头运行 |
| `core` 不直接读 JSON 文件 | 由应用层加载并校验后注入 |
| UI 不直接修改 `GameState` | 只能 `dispatch(command)` |
| UI 不计算规则数值 | 用 `selectors` 取派生值；预览也用同一函数 |
| `host` 不包含游戏规则 | 只认路径、字节、HTTP 状态码 |
| `data` 不 import `app` | 数据层是最底层；由 `check:arch`（R3）断言 |
| `data` ↔ `core` 仅允许 type-only 引用 | 类型契约（Balance/City/Faction/Officer 等）由 `data/schemas` 持有，`core` type-only 消费；运行时值双向禁止（`core` 不直接读 JSON，R4 断言；实体 schema 已上移 `contracts/` 共享契约层，`core/save.ts` 经其获取形状校验） |
| **数值约束只有一处来源** | `contracts/entities.ts` 是实体形状与 `.int()`/`.min()`/`.max()` 的唯一出处；`contracts/numericConstraints.ts` 在模块加载时从 schema 派生整数/范围清单，`core/state.ts` 的 `assertValid` 与 `core/save.ts` 的读档校验都消费它。**禁止**在 `assertValid` 里手写字段清单——P5-04 死档事故就是手写清单与 schema 漂移导致的 |
| 应用层可直接读数据层 | 分层为 `UI → 应用 → {core, 数据}`：应用层负责加载数据并注入 `core`，面板可读取数据类型；`core` 仍不 import `app`（R4 断言） |
| 测试可以 import 任意层 | 但集成测试必须从 `core` 入口走 |
| **命令清单与文档同步** | `check:docs`（`web/scripts/check-docs.mjs`）断言 `01-architecture.md` §7.1/§7.3 的命令清单与 `types.ts` 的 `Command` 联合一致。P5 时这份文档漂移了四个阶段（写着 4 个不存在的命令、缺 13 个已实现命令），故加护栏 |

## 4. 目录结构

```
Project_1/
├── CMakeLists.txt                  # 顶层：CivetWeb 解压、宿主目标、可选 Web 构建
├── cmake/
│   └── CivetWeb.cmake              # 源码包解压与静态库封装
├── lib/
│   └── civetweb-1.15.tar.gz        # 已提供，不在构建时联网
├── host/
│   ├── CMakeLists.txt
│   └── src/
│       ├── main.cpp                # 入口、生命周期
│       ├── cli.cpp / cli.h         # 参数解析
│       ├── server.cpp / server.h   # CivetWeb 上下文
│       ├── static_files.cpp/.h     # MIME、缓存、路径安全
│       ├── api.cpp / api.h         # health/version/saves
│       ├── platform.cpp/.h         # 打开浏览器、单实例、路径
│       ├── log.cpp / log.h         # 日志与滚动
│       └── version.h.in            # 构建时生成版本号
├── web/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── index.html
│   ├── public/
│   │   ├── data/                   # cities/factions/officers/policies/events/balance
│   │   └── portraits/              # 占位图与后续图集
│   ├── src/
│   │   ├── main.tsx
│   │   ├── app/                    # store、路由、启动、错误边界
│   │   ├── ui/                     # 面板与通用组件
│   │   ├── core/                   # 纯规则
│   │   ├── data/                   # schema、loader、balance 访问器
│   │   └── test/                   # 单元与集成测试
│   └── dist/                       # 构建产物，随宿主分发
├── scripts/
│   ├── build_web.sh
│   ├── build_web.ps1
│   ├── package_windows.ps1
│   └── package_linux.sh
├── tests/
│   └── host_smoke.sh               # curl 冒烟
└── docs/
    ├── GAME_DESIGN.md
    └── code-design/
```

## 5. 构建目标

| 目标 | 类型 | 产物 | 说明 |
| --- | --- | --- | --- |
| `civetweb` | STATIC | `libcivetweb.a` / `civetweb.lib` | 只编译 `civetweb.c`，关闭 SSL/CGI/Lua |
| `sui-end-host` | EXECUTABLE | Windows `sui-end-host.exe` / Linux `sui-end-host` | 链接 `civetweb` 与线程库 |
| `web-build` | CUSTOM（可选） | `web/dist/` | `npm ci && npm run build`，由 `BUILD_WEB=ON` 控制 |
| `host-smoke` | CTest | — | 启动宿主、请求 `/api/health`、退出 |

npm 脚本：

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | Vite 开发服务器，前端热更新 |
| `npm run build` | 生成 `web/dist` |
| `npm run test` | Vitest 单元测试 |
| `npm run sim -- --faction tang --turns 120` | 无头模拟 |
| `npm run typecheck` | `tsc --noEmit` |

## 6. 状态模型

### 6.1 持久状态 `GameState`

以总体设计 6.3 为基础，新增 `policies`、`treaties`、`pendingEvents`。只存事实，不存 UI 状态。

```ts
interface GameState {
  version: number;
  date: { year: number; month: number };
  playerFactionId: string;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  officers: Record<string, Officer>;
  armies: Record<string, Army>;
  policies: PolicyState[];
  treaties: Treaty[];
  relations: Record<string, number>;
  pendingEvents: PendingEvent[];
  flags: Record<string, number>;
  log: LogEntry[];
  rng: { seed: number; counter: number };
}
```

**扩展预留**：`weatherByRegion`、`inventories`、`equipment` 等字段在 `05-backend-interactions.md` 定义。MVP 只建字段与空实现，避免后续加天气/道具时再改存档结构。

### 6.2 临时状态 `UiState`

不写入存档，读档后重置：

```ts
interface UiState {
  activePanel: 'map' | 'city' | 'personnel' | 'military' | 'diplomacy' | 'policy' | 'gallery';
  selectedCityId: string | null;
  selectedArmyId: string | null;
  selectedOfficerId: string | null;
  targetMode: null | { kind: 'march' | 'transport'; armyId?: string; fromCityId?: string };
  modalStack: Modal[];
  filters: Record<string, string[]>;
  toasts: Toast[];
}
```

### 6.3 Store 契约

```ts
interface AppStore {
  game: GameState | null;
  data: GameData | null;
  map: MapData | null;
  ui: UiState;
  bootstrap(): Promise<void>;
  startNewGame(options?: StartOptions): boolean;
  dispatch(command: Command): CommandResult;
  can(command: Command): Availability;
  loadSave(slot: string): Promise<void>; // P1-10c
  saveGame(slot: string): Promise<void>; // P1-10c
}
```

- `bootstrap` 加载数据与地图；失败进入 `error` 状态并显示原因，不进入游戏。
- `dispatch` 是唯一写入口；`can` 与它共用同一份校验，保证“按钮为什么灰”和“实际执行”不脱节。
- P1 先用固定种子 42 开局；P1-10c 接入选槽、读档与自动存档。

## 7. 命令模型

### 7.1 命令类型

> 以 `web/src/core/types.ts` 的 `Command` 联合类型为准；本节是导读，不是权威清单。
> **本节与 §7.3 由 `npm run check:docs` 强制校验**：新增/删除命令而未同步文档时 CI 直接失败。

```ts
type Command =
  // 城池与回合
  | { type: 'city.develop'; cityId: string; action: DevelopAction; officerId?: string }
  | { type: 'city.batchDevelop'; action: DevelopAction } // P4-12 批量同令
  | { type: 'turn.end' }
  | { type: 'settings.historyInertia'; level: HistoryInertiaLevel }
  | { type: 'settings.ai'; enabled: boolean } // P5-04 势力 AI 总开关
  // 军团
  | { type: 'army.create'; cityId: string; leaderId: string; deputyIds?: string[]; troops: TroopMix; food: number }
  | { type: 'army.march'; armyId: string; targetCityId: string }
  | { type: 'army.retreat'; armyId: string }
  | { type: 'army.resupply'; armyId: string; cityId: string; food: number }
  | { type: 'army.orders'; armyId: string; formation: string; tactics: string[]; duel: boolean; siegeOnFailure: boolean }
  | { type: 'army.disband'; armyId: string }
  // 人事
  | { type: 'personnel.recruit'; officerId: string; cityId: string; gold: number }
  | { type: 'personnel.searchTalent'; cityId: string; officerId?: string } // P5-03/F7 访贤纳士
  | { type: 'personnel.reward'; officerId: string; cityId: string }
  | { type: 'personnel.persuade'; officerId: string; cityId: string; gold: number }
  | { type: 'personnel.release'; officerId: string }
  | { type: 'personnel.execute'; officerId: string }
  | { type: 'personnel.appoint'; officerId: string; post: PostRef }
  | { type: 'personnel.appointGovernors' } // P4-12 一键补任太守
  | { type: 'personnel.dismiss'; officerId: string }
  | { type: 'succession.setHeir'; officerId: string | null }
  // 外交 / 政策 / 事件 / 情报 / AI
  | { type: 'diplomacy.action'; targetFactionId: string; action: DiploAction; offer?: DiploOffer }
  | { type: 'policy.enact'; policyId: string; slot: number; replace?: boolean }
  | { type: 'policy.repeal'; policyId: string }
  | { type: 'event.choose'; eventId: string; optionId: string }
  | { type: 'intel.recon'; targetFactionId: string; targetCityId: string; mode: 'recon' | 'infiltrate'; officerId: string; gold?: number }
  | { type: 'ai.run' };
```

### 7.2 执行结果

```ts
type CommandResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; code: ErrorCode; message: string; details?: Record<string, unknown> };

interface CommandContext {
  actorFactionId: string;
  balance: Balance;
}
```

- `core/commands.ts` 暴露 `validate(state, cmd, ctx)` 与 `execute(state, cmd, ctx)`。
- `execute` 内部先 `validate`，失败返回 `ok: false`，不修改原状态。
- 成功时返回新状态（手工不可变更新，core 不使用 Immer），原状态不变，便于撤销与测试。
- 随机数只从 `state.rng` 派生；`CommandContext` 不携带第二个随机源。
- `GameEvent` 用于 UI 提示、弹窗、动画，不写入 `GameState`；需要跨回合保留的用 `pendingEvents`。

### 7.3 命令目录

| 命令 | 主要校验 | 主要效果 | 时机 |
| --- | --- | --- | --- |
| `city.develop` | 城池归属、本月未执行、资源足、执行人可用 | 扣资源、加开发度、入队完成 | 立即 |
| `city.batchDevelop` | 同 `city.develop`，逐城可用性 | 对全部可执行城一次性下同一条指令 | 立即 |
| `personnel.searchTalent` | 城池归属、本月行动位、金足、贤才池非空 | 扣金、占用行动位、贤才落到本城（仍无势力） | 立即 |
| `personnel.recruit` | 在野、礼金、声望、本月未试 | 成功率判定、归属变化 | 立即 |
| `policy.enact` | 槽位空、不冲突、金足 | 建 `PolicyState`，按月推进 | 立即 |
| `policy.repeal` | 政策存在 | 废止、进入冷却 | 立即 |
| `personnel.appoint` | 官职空、武将归属、相性 | 任命、忠诚变化 | 立即 |
| `personnel.appointGovernors` | 有空缺太守位 | 为全部空缺挑本城能力最高者 | 立即 |
| `personnel.dismiss` | 持有职务 | 罢免、清槽位 | 立即 |
| `personnel.reward` | 本势力存活、非俘虏、金足、本月未赏 | 扣金、忠诚提升（递减） | 立即 |
| `personnel.persuade` | 俘虏、礼金、本月未试 | 成功率判定、招降 | 立即 |
| `personnel.release` | 俘虏存在 | 释放（回原势力或留城） | 立即 |
| `personnel.execute` | 俘虏存在 | 处决，声望下降 | 立即 |
| `succession.setHeir` | 血缘标记、存活、本势力 | 立储 / 撤销 | 立即 |
| `army.create` | 城池、主将、统率上限、粮草 | 生成 `Army` | 立即 |
| `army.march` | 军团状态、路线连通、粮草 | 设置目标、进入行军 | 指令，月底结算 |
| `army.retreat` | 出发城仍属本势力 | 立即回出发城 | 立即 |
| `army.resupply` | 军团状态、来源城粮足 | 运粮、按已走跳数计损耗 | 立即 |
| `army.orders` | 军团状态、战法数上限 | 设置阵法/战法/单挑/围城 | 立即 |
| `army.disband` | 军团存在 | 兵力回城 | 立即 |
| `diplomacy.action` | 关系、金钱、条约、使者 | 关系变化或生成答复事件 | 立即/次月 |
| `intel.recon` | 接壤、执行人智力、金足 | 提升情报等级 / 潜入失败暴露 | 立即 |
| `event.choose` | 事件存在、选项合法 | 执行效果、清事件 | 立即 |
| `settings.ai` / `settings.historyInertia` | 玩家势力 | 写 `flags`，不产生领域事件 | 立即 |
| `ai.run` | 仅测试/调试 | 手动触发一轮 AI（正式对局由 `turn.end` 内联调用） | 立即 |
| `turn.end` | 无阻塞弹窗 | 进入回合流水线 | 月底 |

## 8. 运行时序

### 8.1 启动

```
宿主: 解析参数 → 端口探测(8080-8090) → 绑定 127.0.0.1 → 启动 CivetWeb
      → 打开浏览器 → 输出 URL → 等待退出
浏览器: 加载 index.html → 拉取 /data/*.json → Zod 校验 → 读自动存档
        → 无存档则进入新游戏(617 正月) → 渲染主地图
```

### 8.2 玩家操作

```
点击按钮
  → store.can(command)
    → ok? 显示预览弹窗
    → no? 灰显 + 原因 tooltip
  → 玩家点“确认”
  → store.dispatch(command)
    → core.validate → core.execute → 新 GameState
    → 收集 GameEvent / LogEntry
    → UI 更新、toast、数字浮动
```

### 8.3 结束回合

完整交互契约以 `05-backend-interactions.md` 第 6 节为准。摘要：

```
玩家操作 → 点“结束回合” → 确认
  → core.endTurn(state)
    1. AI 势力行动（按场景 turnOrder，只发命令）
    2. 移动结算（玩家 + AI，按 armyId 排序，受天气修正）
    3. 战斗结算（battle 纯函数，返回报告）
    4. 围城/城防/城池易主
    5. 经济结算：粮产、粮耗、金收、人口、民心、治安、建设完成
    6. 政策推进与月耗
    7. 忠诚、俸禄、闲置、出走/叛变
    8. 外交答复、条约到期
    9. 道具耐久/到期（MVP 空实现）
   10. 胜负判定
   11. 日期推进、季节切换
   12. 新月份天气推进（MVP 全晴）
   13. 到期事件、外交答复、历史/随机事件
   14. 自动存档（应用层）
  → 展示新月份、天气、战报/事件
  → 回到玩家回合
```

**结算顺序不可随意调整**；任何顺序变化都必须更新 `05-backend-interactions.md` 并重跑确定性测试。扩展系统只能插入 05 文档定义的槽位。

## 9. AI 时序

- AI 与玩家使用同一套 `Command`，只是 `actorFactionId` 不同，不允许直接改状态。
- 输入层：每回合先由 `core/ai/history.ts` 读取 `history.json`，计算历史锚点的 active/broken 与目标权重；锚点只加权重、调度事件，不产生命令。
- AI 分三层：
  1. **战略**：评估生存威胁、扩张方向、经济短板，叠加历史锚点与警惕权重。
  2. **运营**：任命太守、选择内政指令、招募、编军。
  3. **军事**：选择目标、集结、出征、撤退。
- 确定性预算：每势力每月最多 50 条命令、200 次目标评估；按优先级稳定排序后截断。**20ms 只是性能目标，不作为墙钟截断**，否则固定种子回放会漂移。
- 历史惯性四档（强/中/弱/关闭，默认中），与时代系数共同缩放锚点权重；玩家可在新游戏选择。
- 情报边界：`AIContext` 只来自 `selectors` 的可见信息；历史锚点不得读取隐藏兵力、库存或未侦察城池。
- 玩家势力不运行 AI；玩家侧锚点只用于事件与提示。
- 难度只调“评估权重/反应速度/资源效率”，不直接给数值外挂；若给，必须在 UI 标注。
- 详细契约见 `docs/superpowers/specs/2026-10-21-ai-history-inertia-design.md`。

## 10. 确定性与回放

- 所有随机数来自 `core/rng`，禁止 `Math.random()`、`Date.now()`、`performance.now()` 参与规则。
- 每场战斗的种子 = `hash(globalSeed, turn, armyId, cityId)`，保证读档重算一致。
- 存档保存 `rng.seed` 与 `rng.counter`。
- 命令日志记录 `{ turn, actor, command, result }`；开发模式可导出/重放。
- CI 跑固定种子的 100 回合回归，输出状态哈希；哈希变化必须被审查。

## 11. 错误处理

| 层 | 策略 |
| --- | --- |
| core | 返回 `CommandResult`，不抛异常；校验失败带 `ErrorCode` |
| UI | 所有错误映射为中文提示；按钮灰显用同一 `ErrorCode` |
| 宿主启动 | 端口全占用/资源缺失：打印原因，Windows 可弹 `MessageBoxW`，退出码非 0 |
| API | 4xx/5xx + JSON `{ code, message }`；不返回堆栈 |
| 存档 | 校验和失败/版本过新：拒绝载入并提示，不覆盖原档 |

**错误码（首批）**

| 码 | 含义 |
| --- | --- |
| `E_NOT_OWNER` | 目标不属于当前势力 |
| `E_CITY_NOT_ADJACENT` | 城池不连通 |
| `E_NO_RESOURCE` | 金/粮/兵力不足 |
| `E_ALREADY_ACTED` | 本月已执行 |
| `E_SLOT_OCCUPIED` | 政策/官职槽已占用 |
| `E_PREREQUISITE` | 前置条件不满足 |
| `E_INVALID_TARGET` | 目标非法 |
| `E_ARMY_EMPTY` | 军团无兵/无将 |
| `E_SAVE_VERSION` | 存档版本不兼容 |
| `E_INTERNAL` | 未分类错误（记录日志） |

## 12. 性能预算

| 场景 | 目标 |
| --- | --- |
| 首屏可操作 | ≤ 3 秒（本地静态资源） |
| 单条命令 | ≤ 2ms |
| 月底结算（40 城/6 势力） | ≤ 100ms |
| 主地图交互 | 60fps |
| 存档写入 | ≤ 50ms |
| 数据加载 + 校验 | ≤ 300ms |
| 宿主内存 | ≤ 50MB |
| 浏览器内存 | ≤ 500MB（含立绘缓存） |

## 13. 安全与边界

- 只绑定 `127.0.0.1`，不监听 `0.0.0.0`；不开放局域网。
- 关闭 CivetWeb 的 CGI、SSL、目录列表、PUT/DELETE（存档 API 除外）。
- 静态文件只允许 `web/dist` 下路径，拒绝 `..` 穿越。
- 存档槽位名只允许 `[A-Za-z0-9_-]{1,32}`，请求体上限 8MB。
- 前端不加载外部 CDN，`index.html` 加基础 CSP，避免本地页面被注入远程脚本。
- 不收集任何遥测数据。
