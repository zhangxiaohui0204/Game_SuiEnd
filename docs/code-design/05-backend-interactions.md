# 05 后台模块交互与扩展设计

| 项目 | 内容 |
| --- | --- |
| 状态 | v0.1（评审稿） |
| 范围 | 游戏规则层（`web/src/core`），不含 C++ Web 宿主 |
| 目标 | 明确模块边界、交互通道、回合顺序，以及天气/道具等后续系统的接入方式 |
| 对应文档 | `01-architecture.md`、`02-module-spec.md`、`04-phase-tasks.md` |

> 本文的“后台”指**游戏规则引擎**，不是 HTTP 服务。C++ 宿主只负责静态文件、健康检查与可选存档，不参与任何规则计算。

---

## 1. 为什么需要这份文档

城池经营、人才、军事、外交、政策、事件、AI 彼此交叉，如果每个系统直接调用另一个系统、直接改对方字段，会出现：

- 改一处数值，三个系统行为异常；
- 新增天气/道具时，被迫在十几个文件里加 `if`；
- 回合结算顺序隐含在调用链里，读档后结果不一致；
- UI 预览与实际结算公式不同，玩家觉得“骗人”。

本文用 **5 条交互通道 + 1 条固定回合流水线 + 1 套扩展检查清单** 来约束这些问题。

---

## 2. 后台分层

```
┌──────────────────────────────────────────────┐
│ 应用层：store / dispatch / selectors 调用     │
└───────────────────┬──────────────────────────┘
                    │ Command
┌───────────────────▼──────────────────────────┐
│ 编排层：commands / turn                       │
│ 只做校验、分发、固定顺序编排                   │
└───────┬───────────────────────┬──────────────┘
        │ 调用                   │ 聚合
┌───────▼──────────────┐  ┌─────▼──────────────┐
│ 领域层                │  │ 修正层              │
│ city / economy        │  │ modifiers           │
│ personnel / policy    │  │ ├─ weather          │
│ military / battle     │  │ ├─ items            │
│ diplomacy / events    │  │ ├─ policy           │
│ ai                    │  │ ├─ traits/terrain   │
└───────┬──────────────┘  └─────┬──────────────┘
        │ Effect                 │ Modifier
┌───────▼───────────────────────▼──────────────┐
│ 状态层：effects.apply / GameState / save      │
└──────────────────────────────────────────────┘
```

**核心思想**

- 领域模块不直接互相改状态；它们产出 `Effect`，由 `effects.apply` 统一落盘。
- 领域模块不直接判断“今天下雨吗”；它们向 `modifiers` 要修正值。
- 天气、道具、政策、特性、地形都只是 **Modifier / Effect 的来源**，不是特殊分支。
- `turn` 是唯一编排者，回合顺序写死并测试。

---

## 3. 模块清单与代码落点

**评审结论：MVP 需要写 19 个模块的代码；天气、道具各留 1 个空模块；成就/商路不建。**

### 3.1 MVP 必写模块

| 模块 | 代码文件 | 职责 | 主要依赖 |
| --- | --- | --- | --- |
| `types` | `core/types.ts` | 实体、命令、效果、修正、事件类型 | 无 |
| `rng` | `core/rng.ts` | 可复现随机数 | 无 |
| `effects` | `core/effects.ts` | 统一应用 `Effect[]`，产出领域事件 | `types` |
| `modifiers` | `core/modifiers.ts` | 调用 weather/items 并聚合政策/特性/地形/季节修正 | `types`、`weather`、`items`、政策数据 |
| `commands` | `core/commands/index.ts` | 命令注册、校验、分发 | `types`、领域模块 |
| `state` | `core/state.ts` | 初始化、不变式、克隆 | `types`、`rng` |
| `turn` | `core/turn.ts` | 固定回合流水线 | 所有领域模块 |
| `economy` | `core/economy.ts` | 粮/金/人口/民心/治安结算与预测 | `types`、`modifiers` |
| `city` | `core/city.ts` | 城池开发、征兵、运粮、占领 | `types`、`effects`、`modifiers` |
| `personnel` | `core/personnel.ts` | 招募、忠诚、官职、赏赐、俘虏 | `types`、`effects`、`modifiers` |
| `policy` | `core/policy.ts` | 政策槽位、推进、效果 | `types`、`effects`、`modifiers` |
| `military` | `core/military.ts` | 军团、行军、补给、攻城 | `types`、`battle`、`effects`、`modifiers` |
| `battle` | `core/battle.ts` | 战力、阵法、战法、伤亡、俘获 | `types`、`modifiers` |
| `diplomacy` | `core/diplomacy.ts` | 关系、动作、条约、答复 | `types`、`effects`、`modifiers` |
| `events` | `core/events.ts` | 条件、选项、延迟事件 | `types`、`effects` |
| `ai` | `core/ai/` | 战略/运营/军事决策 + 历史锚点权重，只发命令 | `commands`、`selectors`、`history.json` |
| `selectors` | `core/selectors/` | 派生 UI 视图、预测值 | 所有模块（只读） |
| `save` | `core/save.ts` | 序列化、迁移、校验和 | `types` |
| `log` | `core/log.ts` | 结构化日志 | `types` |

### 3.2 MVP 只留接口、后续实现的模块

