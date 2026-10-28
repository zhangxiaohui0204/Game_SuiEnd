# 02 模块规格

本文定义每个模块“做什么、暴露什么、不做什么”。接口签名是设计契约，允许实现时微调参数名，不允许跨层越权。

## 1. 宿主模块（C++）

| 模块 | 职责 | 关键接口 | 不做什么 |
| --- | --- | --- | --- |
| `main` | 解析参数、探测端口、启动/停止服务、打开浏览器、返回退出码 | `int main(int, char**)` | 不处理 HTTP 细节 |
| `cli` | 解析 `--port`、`--root`、`--no-browser`、`--dev`、`--log-level` | `Options parse(int, char**)` | 不启动服务 |
| `server` | 创建/销毁 CivetWeb 上下文，注册路由，优雅停止 | `bool start(const Options&)`、`void stop()` | 不实现游戏规则 |
| `static_files` | MIME、缓存头、路径安全检查、index 回退 | `bool serve(mg_connection*, const std::string& uri)` | 不读存档 |
| `api` | `/api/health`、`/api/version`、`/api/saves`（列表）、`/api/saves/:slot` | `int handle(mg_connection*, const Request&)` | 不解析游戏状态（存档列表只回传 meta 摘要文件） |
| `platform` | 打开默认浏览器、单实例检测、可执行文件目录、Windows 消息框 | `bool openBrowser(const std::string& url)`、`fs::path exeDir()` | 不涉及游戏数据 |
| `log` | 控制台 + 文件日志、级别、简单滚动 | `Logger::info/warn/error` | 不做远程上报 |
| `version` | 构建时注入版本号、构建时间、资源 hash | `constexpr char kVersion[]` | — |

**宿主线程约束**：请求处理函数必须无阻塞、无长耗时 IO；存档写盘先写全量 `<slot>.json` 再写摘要 `<slot>.meta.json`，均使用临时文件 + rename，单槽位加锁。

## 2. 规则层模块（TypeScript core）

### 2.1 `types`

**职责**：所有实体、命令、结果、事件、错误码的纯类型定义。

- 导出：`GameState`、`City`、`Officer`、`Army`、`Faction`、`PolicyState`、`Treaty`、`Command`、`CommandResult`、`GameEvent`、`ErrorCode`、`Balance`。
- 领域类型：`TroopMix`、`MarchStance`、`PostRef`、`DiploAction`、`DiploOffer`、`PersuadeTerms`、`BattleReport` 也在这里定义；字段在实现时按数据表补齐，不允许在 UI 里临时拼结构。
- 不包含运行时代码，不 import 其他模块（除 TypeScript 内置类型）。

### 2.2 `rng`

**职责**：可复现随机数。

```ts
interface Rng {
  next(): number;                 // [0,1)
  int(min: number, max: number): number;
  chance(p: number): boolean;
  fork(label: string): Rng;       // 派生独立流，避免顺序耦合
  snapshot(): { seed: number; counter: number };
}
```

- 算法固定（如 mulberry32 或 xorshift128），一旦上线不得更换，否则旧档回放不一致。
- 禁止在 core 内使用 `Math.random()`。

### 2.3 `commands`

**职责**：命令注册、校验、执行、可用性查询。

```ts
function validate(state: GameState, cmd: Command, ctx: CommandContext): Validation;
function execute(state: GameState, cmd: Command, ctx: CommandContext): CommandResult;
function can(state: GameState, cmd: Command, ctx: CommandContext): Availability;
```

- `validate` 只读，返回第一个阻塞错误；`can` 返回给 UI 的原因列表。
- `execute` 内部先校验，再调用具体模块；失败不修改状态。
- 命令处理器按领域注册，禁止一个函数里塞全部逻辑。

### 2.4 `state`

**职责**：新游戏初始化、状态不变式检查、深拷贝。

```ts
function createNewGame(scenarioId: string, playerFactionId: string, seed: number): GameState;
function assertValid(state: GameState): void;   // 开发模式
function clone(state: GameState): GameState;    // core 手工不可变更新，不依赖 Immer
```

