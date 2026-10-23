# P2-08b 历史锚点设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-23 |
| 状态 | 已实施 |
| 对应任务 | P2-08b 历史锚点 |
| 影响范围 | `web/src/core/history.ts`、`ai.ts`、`turn.ts`、`types.ts`、`balance.json`、测试 |
| 不在本次范围 | 独立 `history.json` 加载、完整历史事件链、P4 调优 |

## 1. 目标

- 6 个锚点（每势力 2 个），带窗口、条件、目标权重、破灭效果；
- active/broken flags 持久化，broken 后不复活；
- 条件满足时 AI 出征目标偏向锚点；
- 锚点可调度事件（复用 P2-07 `event.schedule`）；
- 不刷兵、不传送、不直接改城池/武将/军团。

## 2. 配置

`balance.history.anchors`：

```ts
interface HistoryAnchor {
  id: string;
  factionId: string;
  weight: number; // 0–100
  window: { from: GameDate; to: GameDate };
  conditions: {
    cityOwner?: { cityId; factionId }[];
    cityNotOwner?: { cityId; factionId }[];
    minCities?: number;
    maxCities?: number;
    relationBelow?: { targetFactionId; value };
    flag?: string;
    notFlag?: string;
  };
  targetCityId: string;
  setFlag?: string;
  scheduleEvent?: { eventId: string; months: number };
  breakEffect?: { grudgeTargetCityId: string; value: number; months: number };
}
```

- 配置暂放 `balance.json`，与 `ai` 一致；独立 `history.json` 待数据层统一迁移。
- 首版锚点：
  - 唐：入关中（洛阳）、北伐（虎牢）；
  - 郑：守洛阳→河东、西进→洺州；
  - 夏：南下→洛阳、扩张→太原。

## 3. 状态与规则

flags：

- `history.anchor.<id>.active`：已激活；
- `history.anchor.<id>.broken`：破灭月序号，永久；
- `history.anchor.<id>.scheduled`：事件已调度；
- `history.grudge.<cityId>` / `.until`：破盟警惕值与到期月序号。

流程：

1. 日期早于窗口：跳过；
2. 日期晚于窗口：标记 broken，权重 0；
3. 条件不满足且未激活：跳过（后续仍可激活）；
4. 条件不满足且已激活：标记 broken，写警惕值，权重 0；
5. 条件满足且未破灭：激活，设置 `setFlag`，首次调度事件，累加目标权重；
6. broken 后永久跳过。

权重按势力对同一目标城累加，封顶 100；警惕值按到期月生效。

## 4. AI 接线

`ai.runFaction` 开始先 `observeAnchors`，把 flags/pendingEvents 更新并入当前状态；随后：

- 出征目标只在“邻接敌城”中选；
- 若有锚点/警惕目标，优先在锚点目标内按权重降序选；
- 无锚点目标时退回最弱邻城；
- 不直接改地图。

回合结算 `resolveTurn` 在日期推进后调用 `observeAllAnchors`，保证玩家势力锚点也维护 active/broken。

## 5. 事件调度

锚点激活时：

- 设置 `scheduleEvent` 的 `event.schedule` pending 事件，due = 当前 + months；
- 写 `scheduled` flag，避免重复；
- P2-07 `rollEvents` 到期转成 `event.offer`。

## 6. 不变式与测试

- 锚点只改 flags/pendingEvents/log，不改变城池/武将/军团/势力；
- broken 后恢复条件不复活；
- 窗口结束永久失效；
- 权重改变 AI 的 `army.march` 目标；
- `event.schedule` 到期生成 offer；
- 全量测试/typecheck/lint/build。

## 7. 风险

- 锚点内容仅 6 条，窗口/权重需 P4-05 调优；
- 独立 `history.json` 未建；
- 无 UI 展示 active/broken；P3-08/P4；
- 警惕值只加目标权重，未做外交/复仇命令。