| 模块 | 代码文件 | MVP 行为 | 后续实现 |
| --- | --- | --- | --- |
| `weather` | `core/weather.ts` | 类型、`weatherByRegion`、`advance()` 全晴、`collectModifiers()` 返回空 | 天气定义、区域、季节权重、灾害事件、背景 key |
| `items` | `core/items.ts` | 类型、空背包、`tick()` 空实现、`collectModifiers()` 返回空 | 道具定义、掉落、装备、赏赐、消耗 |
| `achievements` | `core/achievements.ts` | 不建 | 成就/图鉴统计 |
| `trade` | `core/trade.ts` | 不建 | 商路、粮价、买卖 |

> 这两个模块在 MVP 就进入 `GameState` 与回合流水线，避免后续加系统时改存档结构。MVP 不投入内容，只保证接口与空实现可编译、可存档。

### 3.3 模块数量结论

- 后台规则模块：**21 个**（19 个 MVP + `weather`、`items` 两个预留）。
- MVP 必须写实际逻辑：**19 个**。
- MVP 只留接口与空实现：**2 个**（`weather`、`items`）。
- 不建：`achievements`、`trade`（后续再开）。
- UI 模块不在此文展开，见 `02-module-spec.md`。

> 代码片段省略了 `GameDate`、`Season`、`Terrain`、`CommandContext`、`BattleReport`、`Treaty` 等基础类型，统一在 `types.ts` 定义。

---

## 4. 五条交互通道

所有模块交互必须归入以下五类之一；出现第六种“直接改对方字段”，评审不通过。

### 4.1 Command：意图

玩家、AI 都只能发命令。

```ts
interface Command {
  type: string;                 // city.develop / army.march / diplomacy.action ...
  actorFactionId: string;
  payload: unknown;             // 由具体命令类型收窄
}
```

- 只有 `commands.execute` 能分发命令。
- 命令先 `validate`，失败返回 `E_*`，状态不变。
- AI 不允许“直接改数值”，只能生成命令。

### 4.2 Effect：状态变更

领域模块算完后，不直接写 `GameState`，而是返回 `Effect[]`。

```ts
type TargetRef =
  | { type: 'faction'; id: string }
  | { type: 'city'; id: string }
  | { type: 'officer'; id: string }
  | { type: 'army'; id: string };

type StatKey =
  | 'population' | 'morale' | 'order' | 'agriculture' | 'commerce'
  | 'defense' | 'culture' | 'loyalty'
  | 'lead' | 'might' | 'intel' | 'politics' | 'charm';

type Effect =
  | { kind: 'resource'; target: TargetRef; resource: 'gold' | 'food' | 'troops'; op: 'add' | 'set'; value: number }
  | { kind: 'stat'; target: TargetRef; stat: StatKey; op: 'add' | 'mul' | 'set'; value: number }
  | { kind: 'loyalty'; officerId: string; op: 'add' | 'set'; value: number }
  | { kind: 'relation'; from: string; to: string; op: 'add' | 'set'; value: number }
  | { kind: 'modifier.add'; modifier: Modifier; durationMonths?: number }
  | { kind: 'officer.join'; officerId: string; factionId: string; cityId: string }
  | { kind: 'officer.leave'; officerId: string }
  | { kind: 'city.owner'; cityId: string; factionId: string }
  | { kind: 'item.add'; factionId: string; itemId: string; qty: number }
  | { kind: 'item.remove'; factionId: string; itemId: string; qty: number }
  | { kind: 'equipment.set'; officerId: string; slot: 'weapon' | 'horse' | 'treasure' | 'book'; itemId: string | null }
  | { kind: 'treaty.add'; treaty: Treaty }
  | { kind: 'treaty.remove'; treatyId: string }
  | { kind: 'flag.set'; key: string; value: number }
  | { kind: 'event.schedule'; eventId: string; due: GameDate }
  | { kind: 'log'; text: string };
```

`EffectTemplate` 是 `Effect` 去掉具体目标 id 的模板，由道具/事件在使用时结合上下文解析目标（`holder`、`city`、`army`）。

`effects.apply(state, effects, ctx)` 负责：

1. 按数组顺序应用；
2. 校验目标存在；
3. 截断到合法范围（民心 0–100、金/粮 ≥ 0）；
4. 产出 `DomainEvent`；
5. 写日志。

**好处**：天气、道具、事件、政策都用同一套效果，不需要各自写一份“改城市”的代码。

### 4.3 Modifier：持续修正

```ts
type ModifierField =
  | 'foodProduction' | 'goldIncome' | 'populationGrowth' | 'morale' | 'order'
  | 'loyalty' | 'recruitChance' | 'appointmentEfficiency'
  | 'armyAttack' | 'armyDefense' | 'moveSpeed' | 'supplyCost'
  | 'siegePower' | 'battleMorale' | 'captureChance'
  | 'diplomacySuccess' | 'eventWeight';

interface Modifier {
  id: string;
  source: { type: 'weather' | 'policy' | 'item' | 'trait' | 'terrain' | 'season' | 'office' | 'event'; id: string };
  scope: { type: 'faction' | 'city' | 'army' | 'officer' | 'region'; id: string };
  field: ModifierField;
  op: 'add' | 'mul';
  value: number;
  stacking: 'stack' | 'max' | 'unique';
  priority: number;
  expiresOn?: GameDate;
}
```

`ModifierScope` 为 `Modifier['scope']`；`ModifierTemplate` 是 `Modifier` 去掉 `id`、`scope`、`expiresOn` 的模板，由天气/道具/政策在生成时补齐来源与作用域。

**聚合规则**

