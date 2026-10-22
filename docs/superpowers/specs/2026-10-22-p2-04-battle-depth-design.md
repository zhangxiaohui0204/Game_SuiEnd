# P2-04 战斗深化设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-22 |
| 状态 | 已确认，实施中 |
| 对应任务 | P2-04 战斗深化 |
| 影响范围 | `web/src/core/battle.ts`、`military.ts`、`types.ts`、`state.ts`、`save.ts`、`balance.json`、`web/src/test/core` |
| 不在本次范围 | 战前/战报 UI（P3-04）、AI 战术选择（P2-08a）、兵种相克与地形（P2-09）、单挑受伤/死亡 |

## 1. 目标与边界

在 P1-09 战力/伤亡/易主与 P2-03 行军基础上补齐：

- 阵法：鱼鳞/方圆/锋矢/雁行，战前由军团指令选择；
- 战法：火计/突击/箭雨/固守，按武将特技与适性解锁，每战最多 2 个；
- 单挑：主将挑战守将，胜负只影响双方士气；
- 俘获：攻方获胜后按武力差/围攻等级判定守将俘虏，复用 `takeCaptive`；
- 攻城：可选择“不胜则围城”，城防随围城等级下降，粮尽/士气低时撤退；
- 预估战力：与结算共用同一套战力函数，给出确定值与随机区间。

规则层只做纯函数、命令与测试；战前/战报交互留给 P3-04。

## 2. 状态模型

`Army` 新增可选字段，旧档缺省时用默认值：

```ts
interface Army {
  // ...
  formation?: string;        // 默认 fish_scale
  tactics?: string[];        // 默认 []
  duel?: boolean;            // 默认 false
  siegeOnFailure?: boolean;  // 默认 false
}
```

- 默认值由 `formationOf` / `tacticsOf` / `duelOf` / `siegeOnFailureOf` 统一提供。
- `army.create` 写入默认值；`army.orders` 修改。
- 旧档缺字段时不迁移，`assertValid` 允许缺省。

`BattleReport` 新增：

```ts
formation: string;
tactics: string[];
duel: { winner: 'attacker' | 'defender'; attackerScore: number; defenderScore: number } | null;
capturedOfficerIds: string[];
siegeLevel: number;
```

## 3. 配置

`balance.combat` 新增：

| 字段 | 值 |
| --- | --- |
| `siegePenaltyPerLevel` | 0.1 |
| `siegeMaxLevel` | 5 |
| `siegeRetreatMorale` | 30 |
| `duelMinMight` | 60 |
| `duelMoraleWin` | 8 |
| `duelMoraleLoss` | 8 |
| `captureBase` | 0.2 |
| `captureMightWeight` | 0.2 |
| `captureMax` | 0.75 |
| `captureSiegeBonus` | 0.1 |
| `maxTactics` | 2 |
| `formations` | 见下表 |
| `tactics` | 见下表 |

阵法：

| id | 名称 | 攻击 | 防守 |
| --- | --- | --- | --- |
| `fish_scale` | 鱼鳞 | 1.10 | 0.95 |
| `square` | 方圆 | 0.95 | 1.15 |
| `wedge` | 锋矢 | 1.20 | 0.90 |
| `crane` | 雁行 | 1.05 | 1.00 |

战法：

| id | 名称 | 攻击 | 防守 | 解锁 |
| --- | --- | --- | --- | --- |
| `fire` | 火计 | 1.25 | 1.00 | 特技 谋略/兵法/权谋 |
| `charge` | 突击 | 1.20 | 0.95 | 特技 骁勇/天策 |
| `arrow_rain` | 箭雨 | 1.15 | 1.00 | 弓兵适性 S/A |
| `hold` | 固守 | 1.00 | 1.20 | 特技 仁德/雄才 |

- 攻方用所选阵法/战法；守方固定 `square`，不发动战法。
- 防守系数只作用于本方伤亡计算，避免与战力重复叠加。

## 4. 战力公式

```
攻方战力 = 兵力^0.9 × (0.5 + 统率/100) × (0.5 + 士气/150)
         × (0.6 + 训练/200) × 阵法.攻击 × 战法.攻击乘积
         × (0.9 + roll × 0.2)

守方战力 = 守军^0.9 × (0.5 + 守将统率/100) × (0.5 + 民心/150)
         × (0.6 + 训练/200) × 阵法.防守 × (1 + 城防/80)
         × max(0.5, 1 - 围城等级 × siegePenaltyPerLevel)

攻方伤亡比 = clamp(casualtySlope × (守方战力 / (攻方战力 × 阵法.防守 × 战法.防守))^casualtyExponent, min, max)
守方伤亡比 = clamp(casualtySlope × (攻方战力 / 守方战力)^casualtyExponent, min, max)
```

