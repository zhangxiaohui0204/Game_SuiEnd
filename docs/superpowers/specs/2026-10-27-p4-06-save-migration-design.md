# P4-06 存档迁移设计（版本链 v1 → v2 · 校验和前置 · 损坏档处理）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-27 |
| 状态 | 待用户评审 |
| 对应任务 | P4-06 存档迁移 |
| 上游文档 | `docs/superpowers/specs/2026-10-19-save-system-design.md`（SaveFile v1、双文件、API 契约） |
| 影响范围 | `web/src/core/save.ts`、`web/src/core/state.ts`、`web/src/core/types.ts`、`web/src/app/store/gameStore.ts`、`web/src/app/menu/MainMenu.tsx`、`host/src/saves.cpp`、`web/src/test/**` |
| 不在本次范围 | 存档压缩/缩略图生成、云同步、P4-07 缓存与性能、事件与数据的版本迁移 |

## 1. 目标与验收

任务验收（`04-phase-tasks.md` P4-06）：**v1 档可在当前版本载入；损坏档被拒绝**。

细化为四条可验证目标：

1. **旧档可载入且口径一致**：所有 `version: 1` 存档（含 P1–P3 时期缺 `personnel`/兵役池/马匹/兵种质量的档，与 P4-04a/04b 时期字段已齐但版本号仍为 1 的档）都能载入，且载入后各字段与"新建同进度档"口径一致。
2. **校验和先于迁移**：校验和在迁移之前对原始载荷验证，合法旧档不会因为迁移改动 state 而被误判损坏。
3. **损坏档一律拒绝**：JSON 破损、`format` 不符、包络与内层版本不一致、校验和不符、形状损坏、不变式失败、版本高于当前，全部 fail-closed 并返回可读原因，绝不产生半初始化状态。
4. **版本过高可在列表阶段识别**：摘要文件已含 `version`，主菜单无需读取全量档即可提示版本过高并禁用"继续"。

## 2. 现状问题

| # | 问题 | 证据 |
| --- | --- | --- |
| 1 | 迁移链从未真正执行 | `MIGRATIONS[1]` 是恒等函数，`SAVE_VERSION` 仍为 1，`while (version < SAVE_VERSION)` 永不进入 |
| 2 | **校验和与迁移顺序颠倒**（核心缺陷） | `deserializeSave` 先迁移（L419-431）后校验校验和（L440）；一旦迁移改动 `state`，存档内校验和必然与迁移后不符，合法旧档会被判成"损坏" |
| 3 | 宿主只认 `version == "1"` | `host/src/saves.cpp:185`；升 v2 后 PUT 直接 400，且列表摘要校验失败会让**所有槽位显示"摘要缺失"** |
| 4 | 无真实旧档样本，损坏档处理不对等 | 现有兼容测试都是"把新档删字段"模拟；读档失败只在主菜单显示一行 `E_SAVE_VERSION · …`，与"摘要缺失"的引导式处理不一致 |

## 3. 版本链设计

### 3.1 版本定义

| 版本 | 范围 | 特征 |
| --- | --- | --- |
| v1 | P1-10b ~ P4-04b 期间写出的全部存档 | 包络与 `state.version` 均为 1；可能缺 `personnel`、`city.manpower`、`city.garrisonMix`、`city.garrisonQuality`、`army.quality`、`faction.horses` |
| v2 | 本次起写出的存档 | 上述字段全量存在；`state.version = 2` |

- `SAVE_VERSION` 1 → 2；包络 `file.version` 与内层 `state.version` 同时为 2。
- `GameState.version` 由字面量 `1` 改为 `2`；`state.ts` 的 `initGame` 与 `assertValid` 同步，任何"version 必须为 1"的断言改成当前版本。
- `meta` 结构不变（迁移不触碰 meta），因此 `SaveMeta`/`isMeta` 无需改。

### 3.2 反序列化顺序（新）

