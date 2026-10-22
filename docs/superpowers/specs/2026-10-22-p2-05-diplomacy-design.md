# P2-05 外交设计（核心先行）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-10-22 |
| 状态 | 已确认，实施中 |
| 对应任务 | P2-05 外交 |
| 影响范围 | `web/src/core/diplomacy.ts`、`types.ts`、`turn.ts`、`commands/index.ts`、`state.ts`、`save.ts`、`balance.json`、测试 |
| 不在本次范围 | 外交面板（P3-05）、AI 主动外交（P2-08a）、称臣/拥立的 UI、贸易与联姻子嗣 |

## 1. 目标与边界

在现有 `GameState.relations`、`GameState.treaties`、`GameState.pendingEvents` 上补齐：

- 关系值 −100~+100，月度向 0 衰减；
- 9 类动作：送礼、同盟、停战、联姻、称臣、劝降、借兵、离间、宣战；
- 同盟/停战/联姻/称臣/劝降/借兵为“次月答复”，通过 `pendingEvents` 实现；
- 宣战立即生效，扣声望并撕毁既有条约；
- 条约按 `monthsLeft` 月度递减，到期移除并产生事件；
- `attitudeOf` 提供 allied/friendly/neutral/wary/hostile，供 UI 与 P2-08a 使用。

规则层只做纯函数、命令与测试，外交面板留给 P3-05。

## 2. 数据与不变量

- `relations["A|B"]`：A/B 按字典序排序，整数 −100~+100，缺省 0。
- `Treaty` 沿用现有形状：
  - `a` 为主动方/称臣方，`b` 为目标方/宗主方；
  - `monthsLeft >= 1`，到期由 `tickDiplomacy` 移除；
  - 同一对势力同一类型只允许一份。
- `pendingEvents`：
  - `eventId = 'diplomacy.reply'`；
  - `payload = { actorFactionId, targetFactionId, action, offer? }`；
  - `due` = 次月 1 日（`advanceDate` 后的年月）；
  - 结算时按 `id` 排序，处理完即移除。
- 旧档关系/条约为空，无需迁移；`assertValid` 新增键格式、范围、条约引用与到期校验。

## 3. 配置

`balance.diplomacy`：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `giftGold` | 1000 | 送礼最低金额 |
| `giftRelation` | 8 | 最低金额对应的关系增量 |
| `giftRelationMax` | 30 | 单次送礼关系增量上限 |
| `allianceRelationMin` | 40 | 派使者所需关系 |
| `allianceAcceptRelation` | 50 | 对方接受阈值 |
| `allianceMonths` | 24 | 同盟持续月数 |
| `truceAcceptRelation` | -50 | 停战接受阈值（宣战后 −40 仍可停战） |
| `truceMonths` | 12 | 停战持续月数 |
| `marriageRelationMin` | 30 | 联姻派使者门槛 |
| `marriageAcceptRelation` | 30 | 联姻接受阈值 |
| `marriageMonths` | 60 | 联姻持续月数 |
| `vassalRelationMin` | 20 | 称臣派使者门槛 |
| `vassalMonths` | 24 | 称臣持续月数 |
| `persuadeRelationMin` | 50 | 劝降派使者门槛 |
| `borrowRelationMin` | 20 | 借兵派使者门槛 |
| `borrowGold` | 1500 | 借兵费用 |
| `borrowTroops` | 1000 | 借兵兵力 |
| `intrigueGold` | 800 | 离间费用 |
| `intrigueLoyalty` | 10 | 离间忠诚降幅 |
| `intrigueRelation` | -10 | 离间关系降幅 |
| `declareWarRelation` | -40 | 宣战关系降幅 |
| `declareWarPrestigeLoss` | 5 | 宣战声望损失 |
| `breakTreatyPrestigeLoss` | 10 | 撕毁每份条约的额外声望损失 |
| `rejectRelation` | 5 | 答复拒绝的关系降幅 |
| `replyDelayMonths` | 1 | 答复延迟（固定 1） |
| `relationDecayPerMonth` | 1 | 关系每月向 0 衰减 |

所有字段进入 `BalanceSchema`，缺字段加载失败。

## 4. 动作与校验

通用：

- 目标势力存在、非自己、仍有城池；
- 每势力每月最多 1 次外交动作，`flags['diplomacy.acted.<factionId>'] = 年月`；
- 需要金钱的动作从“外交所在地”扣款：优先君主所在城，否则势力城池按 id 字典序第一座；
- 失败不改变状态；`can()` 与执行共用 `planDiplomacyAction`。

