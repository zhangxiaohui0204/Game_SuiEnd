# P2-01 人事与忠诚设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-22 |
| 状态 | 已确认，待实施 |
| 对应任务 | P2-01 人事与忠诚 |
| 影响范围 | `web/src/core`、`web/public/data/balance.json`、`web/src/test/core` |
| 不在本次范围 | P2-02 官职与俸禄、P2-04 战后俘获、P2-05 离间、P3-06 人事面板 |

## 1. 目标与边界

实现人事核心规则：在野招募、赏赐、忠诚月度结算、低忠诚出走/叛变、俘虏招降/释放/处决。
本迭代只做规则层与命令层，不新增 UI 面板；现有武将详情继续通过 `explainLoyalty` 展示分项。

- 月光结算接入 `turn.end`，与现有经济/军事流水线同源。
- 所有随机数来自 `GameState.rng` 的 `personnel` fork，固定种子可复现。
- 所有数值来自 `balance.json`，代码不写死系数。
- 俘虏来源（战后俘获）留给 P2-04；本迭代提供 `takeCaptive` 纯函数与处理命令，测试直接构造俘虏。

## 2. 状态模型

`GameState` 增加 `personnel` 字段：

```ts
interface OfficerCareer {
  idleMonths: number;   // 连续闲置月数，结算时按 idleMonthsMax 钳制
  rewardCount: number;  // 累计赏赐次数，用于忠诚增益递减
  officeId: string | null; // P2-02 使用；P2-01 恒为 null
}

interface Captive {
  officerId: string;
  holderFactionId: string;
  cityId: string;
  originalFactionId: string | null;
  capturedAt: GameDate;
}

interface PersonnelState {
  officers: Record<string, OfficerCareer>;
  captives: Captive[];
}
```

- `initGame` 为所有武将建立 `officers[id] = { idleMonths: 0, rewardCount: 0, officeId: null }`。
- 读取时对缺失的 career 记录使用默认值，避免旧档或新增武将产生空引用。
- 忠诚、势力、所在城仍保存在 `officers[id]` 本体；`personnel` 只保存人事动态状态。
- 选择独立切片的理由：静态武将资料与动态人事状态分离，俘虏需要保存势力/城池/原势力，不能用纯数字 `flags` 表达。

## 3. 存档兼容

不提升 `SaveFile.version`，不改 C++ 宿主。

- `serializeSave` 原样写出 `state.personnel`。
- `deserializeSave` 在 checksum 通过后执行 `normalizePersonnel`：缺少 `personnel` 时补 `{ officers: {}, captives: [] }`，再执行 `assertValid` 与深冻结。
- `validateStateShape` 允许 `personnel` 缺失（旧档），存在时必须通过形状校验；损坏的 `personnel` 仍 fail-closed。
- 旧档首次重新保存后会自动带上完整 `personnel`。

## 4. 命令

所有命令走 `commands.execute`，校验与执行共用 `planXxx`，失败不改变状态。

| 命令 | 参数 | 规则 |
| --- | --- | --- |
| `personnel.recruit` | `officerId, cityId, gold` | 招募在野武将；付款城池须归执行方；同月每将一次 |
| `personnel.reward` | `officerId, cityId` | 赏赐本势力武将；固定扣金；同月每人一次 |
| `personnel.persuade` | `officerId, cityId, gold` | 招降本势力扣留的俘虏；同月每俘一次 |
| `personnel.release` | `officerId` | 释放本势力扣留的俘虏 |
| `personnel.execute` | `officerId` | 处决本势力扣留的俘虏 |

### 4.1 招募

前置校验：

- 目标存在、`alive === true`、`factionId === null`、`cityId !== null`，且不在 `personnel.captives` 中（俘虏需先招降）。
- `cityId` 归 `ctx.actorFactionId`，且 `gold` 为 `[minGold, maxGold]` 内的整数，城池金足够。
- 名望门槛：目标最高五维 ≥ `fameThreshold` 时，势力 `prestige` 必须 ≥ `prestigeGate`，否则 `E_PREREQUISITE`。
- `flags['personnel.attempt.<officerId>'] !== monthStamp`，否则 `E_ALREADY_ACTED`。