| 步 | 检查 | 失败归类 |
| --- | --- | --- |
| 1 | JSON 可解析且为对象 | corrupt |
| 2 | `format === 'sui-end-save'` | corrupt |
| 3 | `file.version` 为整数，且与 `state.version` 相等 | corrupt |
| 4 | `meta` 形状（`isMeta`） | corrupt |
| 5 | **对迁移前 `{meta, state}` 计算 FNV-1a 并比对 `checksum`** | corrupt |
| 6 | 版本链迁移：按 `file.version` 逐级升到 `SAVE_VERSION` | 版本高于当前 → too-new；缺迁移步骤 → corrupt |
| 7 | 迁移后 `validateStateShape`（要求 `state.version === SAVE_VERSION`） | corrupt |
| 8 | `assertValid` 不变式校验 | corrupt |
| 9 | `deepFreeze` | — |

**为什么把校验和提到迁移之前**：历史 v1 档的校验和是对"未迁移载荷"（含 `state.version: 1`、尚无兵役池字段）计算的。迁移必然改动 state，若沿用旧顺序（先迁移后校验），所有合法旧档都会因校验和不符被拒绝。迁移后不再重新计算校验和——迁移是代码行为而非文件内容，重新写回时（自动/手动存档）才生成 v2 校验和。

**为什么新增"内外版本一致"检查**：包络 `version` 不在校验和覆盖范围内，而内层 `state.version` 参与校验和。若只允许按包络版本迁移，手改包络即可绕过迁移或伪造高版本；要求两者相等后，任何单侧改动都会被第 3 或第 5 步拦截。

### 3.3 迁移函数形态

```ts
/** 迁移上下文：回填兵役池等字段需要平衡配置，与 initGame 同源。 */
export interface MigrationContext {
  balance: Balance;
}

/** 单步迁移：输入原始包络，返回升级一级后的包络。 */
type MigrationStep = (
  file: Record<string, unknown>,
  context: MigrationContext
) => Record<string, unknown>;

const MIGRATIONS: Record<number, MigrationStep> = { 1: migrateV1ToV2 };
```

- `deserializeSave(raw, context)` 新增**必填**第二参数（不给默认值，避免漏传导致回填值错误）。调用点共 5 处，需同步传入 `{ balance }`：`web/src/app/store/gameStore.ts`、`web/src/test/core/save.test.ts`、`succession.test.ts`、`diplomacy.test.ts`。
- 迁移只做"补齐 + 规范化"，不做数值再平衡，也不删除任何既有字段。
- 迁移步骤内逐级更新 `file.version` 与 `state.version`，保证第 7 步形状校验能通过。
- **迁移必须包在 try/catch 中**：迁移在第 7 步形状校验之前执行，此时 state 尚未验证，畸形数据可能让回填函数抛异常。任何抛出都按 `corrupt` 返回（「存档迁移失败：…」），保证 `deserializeSave` 永不向外抛异常、始终 fail-closed。
- 版本相关失败信息保留"存档版本"字样（如「存档版本不一致：包络 v2，state v1」），既有断言 `message).toContain('存档版本')` 继续成立。

### 3.4 v1 → v2 回填清单

| 路径 | 触发条件 | 回填值 | 口径来源（单一实现） |
| --- | --- | --- | --- |
| `city.manpower` | 字段缺失 | `max(0, manpowerCap(city, balance) - city.garrison)` | `economy.manpowerCap`（与 `initGame` 同式） |
| `city.garrisonMix` | 缺失或总数 ≠ garrison | `cityGarrisonMix(city, balance)` | `battle.cityGarrisonMix`（运行时同一函数） |
| `city.garrisonQuality` | 缺失或总数 ≠ garrison | `cityGarrisonQuality(city)`（全劲旅） | `battle.cityGarrisonQuality` |
| `faction.horses` | 字段缺失 | `balance.factionTraits[id]?.initialHorses ?? 0` | 与 `initGame` 同式 |
| `army.quality` | 缺失或总数 ≠ 兵力 | `armyQuality(army)`（全劲旅） | `battle.armyQuality` |
| `state.personnel` | 字段缺失 | `{ officers: {}, captives: [] }` | 原 `withPersonnel` 行为，语义不变 |
| `state.version` | — | `1` → `2` | — |

