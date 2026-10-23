# P2-08a 势力 AI 骨架设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-23 |
| 状态 | 已实施 |
| 对应任务 | P2-08a 势力 AI 骨架 |
| 影响范围 | `web/src/core/ai.ts`、`commands/index.ts`、`types.ts`、`balance.json`、测试 |
| 不在本次范围 | `ai.json`/`history.json` 独立文件、完整战略评分、外交 AI、历史锚点（P2-08b）、情报可见性（P2-11） |

## 1. 目标

- 非玩家势力每月生成确定性命令；
- 命令只通过 `can` / `execute` 总线发出，不直接改状态；
- 每势力评估 ≤200、命令 ≤50；
- 固定种子 20 回合的命令序列与最终状态可复现；
- 提供城市开发、招募、编军、军团指令、出征、撤退、政策选择的最小闭环。

## 2. 配置

`balance.ai`：

```ts
interface AIConfig {
  budget: { maxCommands: 50; maxEvaluations: 200 };
  defaultProfile: AIProfile;
  factions: Record<string, AIProfile>;
}

interface AIProfile {
  aggression: number; // 0–1
  economy: number;    // 0–1
  caution: number;    // 0–1
  minGarrison: number;
  armyRatio: number;
  minMorale: number;
  recruitGold: number;
  preferredPolicyId: string;
  preferredFormation: string;
  develop: string[]; // 城市内政优先级
}
```

首版为唐/郑/夏各一份国策；缺失势力使用默认档。配置暂放 `balance.json`，避免为单文件改 `GameData`/loader；P2-08b 接入 `history.json` 时再统一数据加载。

## 3. 决策顺序

单势力固定顺序：

1. **国策**：有空槽则尝试 `policy.enact` 首选政策；
2. **运营**：每城选政治最高的本城武将，按 `develop` 顺序尝试一条 `city.develop`；
3. **招募**：本城在野武将，按 id 顺序尝试 `personnel.recruit`（固定礼金）；
4. **军事**：
   - 无军团：选驻军最多的城，按 `armyRatio` 扣驻军编军；
   - 行军且士气低/断粮：`army.retreat`；
   - 驻防：先 `army.orders`，再按 aggression 选最弱邻敌 `army.march`；
   - 围城且士气低/断粮：`army.retreat`。

所有候选先 `can`，成功才 `execute`；失败只消耗评估次数，不产生命令记录。

## 4. 评估与预算

`assessFaction(state, factionId)` 返回：

- 城池数、总金、总粮、总兵力、邻敌驻军威胁、最弱邻城目标。

预算按势力独立：

- `maxEvaluations`：每次 `can` 前计数；
- `maxCommands`：每次成功 `execute` 后计数；
- 达到上限立即停止该势力，不使用墙钟截断；
- 命令序列按势力 id、城市 id、候选顺序固定，无 `Math.random`/`Date.now`。

## 5. 接线

- `runAiFactions(state, balance, config, { can, execute })` 是纯编排函数，不 import 命令总线，避免循环依赖。
- `ai.run` 命令：仅玩家触发，运行所有非玩家势力，不推进回合。
- `turn.end`：若 `flags['settings.ai.enabled'] === 1`，先运行 AI 再 `resolveTurn`；默认关闭，避免影响现有玩家流程，P3-08 打开。
- 事件/政策等命令产生的事件原样返回，交给 UI。

## 6. 测试

- 配置 3 势力与预算；
- 战略评估字段；
- AI 只对非玩家发命令、状态合法、预算不超；
- 降低预算后截断；
- `ai.run` 仅玩家可用；
- `turn.end` 开关开启时先 AI 后结算；
- 固定种子 20 回合命令序列与最终状态可复现；
- 每回合 `assertValid`。

## 7. 风险

- 首版是启发式骨架，不是完整战略评分；目标选择只看最弱邻城。
- 默认关闭，需 P3-08 打开；`ai.run` 与开关同时使用会重复运行。
- 未接入外交 AI、情报可见性、历史锚点；P2-08b/P2-11 继续。
- 招募成功率受 RNG 影响，但固定种子可复现；失败不记命令。
