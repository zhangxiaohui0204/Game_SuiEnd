# 存档系统设计（3 槽位 · 宿主文件存档）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-19 |
| 状态 | 已评审通过（用户确认） |
| 影响文档 | `GAME_DESIGN.md`、`code-design/02-module-spec.md`、`code-design/03-build-and-host.md`、`code-design/04-phase-tasks.md` |
| 对应任务 | P1-10a / P1-10b / P1-10c |

## 1. 需求

- 游戏必须支持存档功能（原设计为“可选文件存档 + IndexedDB 为主”）。
- 最多保存 **3 份** 存档数据。
- 由 C++ 宿主提供接口，web 前端通过 HTTP 完成存读档操作。

## 2. 已确认决策

| 决策点 | 结论 |
| --- | --- |
| 存储架构 | **宿主文件存档为唯一存储**，废弃 IndexedDB 方案 |
| 槽位语义 | 固定 3 个槽位 `slot1/slot2/slot3`；**进入游戏先选槽位**（有档续玩 / 空槽开新局），该槽位成为活跃槽 |
| 自动存档 | 每次 `turn.end` 成功后写入**活跃槽**（刷新 thumbnail 与 playtimeSec）；手动保存同写活跃槽，无需覆盖确认；严格 3 份 |
| 宿主职责边界 | 只做文件存取 + 槽位白名单校验，**不解析游戏状态**（引出 meta 双文件方案） |

## 3. SaveFile v1 格式

```ts
interface SaveMeta {
  factionId: string;
  factionName: string;
  date: GameDate;
  playtimeSec: number;
  scenarioId: string;
  turnCount: number;
  thumbnail: string;          // 槽位卡截图，WebP base64，≤50KB；空为 ""
}

interface SaveFile {
  format: 'sui-end-save';
  version: 1;
  createdAt: string;          // ISO
  updatedAt: string;
  meta: SaveMeta;
  state: GameState;           // 含 rng（seed + counter + 各 fork 流计数器）、pendingEvents、最近 100 条日志
  checksum: string;           // FNV-1a，防手改，不做安全用途
}
```

### 3.1 应保存 / 不保存清单

| 类别 | 内容 | 理由 |
| --- | --- | --- |
| 必须存（state） | GameState 全量：日期/势力/城池/武将/军团/外交关系与条约/政策/Modifiers（含 expiresOn）/inventories+equipment（MVP 空实现也保留字段）/weatherByRegion/flags | 单一权威状态，缺一不可回放 |
| 必须存（state） | rng：seed + counter + 各 fork 流（weather/battle/events…）独立计数器 | 漏 fork 计数会导致读档后随机序列漂移 |
| 必须存（state） | pendingEvents（ScheduledEvent） | 读档后按日期重新触发 |
| 必须存（state） | 结构化日志最近 100 条 | UI 日志条回显；全量日志致存档膨胀 |
| 必须存（meta） | factionId/factionName/date/playtimeSec/scenarioId/turnCount/thumbnail | 槽位卡展示 |
| 必须存（顶层） | format/version/createdAt/updatedAt/checksum | 校验与迁移链 |
| 不存 | UI 状态（选中城池、面板开合、动画）、DomainEvent（瞬时事实）、图鉴（localStorage）、媒体资源 | 单一权威状态原则 |

## 4. 双文件与写入顺序

每槽一对文件：

- `<slot>.json`：完整 SaveFile（含 meta）；
- `<slot>.meta.json`：`{ format, version, updatedAt, meta }` 摘要副本，仅供列表页，宿主零解析。

写入顺序：先 `<slot>.json`（tmp + rename 原子写），成功后再写 `<slot>.meta.json`（完成标记）。

- 崩溃最坏结果：“有档但列表缺摘要”；读档以 `<slot>.json` 为准；列表显示“存档存在但摘要损坏”，允许删除重写，不丢 state。
- 动机：宿主约束“不解析游戏状态”（`02-module-spec.md` §1）。列表页若从全量 JSON 提取 meta 需在 C++ 侧引入 JSON 解析；双文件让宿主保持纯文件读写。

## 5. API 契约

| 端点 | 方法 | 行为 |
| --- | --- | --- |
| `/api/saves` | GET | 3 槽位列表：逐槽读 `<slot>.meta.json` 摘要回传；缺失返回 `exists:false` |
| `/api/saves/:slot` | GET | 完整 SaveFile；无档 404 |
| `/api/saves/:slot` | PUT | 写入双文件（先全量后摘要）；204 |
| `/api/saves/:slot` | DELETE | 删除两文件；204 |

- 槽位白名单 `slot1|slot2|slot3`，其余 400（天然免疫路径穿越）。
- 请求体上限 8MB（413）；Content-Type `application/json; charset=utf-8`。
- 单槽位写锁 `std::mutex`；Windows rename 用 `MoveFileExW(MOVEFILE_REPLACE_EXISTING)`。

## 6. Web 侧流程

```
主菜单 GET /api/saves → 3 张槽位卡（势力/年月/时长/截图；空槽显示“开新局”）
选有档槽 → GET :slot → 校验格式→校验和→迁移→assertValid→进游戏
选空槽   → 新游戏初始化 → 立即 PUT 该槽
游戏中   → turn.end 成功后自动 PUT 活跃槽（含 thumbnail + playtimeSec）
         → 手动“保存”同写活跃槽，无需覆盖确认
删除槽位 → 仅主菜单入口，二次确认
```

## 7. 测试要点

| 测试 | 断言 |
| --- | --- |
| 宿主冒烟 | PUT/GET/DELETE 往返一致；列表与双文件一致；非法槽名 400 |
| 序列化契约 | 固定种子读档后状态哈希与 RNG 序列完全一致；损坏档被拒绝 |
| 迁移契约 | v1 档在当前版本载入；缺字段补默认值；未知 ID 不崩溃 |
| UI 流程 | 不碰键盘完成选槽→续玩→存档；读档后 UI 状态重置 |

## 8. 计划变更

- P1-10（IndexedDB，1 人日）拆为：P1-10a 宿主存档 API（1 人日，依赖 P0-03）；P1-10b core 序列化（1 人日，依赖 P1-01）；P1-10c 选槽与自动存档 UI（1 人日，依赖 P1-07/P1-10a/P1-10b）。
- P1 合计 20 → 22 人日；程序任务 145 → 147 人日；总工作量 190 → 192 人日。
- 存档 API 从“可选”升级为“必需”，宿主验收清单与冒烟测试相应扩充。