- 初始 617 年正月，40 城、6 势力、80 将。
- 初始化必须可复现：同一 `scenarioId + playerFactionId + seed` 得到同一状态。

### 2.5 `turn`

**职责**：回合流水线、日期推进、胜负判定。

```ts
function endTurn(state: GameState, balance: Balance): GameState; // 确定性纯函数
function advanceDate(year: number, month: number): GameDate;
function checkVictory(state: GameState): VictoryResult;          // P2
```

- 严格按 `01-architecture.md` 第 8.3 节顺序执行。
- 每个阶段是独立函数，便于单测和日志定位。
- 异常与不变式校验由 `commands.execute` 统一兜底：失败返回 `E_INTERNAL`，原状态不变。

### 2.6 `economy`

**职责**：月度收入、粮产、粮耗、人口、民心、治安、建设完成。

```ts
function settleEconomy(state: GameState, ctx: CommandContext): GameState;
function forecastIncome(city: City, balance: Balance): IncomeForecast;
function forecastFood(city: City, balance: Balance, season: Season): FoodForecast;
```

- 所有系数来自 `Balance`，禁止硬编码。
- 预览与结算共用同一函数，避免“显示 +100，实际 +80”。

### 2.7 `city`

**职责**：城池开发、征兵、练兵、修城、赈济、运粮、城防与占领。

```ts
function planDevelop(state, actorFactionId, request, balance): DevelopPlan; // 预览，只读
function develop(state, actorFactionId, request, balance): CommandResult;   // 执行
function hasActedThisMonth(state, cityId): boolean;
function developmentCap(city, balance): number;
function recruit(state, cityId, amount, ctx): CommandResult;                // P2
function transport(state, from, to, food, gold, ctx): CommandResult;        // P2
function completeConstruction(state, ctx): GameState;                       // P2
function captureCity(state, cityId, newOwnerId, ctx): GameState;            // P2
```

- P1-04 已实现 9 条内政指令：开垦/兴商/修城/征兵/练兵/赈济/巡查/兴学/屯田；消耗、基础值与上下限全部来自 `balance.json` 的 `cityAction`。
- **预览与结算同源**：`planDevelop` 只读取 `state.rng`（peek）不推进，`develop` 成功后写回新 `rng.counter`，因此 UI 预览值与实际结算完全一致。
- **每城每月 1 条**：记录在 `state.flags[`city.acted.<cityId>`]`，值为 `year*100+month`；跨月自然失效，不新增 `GameState` 字段，读档兼容。
- 开发上限只约束农业/商业（`20 + 人口万×0.4 + 文化×0.3`）；城防、文化、治安、训练、民心只受 0–100 约束。
- 屯田当前为一次性粮产 + 农业增量；`TODO(balance)`：占用驻军 3 个月的记账留到 P2。
- 新占城池：民心 −20、治安 −30、收入 ×0.5 持续 6 个月（P2）。
- 运粮队作为轻量实体，月底到达；被切断则损失部分粮草（P2）。

### 2.8 `personnel`

**职责**：招募、忠诚、官职、赏赐、俘虏、离间。

```ts
function recruit(state, officerId, gold, ctx): CommandResult;
function computeLoyaltyDelta(state, officerId, balance): LoyaltyBreakdown;
function appoint(state, officerId, post, ctx): CommandResult;
function dismiss(state, officerId, ctx): CommandResult;
function reward(state, officerId, kind, amount, ctx): CommandResult;
function persuade(state, officerId, terms, ctx): CommandResult;
function releaseOrExecute(state, officerId, action, ctx): CommandResult;
```

- 忠诚拆解返回分项，UI 的“为何”按钮直接渲染。
- 招降成功率只给区间，不给精确值。
- P2-02 已实现 `appoint` / `dismiss`；槽位查询在 `offices.ts`（`listVacantPosts`、`heldPostOf`），太守加成在 `city.validGovernorOf` / `governorEfficiencyBonus`，俸禄由 `personnelSettle` 月度扣除。

