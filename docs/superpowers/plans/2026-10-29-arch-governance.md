# 架构治理实施计划（护栏 / 规则修订 / 拆分）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为《隋末·天下》建立 CI 架构护栏（check:arch + 测试入 CI）、修订依赖规则文档、拆分 `military.ts` 与 `commands/index.ts`。

**Architecture:** 护栏先行（方案 A，见 `docs/superpowers/specs/2026-10-29-arch-governance-design.md`）：先让不变量可机器断言，再做规则修订，最后在护栏保护下做纯机械拆分（barrel 保持外部导入路径不变）。

**Tech Stack:** Node ESM 零依赖脚本（对齐 `web/scripts/perf-probe.mjs` 模式）、Vitest、GitHub Actions。

**关键代码事实（实施者必读）：**

- `web/src/core/commands/index.ts`：`can()` 是内联 switch（L269–403，每命令一段 planXxx 判断）；`execute()` 走 `handlers` Map（L105–109 register 机制）+ `assertValid` 收尾；`ai.run`（L168–176）与 `turn.end`（L178–212）的 handler 内部调用 `can`/`execute` —— 因此 `can/validate/execute/fail` 必须放在 `registry.ts`，域文件只 import registry，避免 index↔domain 循环。
- `web/src/core/military.ts`（约 1576 行）：L1–42 头注释+imports；L43–134 共享辅助（`MAX_DEPUTIES`/`INITIAL_ARMY_MORALE`/`addMix`/`addQuality`/`subtractMix`/`subtractQuality`/`normalizeMix`/`normalizeQuality`/`MilitaryFailure`/`CreatePlan`/`MarchPlan`）；L136–241 路线 + `fail`(217)/`armyIdFor`(221)/`isOfficerAvailable`(225)；L242–401 编成；L402–820 机动军令；L821–889 战斗预估；L890–1008 出征预览；L1009–文末 回合行军结算（含 `applyCapture`(1051)/`applyDefense`(1150)，只被移动结算使用）。L42 有 `export { scaleTroops, troopTotal }`（battle 再导出，barrel 必须保留）。

---

## Task 1: `check:arch` 脚本（护栏核心）

**Files:**
- Create: `web/scripts/check-arch.mjs`
- Modify: `web/package.json`（scripts 增加一行）

- [ ] **Step 1: 写入脚本**

