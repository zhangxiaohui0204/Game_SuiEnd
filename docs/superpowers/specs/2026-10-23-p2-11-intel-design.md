# P2-11 情报系统最小版设计

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-23 |
| 状态 | 已实施 |
| 对应任务 | P2-11 情报系统最小版 |
| 影响范围 | `web/src/core/intel.ts`、`ai.ts`、`diplomacy.ts`、`turn.ts`、`commands/index.ts`、`types.ts`、`balance.json`、测试 |
| 不在本次范围 | 情报面板 UI（P3-02）、完整反间谍、AI 主动侦察策略、情报等级视觉 |

## 1. 目标

- 势力对情报等级 0–3，存 `flags['intel.<A|B>']`；
- `intel.recon` 斥候/潜入命令；
- 等级 1 默认接壤、2 斥候、3 潜入；
- 2/3 级 6 个月后降回 1；
- 可见度按等级裁剪；
- 离间要求情报等级；
- AI 使用同一可见度，不用精确隐藏兵力。

## 2. 等级与可见度

| 等级 | 来源 | 可见 |
| --- | --- | --- |
| 0 | 不接壤 | 未知 |
| 1 | 接壤默认 | 归属、驻军区间（≤2 万 / 2–5 万 / >5 万） |
| 2 | `intel.recon` 斥候 | 精确驻军、太守、城防 |
| 3 | `intel.recon` 潜入 | 武将名单、忠诚区间（低/中/高） |

- `intelLevel`：显式 flag 优先；无 flag 时接壤=1，否则 0。
- `cityIntelView` 输出按等级裁剪的只读视图。
- `garrisonEstimate` 只返回档位中点，供 AI 与区间展示。

## 3. 命令

`intel.recon`：

```ts
{
  targetFactionId: string;
  targetCityId: string;
  mode: 'recon' | 'infiltrate';
  officerId: string;
  gold?: number;
}
```

- 只能侦察接壤势力；
- 执行武将必须在本势力城池；
- 斥候智力 ≥70，潜入 ≥85；
- 金 100–300，从执行武将所在城扣；
- 潜入要求当前等级 ≥2；
- 斥候成功→2 级；潜入成功→3 级；
- 潜入失败：声望 −2，不升级，发 `intel.exposed`；
- 成功安排 `intel.expire`，到期降回 1。

配置 `balance.intel`：费用区间、智力门槛、持续 6 个月、潜入基础成功率、治安 ≥70 时成功率减半、暴露声望损失、驻军档位、离间最低等级（2）。

## 4. 到期与回合

- 成功时清理同势力对的旧 `intel.expire`，写新的 due；
- `resolveIntelExpiry` 在回合日期推进后执行，2/3 级降 1；
- 到期事件 `intel.expired`；
- 不新增 GameState 切片，旧档零迁移。

## 5. 外交与 AI

- `diplomacy.action: intrigue` 要求 `intelLevel ≥ balance.intel.intrigueMinLevel`（首版 2）。
- AI 目标评分与威胁值使用 `garrisonEstimate`；等级 1 只看到区间，等级 2 才使用城防精确值；不再直接读所有隐藏驻军。
- AI 暂不主动派斥候；只使用接壤默认 1 级与已有等级。

## 6. 测试

- 接壤/非接壤等级；
- 1/2/3 级可见字段裁剪；
- 斥候成功、扣金、6 个月到期降级；
- 潜入成功/失败暴露；
- 非接壤、智力不足、费用越界、未到 2 级潜入；
- 离间等级门槛；
- AI 估算不返回精确值。

## 7. 风险

- 情报 UI 未接（P3-02），当前只有规则与测试；
- AI 不主动侦察，长期停在 1 级；
- 等级 1 到期后写显式 1，若失去接壤仍保留 1 级，后续可改为按接壤重算；
- 反间谍、假情报、情报共享留待后续。
