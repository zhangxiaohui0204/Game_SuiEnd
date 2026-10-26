# P4-03 平衡模拟器设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-26 |
| 状态 | 已实施 |
| 对应任务 | P4-03 平衡模拟器 |
| 影响范围 | `web/src/sim/`、`runAiFactions` 可选参数、`package.json`、类型依赖、测试 |
| 不在本次范围 | 1000 局数值调参（P4-04）、AI 调优（P4-05）、真实浏览器 UI |

## 1. 目标

给 P4-04/P4-05 提供无头批量数据：

- 无 React/DOM；
- 所有势力（含玩家势力）交给 AI；
- 固定种子可复现；
- 批量输出 JSON/CSV；
- 1000 局默认 8 年视野 ≤5 分钟。

## 2. 执行模型

```bash
cd web
npm run sim
npm run sim -- --games=100 --max-years=15 --workers=4
```

每回合：

1. `runAiFactions(..., { includePlayer: true })`；
2. `resolveTurn`；
3. 自动选择所有 `event.offer` 的第一个选项；
4. 检查存活势力数量 / 截止年限。

- 玩家势力也由 AI 控制，保证六势力都可统一；
- 事件自动选择首选项，避免 pending 队列阻断后续回合；
- 截止默认 8 年，深跑用 `--max-years=15/20`；
- 32 步事件保护，避免异常链死循环。

## 3. 并行

- `run.ts` 主进程按 `--workers` 切分种子区间；
- 默认 `min(4, CPU 数, games)`；
- 子进程通过 `vite-node` 运行同一脚本的 `--worker` 模式；
- 结果按 seed 排序后合并；
- 单 worker 模式用于调试：`--workers=1`。

## 4. 输出

`metrics.json`：

- options、summary、winCounts、per-game results；
- 统一率、平均/中位年限、存活势力、城池/金/粮、
  战斗数、城池易主、攻方胜、攻守战力/兵力比、灭国数、
  AI 命令/评估、事件选择数、错误数。

`games.csv`：

- 每局 seed、months、years、endReason、winner、factionsAlive、
  cities、totalGold、totalFood、totalGarrison、battles、
  cityCaptures、attackerWins、攻守战力/兵力累计、
  eliminations、firstEliminationYear、aiCommands、
  aiEvaluations、eventChoices、error。

诊断：`docs/qa/p4-03-combat-diagnosis.md`。

默认输出到 `web/sim-output/`，已在 `.gitignore` 忽略。

## 5. 实测（本机 4 核）

```text
games=1000, max-years=8, workers=4
完成 1000 局，用时 195.8s（约 3m17s）
统一 0/1000，错误 0
```

- 平均/中位年限 8；
- 六势力全部存活，40 城不变；
- totalBattles 380,000，totalEliminations 0；
- 这是 P4-04 的基线信号：战斗频繁但城池不易易主。

## 6. 测试

- 固定种子两次结果完全一致；
- 不同种子产生不同资源结果；
- 玩家势力 AI 有命令；
- 1000 局 CLI 实测 ≤5 分钟。

## 7. 风险

- 8 年默认视野可能错过后期统一；深跑用 15/20 年；
- 慢机器上 1000 局可能超过 5 分钟，可用 `--workers`/减少 games；
- 事件自动选首选项会引入策略偏差；
- 当前基线 0 统一/0 灭国，需 P4-04 修正，不是模拟器失败；
- 输出 metrics.json 约 432KB，未做压缩/采样。
