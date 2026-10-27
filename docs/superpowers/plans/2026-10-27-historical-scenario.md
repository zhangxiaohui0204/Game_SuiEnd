# P4-05c-b 历史版图与武将分布 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 按 617 年群雄基线调整城池归属与武将归属，选择窦建德/夏作为第二极，并补数据测试。

**Architecture:** 先写 `historicalBalance.test.ts` 锁定分布，再调整 `cities.json`/`officers.json`，同步太守；最后用 20 局模拟记录平衡基线。

**Tech Stack:** JSON 数据 / Vitest / `npm run sim`。

---

### Task 1: 数据测试

- [x] 40 城按 10/7/4/7/7/5 分布
- [x] 关键历史城池归属
- [x] 每势力 4–10 城、至少 4 将
- [x] 君主/关键武将/太守本势力本城
- [x] 武将不在敌城
- [x] 每势力至少一座本势力相邻城

### Task 2: 版图调整

- [x] 唐：太原、长安、河东等 10 城
- [x] 郑：洛阳、虎牢等 7 城
- [x] 夏：洺州、邺城、冀州、上党 4 城
- [x] 隋：青州、幽州、建康、江都等 7 城
- [x] 魏：宋州、徐州、成都、汉中、秦州等 7 城
- [x] 吴：岭南、桂林、建州、泉州、长沙 5 城
- [x] 划转城池补本势力太守
- [x] 王世充家族保留洛阳，维持继承链

### Task 3: 验证

- [x] `npm run typecheck && npm test`（474 passed）
- [x] `npm run lint && npm run build`
- [x] 20 局 × 15 年：4/20（20%）统一，0 错误
- [ ] **未完成**：6 次统一仍全部为唐；P4-05c-c 需继续处理唐一家独大
