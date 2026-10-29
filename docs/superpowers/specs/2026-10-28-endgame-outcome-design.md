# 终局判定与结算画面设计（P4-13 · 纯派生 · 零存档迁移）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-28 |
| 状态 | 已实现（2026-10-29，见 `docs/superpowers/plans/2026-10-29-endgame-outcome.md`） |
| 对应任务 | P4-13 终局判定与结算画面（新增；原 `04-phase-tasks.md` 的 P4-01~P4-12 未覆盖此项，P5-03「完整试玩可统一」依赖它） |
| 上游文档 | `GAME_DESIGN.md`（统一天下目标）、`01-architecture.md` §单一权威状态与命令驱动、`PROGRESS.md:172`（只有 `GameState` 是事实来源） |
| 影响范围 | 新增 `web/src/core/outcome.ts`、`web/src/app/game/EndgameDialog.tsx`；改动 `web/src/app/game/GameShell.tsx`、`web/src/app/store/gameStore.ts`、`web/src/core/types.ts`（`ErrorCode` 联合类型加一个成员）、`docs/code-design/04-phase-tasks.md`（登记任务） |
| 不在本次范围 | 结局落盘与存档版本升级、结局独立存档槽、终局长报表/统计页、AI 之间的胜负播报、结局动画与音效 |

## 1. 目标与验收

玩家打到只剩自己一家时游戏必须结束并给出结算画面；被灭国时必须明确告知。当前 `core/` 无任何胜负判定，`unif` 只出现在 `web/src/sim/`，因此玩家统一后游戏不会停、也没有结算——P3-09 走查已把「完整通关/结局」记为未完成项。

| # | 验收项 | 判定方法 |
| --- | --- | --- |
| 1 | 统一可判定 | 玩家为唯一存活势力时 `deriveOutcome` 返回 `victory` |
| 2 | 败亡可判定 | 玩家城池数为 0 时返回 `defeat` |
| 3 | 终局可见 | `GameShell` 渲染 `<EndgameDialog>`，含势力名、终局年月、历时、城池/武将为 0 的实况统计 |
| 4 | 终局封盘 | 终局成立后 `gameStore.dispatch` 与 `gameStore.can` 都返回 `E_GAME_OVER` 及原因，`turn.end` 不再生效 |
| 5 | 战报优先 | 同回合产生战报与终局时，先看战报再弹终局 |
| 6 | 零迁移 | `SAVE_VERSION` 保持 2，`web/src/test/fixtures/save-v1-p3.json` 回归不变；旧档进入终局局面能直接弹终局 |

## 2. 现状盘点

| 事实 | 位置 | 对本设计的影响 |
| --- | --- | --- |
| `GameState.playerFactionId` 已是权威字段 | `core/types.ts:244` | 无需新增"当前玩家"状态 |
| 势力"是否存活"已有口径：仍有城池 | `core/military.ts:1453` `stillAlive` | 派生函数复用同一口径，避免两套死亡定义 |
| 结算已收集灭国列表 | `core/turn.ts:23` `TurnResolution.eliminatedFactionIds` | 终局判定不必依赖它；直接读 `cities` 更可靠（读档、劝降吞并也成立） |
| 弹窗已有优先级链 | `app/game/GameShell.tsx:695-720` | 终局插入既有链，不新建弹窗调度器 |
| 命令写入口唯一 | `app/store/gameStore.ts` `dispatch` | 封盘闸门放这里，一处生效 |
| 城池被劝降吞并后势力记录可能残留 | `core/diplomacy.ts` 和平吞并 | 存活判定必须按城池数，不能只看 `factions` 键 |

## 3. 设计

### 3.1 规则层：`web/src/core/outcome.ts`

纯函数、无 React/DOM、无随机数、无 `Date.now()`：