1. 过滤 scope 与 field；
2. 按 `priority` 升序、`source.id` 字典序排序；
3. `unique`：同 `source.type + source.id` 只取第一条；
4. `max`：同组取绝对值最大的一条；
5. 先加后乘：`(base + Σadd) × Πmul`；
6. 最后按字段合法区间截断。

```ts
function applyModifiers(base: number, mods: Modifier[], field: ModifierField): number;
```

- 所有“为什么这个月粮产变低”都能从 `modifiers` 列表解释。
- UI 的“详情”直接展示修正来源，不另写一套公式。

### 4.4 DomainEvent：已发生的事实

```ts
type DomainEvent =
  | { type: 'city.developed'; cityId: string; action: string; delta: number }
  | { type: 'city.captured'; cityId: string; from: string; to: string }
  | { type: 'battle.finished'; report: BattleReport }
  | { type: 'officer.recruited'; officerId: string; factionId: string }
  | { type: 'officer.defected'; officerId: string; from: string; to: string }
  | { type: 'policy.enacted'; policyId: string; slot: number }
  | { type: 'weather.changed'; regionId: string; weatherId: string }
  | { type: 'item.used'; itemId: string; target: TargetRef }
  | { type: 'diplomacy.replied'; target: string; action: string; accepted: boolean }
  | { type: 'event.triggered'; eventId: string };
```

- 只读、不可修改、不写存档。
- 消费方：UI、日志、事件触发器、成就。
- 领域事件**不能**用来直接改状态；要改状态必须生成 `Effect`。

### 4.5 ScheduledEvent：延迟生效

```ts
interface ScheduledEvent {
  id: string;
  eventId: string;
  due: GameDate;
  payload?: Record<string, unknown>;
}
```

- 外交“次月答复”、天气灾害、政策完成、道具到期都用它。
- 存在 `GameState.pendingEvents`，随存档保存；读档后按日期重新触发，不能靠读档跳过。
- 到期的 `ScheduledEvent` 在回合流水线固定点转成 `Effect` 或事件弹窗。

---

## 5. 依赖矩阵与禁止规则

### 5.1 允许的调用

| 调用方 | 被调用方 | 方式 | 说明 |
| --- | --- | --- | --- |
| UI / AI | `commands` | `dispatch` | 唯一写入口 |
| `commands` | 领域模块 | 直接调用处理器 | 命令分发 |
| `turn` | 所有领域模块 | 固定顺序 | 唯一编排者 |
| `city` | `economy` | 纯函数预测 | 只读，不落盘 |
| `military` | `battle` | 纯函数结算 | 返回报告，不落盘 |
| 领域模块 | `effects` | `apply(effects)` | 统一写状态 |
| 领域模块 | `modifiers` | `collect(scope)` | 只读修正 |
| `weather` / `items` | `modifiers` / `effects` | 提供来源 | 不直接改城市/武将 |
| `events` | `effects` | 选项效果 | 不直接改 state |
| `ai` | `commands` | 生成命令 | 不直接改 state |
| `selectors` | 所有模块 | 只读 | 不写状态 |
| `save` | `types` | 序列化 | 不调用领域逻辑 |

### 5.2 禁止的调用

| 禁止 | 原因 |
| --- | --- |
| UI 直接改 `GameState` | 绕过校验、无法回放 |
| 领域模块互相直接改字段 | 形成隐式耦合，天气/道具无法插入 |
| `battle` 直接改 `GameState` | 战斗必须是纯函数，便于预览与测试 |
| `weather` 直接扣粮/改士气 | 应通过 modifier 或 effect |
| `items` 直接给武将加属性 | 应通过 `modifier.add` 或 `stat` effect |
| `events` 直接改城市 | 应走 `effects` |
| `ai` 直接改状态 | 应发命令，和玩家同规则 |
| `core` import React/DOM | 无法无头测试 |
| 领域模块 import `ui` | 反向依赖 |

**ESLint 规则**：开启 `import/no-cycle`，并在 CI 中检查 `core` 不得 import `react`、`ui`、`app`。

### 5.3 推荐 import 方向

```
types                 （无依赖）
rng                   → types
weather               → types
items                 → types
effects               → types
modifiers             → types, weather, items, 政策/特性数据
economy               → types, modifiers
city                  → types, effects, modifiers, economy（仅预测）
personnel             → types, effects, modifiers
policy                → types, effects
military              → types, effects, modifiers, battle
battle                → types, modifiers（纯函数）
diplomacy             → types, effects, modifiers
events                → types, effects
commands              → 上述领域模块
turn                  → commands + 上述领域模块
ai                    → commands, selectors
selectors             → 上述领域模块（只读）
save                  → types
```

**四条规则**

1. `modifiers` 是唯一允许“知道所有修正来源”的模块；新增天气/道具只改这里。
2. `weather` / `items` 不允许 import `modifiers` 或领域模块，避免反向依赖。
3. 领域模块不允许 import `commands` / `turn` / `ai`，避免循环。
4. 扩展系统不允许被 `city` / `personnel` / `military` 直接 import；它们只通过 `modifiers` 与 `effects` 生效。

> `modifiers` 读取 `policies` 状态与 `policies.json` 定义，但不 import `policy.ts` 的业务函数，避免把“政策推进”带进修正层。

---

## 6. 回合流水线（固定顺序）

一次完整回合 = **玩家操作阶段** + **`turn.end` 结算阶段**。时间只在 `turn.end` 内推进一次。

### 6.1 玩家操作阶段