```javascript
// web/scripts/check-arch.mjs
// 架构不变量断言（spec: docs/superpowers/specs/2026-10-29-arch-governance-design.md §3.1）。
// 纯函数 checkArch 供单测复用；CLI 入口在文件末尾。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function listFiles(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) listFiles(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

// 解析相对导入到 repo 内 src 下的 posix 相对路径；非相对导入返回 null。
function resolveSpecifier(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const parts = (relative(dirname(fromFile), join(dirname(fromFile), spec))).split(sep);
  const stack = [];
  for (const part of parts) {
    if (part === '..') stack.pop();
    else if (part !== '.') stack.push(part);
  }
  return stack.join('/');
}

function layerOf(srcRel) {
  if (srcRel.startsWith('core/')) return 'core';
  if (srcRel.startsWith('data/')) return 'data';
  if (srcRel.startsWith('app/')) return 'app';
  return 'other';
}

const IMPORT_RE = /import\s+(type\s+)?[\s\S]*?from\s*['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g;
const EXPORT_FROM_RE = /export\s+(type\s+)?[\s\S]*?from\s*['"]([^'"]+)['"]/g;

function lineOf(content, index) {
  return content.slice(0, index).split('\n').length;
}

function specHasSegment(spec, seg) {
  const parts = spec.replace(/\.(js|mjs|ts|tsx)$/, '').split('/');
  return parts.includes(seg);
}

/**
 * @param {{path: string, content: string}[]} files  path 为 src 下 posix 相对路径
 * @returns {{file: string, line: number, rule: string, message: string}[]}
 */
export function checkArch(files) {
  const violations = [];
  const BARE_BANNED_IN_CORE = /^(react|react-dom|zustand)(\/|$)|^@radix-ui\//;
  const API_BANNED_IN_CORE = [/(^|[^\w.])document\s*\./, /(^|[^\w.])window\s*\./, /(^|[^\w.])localStorage\s*\./];

  for (const { path, content } of files) {
    const layer = layerOf(path);
    const inCore = layer === 'core';
    const inData = layer === 'data';

    if (inCore) {
      if (!path.endsWith('core/rng.ts')) {
        const rnd = content.match(/Math\.random|Date\.now/g);
        if (rnd) {
          const idx = content.search(/Math\.random|Date\.now/);
          violations.push({ file: path, line: lineOf(content, idx), rule: 'R2', message: 'core 只允许 rng.ts 使用 Math.random/Date.now' });
        }
      }
      for (const re of API_BANNED_IN_CORE) {
        const m = content.match(re);
        if (m) {
          violations.push({ file: path, line: lineOf(content, content.indexOf(m[0])), rule: 'R1', message: `core 禁止浏览器 API：${m[0].trim()}` });
        }
      }
    }

    const specs = [];
    for (const re of [IMPORT_RE, EXPORT_FROM_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(content)) !== null) {
        const spec = m[2] ?? m[3];
        if (!spec) continue;
        specs.push({ spec, isType: Boolean(m[1]), index: m.index });
      }
    }

    for (const { spec, isType, index } of specs) {
      const line = lineOf(content, index);
      if (inCore && BARE_BANNED_IN_CORE.test(spec)) {
        violations.push({ file: path, line, rule: 'R1', message: `core 禁止导入 ${spec}` });
        continue;
      }
      if (inCore && spec.startsWith('.') && specHasSegment(spec, 'app')) {
        violations.push({ file: path, line, rule: 'R4', message: 'core 禁止导入应用层' });
        continue;
      }
      if (inCore && spec.startsWith('.') && specHasSegment(spec, 'data')) {
        if (!isType) {
          violations.push({ file: path, line, rule: 'R4', message: 'core 只允许 type-only 导入 data（运行时值禁止）' });
        }
        continue;
      }
      if (inData && spec.startsWith('.') && specHasSegment(spec, 'app')) {
        violations.push({ file: path, line, rule: 'R3', message: 'data 禁止导入应用层' });
      }
    }
  }
  return violations;
}

export function collectSrcFiles() {
  return listFiles(SRC, ['.ts', '.tsx']).map((abs) => ({
    path: relative(SRC, abs).split(sep).join('/'),
    content: readFileSync(abs, 'utf-8')
  }));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === statSync(process.argv[1]).isFile() ? import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop()) : false;
if (process.argv[1] && fileURLToPath(import.meta.url) === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  const violations = checkArch(collectSrcFiles());
  if (violations.length > 0) {
    for (const v of violations) console.error(`${v.file}:${v.line} [${v.rule}] ${v.message}`);
    console.error(`check:arch 失败：${violations.length} 处违规`);
    process.exit(1);
  }
  console.log('check:arch 通过：4 条不变量全部满足');
}
```

> 注：CLI 判定用 `process.argv[1]` 与模块 URL 的路径比对（Windows 反斜杠已归一）。若在 Windows 下比对失败导致脚本被测试导入时误执行，可改为更稳的 `import.meta.url === pathToFileURL(process.argv[1]).href`（`node:url` 的 `pathToFileURL`）。实施时以 `node scripts/check-arch.mjs` 正常退出、`vitest` 导入不触发 CLI 为准。

- [ ] **Step 2: 注册 npm 脚本**

`web/package.json` scripts 中加入：

```json
"check:arch": "node scripts/check-arch.mjs"
```

- [ ] **Step 3: 运行验证**

Run: `cd web && npm run check:arch`
Expected: `check:arch 通过：4 条不变量全部满足`，退出码 0

- [ ] **Step 4: 注入违规验证断言有效**

在 `web/src/core/rng.ts` 临时加一行 `const _probe = Math.random();`，重跑 `npm run check:arch`。
Expected: 输出 `[R2]` 违规、退出码 1。撤销该行，再跑一次确认恢复通过。

- [ ] **Step 5: Commit**

```bash
git add web/scripts/check-arch.mjs web/package.json
git commit -m "feat(arch): check:arch 架构不变量断言脚本（R1-R4）"
```

## Task 2: `check:arch` 单测（fixture 覆盖命中/放行）

