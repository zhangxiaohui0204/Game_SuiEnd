# P4-01 事件工具设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-26 |
| 状态 | 已实施 |
| 对应任务 | P4-01 事件工具 |
| 影响范围 | `web/src/data/schemas.ts`、`web/src/test/data/events.test.ts`、`package.json`、CI |
| 不在本次范围 | P4-02 事件内容/fallback 执行逻辑 |

## 1. schema 收紧

- `EventConditionsSchema`、`EventEffectsSchema`、`EventOptionSchema`、`EventConfigSchema` 全部 `.strict()`：
  - 未知条件字段（条件 DSL 漂移）直接拒绝；
  - 未知效果字段直接拒绝；
  - 未知选项/事件字段直接拒绝。
- 事件/选项 ID 只允许 `[a-z][a-z0-9_]*`；
- `options` 限制 2–4 个；
- `minCities <= maxCities`；
- 事件内选项 ID 唯一；
- 事件 ID 唯一；
- `schedule.eventId`、`fallbackEventId` 必须指向已有事件；
- `fallbackEventId` 不能指向自身；
- `fallbackEventId` 为 P4-02 的降级链预留，当前数据未使用。

## 2. 事件 lint

新增：

```bash
cd web
npm run check:events
```

执行 `src/test/data/events.test.ts`，覆盖：

- 真实 10 个事件通过；
- 未知条件字段；
- 未知效果字段；
- 重复事件 ID；
- 事件内重复选项 ID；
- 悬空 schedule；
- 缺失/自身 fallback；
- minCities > maxCities；
- 超过 4 个选项；
- 真实事件关系目标势力存在。

CI 在 `npm run build` 后执行 `npm run check:events`，非法事件会拦住构建。

## 3. 交叉引用边界

- `BalanceSchema` 负责 balance 内部引用（schedule/fallback/选项/ID）；
- 关系目标势力需要 factions 数据，`events.test.ts` 用真实 factions 校验；
- `validateGameData` 仍保持原职责，不因事件校验破坏精简 fixture；
- 后续若事件引用城市/武将，应在 loader 做跨文件校验。

## 4. 风险

- `.strict()` 会让新增字段必须先改 schema，属于有意的防漂移；
- 4 选项上限可能与未来复杂事件冲突，需要时再扩；
- 关系目标校验目前在事件测试而非运行时 loader；
- `fallbackEventId` 尚未被回合引擎消费（P4-02）。