1. UI 展示上回合 `turn.end` 产生的天气、事件、战报。
2. 玩家发命令：内政、政策、人事、军事、外交。
3. 即时命令（开发、征兵、任命、政策颁布）立即 `effects.apply`。
4. 行军、运粮进入队列，不立即改地图位置。
5. 玩家点“结束回合”，进入结算阶段。

### 6.2 `turn.end` 结算阶段

| 顺序 | 步骤 | 模块 | 说明 |
| --- | --- | --- | --- |
| 命令 | 主要校验 | 主要效果 | 时机 |
| --- | --- | --- | --- |
| 1 | `ai.runAll` | `ai` | 按 `turnOrder`：先算历史锚点 active/broken 与权重，再做战略评估；AI 生成并执行命令，只走 `commands`，使用确定性预算。**当前实现为 `turn.end` 内的 `runAiFactions`** |
| 2 | `military.resolveMovement` | `military` | 玩家 + AI 军队，按 `armyId` 排序。**`moveSpeed` 尚未消费**：ETA 以跳数计月，无月内速度概念（见 `PROGRESS.md` §6.53）；天气系统亦未实现 |
| 3 | `battle.resolve` | `battle` | 到达点战斗；返回报告，不落盘 |
| 4 | `city.resolveSiege` | `city` | 围城、城防、城池易主 |
| 5 | `economy.settle` | `economy` | 粮产、粮耗、金收、人口、民心、治安、建设完成 |
| 6 | `policy.advance` | `policy` | 进度、月耗、欠费暂停 |
| 7 | `personnel.settle` | `personnel` | 忠诚、俸禄、闲置、出走/叛变 |
| 8 | `diplomacy.tick` | `diplomacy` | 条约到期、关系衰减 |
| 9 | `items.tick` | `items` | 耐久/到期（MVP 空实现） |
| 10 | `victory.check` | `turn` | 统一/失败判定 |
| 11 | `date.advance` | `turn` | 月份 +1，季节切换 |
| 12 | `weather.advance` | `weather` | 新月份天气（MVP 全晴） |
| 13 | `events.due` + `events.roll` | `events` | 到期事件、外交答复、历史/随机事件 |
| 14 | `save.autosave` | 应用层 | 写入自动存档；不在 core 内 |

结算完成后，UI 展示新月份、天气、事件/战报，进入下一玩家操作阶段。

**顺序约束**

- AI 在移动前行动，AI 当月的出兵/内政与玩家同月生效。
- 天气在移动与经济前已确定，所以“暴雨减速/减产”对本月有效。
- 经济在政策前结算，政策月耗从当月收入扣。
- 忠诚在政策/经济后结算，避免同月反复变化。
- 事件在日期与天气推进后触发，天气灾害能引用新天气。
- 任何顺序调整必须更新本文，并重跑固定种子回归。

### 6.3 扩展槽位

新系统只能插入下表槽位，不能插队：

| 槽位 | 适合插入 | 不允许 |
| --- | --- | --- |
| `afterAI` | 势力级被动、全局事件前置 | 修改经济公式 |
| `beforeMovement` | 天气、道路、关隘 | 直接改军团位置 |
| `beforeEconomy` | 税收、灾害、商路 | 改忠诚 |
| `afterEconomy` | 政策、建设、粮价 | 改战斗结果 |
| `afterPersonnel` | 道具耐久、忠诚被动 | 改日期 |
| `afterEvents` | 成就、统计、图鉴解锁 | 改已结算数值 |

**为什么不用“模块自己订阅、谁先谁后随机”**

- SLG 的结算顺序直接影响平衡（先扣粮还是先征兵，结果不同）。
- 固定流水线可测试、可回放、可向玩家解释。
- 扩展系统只能插入预留槽位，不能改变既有顺序。

---

## 7. 关键交互场景

### 7.1 城池开发

```
点击“开垦”
 → commands.can(city.develop)
   → city.validate：归属、本月未执行、金足够、执行人可用
   → modifiers.collect(city)：政策/天气/太守/地形
   → economy.forecast：预计农业 +X、金 −200
 → UI 预览弹窗
 → 确认
 → commands.execute
   → city.develop 计算 Effect[]
   → effects.apply
   → DomainEvent: city.developed
 → UI toast + 数字浮动 + 日志
```

**评审点**：预览与结算必须共用 `forecast` 与 `modifiers.collect`，不能各写一套。

### 7.2 出征与战斗

```
军团编成
 → military.createArmy：校验统率上限、粮草、武将归属
 → 生成 Army

点“出征”
 → military.march：校验相邻、粮草、行动状态
 → 目标进入行军队列

结束回合
 → military.resolveMovement：按 armyId 排序到达
 → battle.resolve
   → modifiers.collect(army)：天气/地形/道具/阵法/战法
   → 计算双方战力、伤亡、士气
   → 返回 BattleReport（纯函数，不落盘）
 → military.applyBattleResult：Effect[] 落盘
 → personnel.rollCaptures：俘获
 → city.capture：城池易主
 → DomainEvent: battle.finished / city.captured
 → UI 战报
```

**评审点**：`battle` 不接触 `GameState`，只接收只读快照；否则无法做战前预估与回放。

### 7.3 招募与赏赐

```
招募在野武将
 → personnel.recruit：礼金、声望、相性、君主魅力
 → modifiers.collect(faction)：政策/道具/事件
 → 成功率判定
 → Effect: officer.join / resource −gold
 → DomainEvent: officer.recruited

赏赐道具
 → personnel.reward(item)
 → items.checkOwner
 → effects.apply: loyalty +N, item.remove
 → DomainEvent: item.used
```

