# P2-02 官职与任命设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-22 |
| 状态 | 已实施（2026-10-22） |
| 对应任务 | P2-02 官职与任命 |
| 影响范围 | `web/src/core`、`web/public/data/balance.json`、`web/src/test/core` |
| 不在本次范围 | 州牧/都督（依赖 P2-09 州制）、官职 UI（P3-06）、军团士气（P2-03）、战败/离间忠诚分项（P2-04） |

## 1. 目标与边界

实现官职槽、任命/罢免、太守加成与空缺查询，并补齐 P2-01 留下的 `office` / `salary` 忠诚分项。

- 只做规则层与命令层，不新增面板；任命入口留给 P3-06。
- 官职数值全部来自 `balance.json`，代码不写死系数。
- 不新增 `GameState` 切片，不改存档版本，旧档零迁移。
- 太守加成按“城池常驻加成”处理：任命即改变该城内政效率，不要求执行人是太守。

## 2. 槽位模型

沿用现有字段，避免双写：

| 层级 | 占用字段 | 唯一性 | 说明 |
| --- | --- | --- | --- |
| 中央官职（丞相/大将军） | `personnel.officers[id].officeId` | 同一势力内同一 `officeId` 仅一人 | 首版 2 个槽位，每势力各 1 |
| 太守 | `city.governorId` | 每城 1 | 初始数据已占用 |

- 一名武将最多一个职务：中央官职与太守互斥。
- 任命不自动顶替：目标槽位非空返回 `E_SLOT_OCCUPIED`，必须先罢免。
- 州牧/都督需要“州”概念，随 40 城数据（P2-09）另立任务，本次不建虚拟州。

```ts
export type PostRef =
  | { kind: 'office'; officeId: string }
  | { kind: 'governor'; cityId: string };
```

## 3. balance.json 扩展

新增 `office` 组：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `governor.name` | 太守 | |
| `governor.loyaltyBonus` | 3 | 0–`loyalty.officeBonusMax` |
| `governor.salary` | 100 | 每月扣金 |
| `governor.efficiencyBonus` | 0.15 | 加到城池内政效率 |
| `central.chancellor.name` | 丞相 | |
| `central.chancellor.loyaltyBonus` | 6 | |
| `central.chancellor.salary` | 300 | |
| `central.grand_general.name` | 大将军 | |
| `central.grand_general.loyaltyBonus` | 8 | |
| `central.grand_general.salary` | 300 | |

- `central` 用 `record` 表达，便于 P2-10 扩充官职；本次只登记 2 个。
- 所有字段进入 `BalanceSchema`，缺字段加载失败，不做代码兜底。
- 中央官职的国家内政/全军士气效果分别留给 P2-06 政策聚合与 P2-03 军团，本次只落地忠诚与俸禄。

## 4. 命令

| 命令 | 参数 | 规则 |
| --- | --- | --- |
| `personnel.appoint` | `officerId, post` | 任命中央官职或太守；校验槽位、归属、驻城 |
| `personnel.dismiss` | `officerId` | 罢免该武将当前职务；无职务返回 `E_PREREQUISITE` |

校验与执行共用 `planAppoint` / `planDismiss`，失败不改变状态；`can()` 复用同一份校验。

### 4.1 任命

通用前置：

- 武将存在、存活、`factionId === 执行方`、不在俘虏列表。
- 君主已居其位，不能另授官职，否则 `E_PREREQUISITE`。
- 武将当前没有职务（`officeId === null` 且不是任何城的太守），否则 `E_PREREQUISITE`。

中央官职：

- `officeId` 必须存在于 `balance.office.central`，否则 `E_INVALID_TARGET`。
- 武将 `cityId !== null`，且该城归执行方（俸禄扣款来源），否则 `E_PREREQUISITE`。
- 同势力已有他人持有该 `officeId` → `E_SLOT_OCCUPIED`。

太守：

- 城池存在且归执行方，否则 `E_NOT_OWNER`。
- `city.governorId !== null` → `E_SLOT_OCCUPIED`。
- 武将必须在该城（`officer.cityId === cityId`），否则 `E_PREREQUISITE`。

执行：

- 中央官职写入 `career.officeId`。
- 太守写入 `city.governorId`。
- 写日志并返回 `officer.appointed`。

### 4.2 罢免

- 武将存在、存活、属于执行方，否则 `E_INVALID_TARGET` / `E_NOT_OWNER`。
- 优先看 `career.officeId`，否则查其为太守的城池；都没有 → `E_PREREQUISITE`。
- 清空对应字段，写日志并返回 `officer.dismissed`。

### 4.3 空缺查询

```ts
function listVacantPosts(state: GameState, factionId: string, balance: Balance): PostRef[];
```

- 中央官职：按 `Object.keys(balance.office.central).sort()` 输出未占用者。
- 太守：按 `cityId` 字典序输出 `governorId === null` 的本势力城池。
- 只读、确定性排序；供 P3-06 人事面板与 P2-08a AI 使用。