### 2.9 `policy`

**职责**：政策槽位、颁布、替换、废止、月度推进、效果聚合。

```ts
function enact(state, policyId, slot, ctx): CommandResult;
function repeal(state, policyId, ctx): CommandResult;
function advancePolicies(state, ctx): GameState;
function collectPolicyModifiers(state, factionId): ModifierSet;
```

- 欠费时进度暂停，不自动取消。
- 政策冲突在 `validate` 阶段拦截。
- 政策效果统一进 `modifiers`，不允许在各地临时写 if。
- P2-06 已实现 `policy.enact` / `policy.repeal`、`advancePolicies` 与 `aggregatePolicyModifiers`；3 槽位、14 项政策，冲突/冷却/欠费进度暂停已覆盖，人事忠诚已消费政策 `loyalty` 修正。
- P3-01 已接入 `app/policy/PolicyPanel`：朝政导航、槽位卡、分类政策卡、详情、4 次点击颁布/替换、废止确认、冲突/冷却/欠费提示；`advancePolicies` 持久化 `policy.arrears.*` 供 UI 读取。

### 2.10 `military`

**职责**：军团编成、行军、驻防、补给、解散、攻城状态。

```ts
function createArmy(state, cityId, leaderId, deputies, troops, food, ctx): CommandResult;
function orderMarch(state, armyId, targetCityId, stance, ctx): CommandResult;
function resolveMovement(state, ctx): GameState;
function startSiege(state, armyId, cityId, ctx): GameState;
function resupply(state, armyId, fromCityId, food, ctx): CommandResult;
function disband(state, armyId, ctx): CommandResult;
```

- 首版每月移动 1 跳；骑兵/水军可有不同速度，但仍在月底结算。
- 粮草耗尽：士气每回合 −10，低于阈值溃退。
- 统率上限：`lead * 100`，超出禁止编成。
- P2-03 已实现 `findMarchRoute` / `routeOf` / `currentCityOf` / `supplyOpenOf`，以及 `army.retreat` / `army.resupply`；ETA 按跳数计，中间城必须是本势力，撤退为立即回城，运输损耗按跳数累计。

### 2.11 `battle`

**职责**：战力计算、阵法、战法、伤亡、俘获、单挑。

```ts
function estimatePower(army: Army, leader: Officer, context: BattleContext): PowerEstimate;
function resolveBattle(attacker: Army, defender: Army, city: City | null, ctx: CommandContext): BattleReport;
function rollCaptures(report: BattleReport, ctx: CommandContext): Officer[];
```

- 纯函数，输入输出明确，不直接改 `GameState`；由 `military`/`turn` 落盘。
- 战斗报告包含逐回合摘要、伤亡、俘获、缴获。
- 战法次数、阵法系数来自 `balance.json`。
- P2-04 已实现 `battlePowers` 统一战力入口、阵法/战法/单挑/俘获/围攻；`military.estimateBattle` 与 `resolveBattle` 共用同一公式，单挑/俘获使用独立 fork。

### 2.12 `diplomacy`

**职责**：关系值、外交动作、条约、AI 态度。

```ts
function canAct(state, actor, target, action, offer): Validation;
function executeAction(state, target, action, offer, ctx): CommandResult;
function tickTreaties(state, ctx): GameState;
function attitude(state, actor, target): Attitude;
```

- 同盟/停战/联姻/劝降为“次月答复”，通过 `pendingEvents` 实现。
- 宣战立即生效，扣声望，触发对方 AI 敌意。
- 关系值范围 −100~+100，越界截断。
- P2-05 已实现 9 类动作、次月确定性答复、条约 tick/撕毁、称臣/借兵/离间与劝降吞并；每势力每月 1 次动作，`attitudeOf` 输出五档态度。

### 2.13b `succession`