设计说明：

- 前五项直接调用**运行时兜底所用的同一函数**，迁移结果与"继续用 `??` 兜底"的读法完全等价；任何一处口径调整会同时影响兜底与迁移，测试同步失败，避免两套逻辑漂移。
- `horses` 按势力 `initialHorses` 一次性发放，不按缺失月份补齐。理由：v1 档从未有马匹概念，一次性给到初始值是"该玩法从未存在"的最小假设；不给 0 是因为夏（骑兵偏好 70%、马匹经济核心）在旧档中会永久残废，与新建档差距过大。
- `personnel.officers` 仍补空映射，不逐将生成 career 记录，维持既有语义，避免向旧档注入"人事履历已结算过"的假事实。
- 已完整（P4-04b 形态）的 v1 档走同一条迁移：字段齐全则不改写数值，仅升版本号；因此迁移对两代 v1 档都成立。

### 3.5 失败种类

```ts
export type SaveFailureKind = 'too-new' | 'corrupt';

export type DeserializeResult =
  | { ok: true; state: GameState }
  | { ok: false; code: 'E_SAVE_VERSION'; kind: SaveFailureKind; message: string };
```

- `too-new`：版本高于当前支持版本（提示"请升级游戏"）。
- `corrupt`：其余全部（JSON / format / 版本字段 / 内外版本不一致 / meta / 校验和 / 形状 / 不变式 / 缺失迁移步骤）。
- 错误码沿用 `E_SAVE_VERSION`，不扩 `ErrorCode` 联合，改动面最小；UI 靠 `kind` 区分文案。

## 4. 宿主 C++ 改动

`host/src/saves.cpp`：

- 新增常量 `kMinSaveVersion = 1`、`kMaxSaveVersion = 2`；
- `parseEnvelope` 的 `version != "1"` 改为：剥引号后解析为整数，落在 `[kMinSaveVersion, kMaxSaveVersion]` 之外即拒绝。

行为影响：

| 端点 | 影响 |
| --- | --- |
| PUT `/api/saves/:slot` | 接受 v1/v2 包络（v1 用于兼容尚未升级的旧前端，v2 为当前写入版本） |
| GET `/api/saves` | 摘要校验放宽到 1..2；否则升版本后所有槽位会被判成 `summaryMissing` |
| GET / DELETE `/api/saves/:slot` | 不变（GET 原样返回，迁移在 web 侧完成） |

宿主依旧**不解析 state、不参与迁移**，"宿主不解析游戏状态"约束不变。

兼容提示：旧宿主 × 新前端（写 v2）会得到 400。本仓前后端同时构建，属可接受风险，记入 `PROGRESS.md` 风险清单。

## 5. Web 侧 UI 改动（主菜单）

1. **列表阶段预判**：`SlotSummary.version` 已在列表中，当 `summary.version > SAVE_VERSION` 时该卡渲染警告「存档版本 v{n} 高于当前游戏支持的 v{SAVE_VERSION}；请升级游戏，或删除该档后重开」，并禁用"继续"。
2. **载入失败可操作**：`enterSlot` 失败时记录失败槽位与 `kind`，在对应卡片内联显示：
   - `too-new`：「存档来自更新版本，当前游戏无法读取；可删除后重开新局。」
   - `corrupt`：「存档损坏（{message}）；可删除后重开新局。」
3. 删除沿用卡片既有"删除 → 确认删除"二次确认流程，不新增命令、不复用全局错误行。
4. 不改变已通过 P3-09 走查的主路径（继续 / 开新局 / 删除 / 刷新），只新增只读警告文案与禁用态。

## 6. 测试计划