```ts
export type OutcomeKind = 'victory' | 'defeat';

export interface Outcome {
  kind: OutcomeKind;
  factionId: string;
  factionName: string;
  date: GameDate;          // 终局时点：最后一次结算后的 date
  monthsPlayed: number;    // 617-01 起算，含首月
  cityCount: number;       // 玩家城池数
  officerCount: number;    // 存活且 factionId 为玩家
  aliveFactionCount: number;
}

export function aliveFactionIds(state: GameState): string[];
export function deriveOutcome(state: GameState): Outcome | null;
```

判定顺序（互斥，先败后胜）：

1. `state.factions[state.playerFactionId]` 不存在 → 返回 `null`。这是脏档，`assertValid` 已拦截，此处只做防御，不臆造结局。
2. `cityCount === 0` → `defeat`。
3. `aliveFactionIds(state).length === 1` 且该势力是玩家 → `victory`。
4. 其余 → `null`。

`aliveFactionIds`：遍历 `state.cities` 收集 `factionId` 去重，再按 `state.factions` 存在的键过滤，结果按 id 字典序排列（确定性，便于测试与后续统计）。

`monthsPlayed = (date.year - 617) * 12 + (date.month - 1) + 1`，起始年从 `state.date` 反推不可靠，因此常量取 `START_YEAR = 617`、`START_MONTH = 1` 并在模块内注释来源（`P1-01`）。

### 3.2 应用层：弹窗

`web/src/app/game/EndgameDialog.tsx`（`React.lazy` 加载，与 P4-07 的面板懒加载一致）：

- 标题：`victory` → 「天下归唐」式文案，用 `势力名 + 已定天下`；`defeat` → 「势力覆亡」。
- 副标题：终局年月（`617 年 3 月`）。
- 统计行：共历 X 年 Y 月、城池 N、武将 M、当时存活势力 K。
- 底部唯一主按钮「返回主菜单」：调用 `gameStore` 现有返回主菜单动作（清空活跃槽 + 导航 `#/menu`），不新增导航逻辑。
- 无关闭按钮、点遮罩不关闭：终局是终止态，只能回主菜单。
- 视觉沿用 `P3-10` 的 `Modal` 与动效 token；`prefers-reduced-motion` 下不播放动画。

### 3.3 弹窗优先级

`GameShell` 现有链：检查清单 → 战报 → 事件。终局插在**战报之后、事件之前**：

```
battleReports.length > 0  → 战报
outcome !== null          → 终局
eventOpen && outcome === null → 事件
```

理由：最后一战的战报必须先解释"怎么赢的/怎么没的"；终局一旦成立，未处理的事件 offer 已失去意义，不再打扰玩家（`pendingEvents` 保留在存档中，不主动清理、不写状态）。

### 3.4 封盘闸门

闸门同时覆盖 `dispatch` 与 `can`（只挡 `dispatch` 会让按钮可点但点了报错，违反 `P3-08` 的「禁用必须带原因」）：

```ts
// gameStore.ts，dispatch 与 can 在调用 commands.execute / commands.can 之前
const outcome = deriveOutcome(game);
if (outcome !== null) {
  return {
    ok: false,
    code: 'E_GAME_OVER',
    message: outcome.kind === 'victory' ? '天下已定，无需再发号施令' : '势力已亡，无法继续行动'
  };
}
```

- `E_GAME_OVER` 加入 `core/types.ts:267` 的 `ErrorCode` 联合类型；这只是错误码词表新增一项，**不改变任何规则层校验逻辑**。先例：`gameStore.ts:188` 已在用 `E_INTERNAL`。
- 只用 `deriveOutcome` 做判定，不写任何状态 → 存档不变、`SAVE_VERSION` 不变。
- 派生成本：一次 `Object.values(cities)`（40 项）+ 一次势力过滤，可忽略；UI 侧仍用 `useMemo([game])` 只算一次。
- 「返回主菜单」复用既有 `leaveGame`（`gameStore.ts:241`，清空 game/ui/activeSlot），不新增导航逻辑。

