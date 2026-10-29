# 架构治理方案：护栏、规则修订与拆分（设计稿）

日期：2026-10-29
状态：**已实施**（护栏/规则修订/两项拆分见 `PROGRESS.md` §6.48；评审跟进的注释剥离、contracts 契约层与 R5 见 §6.49）
来源：架构评价（graphify 图谱 + 静态核查）结论

## 1. 背景与动机

2026-10-29 对项目做了整体架构评价，结论：七条设计原则中六条有直接代码证据，架构纪律处于高水准；同时发现四类需要治理的问题：

1. **架构不变量无 CI 断言**：core 纯度、确定性、命令唯一入口等规则靠人肉遵守；且 `build.yml` 只跑 `build + check:events`，**`npm test`（544 用例基线）根本没有在 CI 执行**。
2. **文档规则与代码现实矛盾**：`docs/code-design/01-architecture.md` 写「`data` 不 import `core`」，但 `web/src/data/scenario.ts:5` 存在 `import type { Scenario } from '../core/types'`；反向的 `core → data` type-only 引用有 24+ 处（`Balance`/`City`/`Faction`/`Officer` 契约类型）。应用层直接读数据层（`gameStore.ts:23-26` 加载注入）在文档中无明确说法。
3. **`core/military.ts` 49KB**：路线、编成、机动军令、战斗预估、出征预览、回合行军结算六种职责混在一个文件，是第二名（`diplomacy.ts` 27.7KB）的近两倍。
4. **`core/commands/index.ts` 14.8KB 单文件**：registry 机制 + 25 个命令的 `can/validate/execute` 分发集中一处，命令数量只会增长。

## 2. 目标与非目标

**目标**

- 架构不变量由机器断言，进入 CI；测试基线进入 CI。
- 依赖规则修订后与代码事实一致，消除文档矛盾。
- `military.ts` 与 `commands/index.ts` 拆为单一职责的小文件，外部导入路径不变，544 基线不回归。

**非目标**

- 不做 eslint 规则重复约束（`check:arch` 已覆盖，YAGNI）。
- 不拆 `diplomacy.ts`、`personnelCommands.ts` 等其他大文件（本次只动评价中点名的两处）。
- 「命令唯一入口」「UI 不计算规则数值」两条语义规则**不做静态断言**（误报率高），仅在文档中保留为评审规则——诚实降级，不做假护栏。
- 不引入 dependency-cruiser 等新依赖。

## 3. 方案：护栏先行，重构殿后（方案 A）

实施顺序：护栏 → 规则修订 → military 拆分 → commands 拆分。每步独立提交、基线可验证；重构全程被护栏保护。

### 3.1 §1 护栏：`check:arch` 架构断言

**新文件** `web/scripts/check-arch.mjs`（Node 零依赖 ESM 脚本，模式对齐现有 `web/scripts/perf-probe.mjs`），扫描 `web/src` 源码断言 4 条规则：

| 规则 | 范围 | 禁止 | 豁免 |
| --- | --- | --- | --- |
| R1 core 纯度 | `web/src/core/**` | import `react`/`react-dom`/`@radix-ui/*`/`zustand`；`document.`/`window.`/`localStorage` 字面调用 | 无 |
| R2 确定性 | `web/src/core/**` | `Math.random`/`Date.now` | 仅 `web/src/core/rng.ts` |
| R3 data 底层 | `web/src/data/**` | import `app/**`（运行时与类型都禁） | 无 |
| R4 core 独立 | `web/src/core/**` | import `app/**`；import `data/**` 的**运行时值** | `import type ... from '../data/schemas'`（现状 24+ 处，显式豁免） |

实现要点：

- 检测核心写成纯函数（输入文件列表与文件内容，输出违规列表），便于单测。
- import 解析用正则匹配 `import ... from '...'` 与 `import '...'`，识别 `import type` 前缀区分类型导入。
- 违规输出 `文件:行号 规则号 说明`，非零退出码。
- `web/package.json` 增加脚本：`"check:arch": "node scripts/check-arch.mjs"`。
- 脚本自身配套测试 `web/src/test/scripts/check-arch.test.ts`：用内联 fixture 字符串验证每条规则的命中与放行（含 type-only 豁免用例），fixture 不落盘（纯函数化后可直接测）。

### 3.2 §2 CI 修订：补测试与护栏

`.github/workflows/build.yml` 在「Check event definitions」步骤后追加：

```yaml
      - name: Run test suite
        working-directory: web
        run: npm test

      - name: Check architecture invariants
        working-directory: web
        run: npm run check:arch
```

### 3.3 §3 规则修订：`01-architecture.md` 硬性依赖规则表

修订 `docs/code-design/01-architecture.md` §3「硬性依赖规则」表，使规则与代码事实一致：

