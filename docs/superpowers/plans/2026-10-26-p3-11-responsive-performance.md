# P3-11 响应式与性能 Implementation Plan

**状态:** 已实施（2026-10-26，444 passed；真实 Firefox 视口检查通过）。

**Goal:** 1366/1920/125%/150% 无横向滚动，修复 HUD 重叠，拆分主包。

## 任务

1. Firefox headless + WebDriver 测量视口。
2. 修复 HUD 资源卡重叠。
3. 增加窄视口重排/换行/弹窗宽度。
4. Vite 手动分包。
5. 记录 QA、文档、全量验证、提交推送。

## 验收

- scrollWidth <= clientWidth；
- 主要面板截图无重叠；
- 构建无 >500KB 警告；
- 444 项测试通过。
