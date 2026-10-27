# P4-06 存档迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 建立真实可用的存档版本链（v1 → v2）：校验和先于迁移校验、旧档字段显式回填、宿主与主菜单同步支持 v2、损坏档一律拒绝并给出可操作提示。

**Architecture:** `SAVE_VERSION` 升到 2；`deserializeSave` 顺序改为「JSON → format → 内外版本一致 → meta → **校验和** → 迁移 → 形状 → 不变式 → 冻结」；`MIGRATIONS[1]` 调用运行时兜底同一批函数回填兵役池/马匹/兵种质量；宿主 `parseEnvelope` 版本白名单放宽到 `[1, 2]`；主菜单用摘要 `version` 与失败 `kind` 做差异化提示。

**Tech Stack:** TypeScript / Vitest / Zod / C++17（CivetWeb）/ CMake。

**设计稿:** `docs/superpowers/specs/2026-10-27-p4-06-save-migration-design.md`（实现以此为准）

**Scope:** 不做存档压缩、缩略图生成、云同步、P4-07 缓存与性能；不迁移事件与配置数据。

---

### Task 1: core 版本链与顺序修正

**Files:**
- Modify: `web/src/core/save.ts`
- Modify: `web/src/core/types.ts`
- Modify: `web/src/core/state.ts`
- Modify: `web/src/app/store/gameStore.ts`
- Modify: `web/src/test/core/save.test.ts`
- Modify: `web/src/test/core/succession.test.ts`
- Modify: `web/src/test/core/diplomacy.test.ts`
- Create: `web/src/test/fixtures/save-v1-p3.json`
- Create: `web/src/test/core/saveMigration.test.ts`

- [x] `SAVE_VERSION` 改 2；`GameState.version` 由字面量 `1` 改 `2`；`initGame` 写入 2；`assertValid` 的"version 必须为 1"改为当前版本
- [x] `deserializeSave(raw, context)` 新增必填 `context: { balance: Balance }`，实现设计稿 §3.2 的九步顺序；**校验和必须在迁移之前**
- [x] 新增"包络 `file.version` 与内层 `state.version` 必须相等"检查，失败信息保留"存档版本"字样
- [x] `MIGRATIONS[1] = migrateV1ToV2`，按设计稿 §3.4 回填：`city.manpower` / `city.garrisonMix` / `city.garrisonQuality` / `faction.horses` / `army.quality` / `state.personnel` / `state.version`
- [x] 回填调用运行时同一函数：`economy.manpowerCap`、`battle.cityGarrisonMix`、`battle.cityGarrisonQuality`、`battle.armyQuality`；`horses` 用 `balance.factionTraits[id]?.initialHorses ?? 0`
- [x] 迁移整体包 try/catch，异常按 `corrupt` 返回，`deserializeSave` 永不抛异常
- [x] 失败结果增加 `kind: 'too-new' | 'corrupt'`；删除已被迁移取代的 `withPersonnel`
- [x] 同步 5 处调用点（gameStore + 3 个测试文件）传 `{ balance: data.balance }`
- [x] 落地真实 v1 fixture：`initGame(seed 42)` 为源，删除 P4 新增字段、`version: 1`、日志裁剪到 3 条、`pendingEvents` 清空，按 v1 规则重算 FNV-1a；生成方法写进测试文件头注释

**测试：** 新档 v2 往返一致；v1（P3 形态）载入成功且回填值等于兜底函数输出；v1（P4-04b 形态）字段不被改写；迁移改动的档仍能通过校验（顺序回归）；内外版本不一致 / 校验和不符 / 形状损坏 / 不变式失败 / JSON 破损 / version=3 全部拒绝且 `kind` 正确。

**验证：** `npm run typecheck && npx vitest run src/test/core src/test/data && npm test` → 全绿；`saveMigration.test.ts` 12 例、全量 495 passed（当时基线）。

### Task 2: 宿主版本白名单与冒烟

**Files:**
- Modify: `host/src/saves.cpp`

- [x] 新增 `kMinSaveVersion = 1` / `kMaxSaveVersion = 2` 常量
- [x] `parseEnvelope` 的 `version != "1"` 改为：剥引号后解析整数，落在区间外即拒绝（PUT 与列表摘要共用同一函数）
- [x] 保持"宿主不解析 state"约束，GET/DELETE 行为不变

**验证（冒烟）：** `cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j` 通过；手工包的 v1/v2 包络 PUT 204、`GET /api/saves` 摘要 `version` 正确、GET 原样、DELETE 204、`version: "3"` / `"x"` / `0` / `1.0` 均 400。

### Task 3: 主菜单差异化提示

**Files:**
- Modify: `web/src/app/menu/MainMenu.tsx`
- Modify: `web/src/app/store/gameStore.ts`
- Modify: `web/src/test/app/MainMenu.test.tsx`

- [x] `enterSlot` 失败时透出 `kind`（`too-new` / `corrupt`）
- [x] 槽位卡：摘要 `version > SAVE_VERSION` 时显示「存档版本 v{n} 高于当前游戏支持的 v{s}；请升级游戏，或删除该档后重开」并禁用"继续"
- [x] 载入失败：对应卡片内联 `slot-warning`，`too-new` 与 `corrupt` 两套文案，均引导"可删除后重开新局"
- [x] 不改变既有主路径（继续 / 开新局 / 删除 / 刷新）与二次确认删除流程

**验证：** MainMenu 8/8；全量 498 passed；lint 干净。

### Task 4: 文档与全量验证

**Files:**
- Modify: `docs/PROGRESS.md`、`docs/code-design/04-phase-tasks.md`、`README.md`

- [x] `PROGRESS.md`：当前阶段/测试基线、§6.38「P4-06 已完成」、风险清单（v1 档升级后首次载入走迁移；存成 v2 后旧版本游戏不可读；旧宿主×新前端写档 400）
- [x] `04-phase-tasks.md`：P4-06 标记 DONE
- [x] `README.md`：当前状态行 + P4-06 条目
- [x] `npm run typecheck && npm run lint && npx prettier --check src && npm test && npm run build`
- [x] 宿主端到端：真实序列化器产出的 v2 档 PUT 204 / 列表 `version=2` / GET 200 / DELETE 204
- [x] `bc-code-review` 复检：总分 91/100，allow_merge = true（无 critical/high）；审查中已就地修复两处（too-new 判定提前、非存档类失败不再误报"存档损坏"），另留 medium/low 观察项记录在案

---

## 完成定义（DoD）

- 三条验证链全绿：web 全量测试（55 files / 498 passed）、typecheck/lint/build、宿主端到端冒烟。
- 真实 v1 fixture 可载入且回填值与运行时兜底一致；六类损坏档全部拒绝。
- 固定种子回放不受影响（存档往返哈希一致）。
- 文档与任务表状态同步更新。
