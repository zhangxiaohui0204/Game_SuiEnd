# P2-03 军团与行军设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-22 |
| 状态 | 已确认，实施中 |
| 对应任务 | P2-03 军团与行军 |
| 影响范围 | `web/src/core/military.ts`、`web/src/core/types.ts`、`web/src/core/state.ts`、`web/src/core/save.ts`、`web/public/data/balance.json`、`web/src/test/core` |
| 不在本次范围 | 阵法/战法/俘获（P2-04）、军事面板重做（P3-02/P3-03）、40 城路线重算（P2-09）、运输队独立实体 |

## 1. 目标与边界

在 P1-09 的编成/出征/战斗闭环上补齐：

- 多跳路线与 ETA：只能穿过本势力城池，目标可为敌城或友城；
- 月底逐跳移动：每回合走 1 跳，抵达敌城当月开战，抵达友城转为驻防；
- 撤回：行军中的军团撤回出发城；
- 运粮：从同城或相邻友城向军团补充粮草，按跳数计算损耗；
- 补给线：出发城与已走过路段均归本势力时自动补粮，切断则掉士气；
- 粮草耗尽继续按每月 −10 士气，低于阈值由 P2-04 处理溃退。

规则层只做纯函数与命令，不改军事面板；P3-02/P3-03 再接入按钮与路线高亮。

## 2. 状态模型

`Army` 增加可选字段，避免旧档迁移：

```ts
interface Army {
  // ...既有字段
  /** 完整行军路线，含出发城与目标城；驻防为空数组。旧档缺省时按 [fromCityId, toCityId] 推导。 */
  route?: string[];
}
```

- `daysLeft`：剩余跳数；`route.length - 1` 为总跳数。
- `toCityId`：最终目标城；行军途中保持不变。
- 当前所在城：`route[route.length - 1 - daysLeft]`；驻防时为 `fromCityId`。
- 抵达友城后把 `fromCityId` 改为该城，`route = []`、`toCityId = null`、`daysLeft = 0`，军团就地驻防。
- 抵达敌城后沿用 P1-09 战斗结算；战败仍退回原 `fromCityId`。
- 一城最多一支军团的口径不变：`fromCityId` 表示当前驻地/出发城。

## 3. 路线与 ETA

```ts
interface MarchRoute {
  path: string[];   // 含出发城与目标城
  etaMonths: number; // path.length - 1
}
function findMarchRoute(state, army, targetCityId): MarchRoute | null;
```

- 从 `army.fromCityId` 做 BFS，邻接按 `cityId` 字典序入队，保证同分路线可复现。
- 中间城必须是本势力城池；目标城可为敌城或友城。
- 目标即出发城、或找不到安全路线 → 拒绝。
- ETA 以“跳数 = 月数”计，首版不引入骑兵速度与地形减速（P2-09 再扩展）。

## 4. 命令

| 命令 | 参数 | 规则 |
| --- | --- | --- |
| `army.march` | `armyId, targetCityId` | 目标可为敌城或友城；计算路线并进入行军 |
| `army.retreat` | `armyId` | 仅行军中可用；出发城仍属本势力时立即撤回 |
| `army.resupply` | `armyId, cityId, food` | 从同城/相邻友城补粮，按跳数损耗 |

### 4.1 出征/驻防

- 军团存在、属执行方、`stance === 'defend'`、有兵、有粮。
- 目标存在且不等于出发城。
- 友城目标已有其他军团驻扎 → `E_PREREQUISITE`。
- 路线为空 → `E_CITY_NOT_ADJACENT`。
- 成功后写 `route`、`toCityId`、`daysLeft = etaMonths`、`stance = 'march'`。
- 日志区分“出征”（敌城）与“开赴”（友城）。

### 4.2 撤回

- 仅 `stance === 'march'`；驻防军团无仗可撤，返回 `E_PREREQUISITE`。
- 出发城必须仍属本势力，否则“退路已断” `E_PREREQUISITE`。
- 立即回到 `fromCityId`：`stance = 'defend'`、`toCityId = null`、`daysLeft = 0`、`route = []`。
- 不返还粮草，不改变兵力；写日志。

### 4.3 运粮

- 军团存在、属执行方；`food` 为正整数。
- 来源城存在、属本势力、粮草足够。
- 来源城必须是军团当前所在城或与其相邻；否则 `E_PREREQUISITE`。
- 损耗：同城 0；相邻城 `transportLossPerHop`。
- `delivered = floor(food × (1 - loss))`；来源城扣 `food`，军团粮 `+delivered`。
- 行军中军团以“已到达的最后一城”为当前所在城；不会向敌城运粮。

