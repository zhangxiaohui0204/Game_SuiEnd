# P2-06 政策设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-22 |
| 状态 | 已实施（2026-10-22） |
| 对应任务 | P2-06 政策 |
| 影响范围 | `web/src/core/policy.ts`、`modifiers.ts`、`types.ts`、`turn.ts`、`commands/index.ts`、`state.ts`、`balance.json`、测试 |
| 不在本次范围 | 政策面板（P3-01）、AI 选政策（P2-08a）、政策效果全部接入经济/战斗公式 |

## 1. 目标与边界

在现有 `GameState.policies` 上补齐：

- 3 个政策槽位、14 项政策；
- 颁布、替换、废止；
- 月度进度推进、维护费与欠费暂停；
- 冲突、冷却、槽位占用校验；
- 政策效果聚合为统一 `ModifierSet`，同类效果可叠加。

规则层只做纯函数、命令与测试；政策面板留给 P3-01。

## 2. 数据模型

`PolicyState` 沿用现有形状：

```ts
interface PolicyState {
  id: string;        // 政策 id
  factionId: string;
  slot: number;      // 0–2
  progress: number;  // 0–100
  monthsLeft: number; // 首版固定 0（永久政策）
  active: boolean;   // progress >= 100
}
```

- 同一势力同一槽位只能一项政策；同一政策不能重复颁布。
- 替换 = 旧政策移除并进入冷却，新政策从 progress 0 开始。
- 废止 = 移除并进入冷却。
- 冷却存在 `flags['policy.cooldown.<faction>.<policyId>']`，值为“到期月序号”（`year*12+month-1`）。

## 3. 配置

`balance.policy`：

```ts
{
  slots: 3,
  policies: Record<string, {
    name: string;
    description: string;
    goldCost: number;        // 颁布一次性费用
    upkeep: number;          // 每月维护费
    progressPerMonth: number;
    cooldownMonths: number;
    conflicts: string[];
    effects: Record<ModifierKey, number>;
  }>
}
```

14 项政策：均田制、轻徭薄赋、科举取士、门阀政治、府兵制、募兵制、屯田、通商、筑城、兴学、严刑峻法、仁政、斥候、盐铁专卖。

修正键：`goldIncome`、`foodIncome`、`morale`、`loyalty`、`recruitChance`、`defense`、`attack`、`moveSpeed`、`supplyCost`、`buildSpeed`、`populationGrowth`、`order`。

冲突（双向）：均田制↔轻徭薄赋、轻徭薄赋↔盐铁专卖、科举↔门阀、府兵↔募兵、严刑峻法↔仁政。

## 4. 命令

| 命令 | 参数 | 规则 |
| --- | --- | --- |
| `policy.enact` | `policyId, slot, replace?` | 槽位 0–2；槽位占用需 `replace=true`；重复/冲突/冷却/金不足拦截 |
| `policy.repeal` | `policyId` | 政策必须在槽位中；移除并进入冷却 |

- 费用从“政策城”扣：优先君主所在城，否则势力城池按 id 字典序第一座。
- 错误码：未知政策/槽位越界 `E_INVALID_TARGET`；槽位占用 `E_SLOT_OCCUPIED`；冲突/重复/冷却 `E_PREREQUISITE`；金不足 `E_NO_RESOURCE`。

## 5. 月度推进

`advancePolicies(state, balance)`：

1. 按 `factionId`、`slot` 排序；
2. 每项政策扣 `upkeep`；不足则 `policy.arrears` 事件 + 日志，进度不变；
3. 足额且 `progress < 100`：`progress += progressPerMonth`，到 100 时 `active = true` 并产生 `policy.completed`；
4. 欠费不自动废止；已 active 政策欠费仍保留效果（首版口径）。

回合顺序：经济 → 政策推进 → 人事 → 外交 tick → 日期推进 → 外交答复。

## 6. 修正聚合

`modifiers.aggregatePolicyModifiers(state, factionId, balance)`：

- 只读取该势力 `active` 政策；
- 对每一项 `effects` 按修正键累加；
- `collectPolicyModifiers` 为架构文档名别名；
- 人事忠诚公式已消费 `loyalty`；其余键由 P2-08a/P3-01 统一消费。

## 7. 不变式与存档

- `assertValid`：政策 id 非空、势力存在、slot 0–2、progress 0–100 整数、active 与 progress 一致、monthsLeft 非负、同势力槽位/政策不重复。
- `PolicyState` 形状未变，旧档零迁移；`save.isPolicyState` 已覆盖基础形状。
- 冷却只有数值 flag，不进入 `assertValid`。

## 8. 测试

- 14 项政策/3 槽位；
- 颁布成功、槽位占用、越界、未知政策；
- 双向冲突、替换、废止、冷却过期；
- 月度进度、到 100 生效、欠费暂停；
- 多 active 政策效果叠加；
- 回合结算推进政策；
- 重复槽位/active 不一致被 `assertValid` 拒绝；
- 全量 typecheck / lint / test / build。

## 9. 兼容与风险

- 效果键在 schema 层白名单校验，未知键加载失败；
- 政策配置放 `balance.json`，未单独建 `policies.json`；
- 效果尚未全部接入业务公式，只完成聚合与忠诚接入；
- 政策面板、AI 选政策、政策到期/废止声望惩罚留待后续。
