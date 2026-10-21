# AI 与历史惯性设计（历史先验 · 动态评估 · 条件事件）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-21 |
| 状态 | 已评审通过（用户确认 4 项决策） |
| 影响文档 | `GAME_DESIGN.md` §3.3；`code-design/01-architecture.md` §9；`code-design/02-module-spec.md` §2.14/§3；`code-design/04-phase-tasks.md` P1-10c/P2-08a/P2-08b/P4-02/P4-05；`code-design/05-backend-interactions.md` §3.1/§6.2 |
| 对应任务 | P2-08a（AI 骨架）、P2-08b（历史锚点）、P4-02（完整事件链）、P4-05（调优） |

## 1. 问题

玩家选择任意势力后，其余势力应当“像历史”，但玩家行为会改变条件。若 AI 按时间轴播放史实命令，玩家一干扰就会出现两种坏结果：

- AI 继续执行已经不可能的历史目标（例如长安已被玩家占领，唐仍反复远征）；
- 历史事件强行发生，靠刷兵、传送或无视条件“修正”局面，玩家感到被欺骗。

目标不是复刻史书结果，而是保留 **617 年群雄并起的初始格局、人物动机与事件窗口**，让后续走向由局势决定。

## 2. 已确认决策

| # | 决策 | 结论 |
| --- | --- | --- |
| 1 | 历史事件触发方式 | **条件触发、可被破坏**，不做“必定发生” |
| 2 | 历史惯性强度 | 默认“中”，新游戏可选 **强 / 中 / 弱 / 关闭** |
| 3 | 玩家破坏关键锚点后的反应 | AI 获得**有限度的警惕/复仇权重**，有上限、按月衰减 |
| 4 | 实现范围 | P2 首版做国策 + 通用战略 + 每势力 1–2 个锚点；完整历史链放 P4 |

## 3. 核心模型

### 3.1 三层结构

| 层 | 内容 | 变化频率 | 是否直接产生命令 |
| --- | --- | --- | --- |
| 国策与君主性格 | 扩张欲、冒险、守成、外交倾向、优先目标 | 静态（`ai.json`） | 否，只提供权重 |
| 月度战略评估 | 威胁、机会、补给、关系、兵力、经济短板 | 每回合 | 是，输出目标与命令 |
| 历史锚点 | 限时、带条件的目标加权与事件调度 | 每回合检查 | 否，只加权重/触发事件 |

原则：

- 历史决定 AI 的**动机和优先级**，当前局势决定 AI 的**具体命令**。
- 历史锚点不能直接改 `GameState`，不能生成军队、不能传送、不能强制易主。
- AI 与玩家共用 `commands.execute`，只以不同 `actorFactionId` 发命令。

### 3.2 目标评分

每回合对每个 AI 势力、每个候选目标计算：

```text
goalScore =
    baseValue(target) × (0.5 + doctrine.expansion)
  + opportunity(target)
  - threatPenalty(target)
  - supplyRisk(target)
  + Σ(anchor.weight × inertiaLevel × eraFactor)
  + grudgeBonus(target)
```

- `baseValue`：城池战略价值、人口、粮仓、关隘、都城加成。
- `opportunity`：守军薄弱、城防低、邻接己方、敌方多线作战。
- `threatPenalty`：目标有强援、补给线过长、己方另一方向告急。
- `grudgeBonus`：见 §3.6，单项与总和都设上限。
- 同分时按 `targetId` 排序，保证确定性。

### 3.3 历史惯性档位

| 档位 | 系数 | 说明 |
| --- | --- | --- |
| 关闭 | 0 | 只保留事件文本与人物登场，AI 完全按通用战略 |
| 弱 | 0.3 | 历史只作轻微偏好 |
| 中（默认） | 0.6 | 开局可辨识，玩家干扰后较快转向 |
| 强 | 1.0 | 尽量复刻史实开局，仍受条件约束 |

叠加时代衰减：

| 阶段 | 月份 | 时代系数 |
| --- | --- | --- |
| 开局 | 617.1–618.12 | 1.0 |
| 中局 | 619.1–621.12 | 0.75 |
| 后期 | 622.1 起 | 0.5 |

最终权重 = `anchor.weight × 档位系数 × 时代系数`。

存储：

- `Scenario.historyInertia?: 'off' | 'weak' | 'medium' | 'strong'`，默认 `medium`。
- `initGame` 把档位写入 `flags['history.inertia']`：关闭=0、弱=1、中=2、强=3；随存档保存，读档后不变。
- 新游戏选项 UI 随 P1-10c 选槽一并实现（P1 阶段只写 `flags`，P2-08a 才读取生效）；P2 先用默认值。

### 3.4 历史锚点数据

新增 `web/public/data/history.json`（AI 用）与 `web/public/data/ai.json`（国策/性格）。锚点示例：