成功率：

```
gap = circularGap(officer.affinity, ruler.affinity)   // 0..75
affinityFit = 1 - gap / affinityGapMax
raw = baseChance
    + (ruler.charm / 100) * charmWeight
    + (faction.prestige / 100) * prestigeWeight
    + (gold / maxGold) * goldWeight
    + affinityFit * affinityWeight
chance = clamp(raw, successMin, successMax)
```

- 随机流：`personnel.recruit.<officerId>`。
- 成功： `factionId = 执行方`，`cityId = 付款城池`，忠诚 `clamp(round(45 + affinityFit * 15), 40, 60)`。
- 失败：仍扣金，写日志。
- 成功/失败都写入当月尝试标记，并返回 `officer.recruited` 事件（仅成功）。
- 初始忠诚公式保证“相性极差者即使招到也低忠诚”。

### 4.2 赏赐

前置校验：

- 武将存在、存活、`factionId === 执行方`、不是俘虏。
- 付款城池归执行方，金 ≥ `reward.goldCost`。
- `flags['personnel.rewarded.<officerId>'] !== monthStamp`。

效果：

```
gain = max(minGain, baseGain - rewardCount * decayPerUse)
loyalty = min(100, loyalty + gain)
rewardCount += 1
```

- 扣金固定 `reward.goldCost`，写日志。
- `rewardCount` 累计不清零：同一武将反复赏赐时增益从 12 逐步降到 4，避免无限叠加。

### 4.3 招降俘虏

前置校验：

- 俘虏存在、`holderFactionId === 执行方`。
- 付款城池归执行方，`gold` 在 `[minGold, maxGold]` 内且城池金足够。
- `flags['personnel.persuaded.<officerId>'] !== monthStamp`。

成功率：

```
gap = circularGap(officer.affinity, ruler.affinity)
affinityFit = 1 - gap / affinityGapMax
raw = baseChance
    + ((100 - officer.loyalty) / 100) * loyaltyWeight
    + affinityFit * affinityWeight
    + (gold / maxGold) * goldWeight
chance = clamp(raw, successMin, successMax)
```

- 随机流：`personnel.persuade.<officerId>`。
- 成功：移除俘虏记录，`factionId = 执行方`，`cityId = 付款城池`，忠诚 `clamp(round(45 + affinityFit * 15), 40, 60)`，返回 `officer.recruited`。
- 失败：仍扣金，目标忠诚 `max(0, loyalty - persuadeFailLoyalty)`，继续扣留。

### 4.4 释放

- 俘虏归执行方。
- 移除俘虏记录。
- 原势力仍至少拥有一座城时：回到原势力；优先原势力君主所在城（须属于原势力），否则取原势力城池中 id 字典序最小者。
- 原势力已灭或 `originalFactionId === null`：在扣留城成为在野，`factionId = null`。
- 执行方声望 `+releasePrestige`，上限 100；返回 `officer.released`。

### 4.5 处决

- 俘虏归执行方。
- 移除俘虏记录；`alive = false`、`factionId = null`、`cityId = null`。
- 执行方声望 `+executePrestige`（负值），下限 0；返回 `officer.executed`。

### 4.6 俘虏登记

内部纯函数：

```ts
function takeCaptive(
  state: GameState,
  officerId: string,
  holderFactionId: string,
  cityId: string,
  originalFactionId?: string | null
): GameState;
```

- 要求武将存在、存活、不是君主、不在军团、不是既有俘虏。
- `originalFactionId` 缺省取武将当前 `factionId`。
- 结果：武将 `factionId = null`、`cityId = cityId`、`alive = true`，并追加俘虏记录；若其原为太守，清空对应城池的 `governorId`。
- 战后调用与俘获概率属于 P2-04；本迭代不修改战斗流程。

### 4.7 错误码

沿用现有错误码，不新增：

