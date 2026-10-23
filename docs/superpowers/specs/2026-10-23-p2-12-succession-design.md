# P2-12 继承与君主寿命设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-23 |
| 状态 | 已实施 |
| 对应任务 | P2-12 继承与君主寿命 |
| 影响范围 | `web/src/core/succession.ts`、`turn.ts`、`commands/index.ts`、`types.ts`、`schemas.ts`、`officers.json`、`balance.json`、测试 |
| 不在本次范围 | 君主亲征战死、继承 UI、势力分裂后的版图结算、子嗣生成 |

## 1. 目标

- 每年 1 月按年龄判定君主病故；
- 玩家可立储/撤销；
- AI 势力无储君时按血缘 → 相性 → 能力自动选择；
- 正常继承：势力延续、声望 −10、全体忠诚 −5 并按魅力修正 ±5；
- 无合法继承人：进入“势力分裂”失败态；
- `ruler.died` / `ruler.succeeded` / `faction.split` 事件；
- 固定 seed 可复现。

## 2. 寿命与病故

配置 `balance.succession`：

```ts
{
  ageThreshold: 45,
  middleAgeMax: 60,
  middleRate: 0.003,
  oldRate: 0.01,
  minHeirAge: 16,
  prestigeLoss: 10,
  loyaltyLoss: 5,
  charmCorrectionDivisor: 10,
  charmCorrectionMax: 5
}
```

概率：

- 年龄 ≤45：0；
- 46–60：`(年龄 − 45) × 0.3%/年`；
- 61+：`(年龄 − 45) × 1%/年`，封顶 1。

实现：

- `successionTick` 仅在 `date.month === 1` 执行；
- 每势力按 `succession.death.<faction>.<year>` fork 一次，不用主流/不共享随机；
- 结果写回 rng，固定 seed 可复现。

## 3. 立储

- `Faction.heirId?: string | null`，旧档可缺省；`Officer.bloodline?: boolean`。
- 命令 `succession.setHeir { officerId: string | null }`：
  - null 撤销；
  - 必须是本势力、存活、非君主、`bloodline === true`、年龄 ≥16。
- 每个势力至少 1 名血缘武将（P2-10 数据补标记）。
- AI 不主动立储；君主死亡时若无有效储君，自动按相性距离 → 统率+政治 → id 选择。
- 玩家无储君时不自动选择，直接触发分裂。

## 4. 继承流程

正常：

1. 发 `ruler.died`；
2. 旧君主 `alive=false`、`factionId=null`、`cityId=null`，清理其官职、太守与军团任职；
3. 新君主即位，`heirId=null`，清理其官职；
4. 势力声望 −`prestigeLoss`；
5. 全体存活武将忠诚 `−loyaltyLoss + charmCorrection`，新君主忠诚 100；
6. 君主/相性基准通过新 `rulerId` 自然切换；
7. 条约、城池、政策全部保持；
8. 发 `ruler.succeeded`。

无合法继承人：

- 旧君主死亡但保留 `rulerId` 以维持状态形状；
- 写 `flags['succession.split.<factionId>']`，发 `faction.split`；
- 后续年度判定跳过该势力；
- 分裂后的版图/结算留待 P3/P4。

## 5. 接入与存档

- `turn.ts` 在日期推进、情报到期后调用 `successionTick`，然后事件 roll；
- `succession.setHeir` 注册到命令总线与 `can()`；
- `assertValid` 校验 heir 存在/存活/本势力/非君主/血缘；
- Faction/Officer schema 增加可选字段，旧档零迁移；
- 储君随存档往返（测试覆盖）。

## 6. 测试

- 年龄/概率两档；
- 立储合法/非血缘/外势力/未成年/撤销；
- 正常继承事件、声望、忠诚、帅位切换、`assertValid`；
- AI 自动即位；
- 无血缘继承人触发分裂；
- 仅 1 月判定、固定 seed 可复现；
- 储君存档往返。

## 7. 风险

- 未实现君主亲征战死；战死仍走普通阵亡/俘获逻辑；
- 无继承 UI，玩家目前只能通过命令立储；P3-06；
- 分裂只置失败 flag/事件，不做领土瓜分或结算画面；
- 血缘标记为最小数据，部分人物为占位/简化；
- 年度判定在回合日期推进后执行，首局从下一年 1 月开始。
