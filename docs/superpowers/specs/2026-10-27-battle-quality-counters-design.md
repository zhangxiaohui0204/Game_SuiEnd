# 战斗质量/兵种克制/三阶段结算设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-27 |
| 状态 | 已批准；P4-04a 核心已实施（部分边界见第 17 节） |
| 对应任务 | P4-04a 战斗判定重构（后续拆实施计划） |
| 影响范围 | 战斗、军团、城池驻军、AI 战前评估、战报、存档、模拟器 |
| 不在本次范围 | 领地经济上限、官员编制、兵役池、完整逐回合战斗 |

## 1. 已确认决策

| 决策 | 选择 |
| --- | --- |
| 士兵质量粒度 | A：全军统一的新卒/劲旅/猛士数量分布 |
| 战斗流程 | B：一次出征、内部三阶段消耗战 |
| 城破判定 | 阈值 + 最终概率 |
| 默认参数 | 按本 spec 第 3 节；全部来自 `balance.json` |

## 2. 数据模型

### 2.1 QualityMix

```ts
interface QualityMix {
  rookie: number; // 新卒
  veteran: number; // 劲旅
  elite: number; // 猛士
}
```

不变式：

```text
rookie >= 0
veteran >= 0
elite >= 0
rookie + veteran + elite === 总兵力
```

### 2.2 Army

`Army` 新增：

```ts
quality: QualityMix;
```

- 编成时从城池驻军按比例抽取；
- 行军、伤亡、撤退、解散、并军都同步维护；
- 旧档迁移默认全部为 `veteran`，避免旧档战力突变。

### 2.3 City 驻军

数据 JSON 仍保留：

```ts
garrison: number; // 总驻军
```

`GameState` 使用扩展类型：

```ts
interface CityState extends City {
  garrisonMix: TroopMix;       // 步/骑/弓/水
  garrisonQuality: QualityMix; // 新卒/劲旅/猛士
}
```

`initGame` / 读档时归一化：

- `garrisonMix` 总和必须等于 `garrison`；
- `garrisonQuality` 总和必须等于 `garrison`；
- 旧档/缺省值：按地形默认兵种构成，质量全部 `veteran`；
- 新征兵默认 `rookie`。

这样不要求改 40 城 JSON，但 `GameState` 内所有城池都有完整驻军构成。

### 2.4 质量与训练的区别

| 概念 | 含义 | 影响 |
| --- | --- | --- |
| 质量 | 士兵经验等级 | 直接乘战力 |
| 训练 | 阵法熟练、装备、协同 | 独立乘战力 |

不能把两者合成一个字段，否则“精锐新兵”和“久训弱旅”无法区分。

## 3. 可配置参数

全部放在 `web/public/data/balance.json`，代码不得写死。

### 3.1 combat.quality

```json
"quality": {
  "rookie": 0.85,
  "veteran": 1.0,
  "elite": 1.2
}
```

### 3.2 combat.counter

```json
"counter": {
  "advantage": 1.2,
  "disadvantage": 0.85
}
```

克制循环：**骑克弓、弓克步、步克骑**；水军按地形单独处理。

### 3.3 combat.aptitude

```json
"aptitude": {
  "S": 1.1,
  "A": 1.05,
  "B": 1.0,
  "C": 0.9
}
```

### 3.4 combat.stage

```json
"stage": {
  "rounds": 3,
  "lossSlope": 0.08,
  "lossExponent": 1.3,
  "lossMin": 0.03,
  "lossMax": 0.35,
  "moraleLossBase": 3,
  "moraleLossPerCasualty": 10,
  "moraleGain": 1
}
```

### 3.5 combat.break / capture

```json
"break": {
  "morale": 30,
  "defenderTroopRatio": 0.2,
  "attackerTroopRatio": 0.3
},
"capture": {
  "minChance": 0.6,
  "maxChance": 0.9,
  "powerWeight": 0.2,
  "moraleWeight": 0.2,
  "defenseWeight": 0.15
}
```

### 3.6 combat.cityDefenseDivisor