**职责**：年度君主病故、立储、继承与无继承人分裂。

```ts
function ageOf(officer, date): number;
function deathChance(age, config): number;
function eligibleHeirs(state, factionId, config, date): Officer[];
function executeSetHeir(state, actor, officerId, config): CommandResult;
function resolveRulerDeath(state, factionId, config, date): { state; events };
function successionTick(state, balance, date): { state; events };
```

- 每年 1 月判定；≤45 岁 0，46–60 岁每岁 0.3%，61+ 每岁 1%。
- 立储要求本势力、存活、非君主、血缘、≥16 岁；AI 死亡时按相性→能力→id 自动选择。
- 继承：声望 −10、全体忠诚 −5 并按魅力修正 ±5，发 `ruler.died`/`ruler.succeeded`。
- 无合法继承人写 `succession.split.<faction>` 并发 `faction.split`。
- P2-12 已实现；继承 UI 留待 P3-06，君主亲征战死留待后续。

### 2.13a `intel`

**职责**：势力对情报等级 0–3、斥候/潜入、可见度裁剪、到期降级。

```ts
function intelLevel(state, viewer, target): 0 | 1 | 2 | 3;
function cityIntelView(state, viewer, cityId, config): CityIntelView;
function executeIntelRecon(state, actor, request, balance): CommandResult;
function resolveIntelExpiry(state, date): { state; events };
```

- 等级存 `flags['intel.<A|B>']`；接壤默认 1，斥候 2，潜入 3。
- 2/3 级 6 个月后降回 1，用 `pendingEvents` 的 `intel.expire`。
- 1 级只给驻军区间，2 级精确，3 级武将/忠诚区间。
- 离间要求 `intelLevel >= balance.intel.intrigueMinLevel`。
- P2-11 已实现 `intel.recon`、`cityIntelView`、`resolveIntelExpiry`；AI 目标评分使用 `garrisonEstimate`，不直接读隐藏驻军。情报 UI 留待 P3-02。

### 2.13 `events`

**职责**：历史事件、随机事件、人物事件、外交答复的触发与选项效果。

```ts
function enqueueDueEvents(state, ctx): GameState;
function triggerEvent(state, eventId, ctx): GameState;
function applyChoice(state, eventId, choiceId, ctx): CommandResult;
function scheduleEvent(state, event, dueDate): GameState;
```

- 事件定义在 `events.json`，条件用受限 DSL（字段 + 比较 + 与/或），不执行任意脚本。
- 同一事件只触发一次，除非 `repeatable: true`。
- 条件不满足时降级为通用版本（`fallbackEventId`），或明确“跳过并记日志”，不锁死剧情。
- P2-07 已实现 `rollEvents` / `planEventChoice` / `chooseEvent`；10 个样例事件、`event.offer`/`event.schedule` 队列、选项效果与 fired flag 去重已接入回合流水线。当前事件定义在 `balance.json` 的 `events` 组，`repeatable` 与 fallback 留待后续。

### 2.14 `ai`

**职责**：势力 AI 的战略、运营、军事决策，以及历史锚点的权重计算。

- P2-08a 已实现 `assessFaction`（城池/金/粮/兵力/邻敌威胁/最弱目标）与 `runAiFactions`（国策 → 内政 → 招募 → 编军/指令/出征/撤退），每势力命令 ≤50、评估 ≤200；`ai.run` 仅玩家触发，`turn.end` 可通过 `settings.ai.enabled` 开关先跑 AI。当前配置在 `balance.ai`，`ai.json` 待数据层迁移。
- P2-08b 已实现 `history.observeAnchors` / `observeAllAnchors`：6 条锚点、窗口/条件/权重、active/broken 永久状态、警惕值与 `event.schedule`；AI 出征目标优先锚点目标，`turn` 日期推进后观察所有势力。当前配置在 `balance.history`，`history.json` 待迁移。