| 场景 | 错误码 |
| --- | --- |
| 付款城池不属于执行方 | `E_NOT_OWNER` |
| 目标不存在/状态不符 | `E_INVALID_TARGET` |
| 金不足或礼金越界 | `E_NO_RESOURCE` |
| 名望门槛、重复俘虏等 | `E_PREREQUISITE` |
| 同月重复操作 | `E_ALREADY_ACTED` |

## 5. 月度忠诚结算

### 5.1 接入点

`resolveTurn` 顺序：行军/战斗 → 经济 → **personnel.settle** → 日期推进 → 日志。

`settlePersonnel(state, balance)` 返回 `{ state, events }`；`TurnResolution` 新增 `events`，由 `turn.end` 命令统一并入 DomainEvent。

### 5.2 计算

对每个存活、有势力的非君主武将，按 `officerId` 字典序遍历：

```
regression = (50 - loyalty) * regressionRate
charm      = ruler.stats.charm / charmDivisor
affinity   = affinityRange * (1 - 2 * gap / affinityGapMax)   // -4..+4
prestige   = faction.prestige / prestigeDivisor
idle       = -min(idleMonths, idlePenaltyMax)
office     = 0   // P2-02
salary     = 0   // P2-02
battle     = 0   // P2-04
delta      = round1(regression + charm + affinity + prestige + idle + office + salary + battle)
newLoyalty = clamp(round(loyalty + delta), 0, 100)
```

- `gap = min(|officer.affinity - ruler.affinity|, 150 - |...|)`，范围 0..75。
- `rewardCount` 不随月份衰减，只在赏赐时累加。
- 闲置判定：以下任一成立即视为活跃，`idleMonths = 0`；否则 `idleMonths = min(idleMonths + 1, idleMonthsMax)`：
  - 是某座本势力城池的太守；
  - 在任一 Army 中担任主将或副将；
  - `officeId !== null`（P2-02 后生效）。
- 忠诚变化写入 `officers[id].loyalty`，不产生浮点忠诚。
- 若当月无人变化，也写一条“忠诚结算完成”日志；有人出走/叛变时额外写日志。

### 5.3 出走与叛变

结算完新忠诚后，对满足条件的武将判定：

- 排除君主与在军团任职者（避免军团引用损坏）。
- 若 `newLoyalty >= leaveThreshold`，不判定。
- 概率 `p = clamp((leaveThreshold - newLoyalty) * leaveScale, leaveMinChance, leaveMaxChance)`。
- 随机流：`personnel.leave.<officerId>`。
- 命中后：
  - `newLoyalty < betrayThreshold` 返回 `officer.betrayed`，否则 `officer.left`；
  - `factionId = null`，留在原城成为在野；
  - 若是太守，清空城池 `governorId`；
  - `officeId = null`（P2-02 后同步释放官职）。
- 带城/带兵叛变、投敌献城不在本迭代，留给 P2-04。

### 5.4 确定性

- 所有随机判定使用 `fork(rng, label)` 派生的独立流；写回 `rng.forks[label]` 计数器，不消耗主 `counter`。
- 遍历顺序固定为 `Object.keys(state.officers).sort()`。
- 不使用 `Date.now` / `Math.random`。

## 6. 忠诚拆解

`explainLoyalty` 扩展：

- `affinity`：按 5.2 公式计算，`available = true`。
- `idle`：`-min(idleMonths, idlePenaltyMax)`，`available = true`。
- `office`、`salary`、`battle` 仍为 `available = false, value = null`，标注“P2 接入”。
- `pendingCount` 从 5 降为 3。
- `availableTotal` 语义不变：仅已接入分项之和，不代表下月实际变化。

## 7. balance.json 扩展

`loyalty` 组新增：

| 字段 | 值 |
| --- | --- |
| `affinityRange` | 4 |
| `affinityGapMax` | 75 |
| `leaveThreshold` | 30 |
| `betrayThreshold` | 15 |
| `leaveScale` | 0.01 |
| `leaveMinChance` | 0.01 |
| `leaveMaxChance` | 0.5 |
| `idleMonthsMax` | 12 |
| `persuadeFailLoyalty` | 2 |

新增 `personnel` 组：