**评审点**：道具不直接改忠诚，走 `effects`；招募成功率受 `recruitChance` 修正，不写死。

### 7.4 外交答复

```
玩家派使者
 → diplomacy.action
 → 校验关系/金钱/条约
 → 生成 ScheduledEvent（次月）
 → 结束回合
 → events.due 处理
 → diplomacy.resolveReply：接受/拒绝
 → Effect: relation +N / treaty.add
 → DomainEvent: diplomacy.replied
 → UI 事件弹窗
```

### 7.5 天气变化

```
结束回合 → date.advance → weather.advance
 → 对每个区域按季节权重抽天气
 → 写入 weatherByRegion
 → DomainEvent: weather.changed
 → 下回合 UI：地图图层、背景图 key、修正详情

下回合结算
 → city/economy/military/battle 调 modifiers.collect
 → 自动带上 weather 修正
```

**评审点**：天气只写 `weatherByRegion` 与 modifier，不直接改城市/军团。

### 7.6 事件选项

```
events.roll → 条件满足 → 弹窗
 → 玩家点选项 → 高亮 + 后果预览
 → 确认
 → commands.execute(event.choose)
 → events.applyChoice 生成 Effect[]
 → effects.apply
 → DomainEvent
```

---

## 8. 扩展一：天气系统

### 8.1 目标

天气是**区域级、按月变化、通过 modifier 影响多系统**的横切系统；不直接改任何领域状态。

### 8.2 状态与数据

```ts
interface WeatherState {
  regionId: string;
  weatherId: string;
  startedAt: GameDate;
  endsAt: GameDate;
  severity: 1 | 2 | 3;
}

interface WeatherDef {
  id: string;
  name: string;
  seasons: Season[];
  weight: number;
  durationMonths: [number, number];
  modifiers: ModifierTemplate[];
  eventTriggers: string[];
  backgroundKey: string;
}
```

`GameState` 增加：

```ts
weatherByRegion: Record<string, WeatherState>;
```

`City` 增加：

```ts
regionId: string;
```

**区域划分**：关中、河北、河南、江淮、陇右、巴蜀、辽东，共 7 个区域；40 城每城归属一个区域。

### 8.3 模块接口

```ts
// core/weather.ts
function advance(state: GameState, ctx: CommandContext): GameState;
function current(state: GameState, regionId: string): WeatherState;
function collectModifiers(state: GameState, scope: ModifierScope): Modifier[];
function forecastNext(state: GameState, regionId: string): WeatherForecast; // 仅给“观星”类特技
```

- `advance`：季节切换时按权重抽取；非换季只递减持续时间。
- 随机数使用独立的 `rng.fork('weather')`，不影响战斗随机流。
- `fork` 必须把 seed、counter、label 一起哈希，不能每次返回同一序列，否则每月天气会重复。
- 天气定义放 `web/public/data/weather.json`。

### 8.4 影响矩阵

| 模块 | 影响方式 | 具体例子 |
| --- | --- | --- |
| `economy` | `foodProduction` / `goldIncome` | 暴雨粮产 ×0.85；大旱 ×0.6 |
| `city` | `morale` / `order` | 酷暑民心 −2/月；严寒治安 −1 |
| `military` | `moveSpeed` / `supplyCost` | 大雪移动 ×0.6，粮耗 ×1.2 |

> **状态**：天气系统在 MVP 中**尚未实现**（`state.weatherByRegion` 只有空字段与存档校验）。
> 上表是规划中的接线方式，`moveSpeed` 目前也没有任何消费点。
| `battle` | `armyAttack` / `armyDefense` / `battleMorale` | 大雾远程 −15%；暴雨骑兵 −10% |
| `personnel` | 通过城市民心间接影响忠诚 | 不直接改忠诚 |
| `diplomacy` | 使者行程延迟（可选） | 暴雨答复延后 1 月 |
| `events` | `eventTriggers` | 洪水、蝗灾、雪灾事件 |
| `ai` | 读取天气修正，避开严冬出征 | 冬季胜率低则守城 |
| `selectors` | 地图图层、修正详情 | “洛阳：暴雨，粮产 −15%” |
| UI 背景 | `backgroundKey` | `battle_plain_rain.webp` |

### 8.5 接入步骤（只改扩展点，不改领域模块）

1. 定义 `WeatherDef` 与 JSON。
2. 在 `weather.ts` 实现 `advance` / `collectModifiers`。
3. 在 `GameState` 与 `City` 加字段，写迁移。
4. 在 `turn` 的固定槽位调用 `weather.advance`。
5. 在 `modifiers.collect` 中调用 `weather.collectModifiers` 并合并。
6. 在 `events` 中注册天气灾害触发。
7. UI 增加天气图层与背景 key。
8. 固定种子测试：同一 seed 的天气序列可复现。

### 8.6 天气扩展示例

```json
{
  "id": "heavy_rain",
  "name": "暴雨",
  "seasons": ["summer", "autumn"],
  "weight": 15,
  "durationMonths": [1, 2],
  "modifiers": [
    { "field": "foodProduction", "op": "mul", "value": 0.85, "stacking": "max" },
    { "field": "moveSpeed", "op": "mul", "value": 0.7, "stacking": "max" },
    { "field": "armyAttack", "op": "mul", "value": 0.9, "stacking": "max" }
  ],
  "eventTriggers": ["flood_warning"],
  "backgroundKey": "rain"
}
```

---

## 9. 扩展二：道具系统

### 9.1 目标

