# P4-02 事件样例接入设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-26 |
| 状态 | 已实施 |
| 对应任务 | P4-02 事件样例接入 |
| 影响范围 | `balance.json` 事件数据、`core/events.ts`、`types.ts`、`EventDialog`、测试 |
| 不在本次范围 | 全量 120 事件、事件图鉴、逐回合战斗回放 |

## 1. 内容

- 10 个历史事件：保留 P2-07 的晋阳誓师、秋收、流民、边患、将帅失和、商队、疫病、突厥南下、贤士、祥瑞；
- 5 个随机事件：春雨、市集、游方僧人、流寇谣言、边境小警；
- 1 个专用降级事件：突厥游骑，不进入随机池，避免被随机消耗；
- 事件对象增加 `category: historical | random | fallback` 与随机 `weight`；
- 突厥南下增加 `fallbackEventId: turkic_skirmish`。

## 2. 触发节奏

- 历史事件：条件满足且未触发时按 id 顺序提供；
- 随机事件：`rollEvents` 每回合最多抽 1 个；
- 已有未处理的随机 offer 时不再抽新随机事件，避免同回合堆积；
- 随机选择从独立 `events` RNG 流抽取，固定种子可复现；
- 历史事件仍由条件驱动；`scheduledOnly` 只能由 `event.schedule` 触发。

## 3. 触发链与 fallback

现有链：

```
jinyang_banner（举义）
  → schedule 2 个月
  → turkic_raid
```

- 到期时 `turkic_raid` 条件不满足，尝试 `fallbackEventId: turkic_skirmish`；
- fallback 自身条件必须满足；
- fallback 触发 `event.fallback` 域事件并写日志“条件不满足，转入突厥游骑”；
- fallback 同样受 fired 去重约束。

## 4. 日志与回放

- offer：`事件：<名称>`；
- fallback：`<原名>条件不满足，转入<降级名>`；
- choice：`<事件名>：<选项 label>`；
- `event.choice.<id>` 保存选项序号，`event.fired.<id>` 保证不重复；
- 当前“回放”以日志与选项 flag 为准，不新增独立事件历史实体。

## 5. UI

`EventDialog` 顶部增加“历史事件/随机事件/降级事件”标签；队列仍按 `pendingEvents` 顺序处理。

## 6. 测试

- 16 个事件全部通过严格 schema（10 历史 + 5 随机 + 1 专用 fallback）；
- 首轮 9 历史 + 1 随机；
- 重复 roll 不重复，随机每回合最多 1 个；
- 触发链条件破坏走 fallback，写 `event.fallback` 与日志；
- 历史链全部可触发；turn.end 产生 10 个 offer。

## 7. 风险

- 只有一条完整历史链，更多链留给内容扩充；
- 5 个随机事件权重均为 1，后续可按剧本调权；
- fallback 测试需构造条件破坏状态；
- 日志可读但不是逐回合回放。