```ts
function runFactionTurn(state, factionId, ctx): CommandResult;
function runAll(state, ctx): CommandResult;
function chooseStrategy(state, factionId): Strategy;
function chooseCityCommand(state, cityId, strategy): Command | null;
function chooseMilitaryAction(state, factionId, strategy): Command[];

// core/ai/history.ts
function activeAnchors(state, factionId): WeightedHint[];
function observeAnchors(state, factionId): Effect[]; // flag.set，由 turn 统一 apply
function grudgeBonus(state, factionId, targetFactionId): number;
```

- 与玩家共用命令 API；AI 不直接写 `GameState`。
- 历史锚点来自 `history.json`：限时、带条件，只加目标权重或调度事件，不产生命令、不刷兵、不传送。
- 锚点状态用 `flags['history.active.<id>']` / `flags['history.broken.<id>']` 记录；broken 后不再生效。
- 确定性预算：`maxCommands = 50`、`maxEvaluations = 200`；按优先级稳定排序截断。20ms 仅为性能目标，不作为墙钟截断。
- 历史惯性四档（强/中/弱/关闭，默认中），与时代系数共同缩放锚点权重。
- 警惕/复仇有单目标上限 `grudgeCap`，按月线性衰减；不无条件宣战或围殴。
- `AIContext` 只使用 `selectors` 的可见信息，禁止读取隐藏兵力/库存。
- 决策必须可解释：开发模式输出“为什么打这座城”，拆出基础分、锚点分、威胁分、警惕分。
- 数据文件：`ai.json`（国策/性格/预算）、`history.json`（历史锚点）；Zod schema 与跨文件校验在数据层完成。
- 详细契约见 `docs/superpowers/specs/2026-10-21-ai-history-inertia-design.md`。

### 2.15 `selectors`

**职责**：从 `GameState` 派生 UI 需要的只读视图，缓存重计算。

```ts
function selectCityView(state, cityId): CityView;
function selectArmyView(state, armyId): ArmyView;
function selectOfficerView(state, officerId): OfficerView;
function selectPolicyView(state, factionId): PolicyView;
function selectDiplomacyView(state, factionId): DiplomacyView;
function selectEndTurnWarnings(state): Warning[];
function selectForecast(state, command): Forecast;
```

- 所有“预计 +X”都走 selectors，且与 core 结算共用公式。
- 不做副作用，不写状态。

### 2.16 `save`

**职责**：序列化、校验和、版本迁移、槽位元数据。

```ts
function serialize(state: GameState, meta: SaveMeta): SaveFile;
function deserialize(raw: unknown): SaveFile;
function migrate(save: SaveFile): SaveFile;
function checksum(state: GameState): string;
```

- 只序列化 `GameState`，不序列化 `UiState`。
- 版本迁移按 `1 → 2 → 3` 链式执行，每一步有测试。
- 校验和不匹配时拒绝载入，不静默修复。

### 2.17 `modifiers`

**职责**：把政策、官职、特性、地形、季节等修正聚合为统一结构。

```ts
interface ModifierSet {
  incomeGold: number;
  incomeFood: number;
  morale: number;
  loyalty: number;
  recruitment: number;
  armyPower: number;
  moveSpeed: number;
  ...
}
function aggregate(state, factionId, cityId?): ModifierSet;
```

- 禁止在业务函数里散落 `if (policy === 'juntian')`。
- 新增政策只需加数据与一条 modifier 映射。

### 2.18 `log`

**职责**：结构化游戏日志。

```ts
function pushLog(state, entry: Omit<LogEntry, 'id' | 'date'>): GameState;
function formatLog(entry: LogEntry): string;
```

- 日志保留最近 100 条（存档设计 §3.1，避免存档膨胀）；完整日志可导出。
- 日志不参与规则计算。

## 3. 数据层模块