```json
"cityDefenseDivisor": 100
```

替换当前硬编码的 `80` 城防除数；保留 `siegeDefenseDivisor` 专用于围城削弱。

### 3.7 combat.terrain

按地形配置兵种系数与守城系数：

```json
"terrain": {
  "plain":   { "infantry": 1.0, "cavalry": 1.1, "archer": 0.95, "navy": 0.3, "defense": 1.0 },
  "river":   { "infantry": 0.9, "cavalry": 0.8, "archer": 1.0, "navy": 1.2, "defense": 0.95 },
  "hill":    { "infantry": 1.0, "cavalry": 0.9, "archer": 1.1, "navy": 0.3, "defense": 1.05 },
  "mountain":{ "infantry": 1.0, "cavalry": 0.75,"archer": 1.1, "navy": 0.2, "defense": 1.15 },
  "pass":    { "infantry": 1.05,"cavalry": 0.7, "archer": 1.15,"navy": 0.1, "defense": 1.25 },
  "desert":  { "infantry": 0.9, "cavalry": 1.2, "archer": 0.9, "navy": 0.1, "defense": 0.95 }
}
```

### 3.8 初始与征兵兵种构成

旧档和新城的 `garrisonMix` 需要确定性默认值，不能按 `Math.random` 生成。  
默认值放在 `combat.terrain.<terrain>.initialMix` 与 `combat.terrain.<terrain>.recruitMix`，两者采用下表：

| 地形 | 步兵 | 骑兵 | 弓兵 | 水军 |
| --- | ---: | ---: | ---: | ---: |
| 平原 | 60% | 25% | 15% | 0% |
| 河网 | 45% | 10% | 25% | 20% |
| 丘陵 | 50% | 10% | 35% | 5% |
| 山地 | 50% | 5% | 45% | 0% |
| 关隘 | 55% | 0% | 45% | 0% |
| 荒漠 | 40% | 40% | 20% | 0% |

- 初始驻军按 `initialMix` 分配，余数补步兵；
- 征兵按 `recruitMix` 分配，余数补步兵；
- 分配必须精确等于本次新增兵数；
- 旧档归一化使用同一张表，保证固定种子可复现。

### 3.9 征兵与练兵质量

`cityAction.actions.recruit` 新增：

```json
"recruitQuality": "rookie"
```

`cityAction.actions.drill` 新增：

```json
"qualityUpgrade": {
  "veteranAtTraining": 60,
  "veteranShare": 0.1,
  "eliteAtTraining": 85,
  "eliteShare": 0.05
}
```

含义：

- 征兵新增士兵全部为新卒；
- 练兵在训练度达到阈值后，把一部分新卒转为劲旅；
- 更高训练度再把一部分劲旅转为猛士；
- 转换比例按当前数量计算，向上取整但不超过可用数量。

## 4. 三阶段战斗

### 4.1 有效兵力

```text
qualityFactor =
  (新卒×0.85 + 劲旅×1.0 + 猛士×1.2) / 总兵力

mixFactor =
  Σ 兵种占比
  × 兵种地形系数
  × 兵种适性系数
  × 兵种克制系数

effectiveTroops = 总兵力 × qualityFactor × mixFactor
```

克制系数按双方构成加权：

```text
兵种克制系数 =
  1
  + advantage × 敌方被克兵种占比
  - (1 - disadvantage) × 敌方克制兵种占比
```

限制在 `0.6–1.4`。

### 4.2 接战战力

```text
攻方战力 =
  effectiveTroops^0.9
  × (0.5 + 统率/100)
  × (1 + 武力/500)
  × 阵法攻击
  × 战法攻击
  × (0.6 + 训练/200)
  × (0.5 + 士气/150)
  × 随机(0.95–1.05)

守方战力 =
  effectiveTroops^0.9
  × (0.5 + 统率/100)
  × (1 + 智力/1000)
  × 阵法防御
  × (1 + 城防/cityDefenseDivisor)
  × 地形防御
  × (0.6 + 训练/200)
  × (0.5 + 士气/150)
  × 围城削弱
```

