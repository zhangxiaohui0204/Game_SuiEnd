# P2-07 事件引擎设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-23 |
| 状态 | 已实施 |
| 对应任务 | P2-07 事件引擎 |
| 影响范围 | `web/src/core/events.ts`、`types.ts`、`turn.ts`、`commands/index.ts`、`state.ts`、`balance.json`、测试 |
| 不在本次范围 | 事件弹窗 UI（P3-07）、随机事件权重、历史锚点（P2-08b）、完整 40 城事件内容 |

## 1. 目标

- 10 个样例事件，按条件触发；
- 受限条件 DSL：字段比较 + 与逻辑，不执行脚本；
- 事件选项与白名单效果；
- 延迟事件（选项效果 `schedule`）；
- 同一事件只触发一次（`event.fired.<id>` flag 去重）；
- 事件以 `pendingEvents` 中的 `event.offer` 保存，`event.choose` 执行选项。

## 2. 数据

`balance.events` 为事件数组：

```ts
interface EventConfig {
  id: string;
  name: string;
  description: string;
  conditions: EventConditions;
  options: EventOption[]; // 至少 2 个
}

interface EventConditions {
  minCities?: number;
  maxCities?: number;
  minGold?: number;
  minFood?: number;
  minPrestige?: number;
  maxMorale?: number;
  relationBelow?: { targetFactionId: string; value: number };
  flag?: string;
  notFlag?: string;
}

interface EventOption {
  id: string;
  label: string;
  description: string;
  effects: EventEffects;
}

interface EventEffects {
  gold?: number;
  food?: number;
  morale?: number;
  order?: number;
  loyalty?: number;
  prestige?: number;
  legitimacy?: number;
  relation?: { targetFactionId: string; delta: number };
  setFlag?: string;
  clearFlag?: string;
  schedule?: { eventId: string; months: number };
}
```

- 金/粮从事件势力的“事件城”（君主所在城，否则 id 第一座）扣除/增加，截断到 0。
- 民心/治安作用于势力全部城池；忠诚作用于全部非君主武将；声望/正统作用于势力。
- 关系作用于指定势力，−100~+100。
- `schedule` 写入 `pendingEvents`，`eventId='event.schedule'`，到期后转为 `event.offer`。
- 条件中 `maxMorale` 表示势力所有城池民心都不高于该值；金/粮按势力总库存计算。

## 3. 流程

1. `rollEvents(state, balance, date)`：
   - 先处理到期 `event.schedule`，未触发过则生成 offer；
   - 再按 id 扫描事件，未 fired 且条件满足则生成 `event.offer`、写 fired flag、发 `event.show`；
   - 同一事件已有 offer 或 fired 不再生成。
2. 玩家用 `event.choose { eventId, optionId }` 选择选项。
3. `event.choose` 校验 offer/选项/玩家势力，应用效果、移除 offer、写 `event.choice.<id>`、发 `event.resolved`。
4. 回合流水线在日期推进与外交答复之后调用 `rollEvents`，事件只产生提示与 offer，不阻塞回合。

## 4. 10 个样例事件

1. 晋阳誓师（声望 ≥50）：选项 A 声望 +5、金 −500、设置 flag 并 2 个月后触发突厥南下；B 金 +500、声望 −2。
2. 秋收（粮 ≥1000）：A 粮 +500、民心 +2；B 金 +300。
3. 流民来投（城池 ≥2）：A 民心 +2、忠诚 +1、粮 −200；B 金 +200、治安 −1。
4. 边患（城池 ≥2）：A 金 −300、治安 +3；B 粮 −500、声望 +2。
5. 将帅失和（对郑关系 <20）：A 忠诚 −1、治安 +2；B 忠诚 +1、金 −200。
6. 商队（金 ≥1000）：A 金 +800、治安 −1；B 民心 +3、金 −200。
7. 疫病（所有城池民心 ≤80）：A 民心 −3、粮 +200；B 金 −500、忠诚 +1。
8. 突厥南下（flag `event.chain.started`）：A 粮 −500、声望 +3；B 金 −300、民心 +2。
9. 贤士来投（声望 ≥50）：A 忠诚 +2、金 −300；B 声望 +1、金 +200。
10. 祥瑞（城池 ≥2）：A 声望 +3、民心 +2；B 金 +500、声望 −1。

事件 1 选项 A 延迟触发事件 8，覆盖“延迟事件”验收。

## 5. 错误码与不变式

- 无对应 offer / 选项：`E_INVALID_TARGET`；
- 非玩家势力选择：`E_NOT_OWNER`；
- 事件已选择过：`E_PREREQUISITE`。
- `assertValid` 继续校验 `pendingEvents` 的 id 唯一、due 合法；事件配置由 `BalanceSchema` 校验。
- 不新增 `GameState` 字段，旧档零迁移。

## 6. 测试

- 事件配置 10 条、id 唯一；
- 初始 roll 生成 9 个 offer（事件 8 需延迟链），重复 roll 不重复；
- 条件不满足不触发；
- 选项效果、fired/choice flag、offer 移除；
- 延迟事件 2 个月后出现；
- 非法选项/无 offer 被拦截；
- 10 个事件全部可触发；
- 全量验证。