道具是**可获取、可持有、可使用、可装备、可赏赐**的实体；效果统一走 `Effect` / `Modifier`，不写特殊逻辑。

### 9.2 数据模型

```ts
interface ItemDef {
  id: string;
  name: string;
  category: 'treasure' | 'weapon' | 'book' | 'medicine' | 'food' | 'horse' | 'seal';
  rarity: 1 | 2 | 3 | 4 | 5;
  stackable: boolean;
  maxStack: number;
  effects: EffectTemplate[];
  giftValue: number;
  tags: string[];
  description: string;
}

interface ItemStack {
  itemId: string;
  qty: number;
}

type EquipmentSlot = 'weapon' | 'horse' | 'treasure' | 'book';

interface Equipment {
  officerId: string;
  weapon?: string;
  horse?: string;
  treasure?: string;
  book?: string;
}
```

`GameState` 增加：

```ts
inventories: Record<string, ItemStack[]>;   // factionId -> 仓库
equipment: Record<string, Equipment>;       // officerId -> 装备
```

模块接口：

```ts
// core/items.ts
function use(state: GameState, itemId: string, target: TargetRef, ctx: CommandContext): CommandResult;
function equip(state: GameState, officerId: string, itemId: string, slot: EquipmentSlot, ctx: CommandContext): CommandResult;
function unequip(state: GameState, officerId: string, slot: EquipmentSlot, ctx: CommandContext): CommandResult;
function collectModifiers(state: GameState, scope: ModifierScope): Modifier[];
function tick(state: GameState, ctx: CommandContext): GameState;
```

### 9.3 效果类型

| 道具类型 | 效果 | 走哪条通道 |
| --- | --- | --- |
| 武器 | 武力 +N、突击伤害 +10% | `modifier.add`（装备期间持续） |
| 兵书 | 智力 +N、战法次数 +1 | `modifier.add`（装备期间持续） |
| 宝物 | 魅力 +N、招募成功率 +5% | `modifier.add`（持有/装备期间） |
| 药品 | 恢复伤兵/士气 | `stat`（即时，用后消耗） |
| 粮草 | 立即补粮 | `resource`（即时，用后消耗） |
| 印信 | 声望 +N、正统 +N | `modifier.add`（持有期间） |
| 礼物 | 忠诚 +N、关系 +N | `loyalty` / `relation`（即时，送出后消耗） |

### 9.4 获取与消耗

| 来源 | 接口 | 说明 |
| --- | --- | --- |
| 战斗缴获 | `battle.report.loot` | 胜方获得 |
| 城池搜索 | `city.search` | 每月一次，概率出道具 |
| 事件奖励 | `Effect: item.add` | 历史/随机事件 |
| 外交贡品 | `diplomacy.action` | 送礼/称臣 |
| 赏赐消耗 | `personnel.reward` | 转忠诚 |
| 装备 | `personnel.equip` | 占用槽位 |
| 使用 | `items.use` | 消耗品 |

### 9.5 影响矩阵

| 模块 | 交互 |
| --- | --- |
| `city` | 仓库、搜索、缴获 |
| `personnel` | 赏赐、装备、忠诚、招募 |
| `military` | 武器/马匹加成、粮草补给 |
| `diplomacy` | 礼物、贡品、关系 |
| `events` | 奖励、条件、消耗 |
| `battle` | 通过 modifier 影响战力 |
| `ai` | 评估赏赐/装备优先级 |
| `save` | 背包与装备持久化 |

### 9.6 接入步骤

1. 定义 `ItemDef` 与 JSON。
2. 在 `GameState` 加 `inventories` / `equipment`，写迁移。
3. 在 `modifiers.collect` 中调用 `items.collectModifiers` 并合并。
4. 在 `effects` 中实现 `item.add` / `item.remove` / `equipment.set`。
5. 在 `items.ts` 实现 `use` / `equip` / `unequip`，装备变更通过 `equipment.set` 落盘。
6. 战斗缴获、城池搜索、事件奖励接入。
7. UI 增加背包、装备槽、赏赐选择。
8. 测试：装备后战力变化可解释、消耗后库存正确。

### 9.7 道具 JSON 示例

```json
{
  "id": "green_dragon_blade",
  "name": "青龙偃月刀",
  "category": "weapon",
  "rarity": 5,
  "stackable": false,
  "maxStack": 1,
  "effects": [
    { "kind": "stat", "target": "holder", "stat": "might", "op": "add", "value": 5 }
  ],
  "giftValue": 800,
  "tags": ["weapon", "famous"],
  "description": "传闻中的重刀，非力大者不能舞。"
}
```

---

## 10. 表现层预留：背景图路径

背景图不进入后台状态，由 UI 根据场景/地形/天气派生。先约定路径与 manifest，后续直接放图即可。

### 10.1 目录

```
web/public/backgrounds/
├── manifest.json
├── main/
│   ├── main_default.webp
│   ├── main_spring.webp
│   ├── main_summer.webp
│   ├── main_autumn.webp
│   └── main_winter.webp
├── city/
│   ├── city_plain.webp
│   ├── city_hill.webp
│   ├── city_mountain.webp
│   ├── city_river.webp
│   ├── city_pass.webp
│   └── city_desert.webp
├── battle/
│   ├── battle_plain_clear.webp
│   ├── battle_plain_rain.webp
│   ├── battle_plain_snow.webp
│   └── battle_default.webp
├── event/
│   └── event_default.webp
├── diplomacy/
│   └── diplomacy_default.webp
└── ending/
    └── ending_default.webp
```