**Files:**
- Create: `web/src/test/scripts/check-arch.test.ts`

- [ ] **Step 1: 写测试**

```typescript
// web/src/test/scripts/check-arch.test.ts
// 直接测纯函数 checkArch（fixture 内联，不落盘）。
// @ts-expect-error 无类型声明的 Node ESM 脚本
const { checkArch } = await import('../../../scripts/check-arch.mjs');

type File = { path: string; content: string };
const f = (path: string, content: string): File => ({ path, content });

describe('check:arch', () => {
  it('R1：core 导入 react 违规', () => {
    const v = checkArch([f('core/a.ts', `import { useState } from 'react';`)]);
    expect(v).toHaveLength(1);
    expect(v[0].rule).toBe('R1');
  });

  it('R1：core 调用 document 违规，注释外的 anchor.window 不误报', () => {
    const v = checkArch([f('core/a.ts', `const x = document.getElementById('a');\nconst y = anchor.window.from;`)]);
    expect(v).toHaveLength(1);
  });

  it('R1：core 导入 @radix-ui 与 zustand 违规', () => {
    const v = checkArch([
      f('core/a.ts', `import * as Tooltip from '@radix-ui/react-tooltip';`),
      f('core/b.ts', `import { create } from 'zustand';`)
    ]);
    expect(v).toHaveLength(2);
  });

  it('R2：core 非 rng.ts 使用 Math.random 违规；rng.ts 放行', () => {
    const v = checkArch([f('core/turn.ts', `const r = Math.random();`)]);
    expect(v.map((x) => x.rule)).toEqual(['R2']);
    expect(checkArch([f('core/rng.ts', `const r = Math.random();`)])).toHaveLength(0);
  });

  it('R3：data 导入 app 违规（含深层路径）', () => {
    const v = checkArch([f('data/loader.ts', `import { x } from '../app/store/gameStore';`)]);
    expect(v.map((x) => x.rule)).toEqual(['R3']);
  });

  it('R4：core 运行时导入 data 违规；type-only 放行', () => {
    const bad = checkArch([f('core/a.ts', `import { Balance } from '../data/schemas';`)]);
    expect(bad.map((x) => x.rule)).toEqual(['R4']);
    const ok = checkArch([
      f('core/a.ts', `import type { Balance } from '../data/schemas';`),
      f('core/b.ts', `import type {\n  City,\n  Officer\n} from '../data/schemas';`)
    ]);
    expect(ok).toHaveLength(0);
  });

  it('R4：core 导入 app 违规', () => {
    const v = checkArch([f('core/a.ts', `import { store } from '../app/store/gameStore';`)]);
    expect(v.map((x) => x.rule)).toEqual(['R4']);
  });

  it('app 层导入 core/data 不违规', () => {
    const v = checkArch([
      f('app/store/gameStore.ts', `import type { GameData } from '../../data/schemas';\nimport { can } from '../../core/commands';`)
    ]);
    expect(v).toHaveLength(0);
  });
});
```

- [ ] **Step 2: 运行**

Run: `cd web && npx vitest run src/test/scripts/check-arch.test.ts`
Expected: 8 passed

- [ ] **Step 3: 全量基线**

Run: `cd web && npm run typecheck && npm test`
Expected: typecheck 0 error；测试 ≥544 全过

- [ ] **Step 4: Commit**

```bash
git add web/src/test/scripts/check-arch.test.ts
git commit -m "test(arch): check:arch 规则 fixture 单测"
```

## Task 3: CI 补 `npm test` 与 `check:arch`

**Files:**
- Modify: `.github/workflows/build.yml`（"Check event definitions" 步骤之后）

- [ ] **Step 1: 插入两个步骤**

```yaml
      - name: Run test suite
        working-directory: web
        run: npm test

      - name: Check architecture invariants
        working-directory: web
        run: npm run check:arch
```

- [ ] **Step 2: 本地验证等价命令全绿**

Run: `cd web && npm test && npm run check:arch`
Expected: 全过

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/build.yml
git commit -m "ci: 补跑测试套件与架构不变量断言"
```

## Task 4: 规则修订（`01-architecture.md` 硬性依赖规则表）

**Files:**
- Modify: `docs/code-design/01-architecture.md`（§3 硬性依赖规则表，约 L76–84）

- [ ] **Step 1: 修订两行**

将 `| \`data\` 不 import \`core\` | 避免循环依赖；类型由 \`core/types\` 定义，schema 单独维护 |` 改为：