### 3.5 时间线

```
turn.end ──▶ resolveTurn ──▶ 新 GameState ──▶ deriveOutcome
                                              ├─ null     → 正常下月
                                              └─ Outcome  → 置终局 → 战报关完 → 终局弹窗
读档 ──▶ deserializeSave ──▶ GameState ──▶ deriveOutcome 同样生效（无需迁移）
```

## 4. 边界与错误

| 场景 | 处理 | 理由 |
| --- | --- | --- |
| 玩家势力记录不存在 | `null` | 脏档；不臆造结局，避免掩盖数据错误 |
| 玩家 0 城但仍持有军团/俘虏/政策 | `defeat` | 口径只看城池，与本项目"城池即存在"的既有语义一致 |
| 势力被劝降吞并后残留 `factions` 记录 | 不计入存活 | 存活按城池数判定 |
| 同回合玩家灭最后一国、同时自身 0 城 | 取 `defeat` | 先判败；互斥时优先如实反映玩家处境 |
| 读档进入已终局局面 | 直接弹终局 | 终局是派生事实，天然对读档成立 |
| 模拟器 `web/src/sim/` | 不改 | 模拟器已有 `stoppedEarly` 与统一统计；本函数不复用于 sim，避免改变 1000 局基线数字 |

## 5. 测试

**`web/src/test/core/outcome.test.ts`（新增）**

1. 只剩玩家势力 → `victory`，字段完整（`cityCount`、`aliveFactionCount === 1`）。
2. 玩家 0 城、他国仍在 → `defeat`。
3. 多势力存活 → `null`。
4. 残留空势力记录（`factions` 有、`cities` 无）→ 不计入存活。
5. 玩家势力 id 不在 `factions` → `null`。
6. `monthsPlayed`：617 年 1 月为 1，617 年 2 月为 2，618 年 1 月为 13。
7. 确定性：同一 state 两次调用结果深度相等。

**`web/src/test/app/EndgameDialog.test.tsx`（新增）**

1. 终局弹窗渲染标题与统计；`victory` / `defeat` 文案区分。
2. 终局后 `dispatch('turn.end')` 与 `can('turn.end')` 均返回 `E_GAME_OVER`，且状态不变。
3. 同回合既有战报又有终局：先战报，关闭后才出现终局。
4. 终局出现后不再弹事件 offer。
5. 「返回主菜单」导航到 `#/menu` 并清空活跃槽。

**回归**：全量 515 用例保持通过；`saveMigration.test.ts` 的 v1 fixture 不受影响（本次不触碰存档形状）。

## 6. 明确不做（YAGNI）

- 结局写入 `GameState`、`SAVE_VERSION` 升 v3：收益只是"记住结局时刻"，而该时刻可由最后一次 `date` 推导，不值得一次版本链升级（`PROGRESS.md:725` 要求四处同步登记）。
- 结局横幅常驻、观察模式继续操作：终局后无事可做，徒增状态分支。
- 多结局分级（一统/偏安/灭亡分级评价）：无数据支撑，等 P5 试玩反馈再议。
- AI 势力统一的播报与存档：玩家视角只关心自己的结局。
- 终局动画：`P3-10` 的 token 足够，动画不带来信息。

## 7. 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 终局判定与模拟器口径不一致 | 试玩与 1000 局统计对不上 | 存活定义同为"有城池"；本函数不接入 sim，差异面为零 |
| 封盘闸门误伤测试 | 既有 515 用例回归失败 | 闸门只在应用层 `dispatch`，规则层命令不受影响；测试用既有 fixture 无终局局面 |
| 事件 offer 残留 | 存档里留下未处理 offer | 明确不在终局后清理；读档仍是同一局面，属于如实保留 |
| 未来结局需要落盘（如排行榜） | 需再升版本 | 届时按既有迁移链新增 v3，本次不预埋字段 |