参数：

- `统率`：主将统率；无主将时守方按 50 兜底；
- `武力`：只对攻方加成，体现突击；
- `智力`：守方战法/识破，权重低于统率；
- `政治`、`魅力`：不直接进战力，分别进入补给/占领恢复与士气/招降；
- 兵种适性取主将，无则 B；
- 城防除数、地形防御来自配置。

### 4.3 消耗阶段

内部固定 `rounds = 3` 回合，每回合：

```text
lossRatio = clamp(
  lossSlope × (敌方当前战力 / 己方当前战力)^lossExponent,
  lossMin,
  lossMax
)
```

双方同时结算伤亡：

- 伤亡按总兵力比例分配，并同步缩放 `troops`、`quality`；
- 战力低的一方士气下降：

```text
moraleLoss = moraleLossBase + moraleLossPerCasualty × 本回合伤亡率
```

- 战力高的一方士气恢复 `moraleGain`；
- 士气限制 0–100；
- 单挑、战法在对应回合触发；
- 任一方达到崩溃阈值时提前结束消耗。

### 4.4 决胜阶段

崩溃条件：

```text
守方崩溃：
  士气 <= break.morale
  或 守军 <= 初始守军 × break.defenderTroopRatio

攻方崩溃：
  士气 <= break.morale
  或 兵力 <= 初始兵力 × break.attackerTroopRatio
```

判定顺序：

| 条件 | 结果 |
| --- | --- |
| 攻方崩溃 | 攻方撤退；退路断则溃散 |
| 守方崩溃且攻方未崩溃 | 进入城破概率判定 |
| 双方都崩溃 | 攻方撤退，守方惨胜 |
| 双方都未崩溃 | 按军令围城或退回 |

城破概率：

```text
captureChance =
  clamp(
    capture.minChance,
    capture.maxChance,
    0.5
      + capture.powerWeight × (攻方战力/守方战力 - 1)
      + capture.moraleWeight × (1 - 守方士气/100)
      - capture.defenseWeight × (城防/cityDefenseDivisor)
  )
```

- 使用独立 `battle.capture.<battleId>` RNG；
- 概率成功：城池易主；
- 概率失败：守方保留城池，攻方撤退或按 `siegeOnFailure` 围城；
- 战报必须显示 `captureChance` 与实际 `captureRoll`。

## 5. 撤退、围城与占领

### 5.1 撤退

- 攻方崩溃：残军回出发城；
- 出发城已失：军团溃散；
- 守方崩溃但城破失败：守方保留城池，攻方按军令撤退/围城；
- 不允许 0 兵力军团继续存在。

### 5.2 围城

- `siegeOnFailure` 且攻方未崩溃、粮草 > 0 时可围城；
- 围城等级只影响守方防御，不替代粮尽/受降判定；
- 围城期间每月消耗双方粮草/士气；
- 守军崩溃或粮尽时进入受降，不再反复发动必败战斗；
- 围城等级达到 `siegeMaxLevel` 仍不能自动无条件破城，但显著提高城破概率。

### 5.3 占领收尾

`applyCapture` 必须同时处理：

- 城池 `factionId`、`governorId`；
- `garrison` / `garrisonMix` / `garrisonQuality` 同步为攻方残军；
- 未俘获守方武将：
  - 优先迁往同势力其他城；
  - 无城可迁则转为在野/俘虏，不能留在敌城；
- 势力无城时清理势力记录、军团、关系、条约；
- `assertValid` 增加：
  - 武将 `cityId` 与 `factionId` 一致性；
  - 驻军构成/质量数量与总驻军一致。

## 6. 兵种克制细节

### 6.1 克制表

| 我方 | 克制 | 被克 |
| --- | --- | --- |
| 骑兵 | 弓兵 | 步兵 |
| 弓兵 | 步兵 | 骑兵 |
| 步兵 | 骑兵 | 弓兵 |
| 水军 | 无 | 无（按地形） |

### 6.2 混合军