### 10.2 manifest

```json
{
  "version": 1,
  "default": "main/main_default.webp",
  "scenes": {
    "main": {
      "default": "main/main_default.webp",
      "bySeason": {
        "spring": "main/main_spring.webp",
        "summer": "main/main_summer.webp",
        "autumn": "main/main_autumn.webp",
        "winter": "main/main_winter.webp"
      }
    },
    "city": {
      "default": "city/city_plain.webp",
      "byTerrain": {
        "plain": "city/city_plain.webp",
        "hill": "city/city_hill.webp",
        "mountain": "city/city_mountain.webp",
        "river": "city/city_river.webp",
        "pass": "city/city_pass.webp",
        "desert": "city/city_desert.webp"
      }
    },
    "battle": {
      "default": "battle/battle_default.webp",
      "byTerrainWeather": {
        "plain_clear": "battle/battle_plain_clear.webp",
        "plain_rain": "battle/battle_plain_rain.webp",
        "plain_snow": "battle/battle_plain_snow.webp"
      }
    },
    "event": { "default": "event/event_default.webp" },
    "diplomacy": { "default": "diplomacy/diplomacy_default.webp" },
    "ending": { "default": "ending/ending_default.webp" }
  },
  "fallback": "linear-gradient(180deg, #171512 0%, #2a231b 100%)"
}
```

manifest 中的路径相对于 `/backgrounds/`；组件解析时用 `import.meta.env.BASE_URL` 拼接，禁止写死绝对域名。

### 10.3 解析规则

```ts
type BackgroundScene = 'main' | 'city' | 'battle' | 'event' | 'diplomacy' | 'ending';

interface BackgroundContext {
  season?: Season;
  terrain?: Terrain;
  weather?: string;
  eventId?: string;
  endingId?: string;
}

function resolveBackground(scene: BackgroundScene, ctx: BackgroundContext): { url?: string; fallback: string };
```

优先级（P6-01 起按字段顺序，`web/src/app/background/resolveBackground.ts` 与之一一对应）：

1. 精确 key：`byEvent[eventId]` / `byEnding[endingId]`；
2. 组合 key：`byTerrainWeather[`${terrain}_${weather}`]`（仅 `battle`）；
3. 分类 key：`bySeason[season]`（`main`）/ `byTerrain[terrain]`（`city`）；
4. 场景默认：`scenes[scene].default`；
5. 全局默认：`manifest.default`；
6. 无可用路径：不渲染图片，露出 `body` 的 CSS 渐变（`manifest.fallback` 只作为解析函数的返回字符串，供测试锁定）。

单图加载失败时把该路径记入 `skip` 后从第 1 步重试，因此坏图不会钉死在某条链上。

### 10.4 规格

| 项目 | 规范 |
| --- | --- |
| 尺寸 | 1920×1080，16:9 |
| 格式 | WebP，质量 80 |
| 单张 | ≤ 300KB |
| 安全区 | 中央 60% 不被 UI 遮挡；文字区加 35% 黑色遮罩 |
| 预加载 | 只预取当前场景；`city` 例外：进局后空闲预取全部已发布地形图（P6-01，6 张合计约 1.2MB，本机分发） |
| 缓存头 | `/backgrounds/*` 走宿主 no-cache 分支（`no-cache, must-revalidate` + ETag），文件名稳定、无内容 hash，不能进 `/assets/` 的一年 `immutable` |
| 缺失 | 不报错，回落渐变；控制台一条 debug 日志 |
| 版权 | 登记写入 `web/public/backgrounds/CREDITS.md`（随包发布），字段与立绘同一套：模型、prompt、日期、生成者、授权 |

**P6-01 已落地代码层与 P2 资产**：`web/src/app/background/`（schema / 解析 / URL / provider / 组件）、`web/public/backgrounds/manifest.json`、`scripts/optimize-backgrounds.mjs`。六场景均已挂载：`main`（按最近存档季节）、`city`（选中城池地形）、`battle`（战报城市地形 + 固定 clear 天气）、`event` / `diplomacy` / `ending` 默认图。战报天气模块尚未落地，battle 非平原或非 clear 组合会回落 `battle_default`。2026-11-06 P2 第二轮已重绘 `plain` / `hill` / `mountain` / `river` 四张城池图，路径不变，旧存档自动生效。

---

## 11. 后台必须实现的代码清单

### 11.1 按优先级

| 优先级 | 模块 | MVP 代码 | 阶段 | 验收 |
| --- | --- | --- | --- | --- |
| P0 | `types` / `rng` / `state` | 完整 | P1 | 同 seed 初始化一致 |
| P0 | `effects` / `modifiers` | 完整框架 | P1 | 效果可解释、可排序 |
| P0 | `commands` | 完整 | P1 | 非法命令不改状态 |
| P0 | `turn` | 完整流水线 | P1 | 12 个月稳定 |
| P1 | `economy` / `city` | 完整 | P1–P2 | 预览=结算 |
| P1 | `personnel` / `policy` | 完整 | P2 | 忠诚可拆解、政策可推进 |
| P1 | `military` / `battle` | 完整 | P2 | 战斗纯函数、可预估 |
| P1 | `diplomacy` / `events` | 完整 | P2 | 答复/事件可延迟 |
| P1 | `ai` | 完整 | P2 | 只发命令、不越权 |
| P2 | `selectors` / `save` / `log` | 完整 | P1–P2 | UI 无重复公式、存档可迁移 |
| P2 | `weather` | 类型 + 空实现 | P2 | 字段可存档、modifier 接口存在 |
| P2 | `items` | 类型 + 空实现 | P2 | 背包字段可存档、effect 接口存在 |
| P3 | `weather` 完整 | 后续 | M3 | 天气影响可解释 |
| P3 | `items` 完整 | 后续 | M3 | 道具效果可解释 |

