# P4-05b AI 推进与统一 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 解决 AI 灭国后停在腹地、断粮残军长期占用军团名额、边境无法继续推进的问题，使 15 年统一率达到 25%–40%。

**Architecture:** 在现有 `runFaction` 军事阶段增加三件事：编军候选逐个回退、断粮/残军解散、腹地军团向最近边境城集结；并用模拟器把军团上限从 3 调到 2。

**Tech Stack:** TypeScript / Vitest / `npm run sim`。

---

### Task 1: 编军候选回退

- [x] 不再只尝试驻军最高的城
- [x] 无武将/粮草/统率不足时继续尝试下一个候选
- [x] 成功后刷新 `factionArmies`

### Task 2: 残军清理

- [x] `defend` 且断粮、低士气、兵力过少时执行 `army.disband`
- [x] 释放“每城一军团”和 `maxArmies` 名额
- [x] 测试断粮残军被解散

### Task 3: 边境集结

- [x] 新增 `nearestFrontlineCity` BFS
- [x] 腹地军团无攻击目标时向最近友方边境城行军
- [x] 到达后转为驻军，下一轮从边境重新编军

### Task 4: 统一率校准

- [x] `maxArmiesPerFaction` 从 3 调到 2
- [x] 20 局 × 15 年：7/20（35%）
- [x] 100 局 × 15 年：32/100（32%）
- [ ] 势力胜率仍全部为唐，留 P4-05c/P4-04b 调平