| 原规则 | 修订后 |
| --- | --- |
| `data` 不 import `core` | `data` 不 import `app`；`data` 与 `core` 之间允许 **type-only** 引用（类型契约由 `data/schemas` 持有，`core` type-only 消费；不产生运行时环） |
| （无对应条目） | 新增：应用层允许直接读数据层（加载注入 `core` 所需数据 + 面板读取类型），`UI → 应用 → {core, 数据}`；`core` 仍不 import `app`/`data` 运行时值 |

同步检查：`docs/code-design/README.md` 设计原则区若引用旧表述则一并更新（已核实 README 未写四层依赖字句，仅模块表，无需改动）。

### 3.4 §4 拆分 `core/military.ts` → `core/military/` 目录

按职责段拆为 6 个文件，原 `military.ts` 变为 `military/index.ts` barrel（re-export 全部公开导出），**外部 `from '../core/military'` 导入路径不变，调用方与测试零改动**：

| 新文件 | 现有导出（military.ts 行号） |
| --- | --- |
| `military/route.ts` | `MarchRoute`、`routeOf`、`currentCityOf`、`findMarchRoute`（L136–241） |
| `military/formations.ts` | `planCreateArmy`、`createArmy`（L242–401） |
| `military/orders.ts` | `planMarch`/`march`/`planDisband`/`disband`/`planRetreat`/`retreat`/`planResupply`/`resupply`/`availableTactics`/`planOrders`/`orders`（L402–820） |
| `military/estimate.ts` | `BattleEstimate`、`estimateBattle`（L821–889） |
| `military/preview.ts` | `MarchTargetOption`、`MarchPreview`、`marchTargetOptions`、`marchPreview`（L890–1203） |
| `military/movement.ts` | `MovementResolution`、`supplyOpenOf`、`resolveMovement`（L1204–文末） |
| `military/index.ts` | barrel：`export * from './route'` 等六条 |

约束：文件间私有辅助函数跟随唯一使用方迁移；两处以上使用时放 `military/internal.ts` 并用具名导出。每迁移一段跑一次 `npm test`、提交一次（六段 = 六个提交）。

### 3.5 §5 拆分 `core/commands/index.ts` → 域文件

- `commands/registry.ts`：`register()` 机制与 `HandlerFor` 类型（现 L105–109），新增 `getHandler()` 供分发使用。
- 域文件按 core 模块同名对应，各自 import 时调用 `register()`：
  - `commands/city.ts`：`city.develop`、`city.batchDevelop`
  - `commands/turn.ts`：`turn.end`、`settings.historyInertia`
  - `commands/personnel.ts`：`personnel.recruit`/`reward`/`persuade`/`release`/`execute`/`appoint`/`appointGovernors`/`dismiss`（8 个）
  - `commands/army.ts`：`army.create`/`march`/`disband`/`retreat`/`resupply`/`orders`（6 个）
  - `commands/diplomacy.ts`：`diplomacy.action`
  - `commands/policy.ts`：`policy.enact`、`policy.repeal`
  - `commands/event.ts`：`event.choose`
  - `commands/ai.ts`：`ai.run`
  - `commands/succession.ts`：`succession.setHeir`
  - `commands/intel.ts`：`intel.recon`
- `index.ts` 瘦身为：import 全部域文件（触发注册）+ `can`/`validate`/`execute` 分发与现有公共导出（`HISTORY_INERTIA_*`、`historyInertiaOf` 等保持原位或显式 re-export），对外 API 完全不变。
- 注意：现有 `can` 内含按命令类型的内联可用性判断（L269–403），拆分时判断逻辑跟随各域文件，`can` 保留查表分发。

## 4. 验收标准

1. `npm run check:arch` 通过，且人为注入违规（如临时在 core 加 `import react`）时脚本以非零码失败。
2. `build.yml` 包含 `npm test` 与 `npm run check:arch` 两步且 CI 全绿。
3. 全程测试只增不减（≥544 基线 + 新增 `check-arch.test.ts`）。
4. 拆分后 `grep -r "from '.*core/military'"` 与 `from '.*core/commands'` 的既有调用方无需改动即通过。
5. 图谱 `--update` 复跑后无孤儿/幽灵节点（旧 `military.ts` 单体节点被新目录节点替换）。

## 5. 风险与回退

| 风险 | 缓解 |
| --- | --- |
| check:arch 正则误报/漏报（如多行 import） | 检测函数纯函数化 + fixture 单测覆盖多行 import 与 `import type` 形态 |
| military 拆分引入循环依赖（段间互相引用） | 迁移前按行号段确认引用方向；护栏 R4 + `madge` 式循环检测不在本次范围，靠拆分时人工确认 + 基线回归兜底 |
| barrel 导致打包体积回归 | 现状 Vite 手动分包已固化主包体积（532→241KB）；拆分后跑 `npm run build` 对比产物体积，超标即回退 |
| 规则修订被误解为"放松标准" | 修订同时新增 `data 不 import app` 断言，净收紧而非放松 |
