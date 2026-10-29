# P4-10 缺陷清单与修复记录

日期：2026-10-29  
基线：`4b091fb`（P4-11 提交）+ 本轮工作区  
输入来源：`PROGRESS.md §7 已知缺口与风险`（60+ 条）、P4-07/P4-08 实测记录、P4-13/P4-11 代码评审结论、本轮对本机 Windows 包的复核。

## 1. 结论

| 级别 | 数量 | 处置 |
| --- | --- | --- |
| P0（数据损坏/无法启动） | 0 | — |
| P1（用户可见错误，必须修） | 1 | 已修（QA-01） |
| P2（体验/部署缺陷，可择期） | 7 | 3 已修、2 待决策、2 留 P4-12/P5 |
| P3（打磨项） | 6 | 接受或留待内容阶段 |

**P4-10 验收「无开放 P0/P1」成立。** 但注意：`P3-09` 的 3 人份人工签收仍是 0/3，那是发布门槛而非缺陷，与本清单并行。

## 2. 清单

| ID | 级别 | 现象 | 位置 | 结论 |
| --- | --- | --- | --- | --- |
| QA-01 | **P1** | 页面 `description` 仍写「工程骨架 P0」，分享/搜索结果与实际内容不符 | `web/index.html:7` | **已修**：改为「40 城、6 势力、80 将的单机回合制历史模拟 SLG…」 |
| QA-02 | P2 | README 的 Windows 构建只有 MSVC 的 `-A x64`；纯 MinGW 环境照做必失败（`-A` 不被 Ninja 接受） | `README.md` Windows 段 | **已修**：补 MinGW + Ninja 命令、产物路径与 `-static` 说明 |
| QA-03 | P2 | README「当前状态」停在 P4-08 之前，未提 Windows 包/引导/终局 | `README.md:5` | **已修**：同步到当前进度 |
| QA-04 | P2 | 攻城成功后不处理守方武将：战败而未入俘的守将仍留在该城、仍属原势力，下次易主会「复活」 | `web/src/core/military.ts:1046` `applyCapture` | **待决策**：改成「城破后守将转为在野」会改变人事/招募/平衡，并影响 100 局稳定性用例，需产品决策 |
| QA-05 | P2 | `ai.run` 命令与 `settings.ai.enabled` 同时存在，两者都跑 AI，理论上会双跑 | `web/src/core/commands/index.ts:164` | **接受**：UI 无 `ai.run` 入口（仅测试用），属潜伏风险；若将来接入「手动让 AI 走一步」需加互斥 |
| QA-06 | P2 | 帮助面板的「9 条指令 / 14 项政策 / 3 槽位」是硬编码中文数字，与 `balance.json` 脱钩 | `web/src/app/help/HelpPanel.tsx:17` | **留 P4-12**：应从 `data` 推导；当前数值稳定，不影响正确性 |
| QA-07 | P2 | 政策效果只有 `loyalty` 被消费，金/粮/攻防/建设 modifier 已聚合但无人读 | `web/src/core/personnelSettle.ts:88` | **留 P5**：属未完成的内容接入，不是回归 |
| QA-08 | P2 | 情报系统只有规则层，城池抽屉「情报」页签仍是占位 | `web/src/app/city/CityDrawer.tsx:164` | **留 P5**：功能缺口，需独立设计与 UI |
| QA-09 | P2 | MSVC 构建默认 `/MD`，zip 内不含 `vcruntime140.dll`，干净机器可能起不来 | `scripts/package_windows.ps1:40` | **留 CI**：MinGW 包已自包含；MSVC 包若要离线分发需 `/MT` 或附带运行库 |
| QA-10 | P2 | Windows 包未在真实干净虚拟机验证（本轮为同机解压） | `docs/qa/p4-08-packaging-report.md` | **留发布前**：exe 无第三方 DLL 依赖，风险低 |
| QA-11 | P3 | 帮助面板切到其它视图再回来，页签重置到第一页 | `web/src/app/help/HelpPanel.tsx:58` | 接受：符合「面板重进是干净状态」的现有约定 |
| QA-12 | P3 | 地图不绘制常驻军团标记，只能从军务面板看行军 | `web/src/app/map/GameMap.tsx` | 接受：目标模式下有线，常驻标记留内容阶段 |
| QA-13 | P3 | 立绘仍为占位 provider，无真实图集 | `web/src/app/personnel/` | 接受：P4 内容阶段之后再接 |
| QA-14 | P3 | 存档槽位缩略图固定空字符串 | `web/src/app/menu/MainMenu.tsx` | 接受：卡片用势力色首字占位，不影响识别 |
| QA-15 | P3 | 终局后不清理 `pendingEvents` 里的事件 offer | `web/src/app/game/GameShell.tsx` | 接受：终局是派生事实，如实保留未处理事件 |
| QA-16 | P3 | `npm audit` 在当前镜像源不可用，依赖漏洞扫描缺失 | `web/package.json` | 接受：单机离线产品，风险有限；换源后补跑 |

## 3. 本轮修复

### QA-01 页面描述过期（P1）

```html
<!-- 修改前 -->
<meta name="description" content="隋末·天下：单机历史模拟 SLG，工程骨架 P0" />
<!-- 修改后 -->
<meta name="description" content="隋末·天下：40 城、6 势力、80 将的单机回合制历史模拟 SLG，在隋末群雄中择一统一天下。" />
```

验证：`npm run build` 后 `web/dist/index.html` 的 description 与源码一致。

### QA-02 README 构建说明与实测不符（P2）

本机无 MSVC，按 README 的 `cmake -A x64` 无法执行；实际可行路径是 MinGW + Ninja。已补段落并注明产物在 `build/host/`（单配置生成器不带 `Release/`）。这条来自真实踩坑，不是推测。

### QA-03 README 状态过期（P2）

「下一步 P4-10 缺陷修复；Windows 包待验证」已改为当前实际状态。

## 4. 待决策

**QA-04 城破后的守方武将**：三种收法

| 方案 | 行为 | 代价 |
| --- | --- | --- |
| A（现状） | 守将留城、保留原势力，玩家看不见但仍在 | 逻辑怪异，无数据不一致（`assertValid` 不校验"武将所在城属本势力"） |
| B（推荐） | 未被俘的守将转为在野，留在该城，可被招降 | 需改 `applyCapture`，并复核 `battle.test.ts` 100 局稳定性与 AI 招募行为 |
| C | 全部按概率变成俘虏 | 改动最大，需重调俘获系数 |

未决策前不动代码——这属于规则层行为变更，应由产品拍板。

## 5. 未覆盖

- 3 名真实测试者签收（`docs/qa/p3-09-human-signoff.md`，0/3）：本清单无法替代真人试玩。
- 真实浏览器全流程走查：本轮前端验证依赖 jsdom 组件测试 + 本机宿主冒烟，未做 Playwright 级 E2E。
- 完整通关（从 617 正月打到统一）的人工验证：终局判定已有单测与组件测试，缺真人一次完整对局。