| 字段 | 值 |
| --- | --- |
| `recruit.baseChance` | 0.2 |
| `recruit.charmWeight` | 0.3 |
| `recruit.prestigeWeight` | 0.25 |
| `recruit.goldWeight` | 0.2 |
| `recruit.affinityWeight` | 0.15 |
| `recruit.minGold` | 100 |
| `recruit.maxGold` | 1000 |
| `recruit.fameThreshold` | 85 |
| `recruit.prestigeGate` | 60 |
| `recruit.successMin` | 0.05 |
| `recruit.successMax` | 0.95 |
| `reward.goldCost` | 200 |
| `reward.baseGain` | 12 |
| `reward.decayPerUse` | 3 |
| `reward.minGain` | 4 |
| `persuade.baseChance` | 0.2 |
| `persuade.loyaltyWeight` | 0.3 |
| `persuade.affinityWeight` | 0.2 |
| `persuade.goldWeight` | 0.2 |
| `persuade.minGold` | 100 |
| `persuade.maxGold` | 1000 |
| `persuade.successMin` | 0.05 |
| `persuade.successMax` | 0.9 |
| `releasePrestige` | 3 |
| `executePrestige` | -5 |

所有字段进入 `BalanceSchema` 校验，缺字段时加载失败，不做代码兜底。

## 8. 事件

`DomainEvent` 新增：

```ts
| { type: 'officer.recruited'; officerId: string; factionId: string }
| { type: 'officer.left'; officerId: string; factionId: string }
| { type: 'officer.betrayed'; officerId: string; factionId: string }
| { type: 'officer.released'; officerId: string; factionId: string }
| { type: 'officer.executed'; officerId: string; factionId: string }
```

- `officer.left` / `officer.betrayed` 由月度结算产生，`factionId` 为离开前的势力。
- 其余由命令产生，`factionId` 为执行方。
- 事件只用于 UI 提示与测试，不写入存档。

## 9. 不变式校验

`assertValid` 增加：

- `personnel.officers` 的 key 必须存在于 `officers`；`idleMonths`、`rewardCount` 为非负整数；`idleMonths` 上限由结算写入时按 `idleMonthsMax` 钳制，`assertValid` 只校验非负。
- `captives` 中 `officerId` 唯一；武将存在且存活；`factionId === null`；`cityId` 与俘虏记录一致；`holderFactionId` 势力存在；城池存在。
- 君主不可出现在 `captives`。
- 俘虏不得同时在任一 Army 任职。

## 10. 测试

### 10.1 纯规则

- 忠诚拆解：相性/闲置分项值正确，`pendingCount === 3`。
- 月度结算：固定状态下 delta 与忠诚结果精确；闲置累计与清零；低忠诚出走/叛变；同 seed 结果一致。
- 招募：名望门槛拦截、同月重复拦截、礼金越界/金不足、成功加入付款城、失败扣金。
- 赏赐：忠诚增加、递减、月内重复拦截、金不足。
- 俘虏：招降成功/失败、释放回原势力、原势力灭亡后在野、处决、声望变化、重复操作拦截。
- 俘虏登记：引用校验与非法目标拒绝。

### 10.2 集成

- `turn.end` 调用人事结算，返回事件并推进日期。
- 存档往返包含 `personnel`。
- 旧档缺少 `personnel` 可读并补空切片。
- 损坏的 `personnel` 形状被拒绝。
- 全量 `typecheck` / `lint` / `test` / `build` 通过。

## 11. 兼容与风险

- 旧存档：`personnel` 缺失自动补空；不提升版本，宿主零改动。
- 现有人事详情 UI 继续可用；`pendingCount` 变化需要同步核心测试，面板测试只断言存在“P2 接入”。
- 月度结算会改变武将忠诚，P1 固定种子回归的城池资源不受影响；`turn.test` 的 JSON 一致性测试仍会通过，因为结算确定性。
- 低忠诚出走会清空太守，P2 的城池效率计算需要容忍 `governorId === null`（现有内政默认执行人已支持）。
- `officeId` 与俸禄分项在本迭代保持占位，P2-02 接入时不改变命令与结算顺序。
