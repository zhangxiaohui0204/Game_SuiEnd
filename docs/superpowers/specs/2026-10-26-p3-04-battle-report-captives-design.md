# P3-04 战前 / 战报 / 俘虏设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-26 |
| 状态 | 已实施 |
| 对应任务 | P3-04 战前/战报/俘虏 |
| 影响范围 | `web/src/app/military/ArmyOrdersDialog.tsx`、`BattleReportDialog.tsx`、`CaptiveDialog.tsx`、`MilitaryOverview.tsx`、`MilitaryPanel.tsx`、`GameShell.tsx`、`styles.css`、测试 |
| 不在本次范围 | 战棋回放、单挑受伤/死亡、俘虏押送、P3-06 人事面板完整俘虏页 |

## 1. 目标

- 战前可设置阵法、0–2 个战法、单挑、战败围城；
- 战报展示阵法、战法、单挑、士气、围城、俘获；
- 俘虏可招降/收押/释放/处决；
- 释放/处决二次确认，处决使用危险色；
- 战报关闭后仍可从军务面板处理俘虏。

## 2. 战前军令

组件 `ArmyOrdersDialog`：

- 入口：军务面板军团卡、城市军事页“战前军令”；
- 阵法：4 选 1，显示攻/守系数；
- 战法：`availableTactics(state, army, balance)` 只列已解锁，最多 `combat.maxTactics`；
- 单挑：主将武力 < `combat.duelMinMight` 时禁用并显示原因；
- 围城：注明仅出征战斗生效；
- 确认：`army.orders`，按钮禁用原因来自 `can()`；
- 不改规则层，不新增状态字段。

## 3. 战报

`BattleReportDialog` 继续接收瞬时 `BattleReport[]`，新增：

- 阵法名称、战法名称、单挑胜负与分数、围城等级、双方士气；
- 现有伤亡/战力/残军；
- 俘获名单；
- 有俘获时“处理战俘”按钮；
- 战报关闭后俘虏仍在 `GameState.personnel.captives`。

## 4. 俘虏

组件 `CaptiveDialog`：

- 入口：军务面板“俘虏 N”、战报“处理战俘”；
- 四动作：
  - 招降：选付款城与礼金，显示成功率区间/近似值，走 `personnel.persuade`；
  - 收押：关闭弹窗，保持俘虏状态；
  - 释放：二次确认，走 `personnel.release`；
  - 处决：危险色二次确认，走 `personnel.execute`；
- 无俘虏时显示空状态；
- 操作成功/失败用面板内 notice；
- 与 P3-06 共享，避免人事面板重复实现。

## 5. 接线

- `GameShell` 增加 `captivesOpen`；战报“处理战俘”关闭战报并打开俘虏弹窗；
- `MilitaryOverview` 增加俘虏入口与军令入口；
- `MilitaryPanel`（城市军事页）增加军令入口；
- 所有写操作走 `dispatch`，按钮原因走 `can()`；
- 不新增存档字段，战报不写存档。

## 6. 测试

- 战前军令写回阵型/战法；
- 战报展示阵法/战法/单挑/俘获，并可打开俘虏；
- 俘虏四动作存在；
- 释放二次确认；
- 处决红色二次确认与状态变更；
- 全量 typecheck/lint/test/build。

## 7. 风险

- 战报仍是文字报告，不做逐回合回放；
- 招降成功率显示近似百分比，不是低/中/高区间；
- 单挑只影响士气，不影响生死；
- 俘虏押送/交换/招降失败忠诚变化仍由 P2-01 规则消费；
- 城市军事页与军务面板入口重复，按钮文案保持一致即可。