```markdown
| `data` 不 import `app` | 数据层是最底层；由 `check:arch` R3 断言 |
| `data` ↔ `core` 仅允许 type-only 引用 | 类型契约（Balance/City/Faction/Officer）由 `data/schemas` 持有，`core` type-only 消费；运行时值双向禁止（`core` 不直接读 JSON，R4 断言） |
```

并在表格末尾追加一行：

```markdown
| 应用层可直接读数据层 | 分层为 `UI → 应用 → {core, 数据}`：应用层负责加载数据并注入 `core`，面板可读取数据类型；`core` 仍不 import `app` |
```

- [ ] **Step 2: 核对其它文档无旧表述残留**

Run: `rg -n "data.*不 import.*core" docs/ --type md`
Expected: 无未修订的旧条目（PROGRESS.md 的历史记录条目允许保留）

- [ ] **Step 3: Commit**

```bash
git add docs/code-design/01-architecture.md
git commit -m "docs(arch): 依赖规则与代码事实对齐（data↔core type-only、app 可读 data）"
```

## Task 5: `military.ts` → `core/military/` 目录（共享辅助 + internal）

**Files:**
- Create: `web/src/core/military/internal.ts`（L43–134 共享辅助 + L217–241 的 `fail`/`armyIdFor`/`isOfficerAvailable`）
- Delete: `web/src/core/military.ts`（最终由 Task 5–10 的最后一步完成替换；本任务先建目录）

- [ ] **Step 1: 用切分脚本做机械搬迁（避免手抄 1500 行出错）**

写一次性 Node 脚本按行号段切分（行号以实施时 `rg -n` 复核为准）：

```javascript
// scripts/split-military.mjs（一次性工具，用完即删）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = readFileSync('web/src/core/military.ts', 'utf-8').split('\n');
const seg = (from, to) => src.slice(from - 1, to).join('\n'); // 1-based 闭区间
mkdirSync('web/src/core/military', { recursive: true });
writeFileSync('web/src/core/military/_segments/route.txt', seg(136, 241));
writeFileSync('web/src/core/military/_segments/formations.txt', seg(242, 401));
writeFileSync('web/src/core/military/_segments/orders.txt', seg(402, 820));
writeFileSync('web/src/core/military/_segments/estimate.txt', seg(821, 889));
writeFileSync('web/src/core/military/_segments/preview.txt', seg(890, 1008));
writeFileSync('web/src/core/military/_segments/movement.txt', seg(1009, src.length));
writeFileSync('web/src/core/military/_segments/internal.txt', seg(43, 134) + '\n' + seg(217, 241));
```

Run: `node scripts/split-military.mjs`
Expected: 7 个段文件生成，行数合计 = 原文件行数（无丢失/重复）

- [ ] **Step 2: 组装 `internal.ts`**

把 `_segments/internal.txt` 内容放入 `web/src/core/military/internal.ts`，头部补 import（与原文件一致的 `./types` 等），将 `addMix`/`addQuality`/`subtractMix`/`subtractQuality`/`normalizeMix`/`normalizeQuality`/`fail`/`armyIdFor`/`isOfficerAvailable`/`MAX_DEPUTIES`/`INITIAL_ARMY_MORALE`/`MilitaryFailure` 改为 `export`。`CreatePlan`/`MarchPlan` 跟随其唯一使用方（formations/orders）。

- [ ] **Step 3: 逐段建文件**

对每段：`route.ts`、`formations.ts`、`orders.ts`、`estimate.ts`、`preview.ts`、`movement.ts`——内容为段代码 + 头部 import（原文件 import 的 battle/economy/log/personnelCommands/types 子集，按该段实际引用裁剪；段内引用共享辅助的改为 `from './internal'`）。段间引用（如 `movement.ts` 用 `march`/`retreat` 内部逻辑）改为从对应兄弟文件具名导入；若出现真循环（A 段与 B 段互相引用），把共享符号下沉到 `internal.ts`。

- [ ] **Step 4: barrel 收口**

`web/src/core/military/index.ts`：

