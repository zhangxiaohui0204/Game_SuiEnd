# P3-10 通用组件与视觉动效设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-26 |
| 状态 | 已实施 |
| 对应任务 | P3-10 通用组件 |
| 影响范围 | `web/src/app/common/*`、`PolicyPanel`、`PersonnelScreen`、`MilitaryOverview`、`DiplomacyPanel`、`GameShell`、`styles.css`、测试 |
| 不在本次范围 | 全面替换所有原生按钮、完整设计系统文档、图标库 |

## 1. 新增组件

| 组件 | 职责 |
| --- | --- |
| `Button` | primary/ghost/danger、disabled reason、loading/aria-busy |
| `Tabs` | role=tablist/tab、aria-selected、点击切换、count |
| `Modal` | Radix 遮罩、标题/描述、关闭、footer |
| `Tooltip` | hover/focus 补充说明，不作为唯一信息 |
| `Toast` | success/error 与 role=status/alert |
| `StatBar` | 增加 meter 语义（min/max/now） |
| `EmptyState` | 空列表标题/说明/操作 |
| Portrait | 复用既有 `OfficerPortrait`，不新增重复实现 |

## 2. 已接入

- `PersonnelScreen` 四页签改用 `Tabs`；
- `MilitaryOverview` 空军团与 `DiplomacyPanel` 空势力改用 `EmptyState`；
- `GameShell` toast 改用 `Toast`，结算警告按钮加 `Tooltip`；
- `PolicyPanel` 颁布/替换按钮改用 `Button`；
- `StatBar` 增加 `role=meter`；
- `Modal` 先作为通用组件与测试基座，业务弹窗后续逐步迁移。

## 3. 视觉/动效

- 统一 `--motion-fast` / `--motion-base`；
- 按钮、卡片、势力项、事件选项有 140ms 边框/背景过渡；
- Modal 淡入/位移 220ms；
- `prefers-reduced-motion` 下动画/过渡缩短到 0.01ms；
- 不改变布局与点击路径。

## 4. 约束

- 无 `alert`/`confirm`/`prompt`；
- 禁用态统一有 `title`/`reason`；
- Tooltip 只做补充，不承载唯一关键信息；
- 不引入新依赖（Radix Tooltip 已在依赖中）。

## 5. 测试

- Button 禁用原因/loading；
- Tabs aria-selected；
- Modal 关闭、StatBar meter；
- Tooltip hover；
- EmptyState/Toast 角色；
- 全量 444 项通过。

## 6. 风险

- 全面替换原生按钮尚未完成，后续新增代码仍可能绕过 `Button`；
- `Modal` 暂未被业务弹窗使用；
- Tooltip 使 Radix 代码进入主包，构建体积超过 500KB 警告，P3-11 处理；
- jsdom 无真实视觉回归，需 P3-11 浏览器检查。
