# P4-12 批量指令与军团预设设计（批量同令 · 一键补任 · 编成模板）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-29 |
| 状态 | 已实现 |
| 对应任务 | P4-12 批量指令与军团预设（`04-phase-tasks.md`） |
| 上游文档 | `01-architecture.md` §命令驱动、`P4-11` 的 localStorage 约定、`P3-08` 禁用原因与纯鼠标 |
| 影响范围 | 新增 `core/batch.ts`、`app/city/BatchDevelopDialog.tsx`、`app/military/armyTemplates.ts`；改动 `core/types.ts`、`core/commands/index.ts`、`app/game/GameShell.tsx`、`app/personnel/PersonnelScreen.tsx`、`app/military/ArmyFormDialog.tsx`、`app/styles.css` |
| 不在本次范围 | 地图多选、按边境/腹地筛选、模板命名输入框、模板删除 UI、AI 使用批量命令 |

## 1. 目标与验收

任务验收：**10 城批量开垦 1 次确认完成；模板编军 ≤ 5 次点击；后期单回合 ≤ 5 分钟**。

| # | 验收项 | 判定 |
| --- | --- | --- |
| 1 | 批量同令一次确认 | `city.batchDevelop` 一条命令完成全部可执行城池，UI 只需一次确认 |
| 2 | 与逐城操作等价 | 逐城复用 `develop`，RNG/资源/月度标记口径完全一致 |
| 3 | 跳过原因可见 | 弹窗显示「可执行 N 城 · 跳过 M 城（例：…）」；确认按钮禁用时给出原因 |
| 4 | 一键补任太守 | 只补空缺、不覆盖现任；候选人限本城、君主除外、已有职务除外 |
| 5 | 模板 ≤5 次点击 | 打开编成 → 点模板 → 确认，共 3 次 |
| 6 | 零存档影响 | 模板与批量均不改 `GameState` 形状，`SAVE_VERSION` 保持 2 |

## 2. 设计

### 2.1 批量同令（规则层）

```ts
// core/batch.ts
export function planBatchDevelop(state, actorFactionId, action, balance): BatchPlan; // { targets, skipped }
export function batchDevelop(state, actorFactionId, action, balance): CommandResult;
```

- 城池按 id 字典序遍历；逐城调用 `develop`，失败只记入 `skipped`，不中断。
- 成功城的 `city.developed` 事件照常返回；额外返回一条瞬时事件 `batch.completed { scope:'develop', done, skipped }` 供 UI 提示。
- 日志：丢弃逐城日志，只写一条汇总 `批量<指令名>：N 城完成，M 城跳过`（避免 10 城刷 10 行）。实现方式是把日志回退到批量前的快照再追加一条，不依赖 `appendLog` 的裁剪规则。
- 全部失败时返回 `E_PREREQUISITE` 与首条原因，状态不变。

### 2.2 一键补任太守（规则层）

```ts
export function planAppointGovernors(state, actorFactionId, balance): { assignments, vacancies };
export function appointGovernors(state, actorFactionId, balance): CommandResult;
```

- 只处理 `governorId === null` 的本势力城池，**不覆盖现任**。
- 候选：存活、本势力、`cityId` 为该城、非君主；按政略 → 魅力 → id 排序。
- 每个候选都走 `planAppoint`（一人一职、俘虏、君主等规则不重复实现），第一个通过者入选。
- 逐条调用 `appoint` 落盘（保留「任命 X 为 Y 太守」的日志），末尾补一条汇总。
- 无空缺或无候选人时返回 `E_PREREQUISITE` 并给出差异化原因。

### 2.3 编成模板（纯 UI + localStorage）

```ts
// app/military/armyTemplates.ts
export interface ArmyTemplate { id: string; name: string; mix: Record<string, number>; }
loadArmyTemplates(): ArmyTemplate[]      // 损坏/不可用时返回 []
saveArmyTemplates(t): void               // 写失败静默
addArmyTemplate(existing, mix): ArmyTemplate[]  // 上限 6，超出丢最旧
```

- 只存**兵种配比**，不存兵力/粮草/武将——那三项取决于目标城与当月在编武将。
- `id`/`name` 由已有模板序号推导（`tpl-N` / `模板 N`），不用 `Date.now()`，保证测试可复现。
- 保存为自动命名，避免引入文本输入（`P3-08` 只允许命名类输入，此处无必要）。
- 存储损坏时 `sanitize` 掉非法项并返回空数组。

### 2.4 UI 接入

| 位置 | 改动 |
| --- | --- |
| HUD | 新增「批量」按钮（终局禁用并给原因），打开 `BatchDevelopDialog` |
| 批量弹窗 | 9 条指令 chips + 实时预览「可执行 N 城 · 跳过 M 城」+ 一次确认；结果走 toast |
| 人事 · 官职页 | 「太守」标题旁「一键补任」按钮，禁用原因来自 `can('personnel.appointGovernors')` |
| 编成弹窗 | 顶部「编成模板」区块：模板 chips（点击套用）+「存为模板」 |

## 3. 边界与错误

| 场景 | 处理 |
| --- | --- |
| 本月已执行全部城池 | `can` 返回 `E_PREREQUISITE`，确认按钮禁用并显示原因 |
| 部分城缺资源/无执行人 | 跳过并计数，批量整体仍成功 |
| 某城执行时抛异常 | 不捕获（与逐城一致，异常即 bug，由测试兜底） |
| 空缺太守位无本城武将 | 跳过该城；全部无候选时返回失败并说明 |
| 模板超过 6 个 | 丢最旧，无删除 UI（YAGNI） |
| 终局局面 | 批量按钮禁用，原因复用 `outcomeHoldMessage` |

## 4. 测试

- `test/core/batch.test.ts`（5 例）：一次完成 + 单条汇总日志、重复批量失败、部分失败仍成功、补任太守只填空缺且不越界、无空缺时失败。
- `test/app/BatchDevelop.test.tsx`（2 例）：HUD → 弹窗 → 一次确认出 toast；再开时确认禁用且有原因。
- `test/app/armyTemplates.test.ts`（4 例）：存取一致、id/名称递增可复现、上限淘汰、损坏数据不抛。
- 全量 **544 passed**；typecheck / lint / prettier / build 通过（主 chunk 203.32 KB）。

## 5. 明确不做

- 地图多选与框选：与纯鼠标风格冲突，且批量已覆盖「多城同令」的核心诉求。
- 批量出兵/批量外交：风险高、需逐城校核目标，留待有真实需求再做。
- 模板命名与删除 UI：自动命名 + FIFO 已够用。
- AI 使用批量命令：AI 走原有逐城决策，避免改变平衡基线。