```typescript
export { scaleTroops, troopTotal } from '../battle';
export * from './route';
export * from './formations';
export * from './orders';
export * from './estimate';
export * from './preview';
export * from './movement';
```

删除原 `web/src/core/military.ts` 与 `_segments/` 目录、`scripts/split-military.mjs`。

- [ ] **Step 5: 验证**

Run: `cd web && npm run typecheck && npm test`
Expected: 0 error；≥544 全过（调用方 import 路径未变）

- [ ] **Step 6: Commit**

```bash
git add web/src/core/military web/src/core/military.ts scripts/
git commit -m "refactor(core): military.ts 拆分为 military/ 目录（barrel 保持导入兼容）"
```

> 注：Task 5 先完成 route+formations 两段与 internal，`orders/estimate/preview/movement` 段若一步到位风险大，可按 Task 6–8 分批；无论分批与否，`index.ts` barrel 与删除旧文件的收口动作放在全部段迁移完成之后。

## Task 6: `commands/index.ts` → registry + 域文件

**Files:**
- Create: `web/src/core/commands/registry.ts`
- Create: `web/src/core/commands/{city,turn,personnel,army,diplomacy,policy,event,ai,succession,intel}.ts`
- Modify: `web/src/core/commands/index.ts`（瘦身）

- [ ] **Step 1: 建 `registry.ts`**

```typescript
// web/src/core/commands/registry.ts
// 命令总线内核：处理器与可用性双注册表 + can/validate/execute 分发（01-architecture §7）。
import { assertValid } from '../state';
import type { Command, CommandContext, CommandResult, ErrorCode, GameState } from '../types';

export type Availability = { ok: true } | { ok: false; code: ErrorCode; message: string };

type HandlerFor<T extends Command['type']> = (
  state: GameState,
  command: Extract<Command, { type: T }>,
  ctx: CommandContext
) => CommandResult;
type AnyHandler = (state: GameState, command: Command, ctx: CommandContext) => CommandResult;

type AvailabilityFor<T extends Command['type']> = (
  state: GameState,
  command: Extract<Command, { type: T }>,
  ctx: CommandContext
) => Availability;
type AnyAvailability = (state: GameState, command: Command, ctx: CommandContext) => Availability;

const handlers = new Map<Command['type'], AnyHandler>();
const availability = new Map<Command['type'], AnyAvailability>();

export function register<T extends Command['type']>(
  type: T,
  handler: HandlerFor<T>,
  can: AvailabilityFor<T>
): void {
  handlers.set(type, handler as AnyHandler);
  availability.set(type, can as AnyAvailability);
}

export function fail(code: ErrorCode, message: string): CommandResult {
  return { ok: false, code, message };
}

export function can(state: GameState, command: Command, ctx: CommandContext): Availability {
  const check = availability.get(command.type);
  if (!check) {
    return { ok: false, code: 'E_UNKNOWN_COMMAND', message: `未注册的命令类型：${command.type}` };
  }
  return check(state, command, ctx);
}

export function validate(state: GameState, command: Command, ctx: CommandContext): Availability {
  return can(state, command, ctx);
}

export function execute(state: GameState, command: Command, ctx: CommandContext): CommandResult {
  const handler = handlers.get(command.type);
  if (!handler) {
    return fail('E_UNKNOWN_COMMAND', `未注册的命令类型：${command.type}`);
  }
  let result: CommandResult;
  try {
    result = handler(state, command, ctx);
  } catch (error) {
    return fail('E_INTERNAL', error instanceof Error ? error.message : '未知内部错误');
  }
  if (result.ok) {
    try {
      assertValid(result.state);
    } catch (error) {
      return fail('E_INTERNAL', error instanceof Error ? error.message : '新状态未通过不变式校验');
    }
  }
  return result;
}
```

- [ ] **Step 2: 建 10 个域文件（handler + availability 成对迁移）**

以 `commands/city.ts` 为例（其余同构，把对应 `register(...)` 与 `case '...'` 段搬入）：