| 层 | 用例 | 断言 |
| --- | --- | --- |
| core 迁移 | 真实 v1 fixture（P3 形态：有 personnel，无兵役池/马匹/兵种质量） | 载入成功；`manpower/garrisonMix/garrisonQuality/horses` 回填值等于运行时兜底函数输出；`state.version === 2` |
| core 迁移 | v1 fixture（P4-04b 形态：字段齐全、版本号仍为 1） | 载入成功；既有数值不被改写 |
| core 顺序 | 构造"迁移会改动 state"的档 | 迁移前的校验和通过校验，载入成功（回归本设计修掉的核心缺陷） |
| core 拒绝 | 内外版本不一致 / 校验和不符 / 形状损坏 / 不变式失败 / JSON 破损 / 未知版本 3 | 全部 `ok:false`，`kind` 与 message 正确 |
| core 往返 | `serialize → deserialize`（v2） | 状态 JSON 完全一致、RNG 序列同源、读档深冻结 |
| app UI | 摘要 version 高于当前 | 卡片显示版本过高警告，"继续"禁用 |
| app UI | 载入损坏档 | 卡片内联损坏提示，删除流程仍可重开 |
| host 冒烟 | v1/v2 包络 PUT / 列表摘要 / GET / DELETE；非法版本 `"3"`/`"x"` | 204 与正确摘要；非法版本 400 |

**Fixture 生成方式**（写进测试文件头注释，可复现）：

- 以 `initGame(data, SUI_617_SCENARIO, 42)` 为源，删除 P4 新增字段并按 v1 规则重算 FNV-1a，落盘 `web/src/test/fixtures/save-v1-p3.json`；
- 保留全部 40 城 / 6 势力 / 80 将 / 关系表以保证引用完整性；日志裁剪到 3 条、`pendingEvents` 清空以控制体积；
- 体积预估 ≈ 80–100KB（cities 17KB + officers 35KB + factions/关系/元数据），单文件可接受；
- P4-04b 形态用例在测试内由同一 fixture 补回字段构造，不额外提交第二份全量档。

**既有测试影响**（自检结论）：

| 位置 | 影响 | 处理 |
| --- | --- | --- |
| `save.test.ts` 全部用例 | `deserializeSave` 新增参数 | 传 `{ balance: data.balance }` |
| `save.test.ts`「format 或 version 不符被拒绝」 | 包络 version=2 且 state.version=1，现在命中"内外版本不一致" | message 断言保持 `toContain('存档版本')` 即可继续通过 |
| `save.test.ts`「旧档缺少 personnel」「引用损坏」 | 校验和已在测试内重算 | 语义不变，继续通过 |
| `succession.test.ts` / `diplomacy.test.ts` 存档往返用例 | 同签名变更 | 传 `{ balance: data.balance }` |
| `gameStore.test.ts` / `MainMenu.test.tsx` / `saveApi.test.ts` | 只用 `serializeSave`，序列化默认写 v2 | 无需改动；`saveApi.test.ts` 的摘要桩 `version: 1` 仍是合法 v1 摘要 |

## 7. 兼容与风险

- **真实旧档**：用户本机既有 v1 档在升级后首次载入走迁移；迁移只作用于内存，只有再次存档才写成 v2。
- **不可逆**：一旦某个槽位被存成 v2，旧版本游戏将无法读取该档（预期行为，记入 `PROGRESS.md`）。
- **混合版本**：旧宿主 + 新前端会在写档时报 HTTP 400；同仓构建可规避。
- **签名变更**：`deserializeSave` 新增 `context` 参数，`gameStore` 与既有测试同步修改。
- **未来版本**：新增版本时按同结构追加 `MIGRATIONS[n]`，并在 `kMaxSaveVersion` 与测试矩阵中同步登记。

## 8. 计划变更

- P4-06（2 人日）细化为三个子步骤：core 版本链与顺序修正 → 宿主版本白名单与冒烟 → UI 差异化提示与 fixture 回归。
- 依赖链不变（P1-10 → P4-06）；不影响 P4-07 之后的排期。