| 模块 | 职责 | 关键接口 |
| --- | --- | --- |
| `schemas` | 所有 JSON 的 Zod schema，启动时校验 | `CitySchema`、`OfficerSchema`、`EventSchema`、`BalanceSchema` |
| P2-09 数据 | 40 城、55 条双向道路、2 条河流；loader 校验邻接对称与 BFS 全连通 | `cities.json`、`map.json`、`validateGameData`、`validateMapData` |
| P2-10 数据 | 6 势力、80 将、40 城重分配；每城合法太守，非在野武将所在城属本势力 | `factions.json`、`officers.json`、`cities.json`、`validateGameData` |
| `loader` | 从 `/data/*.json` 拉取并校验，冻结返回 | `loadGameData(baseUrl): Promise<GameData>` |
| `balance` | 系数访问器与默认值，禁止散落魔法数 | `getBalance(): Balance` |
| `content` | 40 城、6 势力、80 将、政策、事件、立绘清单 | 纯 JSON，不含逻辑 |
| `map` | 地图投影、城池坐标、道路、河流 | `map.json` + `MapSchema` |
| `ai` | 国策、君主性格、确定性预算、历史锚点 | `ai.json`、`history.json` + schema |

**加载失败策略**：任何必填字段缺失或类型错误，启动页显示具体文件与字段，不进入游戏。

### 3.1 地图数据 `map.json`（P1-05）

- 与 `cities.json` 分离：只存投影参数、城池经纬度、道路、河流，不存归属。
- 城池归属与势力色由 `GameState.cities[].factionId` 计算，地图数据不含政治信息。
- 道路必须与 `cities.json.adjacent` 双向一致，加载时校验；节点经纬度取隋代郡治今地，线性投影到 SVG 视口。
- 取材以《隋书·地理志》所列 190 郡治为准，不描摹受版权保护的历史地图扫描件；势力范围首版不做色块边界。

## 4. UI 层模块

