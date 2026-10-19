# 数据层（P1 起实现）

数据统一放 `web/public/data/`，启动时由 Zod 校验后冻结。规则层不直接读文件，由应用层加载后注入。

计划文件：

| 文件            | 内容                       |
| --------------- | -------------------------- |
| `balance.json`  | 经济、战斗、忠诚、政策系数 |
| `factions.json` | 6 个初始势力               |
| `officers.json` | 80 名武将                  |
| `cities.json`   | 40 城、邻接、地形、区域    |
| `policies.json` | 14 项政策                  |
| `events.json`   | 历史/随机事件              |
| `weather.json`  | 天气定义（M3）             |
| `items.json`    | 道具定义（M3）             |

立绘与背景图路径见总体设计 8.2 与 `docs/code-design/05-backend-interactions.md` 第 10 节。
