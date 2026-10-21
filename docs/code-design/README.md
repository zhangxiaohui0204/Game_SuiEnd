# 《隋末·天下》代码设计文档

| 项目 | 内容 |
| --- | --- |
| 状态 | v0.5（P1 实施中） |
| 对应总体设计 | `../GAME_DESIGN.md` v0.5 |
| 首版范围 | 40 城、6 势力、80 名武将 |
| 开局 | 大业十三年（617 年）正月 |
| 目标平台 | Windows 10+ / Linux |
| 宿主 | C++17 + CivetWeb 1.15 |
| 前端 | React 18 + TypeScript + Vite |
| 交互 | 除 4 类命名输入外，纯鼠标 |

## 文档索引

| 文档 | 内容 | 读者 |
| --- | --- | --- |
| `01-architecture.md` | 进程/线程模型、模块划分、目录结构、运行时序、命令模型、回合流水线 | 所有人 |
| `02-module-spec.md` | 每个模块的职责、接口、依赖、命令目录、错误码 | 开发 |
| `03-build-and-host.md` | CivetWeb 源码包接入、CMake、静态服务、存档 API、双平台打包与 CI | 宿主/构建 |
| `04-phase-tasks.md` | P0–P5 阶段目标、任务清单、依赖、人日、验收标准 | 开发/项目管理 |
| `05-backend-interactions.md` | 后台模块交互通道、回合流水线、天气/道具扩展、背景图预留、实现清单 | 开发/评审 |

## 专题设计稿

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| `../superpowers/specs/2026-10-19-save-system-design.md` | 3 槽位宿主存档、双文件写入与序列化契约 | 已评审 |
| `../superpowers/specs/2026-10-21-ai-history-inertia-design.md` | AI 历史惯性、条件锚点、警惕/复仇与确定性预算 | 已评审 |

## 阅读顺序

1. 先读本文件与 `01-architecture.md`，确认“几个进程、几个模块、谁依赖谁”。
2. 再读 `02-module-spec.md`，确认每个模块的边界与命令契约。
3. 评审跨模块交互时读 `05-backend-interactions.md`，重点确认回合顺序、Effect/Modifier 通道与扩展槽位。
4. 宿主与构建同学读 `03-build-and-host.md`。
5. 开始编码前，按 `04-phase-tasks.md` 的 P0 任务逐项执行。

## 设计原则

1. **单一权威状态**：只有 `GameState` 是游戏事实来源；UI 状态、动画状态不写入存档。
2. **命令驱动**：玩家、AI、事件都通过同一套 `Command` 修改状态，禁止 UI 直接改数值。
3. **core 纯逻辑**：`web/src/core` 不依赖 React、DOM、浏览器 API，可在 Node 中无头运行。
4. **host 不含规则**：C++ 宿主只做静态托管、健康检查、可选存档，不知道“粮草”“忠诚”。
5. **先竖切再铺量**：P1 必须用 5 城跑通“开局 → 内政 → 出征 → 灭国 → 读档”，再进入 40 城。
6. **鼠标优先**：所有面板先画点击路径，再写组件；不引入拖拽/键盘依赖。
7. **确定性可复现**：固定种子 + 命令日志，任何 bug 都能重放。

## 进程与模块速览

**进程数：2 个（发布态）**

| 进程 | 角色 | 说明 |
| --- | --- | --- |
| `sui-end-host` | 本地宿主 | C++ 单进程；主线程 + 4 个 CivetWeb 工作线程，只服务静态文件与 API |
| 浏览器 | 游戏客户端 | React UI + TypeScript 规则引擎；所有玩法在这里运行 |

开发期额外有一个 `sim-cli`（Node）进程，仅用于批量模拟，不随游戏发布。

**模块数：4 层，约 40 个模块（含 UI 子面板）**

| 层 | 模块 |
| --- | --- |
| 宿主层 | `main`、`server`、`static`、`api`、`platform`、`log`、`version` |
| 应用层 | `shell`、`interaction`、`map`、`city`、`personnel`、`military`、`diplomacy`、`policy`、`event`、`report`、`gallery`、`save`、`common` |
| 规则层 | `types`、`rng`、`commands`、`turn`、`economy`、`city`、`personnel`、`policy`、`military`、`battle`、`diplomacy`、`events`、`ai`、`selectors`、`save`、`modifiers` |
| 数据层 | `schemas`、`loader`、`balance`、`content` |

详细边界见 `01-architecture.md` 与 `02-module-spec.md`。

## 阶段总览

| 阶段 | 周 | 主题 | 退出条件 |
| --- | --- | --- | --- |
| P0 | 1–2 | 仓库、CMake、CivetWeb、CI、Web 脚手架 | Windows/Linux 都能启动宿主并看到空白游戏页 |
| P1 | 3–8 | 垂直切片 | 5 城 3 势力，可完成一次内政、一次出征、一次读档 |
| P2 | 9–16 | 核心系统 | 40 城数据接入；人事/军事/外交/政策/事件/AI 可运行 |
| P3 | 17–24 | 五套面板 | 政策/军事/外交/人事/城池面板全部鼠标可操作 |
| P4 | 25–32 | 内容与打磨 | 双平台产物、存档迁移、性能与 UI 达标 |
| P5 | 33–38 | 平衡与发布 | 三次完整试玩通过，无 P0/P1 缺陷 |

程序任务合计 145 人日；内容 35 人日、美术 10 人日另计。任务拆分见 `04-phase-tasks.md`。

## 不在本目录讨论

- 历史事件文本、武将数值、城市数值：属于内容设计，放 `web/src/data/content/` 与总体设计第 3/5 章。
- 立绘风格与图集规范：见总体设计 8.2。
- 具体关卡平衡目标：见总体设计 11.3。