| 模块 | 职责 | 读 | 写 |
| --- | --- | --- | --- |
| `shell` | 应用外壳、HUD、左侧导航、Hash 路由、弹窗栈、Toast | store | UI 状态 |
| `interaction` | 选中态、目标选择模式、右键取消、点击路径规则 | UI 状态 | UI 状态 |
| `common` | Button、Tabs、Modal、Tooltip、Toast、StatBar、EmptyState、Portrait、ResourceDelta | props | — |
| P3-10 通用组件 | Button（禁用原因/loading）、Tabs、Modal、Tooltip、Toast、EmptyState、StatBar meter；动效 token/reduced-motion | props | — |
| `map` | SVG 地图、势力色、城池节点、部队标记、图层、小地图 | selectors | dispatch |
| `city` | 城池抽屉、五页签、内政卡、运粮、委任 | selectors | dispatch |
| `personnel` | 列表、筛选 chips、详情、任命、赏赐、俘虏 | selectors | dispatch |
| P3-06 人事面板 | `PersonnelScreen`：本势力/在野/俘虏/官职四页签、赏赐、任命/罢免、招募、立储 | `game`/`data` selectors | `dispatch('personnel.*' / 'succession.setHeir')` |
| `military` | 军团列表、编成、出征目标、战前、战报、俘虏 | selectors | dispatch |
| `diplomacy` | 势力列表、动作面板、条约、关系矩阵 | selectors | dispatch |
| P3-05 外交面板 | `DiplomacyPanel`：关系排序/筛选、势力详情、9 类动作、低/中/高区间、6×6 矩阵 | `game`/`data` selectors | `dispatch('diplomacy.action')` |
| `policy` | 槽位、政策卡、详情、颁布/废止 | selectors | dispatch |
| `event` | 事件弹窗、选项高亮、后果预览 | store | dispatch |
| P3-07 事件弹窗 | `EventDialog`：自动队列、君主占位立绘、2–4 选项、预览、确认、稍后处理 | `pendingEvents`/`balance.events` | `dispatch('event.choose')` |
| P3-08 鼠标审计 | 禁用按钮原因、32px 点击目标、键盘只作可选加速 | UI 层 | 不新增命令 |
| P3-11 响应式/性能 | HUD 3 列资源卡、窄视口重排、overflow-x 兜底、Vite manualChunks | CSS/构建配置 | 不新增命令 |
| P4-01 事件工具 | 事件条件/效果/选项/事件严格白名单、重复 ID、schedule/fallback 引用、CI lint | `BalanceSchema`、`check:events` | 不新增命令 |
| P4-02 事件样例 | 10 历史 + 5 随机、每回合 1 个随机、fallback 链、分类标签 | `balance.json`、`rollEvents` | 不新增命令 |
| P4-03 平衡模拟器 | 全 AI 无头、事件自动选择、1000 局、JSON/CSV、worker 并行 | `sim/simulate`、`sim/run` | 复用命令层 |
| P4-04a 战斗核心 | 质量分布、兵种克制、三阶段、概率城破、AI 战前门槛 | `battle`、`military`、`city`、`ai` | 复用命令层 |
| P4-05a AI 推进 | 低驻军征兵、边境编军、持续进攻 | `ai`、`balance.ai` | 复用命令层 |
| P4-05b AI 统一 | 编军候选回退、残军解散、边境集结、2 军团 | `ai`、`balance.ai` | 复用命令层 |
| P4-05c 平衡公平性 | 玩家势力轮换、反领先者合攻 | `sim`、`ai` | 复用命令层 |
| P4-05c-b 历史版图 | 10/7/4/7/7/5 城池、武将/太守、数据测试 | `cities.json`、`officers.json` | 不新增命令 |
| P4-05c-d 势力战斗修正 | attack/defense 修正、攻击门槛 | `balance.json`、`battle` | 复用命令层 |
| P4-05c-e 多胜者 | 魏 AI profile、魏/夏修正、验收测试 | `balance.ai`、`balance.combat` | 复用命令层 |
| P4-05c-f 唐回摆 | 唐修正/门槛/按势力军团上限 | `balance.ai`、`balance.combat` | 复用命令层 |
| P4-04b 兵役/马匹 | 城池兵役池、势力马匹、骑兵经济、AI 兵种偏好 | `city`、`economy`、`ai`、`state` | 复用命令层 |
| `report` | 战斗报告、回合摘要 | props | — |
| `gallery` | 人物图鉴、筛选、剪影 | selectors | UI 状态 |
| `save` | 存档槽、设置、读档确认 | store | dispatch/IO |

**UI 禁止事项**

- 不在组件里写 `state.cities[id].agriculture += 5`。
- 不在组件里复制战力/收入公式；只能调用 selectors。
- 不直接 `fetch('/data/...')`；统一走 loader。
- 不用 `alert/confirm/prompt`；用统一弹窗组件。

## 5. 命令与事件契约

### 5.1 命令处理流程

```
UI: can(cmd) → 可执行则打开预览弹窗 → 用户确认
  → dispatch(cmd)
    → validate(state, cmd, ctx)
      → 失败: { ok:false, code, message } → toast + 保持原状态
      → 成功: execute(...)
        → 领域模块计算
        → 产生 GameEvent[] / LogEntry[]
        → 返回新 state
  → store 替换 game
  → UI 根据 events 弹战报/事件/提示
```

### 5.2 `GameEvent` 类型（首批）

```ts
type GameEvent =
  | { type: 'city.developed'; cityId: string; action: string; delta: number }
  | { type: 'city.captured'; cityId: string; from: string; to: string }
  | { type: 'battle.finished'; report: BattleReport }
  | { type: 'officer.recruited'; officerId: string; factionId: string }
  | { type: 'officer.defected'; officerId: string; from: string; to: string }
  | { type: 'policy.enacted'; policyId: string; slot: number }
  | { type: 'diplomacy.replied'; target: string; action: string; accepted: boolean }
  | { type: 'event.show'; eventId: string }
  | { type: 'turn.ended'; date: GameDate }
  | { type: 'game.victory'; factionId: string };
```