- 不用“主兵种”一票决定；
- 按双方各兵种占比加权；
- 单一兵种会被克制，混合军更稳定；
- 水军只在河网/水战参与强势判定，内陆大幅削弱。

### 6.3 地形

使用 `combat.terrain` 配置；地形只修正对应兵种与守城，不直接给整军一个无条件大系数。

## 7. 武将属性

| 属性 | 作用 | 不做什么 |
| --- | --- | --- |
| 统率 | 带兵上限、基础战力、阵型稳定 | 不单独决定胜负 |
| 武力 | 攻方突击、单挑、俘获 | 不加守城战力 |
| 智力 | 守方战法/识破、降低中计 | 不与统率等权 |
| 政治 | 围城后勤、占领恢复、补给 | 不直接加战力 |
| 魅力 | 士气恢复、征兵、招降 | 不直接加战力 |
| 适性 | 对应兵种系数 | 不改变统率上限 |
| 特性 | 专属效果 | 不替代基础属性 |

## 8. AI 战前条件

AI 出兵前必须计算：

```text
预计攻方战力
预计守方战力
预计城破概率
预计粮耗
城内最低守军
```

新增配置：

```json
"ai": {
  "maxArmiesPerFaction": 3,
  "defaultProfile": {
    "attackThreshold": 0.65
  },
  "factions": {
    "tang": { "attackThreshold": 0.6 },
    "zheng": { "attackThreshold": 0.75 },
    "xia": { "attackThreshold": 0.55 }
  }
}
```

> 实际实现沿用现有 `ai.defaultProfile` / `ai.factions` 覆盖结构；上表数值只是初始默认值。

规则：

- `预计城破概率 < attackThreshold`：不出兵；
- 出兵后城内必须保留 `minGarrison`；
- 兵力不足时优先征兵/练兵/合兵；
- 不再出现“3,000 打 8,000”的必败攻击；
- 允许一势力最多 `maxArmiesPerFaction` 支军团，避免单军团耗尽后无兵可用。

> `maxArmiesPerFaction` 涉及 AI 军团选择和 UI 列表，作为本 spec 的边界条件；若实施时成本过高，可先只做“单军团也必须满足兵力门槛”。

## 9. 战报

`BattleReport` 新增：

```ts
attackerQuality: QualityMix;
defenderQuality: QualityMix;
attackerMix: TroopMix;
defenderMix: TroopMix;
attackerEffectiveTroops: number;
defenderEffectiveTroops: number;
attackerWinChance: number;
captureChance: number;
captureRoll: number;
outcome: 'captured' | 'repelled' | 'siege' | 'retreat';
stages: BattleStageReport[];
```

`BattleStageReport` 至少包含：

```text
round
attackerLosses
defenderLosses
attackerMorale
defenderMorale
note
```

战报 UI 展示：

- 三阶段折叠；
- 兵种构成与克制；
- 质量构成；
- 预计胜率/城破概率；
- 实际抽签结果；
- 撤退/围城/占领结果。

## 10. 存档迁移

- `GameState.version` 从 1 升到 2；
- v1 → v2：
  - `City` 增加 `garrisonMix`：按地形默认比例；
  - `City` 增加 `garrisonQuality`：全部 `veteran`；
  - `Army` 增加 `quality`：全部 `veteran`；
- 新档：新征兵为 `rookie`，城池初始驻军按地形默认构成、质量 `veteran`；
- 存档校验拒绝构成数量与总兵力不一致的档；
- 旧档读入后必须通过 `assertValid`。

## 11. 配置读取与兜底

- 所有新增参数从 `balance.json` 读取；
- schema 对新增字段做范围校验；
- 缺失字段时使用**同一份默认常量**兜底，不允许各模块各写一套；
- 测试用真实 `balance.json`，避免夹具与配置漂移。

## 12. 测试

### 单元测试