```typescript
// web/src/core/commands/city.ts
import { batchDevelop, planBatchDevelop } from '../batch';
import { develop, planDevelop } from '../city';
import { register } from './registry';

register(
  'city.develop',
  (state, command, ctx) => develop(state, ctx.actorFactionId, command, ctx.balance),
  (state, command, ctx) => {
    const plan = planDevelop(state, ctx.actorFactionId, command, ctx.balance);
    return plan.ok ? { ok: true } : { ok: false, code: plan.code, message: plan.message };
  }
);

register(
  'city.batchDevelop',
  (state, command, ctx) => batchDevelop(state, ctx.actorFactionId, command.action, ctx.balance),
  (state, command, ctx) => {
    const plan = planBatchDevelop(state, ctx.actorFactionId, command.action, ctx.balance);
    if (plan.targets.length === 0) {
      const first = plan.skipped[0];
      return {
        ok: false,
        code: 'E_PREREQUISITE',
        message: first === undefined ? '没有可执行批量指令的城池' : first.message
      };
    }
    return { ok: true };
  }
);
```

迁移对照（源 index.ts 行号）：army 6 命令（L126–141 handler / L336–356 can）、diplomacy（L143–145 / L358–362）、policy（L147–156 / L363–369）、event（L158–162 / L370–374）、intel（L164–167 / L387–391）、succession（L174–178 / L375–386）、ai.run（L168–176 handler / L379–383 can，handler 内 `can`/`execute` 改从 `./registry` 导入）、turn.end（L178–212 handler / L287–290 can）、settings.historyInertia（L216–231 handler / L291–294 can）、personnel 8 命令（L235–262 handler / L295–333 can）。`HISTORY_INERTIA_FLAG/VALUES/ORDER/historyInertiaOf` 保留在 `index.ts`（settings.historyInertia 域文件从 `./index` 导入会成环——把这三个常量与 `historyInertiaOf` 移到 `commands/historyInertia.ts`，index 与 turn 域文件都从它导入）。

- [ ] **Step 3: 瘦身 `index.ts`**

```typescript
// web/src/core/commands/index.ts（新全文骨架）
/**
 * 命令总线（01-architecture §7）：对外 API 不变。
 * 域文件在 import 时向 registry 注册 handler 与可用性判断。
 */
import './city';
import './turn';
import './personnel';
import './army';
import './diplomacy';
import './policy';
import './event';
import './ai';
import './succession';
import './intel';
import { HISTORY_INERTIA_FLAG, HISTORY_INERTIA_ORDER, HISTORY_INERTIA_VALUES, historyInertiaOf } from './historyInertia';
import { can, execute, validate, type Availability } from './registry';
import type { Command, CommandContext, CommandResult, ErrorCode, HistoryInertiaLevel } from '../types';

export { HISTORY_INERTIA_FLAG, HISTORY_INERTIA_ORDER, HISTORY_INERTIA_VALUES, historyInertiaOf };
export { can, validate, execute };
export type { Availability };
export type { Command, CommandContext, CommandResult, ErrorCode } from '../types';
```

（`HistoryInertiaLevel` 若未在 index 其它处用到可去掉该 type import。）

- [ ] **Step 4: 验证**

Run: `cd web && npm run typecheck && npm test && npm run check:arch`
Expected: 0 error；≥544 全过；check:arch 通过

- [ ] **Step 5: Commit**

```bash
git add web/src/core/commands
git commit -m "refactor(core): commands 按域拆分（registry 双注册表，对外 API 不变）"
```

## Task 7: 终验

- [ ] **Step 1: 全量验证**

Run: `cd web && npm run typecheck && npm test && npm run check:arch && npm run build`
Expected: 全绿；对比 `vite build` 产物主包体积 ≤ 原 241.46 kB + 5%

- [ ] **Step 2: 行为抽查**

Run: `cd web && npx vitest run src/test/app/GameShell.test.tsx src/test/core/commands.test.ts src/test/core/military.test.ts`
Expected: 全过（命令分发与军团逻辑各路径抽查）

- [ ] **Step 3: 更新 PROGRESS.md**

在 `docs/PROGRESS.md` 增加条目（对齐 §6.x 编号惯例）：架构治理（check:arch 四断言入 CI、测试入 CI、规则修订、military/commands 拆分），记录提交号。

- [ ] **Step 4: Commit**

```bash
git add docs/PROGRESS.md
git commit -m "docs: 记录架构治理落地"
```