- `GameEvent` 是瞬时提示，不写入存档。
- 跨回合的“外交答复”“事件延迟”写入 `GameState.pendingEvents`，到期再转成 `GameEvent`。

### 5.3 事件 DSL（受限）

```json
{
  "id": "jinyang_uprising",
  "year": 617,
  "month": 5,
  "conditions": [
    { "field": "faction.id", "op": "eq", "value": "tang" },
    { "field": "flags.jinyang", "op": "eq", "value": 0 }
  ],
  "choices": [
    { "id": "raise", "effects": [{ "op": "flag.set", "key": "jinyang", "value": 1 }] }
  ]
}
```

- 只允许白名单操作：`flag.set`、`resource.add`、`relation.add`、`officer.join`、`city.morale.add`、`army.spawn` 等。
- 禁止在 JSON 中写脚本或表达式；条件由代码解释。

## 6. 存档格式

```ts
interface SaveMeta {
  factionId: string;
  factionName: string;
  date: GameDate;
  playtimeSec: number;
  scenarioId: string;
  turnCount: number;
  thumbnail: string;          // 槽位卡截图，WebP base64，≤50KB；空为 ""
}

interface SaveFile {
  format: 'sui-end-save';
  version: 1;
  createdAt: string;          // ISO
  updatedAt: string;
  meta: SaveMeta;
  state: GameState;           // 含 rng：seed + counter + 各 fork 流计数器、pendingEvents、最近 100 条日志
  checksum: string;           // FNV-1a，防手改，不做安全用途
}
```

**存储方式：宿主文件存档，唯一存储**（v0.5 起废弃 IndexedDB 方案，见 `docs/superpowers/specs/2026-10-19-save-system-design.md`）。

- 槽位固定 3 个：`saves/slot1`、`saves/slot2`、`saves/slot3`，每槽一对文件：
  - `<slot>.json`：完整 `SaveFile`（含 meta）；
  - `<slot>.meta.json`：`{ format, version, updatedAt, meta }` 摘要副本，仅供列表页，宿主零解析。
- 写入顺序：先 `<slot>.json`（tmp + rename 原子写），成功后再写 `<slot>.meta.json`（作为完成标记）。崩溃最坏结果是“有档但列表缺摘要”，读档以 `<slot>.json` 为准；列表显示“存档存在但摘要损坏”，允许删除重写。
- 槽位进入制：主菜单展示 3 张槽位卡，玩家选择一个槽位进入游戏（有档续玩 / 空槽开新局），该槽位成为**活跃槽**。
- 自动存档：每次 `turn.end` 成功后写入活跃槽（同时刷新 `meta.thumbnail` 与 `playtimeSec`）；手动保存同写活跃槽，无需覆盖确认。严格保持“最多 3 份存档”。
- 读档流程：解析 → 校验格式 → 校验和 → 版本迁移 → `assertValid` → 替换 store。
- 宿主只做文件存取与槽位白名单校验（`slot1|slot2|slot3`），不解析游戏状态。

## 7. 测试缝

| 测试 | 位置 | 说明 |
| --- | --- | --- |
| 单元测试 | `web/src/test/unit/` | 每个 core 模块的纯函数 |
| 命令测试 | `web/src/test/commands/` | 合法/非法命令、资源边界 |
| 回合回归 | `web/src/test/turn/` | 固定种子 100 回合状态哈希 |
| 集成测试 | `web/src/test/integration/` | 5 城竖切：内政→出征→灭国→读档 |
| 模拟 | `web/src/test/sim/` | 1000 局 AI 对战，输出统计 |
| 宿主冒烟 | `tests/host_smoke.sh` | 启动、health、静态资源、退出 |

**测试数据**：`web/src/test/fixtures/` 提供最小 5 城、3 势力、10 将状态，禁止依赖完整 40 城数据做单测。

| P4-08/P4-09 打包 | CMake 安装布局、Windows 图标/版本、Linux/Windows 打包脚本、CI artifact | `CMake`、`scripts`、`host` | 复用宿主 |