- 质量总数必须等于兵力；
- `scaleQuality` 与 `scaleTroops` 同步；
- 同等兵力下，猛士 > 劲旅 > 新卒；
- 骑克弓、弓克步、步克骑；
- 水军河网加成/内陆惩罚；
- 统率、武力、智力、适性分别改变战力；
- 三阶段伤亡/士气/崩溃；
- 阈值 + 概率城破；
- 撤退/围城/占领收尾；
- 旧档 v1 → v2；
- 固定种子可复现。

### 集成/模拟

- 5,000 打 1,000 应稳定攻方胜；
- 3,000 打 8,000 不应出现稳定攻方胜；
- 1000 局模拟：
  - 攻方胜 > 0；
  - 城池易主 > 0；
  - 灭国 > 0；
  - 不再出现“百人残军反复攻城”；
  - 统一率/年限进入可讨论区间。

## 13. 修改范围与工作量

| 模块 | 主要改动 | 预估 |
| --- | --- | --- |
| `types.ts` / `schemas.ts` | QualityMix、CityState、BattleReport 字段 | 1 天 |
| `state.ts` / `save.ts` | 初始化、归一化、v1→v2、校验 | 1–2 天 |
| `battle.ts` | 三阶段、质量、克制、概率 | 2–3 天 |
| `military.ts` | 编成/伤亡/占领/撤退同步 | 1–2 天 |
| `city.ts` | 征兵质量、练兵升级、驻军构成 | 1–2 天 |
| `ai.ts` | 战前评估、门槛、补员/合兵 | 1–2 天 |
| UI（编成/战报/城池） | 质量与克制展示 | 1–2 天 |
| 测试/模拟校准 | 单测、集成、1000 局 | 2–3 天 |
| **合计** |  | **10–16 人日** |

领地经济/官员编制/兵役池是独立下一份 spec，预估 **6–8 人日**。

## 14. 风险

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| 存档 v1→v2 | 旧档可能失效 | 迁移 + 回归测试 |
| 现有战斗测试固定假设 | 大量测试需重写 | 先改规则测试，再改集成 |
| AI 仍不会补员 | 仍可能出现残军 | 本 spec 至少加入征兵门槛/合兵；经济 spec 完成兵役池 |
| 守方兵种构成来源 | 旧档/新城没有 mix | 按地形默认构成归一化 |
| 平衡参数失真 | 1000 局结果剧烈变化 | 全部配置化，用模拟器分批校准 |
| 概率导致体验波动 | 玩家觉得随机不公平 | 面板显示区间；阈值保证基本逻辑 |

## 15. 验收

- 质量、克制、武将属性三组因素都能单独改变同兵力战斗结果；
- 三阶段战报可解释“为什么赢/为什么退”；
- 攻方不会再以 1/10 兵力无限送死；
- 城池可以稳定易主，势力可以被灭；
- 旧档可迁移；
- 1000 局模拟不再出现 0 攻方胜/0 易主/0 灭国；
- 所有新增参数可在 `balance.json` 调整，无需改代码。

## 16. 非目标

- 不做完整逐回合手动战斗；
- 不做 12 池（兵种 × 质量）独立管理；
- 不在本 spec 做领地经济、官员编制、兵役池；
- 不做战场走位、地形格子、实时指挥。

## 17. 实施记录（2026-10-27）

核心已落地：

- `QualityMix` 与 `BattleStageReport`；
- 三阶段消耗、质量系数、兵种克制、地形/适性；
- 阈值 + 概率城破；
- 征兵新卒、练兵质量升级；
- 编成/解散/驻防/占领/战败的质量与兵种同步；
- AI 战前 `captureChance` 门槛与合力出兵；
- 编成质量显示、战报三阶段/城破概率显示；
- 新增质量、克制、三阶段、征兵升级测试。

当前边界：

- `City.garrisonMix/garrisonQuality` 暂时为可选字段，旧档按地形/劲旅推导，不升级存档版本；
- `maxArmiesPerFaction` 尚未实施，AI 仍以单军团为主；
- AI 征兵/补员未接入，留给 P4-04b/P4-05；
- 20 局 × 15 年模拟已出现 63 次攻城，但仍是 0 灭国；说明攻城链路已通，战略推进仍需 P4-05 调整。