```json
{
  "id": "tang_into_guanzhong",
  "factionId": "tang",
  "window": { "from": { "year": 617, "month": 1 }, "to": { "year": 618, "month": 6 } },
  "conditions": [
    { "field": "city.taiyuan.owner", "op": "eq", "value": "tang" },
    { "field": "city.changan.owner", "op": "ne", "value": "tang" }
  ],
  "effects": [
    { "kind": "goal.weight", "targetType": "city", "targetId": "changan", "value": 40 },
    { "kind": "event.schedule", "eventId": "jinyang_uprising" }
  ],
  "breakEffect": {
    "grudgeTargetField": "city.changan.owner",
    "value": 10,
    "months": 6
  }
}
```

约束：

- `id` 全局唯一；`factionId`、`targetId`、`eventId` 必须存在。
- `window` 闭区间；窗口结束后锚点永久失效。
- `conditions` 复用事件 DSL 的字段与比较，但只允许**公开/可见字段**：日期、城池归属、势力城池数、关系值、`flags.history.*`；禁止读取隐藏兵力、玩家未侦察到的情报。
- `effects` 白名单：`goal.weight`、`event.schedule`。P4 可增加 `goal.priority`，仍不允许直接改状态。
- 锚点一旦被判定为 broken，不再因条件恢复而重新生效（“历史不回头”）。
- 同一势力同时生效的锚点建议不超过 3 个，权重总和上限 100，避免叠加成硬脚本。

国策数据示例：

```json
{
  "budget": { "maxCommands": 50, "maxEvaluations": 200 },
  "factions": {
    "tang": {
      "doctrine": "guanzhong_first",
      "expansion": 0.8,
      "aggression": 0.7,
      "riskTolerance": 0.6,
      "diplomacy": 0.4,
      "preferredTargets": ["changan", "hedong"],
      "grudgeCap": 20
    }
  }
}
```

`preferredTargets` MVP 先填城池 ID；区域/州模型在 P2-09 之后再扩展。

### 3.5 AI 回合流程

`turn.end` 步骤 1（`ai.runAll`）：

```text
按 turnOrder（缺省按 factionId 排序）逐势力：
  1. history.observeAnchors(state, factionId) // 计算锚点 active/broken，产出 flag 效果
  2. 由 turn 统一 apply flag 效果              // AI 不直接写状态
  3. 构建可见上下文 AIContext                   // selectors + 情报等级，禁止透视
  4. 计算目标评分（含锚点/警惕权重）
  5. 运营计划 + 军事计划 → Command[]
  6. 稳定排序：优先级降序，其次命令类型、目标 ID
  7. 逐条 execute，最多 maxCommands 条
```

确定性预算：

- `maxCommands = 50`、`maxEvaluations = 200`（配置在 `ai.json`）。
- **不使用 20ms 墙钟截断**；20ms 仅作为性能目标和开发期告警。
- 随机数来自 `fork(state.rng, 'ai.<factionId>')`；禁止 `Math.random`、`Date.now`。
- 命令排序固定，读档后同一状态必须产出同一序列。

### 3.6 玩家干扰与降级

| 情况 | 处理 |
| --- | --- |
| 锚点条件首次满足 | 记录 `flags['history.active.<anchorId>'] = turnIndex`，权重生效 |
| 已生效锚点条件不再满足 | 权重归零；记录 `flags['history.broken.<anchorId>'] = turnIndex`；不重新生效 |
| 历史事件条件被破坏 | 触发 `fallbackEventId` 通用版本；没有 fallback 则静默跳过并写日志 |
| 玩家夺取锚点目标城 | 记录 broken；若配置 `breakEffect`，按 `grudgeTargetField` 找到当前持有者并记仇 |
| 势力君主死亡/灭亡 | 走 P2-12 继承/崩溃流程；AI 下回合按新局面重算，不复活 |
| 玩家称臣/结盟 | 关系与条约进入通用评估；历史锚点不能强行宣战 |

锚点状态只记两种时间戳：

- `history.active.<anchorId>`：最近一次条件满足的回合；用于判断“从生效到失效”的转变。
- `history.broken.<anchorId>`：首次失效的回合；一旦写入，锚点永久失效。
- 窗口内从未满足条件的锚点不写 broken、不记仇，视为“历史未启动”。

警惕/复仇（P4-05 启用，P2 只预留字段）：

- 记录键：`flags['history.grudge.<anchorId>.<factionId>'] = turnIndex`。
- `breakEffect.grudgeTargetField` 解析出当前持有者；中立/无主、或解析结果等于 AI 自身时不记仇。
- 修正值：`value × max(0, 1 - elapsedMonths / months)`，单目标合计不超过 `grudgeCap`（建议 20）。
- 只影响威胁/目标权重，不改变 AI 的命令合法性，不直接宣战，不无脑围殴。
- 对盟友或停战中的势力减半或忽略，具体在 P4-05 调参。

事件降级与锚点的关系：

- 锚点负责“AI 想做什么”，事件负责“局面发生什么”，二者可引用同一个 `history.*` flag。
- 事件不使用锚点的 `goal.weight`；锚点也不直接弹事件，只通过 `event.schedule` 排队。
- 所有历史事件必须有通用降级版或明确的“跳过并记日志”策略。

### 3.7 情报边界