| 动作 | 校验 | 结果 |
| --- | --- | --- |
| `gift` | 金额 ≥ `giftGold`，所在城金足够 | 立即关系 +`floor(金额/最低额×增量)`，封顶 |
| `alliance` | 无同盟、关系 ≥ 门槛 | 次月答复；接受加同盟条约 |
| `truce` | 无停战/同盟 | 次月答复；接受加停战条约 |
| `marriage` | 无联姻、关系 ≥ 门槛 | 次月答复；接受加联姻条约并大幅加关系 |
| `vassal` | 无称臣、关系 ≥ 门槛 | 次月答复；接受后 `a=目标,b=主动方` 的称臣条约 |
| `persuade` | 目标仅 1 城、声望明显低于主动方、关系 ≥ 门槛 | 次月答复；接受后和平吞并目标势力 |
| `borrow` | 关系 ≥ 门槛、目标外交城驻军足够、金足够 | 次月答复；接受后目标转 `borrowTroops` 驻军给主动方 |
| `intrigue` | 目标武将存在、属目标势力、非君主、金足够 | 立即忠诚 −`intrigueLoyalty`、关系 −`intrigueRelation` |
| `declare_war` | 非附庸对宗主宣战 | 立即关系 −`declareWarRelation`、声望扣 `declareWarPrestigeLoss` + 撕毁条约惩罚；移除双方条约 |

- 宣战允许撕毁同盟/停战/联姻/称臣，每份额外扣 `breakTreatyPrestigeLoss`。
- 称臣方不能向宗主宣战；宗主对附庸宣战视为撕毁称臣条约。

## 5. 次月答复

`resolveDiplomacyReplies(state, date)`：

- 取 `eventId === 'diplomacy.reply'` 且 `due <= date` 的事件，按 id 排序；
- 重新计算接受与否（使用答复时的关系/城池/声望）：

| 动作 | 接受条件 |
| --- | --- |
| 同盟 | 关系 ≥ `allianceAcceptRelation` |
| 停战 | 关系 ≥ `truceAcceptRelation` |
| 联姻 | 关系 ≥ `marriageAcceptRelation` |
| 称臣 | 目标城池数 ≤ 主动方、目标声望 ≤ 主动方、关系 ≥ `vassalRelationMin` |
| 劝降 | 目标仅 1 城、目标声望 + 20 ≤ 主动方、关系 ≥ `persuadeRelationMin` |
| 借兵 | 关系 ≥ `borrowRelationMin` 且目标外交城驻军足够 |

- 接受：加条约/借兵/吞并，关系正向调整；
- 拒绝：关系 −`rejectRelation`；
- 输出 `DomainEvent: diplomacy.replied`，写日志，移除事件。

## 6. 条约 tick

`tickDiplomacy(state, balance)`：

- 关系每月向 0 衰减 `relationDecayPerMonth`；
- 每份条约 `monthsLeft -= 1`；
- 归零移除并产生 `treaty.expired` 事件；
- 在回合流水线“人事结算之后、日期推进之前”执行；答复在日期推进之后执行。

## 7. 和平吞并

`annexFaction(state, actorId, targetId)`：

- 目标城池改属主动方，太守保持（目标武将一并转入）；
- 目标武将、军团改属主动方；目标君主转为普通武将；
- 删除目标势力，移除涉及目标的条约/关系/待答复事件；
- 目标政策、仓库、俘虏持有关系转入主动方；
- 写日志；`assertValid` 通过。

## 8. 错误码

| 场景 | 码 |
| --- | --- |
| 目标不存在/自己/已灭亡 | `E_INVALID_TARGET` |
| 非本势力、附庸向宗主宣战 | `E_NOT_OWNER` / `E_PREREQUISITE` |
| 本月已行动 | `E_ALREADY_ACTED` |
| 金/驻军不足 | `E_NO_RESOURCE` |
| 已有同类条约、缺前置、目标不满足 | `E_PREREQUISITE` |

## 9. 测试

- 关系键/截断/衰减、`attitudeOf` 五档；
- 9 类动作的成功路径与非法路径；
- 送礼扣金、离间降忠诚、宣战撕约扣声望；
- 次月答复接受/拒绝、同盟/停战/联姻/称臣条约生成；
- 劝降吞并、借兵转驻军；
- 条约到期事件、关系衰减；
- 存档往返、`assertValid` 键格式与重复条约；
- 全量 `typecheck` / `lint` / `test` / `build`。

## 10. 兼容与风险

- 现有 `relations`/`treaties`/`pendingEvents` 字段不新增，旧档零迁移；
- 每势力每月 1 次动作是首版限制，P3-05 若需要多次可改为按动作记账；
- 称臣只做“目标向主动方称臣”，拥立/反向称臣留待后续；
- 联姻暂无子嗣/忠诚加成，只做关系与条约；
- 外交答复为确定性阈值，不使用随机数，保证固定种子可复现。
