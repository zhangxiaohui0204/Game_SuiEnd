# 规则层（P1 起实现）

`core` 是纯 TypeScript，不依赖 React、DOM、`fetch`、`window`，可在 Node 中无头运行。

## 实现顺序

1. `types.ts`、`rng.ts`、`state.ts`
2. `effects.ts`、`modifiers.ts`
3. `commands/` 注册表与校验
4. `turn.ts` 固定流水线
5. `economy.ts`、`city.ts`
6. `personnel.ts`、`offices.ts`、`policy.ts`
7. `military.ts`、`battle.ts`
8. `diplomacy.ts`、`events.ts`
9. `ai/`、`selectors/`
10. `save/`
11. `weather.ts`、`items.ts`（先空实现）

## 设计模式落点

- 命令模式：`commands/`
- 注册表：`commands/registry.ts`、`effects/registry.ts`
- 管道：`effects.apply`、`modifiers.collect`、`turn.end`
- 策略：`ai/strategies/`
- 状态机：`turn/phase.ts`
- 解释器：`events/conditions.ts`
- 仓库：`save/repository.ts`

详细契约见 `docs/code-design/05-backend-interactions.md`。