- AI 的 `AIContext` 由 `selectors` 生成，遵循 P2-11 的可见度与情报等级。
- 历史锚点只能引用公开事实（日期、城池归属、势力规模、关系），不能引用玩家隐藏兵力、未侦察城池的库存。
- AI 对兵力使用区间估计；锚点不得成为“合法透视”的后门。
- 玩家势力不运行 AI；玩家势力的历史锚点只用于事件与提示，不产生自动命令。

## 4. 模块与接口

落在现有 `ai` 模块内，不新增核心模块：

```ts
// core/ai/history.ts
function activeAnchors(state: GameState, factionId: string): WeightedHint[];
function observeAnchors(state: GameState, factionId: string): Effect[]; // flag.set
function grudgeBonus(state: GameState, factionId: string, targetFactionId: string): number;

// core/ai/strategic.ts
function scoreGoals(ctx: AIContext): ScoredGoal[];

// core/ai/index.ts
function runFactionTurn(state: GameState, factionId: string, ctx: CommandContext): CommandResult;
function runAll(state: GameState, ctx: CommandContext): CommandResult;
```

数据层新增：

| 文件 | 内容 |
| --- | --- |
| `ai.json` | 每势力国策、性格、预算、`grudgeCap` |
| `history.json` | 历史锚点、窗口、条件、效果、breakEffect |

Zod schema 放在 `data/schemas.ts`：`AIProfileSchema`、`AIDataSchema`、`HistoryAnchorSchema`、`HistoryDataSchema`；加载时做跨文件校验（势力/城池/事件存在、ID 唯一、窗口合法）。

## 5. 六势力首版锚点（内容提纲）

| 势力 | 1–2 个首版锚点 | 主要条件 |
| --- | --- | --- |
| 唐 | 晋阳起兵 → 取河东 → 入长安 | 太原本方、长安未归唐 |
| 郑 | 守洛阳、争虎牢 | 洛阳本方可守、虎牢为通道 |
| 夏 | 整合河北、南援洛阳 | 河北城池控制数、与郑关系 |
| 瓦岗 | 取洛口/黎阳、攻洛阳 | 粮仓控制、与郑敌对 |
| 西秦 | 稳定陇右、东进关中 | 陇右城池、与唐接壤 |
| 梁 | 稳固江陵、争夺上游 | 江陵本方可守、邻接势力 |

完整锚点文本、数值与事件链归内容任务（P2-10/P4-02），程序只提供数据契约与校验。

## 6. 验收

- 固定种子下，AI 对 AI 跑 20 回合无非法命令、无崩溃。
- 同种子同操作序列，AI 命令序列与状态哈希完全一致（含读档后）。
- 锚点条件满足时，目标权重明显偏向史实方向；条件破坏后权重归零并记录 broken。
- 玩家干扰场景（提前占长安、提前灭夏、杀李世民）不崩溃、不复活、不刷兵，AI 仍能选择合理目标。
- AI 在情报不足时不得读取隐藏兵力；锚点不得泄露玩家库存。
- `grudge` 单目标与总和均不超上限；不对盟友无条件宣战。
- 开发模式可输出“为什么选这个目标”（基础分、锚点分、威胁分、警惕分）。

## 7. 分阶段

| 阶段 | 内容 | 人日 |
| --- | --- | --- |
| P2-08a | `ai.json` 国策、通用战略/运营/军事、确定性预算、命令合法性测试 | 3 |
| P2-08b | `history.json`、每势力 1–2 锚点、active/broken、事件调度接口 | 2 |
| P4-02 | 完整事件链、`fallbackEventId`、历史锚点扩充与文案 | 2 |
| P4-05 | 惯性档位调参、警惕/复仇、合纵与难度、AI 统一率 | 4 |

新游戏“历史惯性”档位 UI 随 P1-10c 实现，P2-08a 读取 `flags['history.inertia']` 生效；P4-11 只负责帮助文案说明。

## 8. 对现有文档的修改

- `GAME_DESIGN §3.3`：把“史实模式/自由模式”改为四档历史惯性；补充条件触发、警惕上限、无刷兵原则。
- `01-architecture §9`：AI 增加历史锚点输入；20ms 墙钟预算改为确定性 `maxCommands/maxEvaluations`；补充情报边界。
- `02-module-spec §2.14`：补充 `core/ai/history.ts`、`ai.json`、`history.json` 与确定性预算。
- `04-phase-tasks`：P1-10c 增加历史惯性档位、P2-08 拆为 P2-08a/P2-08b 并补验收、P4-02 事件降级、P4-05 惯性/警惕调优。
- `05-backend-interactions §3.1/§6.2`：`ai` 模块职责与回合步骤 1 的历史锚点说明。

## 9. 风险与限制

- 历史锚点的“破坏归因”用 `grudgeTargetField` 近似：按当前持有者记仇，可能误伤第三方；P4-05 可加“实际占领者”追踪。
- 40 城全部标签/BFS 评估成本需在 P4-03 模拟器中验证；预算按评估次数而非墙钟。
- 情报系统 P2-11 未完成前，AI 只能使用全可见数据；P2-08a 必须留出 `AIContext` 可见性接口，避免 P2-11 返工。
- 锚点内容量容易被低估；P2 只做每势力 1–2 个，完整链必须走 P4 内容排期。