## 5. 太守加成

`city.ts` 新增共享判定与加成：

```ts
function validGovernorOf(state: GameState, city: City): Officer | null;
function governorEfficiencyBonus(state: GameState, city: City, balance: Balance): number;
function developEfficiency(
  officer: Officer | null,
  balance: Balance,
  extraEfficiency?: number
): number;
```

- `validGovernorOf` 口径与 `turnChecklist.hasValidGovernor` 一致：存活、本势力、在本城；后者改为复用前者。
- `planDevelop` 计算 `governorEfficiencyBonus` 并传给 `developEfficiency`，因此预览与结算同时变化。
- 加成作用于该城所有内政指令，不叠加执行人身份；同一城只有一位有效太守。

## 6. 俸禄与忠诚

### 6.1 每月俸禄

在 `settlePersonnel` 内、忠诚变化之前，按 `officerId` 字典序逐人处理：

- 中央官职：从武将所在城扣 `central[officeId].salary`。
- 太守：从所治城池扣 `governor.salary`。
- 城池金足够：扣金，视为足额。
- 城池金不足或武将无城：不扣金，视为欠薪，写一条日志。
- 无职务武将不发俸禄。

### 6.2 忠诚公式

```
office = min(职务.loyaltyBonus, loyalty.officeBonusMax)
salary = 足额 ? 0 : -loyalty.salaryPenalty
delta  = round1(回归 + 魅力 + 相性 + 声望 + 闲置 + office + salary)
```

- `office` / `salary` 进入 `explainLoyalty`，`available = true`。
- `explainLoyalty` 的俸禄分项按当前城池金快照估算：金 ≥ 俸禄记 0，否则记 `-salaryPenalty`；面板仍标注“仅供参考”。
- `pendingCount` 从 3 降到 1，只剩“战败/离间”（P2-04）。

## 7. 事件与错误码

`DomainEvent` 新增：

```ts
| { type: 'officer.appointed'; officerId: string; factionId: string; post: PostRef }
| { type: 'officer.dismissed'; officerId: string; factionId: string; post: PostRef }
```

沿用现有错误码：

| 场景 | 错误码 |
| --- | --- |
| 槽位已有持有人 | `E_SLOT_OCCUPIED` |
| 目标非本势力 / 城池非本势力 | `E_NOT_OWNER` |
| 官职 id 不存在、武将不存在 | `E_INVALID_TARGET` |
| 武将已有职务、太守不在本城、无职务可罢免 | `E_PREREQUISITE` |

## 8. 不变式与存档

不提升 `SaveFile.version`，不改 C++ 宿主。

`assertValid` 增加：

- `officeId !== null` 的武将必须属于某势力、存活、不是俘虏，且不是任何城的太守。
- 同一势力内同一 `officeId` 不得重复。
- `city.governorId` 指向的武将必须存活、属于该城势力、且 `cityId` 为该城。

旧档：`officeId` 均为 `null`，仅新增“太守享受官职加成/俸禄”的行为变化；`deserializeSave` 现有形状校验已接受 `officeId: string | null`，无需迁移。

## 9. 测试

- 空缺查询：初始唐势力 2 个中央官职空缺；本势力无空城时太守空缺为空。
- 任命：中央官职成功写入 `officeId`；重复占槽 `E_SLOT_OCCUPIED`；已任太守者再任中央官职 `E_PREREQUISITE`；敌方武将 `E_NOT_OWNER`；未知官职 `E_INVALID_TARGET`。
- 罢免：清空 `officeId`；罢免太守清空 `governorId`；无职务 `E_PREREQUISITE`。
- 太守加成：同一执行人，任命前后 `planDevelop.preview.efficiency` 相差 `governor.efficiencyBonus`。
- 俸禄：足额扣金且 `salary = 0`；金不足不扣金且 `salary = -salaryPenalty`。
- 忠诚：`explainLoyalty` 的 office/salary 可用，`pendingCount === 1`。
- 存档：带 `officeId` 的状态可往返；重复官职/非法太守被 `assertValid` 拒绝。
- 全量 `typecheck` / `lint` / `test` / `build` 通过。

## 10. 兼容与风险

- 现存 5 城均有太守，P2-02 后其忠诚会获得官职加成，相关固定种子断言需同步更新。
- 初始太守由 `cities.json` 直接写入，不经过任命命令；视为已占用，换人需先罢免。
- 战斗攻方获胜会把主将设为太守（P1-09 既有行为），同样受太守加成与俸禄影响。
- `assertValid` 不校验 `officeId` 是否存在于 balance（该函数不持有配置）；未知 id 由命令层拒绝，损坏存档最多不产生加成。
- 中央官职暂不提供国家内政效率/全军士气效果，避免与 P2-06 modifier 聚合重复造轮子。