### 4.4 错误码

沿用现有错误码，不新增：

| 场景 | 错误码 |
| --- | --- |
| 军团/城池不存在、目标即出发城 | `E_INVALID_TARGET` |
| 非本势力军团/城池 | `E_NOT_OWNER` |
| 无安全路线、退路已断、来源城不相邻 | `E_CITY_NOT_ADJACENT` / `E_PREREQUISITE` |
| 兵力/粮草/来源粮不足 | `E_NO_RESOURCE` / `E_ARMY_EMPTY` |

## 5. 月底移动

`resolveMovement` 对行军中的军团按 `armyId` 排序逐支处理：

1. 推导路线与当前下标；路线缺失时按 `[fromCityId, toCityId]` 兜底。
2. 计算补给线：出发城与“已走过路段”均归本势力，且终点前的最后友城可达。
3. 补给线开启：从出发城自动补粮到 `月耗 × supplyReserveMonths`，按已走跳数计运输损耗。
4. 补给线切断：不补粮，士气 −`supplyCutMoralePenalty`，写日志。
5. 扣当月粮耗 `troopFoodCost`；不足则粮归零、士气 −10（P1 既有口径）。
6. `daysLeft -= 1`：
   - 仍大于 0：下一城必须是友城，否则路线中断，军团撤回出发城（出发城已失则溃散）；
   - 等于 0：抵达目标。友城 → 驻防（目标已有军团则并入该城守军）；敌城 → 进入 P1-09 战斗。
7. 战斗/驻防/溃散后清理 `route`，避免存档残留旧路线。
8. 城破/驻防时迁移主将与副将的 `cityId`，并清空他们在其他城的太守位；主将就任太守时自动卸任中央官职，保持 P2-02 的“一人一职”约束。

## 6. 补给与平衡系数

`balance.json` 新增 `logistics` 组：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `transportLossPerHop` | 0.1 | 相邻运粮/自动补粮的单跳损耗上限 |
| `supplyReserveMonths` | 1 | 补给线开启时保留的月耗倍数 |
| `supplyCutMoralePenalty` | 5 | 补给线切断的月度士气惩罚 |

所有字段进入 `BalanceSchema`，缺字段加载失败。

## 7. 不变式与存档

不提升 `SaveFile.version`，不改 C++ 宿主。

- `save.ts` 的 `isArmy` 接受 `route` 缺失或字符串数组；旧档读入后由 `routeOf` 兜底。
- `assertValid` 在 `route` 存在时校验：
  - 数组非空、元素为存在的城池；
  - `route[0] === fromCityId`；
  - 相邻元素在 `adjacent` 中；
  - `daysLeft <= route.length - 1`；
  - 行军时 `route[route.length - 1] === toCityId`。
- 驻防军团 `route` 必须为空；行军/撤退军团必须有 `toCityId`。
- 旧档行军中军团没有 `route` 时仍可通过校验，移动时按出发城/目标城兜底。

## 8. 测试

- 路线：太原→洺州 ETA 1；太原→洛阳经河东 ETA 2；太原→虎牢关无安全路线。
- 出征：多跳出征写入 `route` 与 `daysLeft`；友城目标允许，已有军团时拒绝。
- 月底移动：第一回合只走 1 跳、不开战；第二回合抵达敌城开战；抵达友城转为驻防。
- 路线中断：中途城易主时军团撤回出发城。
- 撤回：行军中撤回重置状态；出发城已失时拒绝；驻防军团拒绝。
- 运粮：同城无损耗；相邻城按系数损耗；来源城不足/不相邻被拒绝。
- 补给线：开启时从出发城补粮；切断时士气 −5；粮草耗尽额外 −10。
- 存档：带 `route` 的行军状态往返；旧档缺 `route` 可行军。
- 全量 `typecheck` / `lint` / `test` / `build` 通过。

## 9. 兼容与风险

- 现有 P1-09 测试中“太原→洛阳”从拒绝改为可经河东行军，需要同步更新为“无安全路线”用例。
- 军事面板当前只列相邻敌城，P2-03 不改 UI；P3-03 再接入多跳目标与路线预览。
- 撤回按“立即回城”处理，不建返程路线；运输队实体留到 P2-09 之后。
- 自动补粮会消耗出发城粮草，长线远征成本体现在出发城库存；运输损耗只在已走跳数上累计。
- 补给线切断时辎重不足的军团仍可能继续进攻；溃退阈值留给 P2-04。