- `battlePowers(context, roll)` 为唯一战力入口，`resolveBattle` 与 `estimateBattle` 共用。
- 预估：攻方按 `roll=0/0.5/1` 给出区间，守方为确定值；单挑不计入预估。

## 5. 命令

| 命令 | 参数 | 规则 |
| --- | --- | --- |
| `army.orders` | `armyId, formation, tactics, duel, siegeOnFailure` | 设置战前指令；阵法和战法必须存在/已解锁；战法最多 2 个且不重复 |

- 军团必须属执行方，`stance` 可为 defend/march/siege。
- `availableTactics(army, balance)` 返回解锁战法，供 UI/命令复用。
- 错误码：未知阵法/战法 `E_INVALID_TARGET`；未解锁/超数量/重复 `E_PREREQUISITE`；非本势力 `E_NOT_OWNER`。

## 6. 单挑与俘获

### 6.1 单挑

- `army.duel === true` 且守将存在、双方武力 ≥ `duelMinMight` 时触发。
- 随机流 `battle.duel.<armyId>`；`attackerScore = 武力 + roll×20`，`defenderScore = 武力 + (1-roll)×20`。
- 胜方士气 +`duelMoraleWin`，败方 −`duelMoraleLoss`；只影响战力，不直接决定胜负。
- 单挑结果写入战报，不产生额外命令。

### 6.2 俘获

- 攻方获胜后，对守城方存活、非君主、非军团任职、未成为俘虏的武将逐个判定。
- 概率：
  ```
  chance = clamp(captureBase + (攻将武力 - 守将武力)/100 × captureMightWeight
                 + 围城等级 × captureSiegeBonus, 0, captureMax)
  ```
- 随机流 `battle.capture.<officerId>`；命中写入 `capturedOfficerIds`。
- `military` 对命中者调用 `takeCaptive`，俘虏归属攻方、留在被占城池；战报只读，不写存档。

## 7. 攻城

- `army.orders.siegeOnFailure = true` 时，攻方战败且仍有兵、粮、士气 ≥ `siegeRetreatMorale` 则转入 `stance = 'siege'`，城池 `siege + 1`（上限 `siegeMaxLevel`）。
- 围城军团每月：
  - 按 P2-03 补给线规则补粮/扣粮；
  - 粮尽或士气 < `siegeRetreatMorale` → 撤回出发城；
  - 否则再次结算战斗；胜则占城，败则继续围城并提升 `siege`。
- `army.retreat` 对 `march` 与 `siege` 均可用。
- `currentCityOf` 对围城返回目标城（仅用于展示）；`supplyOpenOf` 用原路线除目标城外的路段判断粮道。
- 城防加成在 `defenderPower` 中随 `siege` 下降；`turnChecklist` 的“被围困禁止修城”开始生效。

## 8. 不变式与存档

不提升 `SaveFile.version`，不改 C++ 宿主。

- `save.isArmy` 接受四个新字段缺省；存在时校验类型。
- `assertValid`：`formation` 字符串、`tactics` 字符串数组、`duel/siegeOnFailure` 布尔；`stance === 'siege'` 必须有 `toCityId`。
- 旧档缺字段时 `formationOf/tacticsOf/...` 兜底，行为与 P2-03 一致。

## 9. 测试

- 战力：阵法/战法系数正确；预估区间包含实际战力；`battlePowers` 与 `resolveBattle` 同源。
- 单挑：高武力方胜率更高、士气变化正确、同 seed 可复现。
- 俘获：弱守将被俘、君主不被俘、军团武将不被俘、俘虏进入 `personnel.captives`。
- 围攻：战败转围城、城防随等级下降、粮尽撤退、围城胜利占城。
- 100 场固定种子：伤亡/存活/胜负/俘获满足不变式，同 seed 结果一致。
- 全量 `typecheck` / `lint` / `test` / `build` 通过。

## 10. 兼容与风险

- 现有 P1-09 守方获胜用例默认 `siegeOnFailure = false`，仍返回出发城；围攻用例显式开启。
- 单挑/俘获使用独立 fork，不改变主 `rng.counter` 序列；旧固定种子战斗结果保持稳定。
- 战法解锁依赖特技/适性，80 将数据接入（P2-10）后无需改代码。
- 围攻不建独立营寨/工事实体；粮道与撤退复用 P2-03。
- 战报新增字段为瞬时数据，不写存档；UI 在 P3-04 接入。