### 11.2 代码目录

```
web/src/core/
├── types.ts
├── rng.ts
├── effects.ts
├── modifiers.ts
├── commands/
│   ├── index.ts
│   ├── city.ts
│   ├── personnel.ts
│   ├── policy.ts
│   ├── military.ts
│   ├── diplomacy.ts
│   ├── event.ts
│   └── turn.ts
├── state.ts
├── turn.ts
├── economy.ts
├── city.ts
├── personnel.ts
├── policy.ts
├── military.ts
├── battle.ts
├── diplomacy.ts
├── events.ts
├── weather.ts          # MVP 接口 + 空实现
├── items.ts            # MVP 接口 + 空实现
├── ai/
│   ├── index.ts
│   ├── strategy.ts
│   └── operations.ts
├── selectors/
│   ├── index.ts
│   ├── city.ts
│   ├── army.ts
│   ├── officer.ts
│   ├── policy.ts
│   └── diplomacy.ts
├── save.ts
└── log.ts
```

---

## 12. 交互契约测试

| 测试 | 覆盖 | 断言 |
| --- | --- | --- |
| 命令契约 | 每个 `Command` | 非法输入返回正确错误码，状态不变 |
| 效果契约 | 每个 `Effect.kind` | 目标缺失、数值越界、重复应用 |
| 修正契约 | `add`/`mul`/`max`/`unique` | 聚合顺序固定、结果可解释 |
| 回合契约 | 12 个月 | 顺序固定、无负数、无 NaN |
| 天气契约 | 固定 seed 24 个月 | 天气序列可复现、修正生效 |
| 道具契约 | 装备/赏赐/消耗 | 库存、忠诚、战力变化一致 |
| 战斗契约 | 固定 seed 100 场 | 预估与结算同源、俘获合法 |
| 存档契约 | v1 → 当前 | 缺字段有默认值、未知 ID 不崩溃 |
| 回放契约 | 100 回合命令日志 | 状态哈希一致 |

**黄金场景（必须手写）**

1. 617 正月，唐，5 城，12 个月经济不崩。
2. 暴雨月，骑兵攻城，移动/战力修正正确。
3. 政策 + 天气 + 太守特性叠加，粮产可逐项解释。
4. 赏赐宝物后忠诚 +N，库存 −1。
5. 外交答复次月到达，条约到期自动失效。
6. 读档后继续 10 回合，与不读档结果一致。

---

## 13. 新增系统的评审清单

任何新系统（天气、道具、成就、商路、科技）接入前，必须回答：

1. **状态**：新增哪些 `GameState` 字段？默认值是什么？旧档如何迁移？
2. **命令**：玩家/AI 通过哪个 `Command` 操作？校验失败返回哪个错误码？
3. **效果**：修改状态用哪些 `Effect`？是否新增 `kind`？
4. **修正**：持续影响用哪些 `ModifierField`？scope 是什么？叠加规则是什么？
5. **回合**：在流水线哪个固定槽位执行？为什么不能插队？
6. **事件**：产生哪些 `DomainEvent`？是否需要 `ScheduledEvent`？
7. **AI**：AI 如何读取和利用？会不会产生非法命令？
8. **UI**：通过哪些 `selectors` 展示？预览与结算是否同源？
9. **存档**：新增字段如何序列化、迁移、容错？
10. **测试**：固定 seed 下如何验证可复现？

**评审否决项**

- 直接改其他模块字段。
- 在 UI 里写规则公式。
- 用 `Math.random()`。
- 新增系统导致 `core` 出现循环依赖。
- 无法用一句话解释“这个数值为什么变”。

---

## 14. 风险与决策

| 风险 | 表现 | 应对 |
| --- | --- | --- |
| 修正爆炸 | 同一字段十几个来源，玩家看不懂 | `Modifier` 必须带 source；UI 展示来源；上限与去重 |
| 顺序依赖 | 改一行结算顺序，平衡全变 | 固定流水线 + 黄金场景 + 状态哈希 |
| 模块循环依赖 | `city` 调 `personnel`，`personnel` 又调 `city` | 领域模块只通过 `effects`/`modifiers`/`commands` 交互 |
| 天气变成上帝模块 | 天气直接扣粮、改士气、杀武将 | 只产出 modifier 与 scheduled event |
| 道具变成特判集合 | 每个道具一个 `if` | 道具只描述 `EffectTemplate` |
| 存档膨胀 | 每个系统都往根上加字段 | 按领域分组；可选字段带默认值；版本迁移 |
| 扩展破坏旧档 | 新字段必填 | 所有新字段 optional + `migrate` 补默认 |
| UI 与规则漂移 | 预览 +100，结算 +80 | 预览和结算共用 `selectors` / `forecast` |

**已定决策**

1. 规则层用 TypeScript，不用 C++ 重写；C++ 只做宿主。
2. 玩家与 AI 共用 `Command`。
3. 所有状态变更走 `Effect`。
4. 所有持续影响走 `Modifier`。
5. 天气/道具在 MVP 只留接口与存档字段，不投入内容。
6. 背景图只约定路径与 manifest，MVP 不放图。
