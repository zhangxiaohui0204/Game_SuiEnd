# 场景背景图层设计与第一阶段实施（主菜单 + 城池地形）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-11-05 |
| 状态 | 设计已确认，待实施 |
| 对应任务 | P6-01 场景背景图层（新增；`04-phase-tasks.md` 未覆盖） |
| 上游文档 | `GAME_DESIGN.md` §8.1 视觉风格、§8.2 可插拔资源层；`code-design/05-backend-interactions.md` §10 背景图路径与 manifest |
| 影响范围 | 新增 `web/public/backgrounds/`、`web/src/app/background/`（4 个文件）、`scripts/optimize-backgrounds.mjs`；改动 `web/src/app/menu/MainMenu.tsx`、`web/src/app/game/GameShell.tsx`、`web/package.json`（devDependency `sharp`） |
| 不在本次范围 | 人物立绘落地、`battle`/`event`/`diplomacy`/`ending` 四场景、四季与天气差分、图集与按需分卷、背景图音效 |

## 1. 目标与验收

当前工程已预留背景图规格（`05-backend-interactions.md` §10）与目录约定，但 `web/public/backgrounds/` 不存在，`body` 只有 CSS 渐变底（`web/src/app/styles.css:33-36`），因此所有界面视觉一致但没有场景感。本设计把「预留守则」变成可运行的一层背景，并接入第一批 5 张图。

| # | 验收项 | 判定方法 |
| --- | --- | --- |
| 1 | 主菜单有场景背景 | `MainMenu` 渲染后 `<img src="…/main/main_default.webp">` 出现在背景层，`body` 渐变仍为底层 |
| 2 | 游戏内有地形背景 | 进入 `GameShell` 后背景层取当前选中城池 `terrain` 对应图；未选中城池时为 `city_plain` |
| 3 | 图缺失不破版 | 删除任意一张图或整个 `backgrounds/` 目录，界面回落到渐变，控制台仅一条 `debug`，无 404 弹错、无白屏 |
| 4 | 面板不受影响 | 内政/人事/军事/外交/政策/城池抽屉的 DOM 结构与交互零改动，`628 passed` 基线不下降 |
| 5 | 体积与格式达标 | 5 张图均为 1920×1080 WebP，单张 ≤300KB；`scripts/optimize-backgrounds.mjs` 能一键从原图重建 |
| 6 | 不可变缓存生效 | 打包后 `/backgrounds/*.webp` 返回 `Cache-Control: public, max-age=31536000, immutable` |
| 7 | 版权可追溯 | `web/public/backgrounds/CREDITS.md` 记录每张图的模型、prompt、日期、生成者与授权说明 |

## 2. 现状盘点

| 事实 | 位置 | 对本设计的影响 |
| --- | --- | --- |
| 背景图目录、manifest 格式、解析优先级、规格已写定 | `code-design/05-backend-interactions.md:737-851` | 本设计只需按图施工，不重新发明约定 |
| `ActivePanel` 只有 `'map' \| 'city'`，内政等是页签/子视图 | `web/src/app/store/gameStore.ts:40` | 「内政/人事背景」不是独立场景，由一层 ambient 背景覆盖 |
| 面板通过 `activeView` 与 `CityDrawer` 五页签切换 | `web/src/app/game/GameShell.tsx:34-39,750-756` | 背景层挂在外壳一次即可，面板零改动 |
| 城池数据带 `terrain` 字段，取值含 manifest 未列的 `desert` | `web/public/data/cities.json`（river 14 / plain 12 / hill 7 / mountain 5 / pass 1 / desert 1） | manifest 必须显式补 `desert`，否则隐式落到默认图，第 2 阶段补图时找不到挂点 |
| 立绘已有可插拔 Provider + LRU 缓存范式 | `web/src/app/personnel/portraitProvider.ts`、`portraitCache.ts` | 背景层复用同一范式（Provider + 内存缓存 + 失败剔除），两套资源层结构一致 |
| 工程内无任何图像转码工具 | `web/package.json` 无 `sharp`，Python 无 Pillow | 必须引入转码环节，否则无法把 AI 原图压到 ≤300KB WebP |
| 静态资源按扩展名给长缓存 | 宿主 `static_files.cpp` | `/backgrounds/*` 复用既有缓存策略，不新增头 |

## 3. 设计

### 3.1 资产目录与命名

```
web/public/backgrounds/
├── manifest.json                 # 场景 → 图路径（§10.2 格式，补 desert）
├── CREDITS.md                    # 生成登记：模型 / prompt / 日期 / 授权
├── raw/                          # AI 原图（不进包，仅本地源）
│   ├── main_default.png
│   └── city_{plain,hill,river,mountain}.png
├── main/main_default.webp
└── city/city_plain.webp · city_hill.webp · city_river.webp · city_mountain.webp
```

- `raw/` 与产物同目录，`optimize-backgrounds.mjs` 以「`raw/x.png` → `main|x/x.webp`」的约定映射，避免维护第二份清单。
- 打包脚本无需改动：`web/dist` 整体复制，`backgrounds/` 随 `public/` 进入构建产物。

### 3.2 画面规格与生成流程

| 项目 | 规范 |
| --- | --- |
| 尺寸/格式 | 1920×1080、WebP 质量 80，单张 ≤300KB |
| 风格 | 水墨淡彩 + 绢帛底纹，低饱和土黄/青绿（§8.1） |
| 内容红线 | 不含人物、文字、UI 元素、印章款识；不出现可识别人名地名 |
| 构图 | 中央 60% 为安全区，留给面板与文字；上下留白便于压暗 |
| 遮罩 | 不在图上烘焙遮罩，由 CSS 按面板位置叠加（图上加遮罩会导致不同面板糊成一片） |

**定标闸门**：只先生成 `main_default` 一张 → 确认风格 → 再出余下 4 张。5 张同批生成会把风格错误复制 5 次。

**生成登记**：每张图的模型名、完整 prompt、生成日期、生成者、授权说明写入 `CREDITS.md`（§10.4 要求与立绘同一套登记流程）。

**转码**：`scripts/optimize-backgrounds.mjs`
- 输入 `backgrounds/raw/*.{png,jpg}`，输出 §3.1 约定路径；
- 统一 `resize(1920, 1080, { fit: 'cover' })` + `webp({ quality: 80 })`；
- 输出后打印每张的尺寸与字节数；超过 300KB 时按 80 → 70 → 60 逐级降质重试，仍超限则报错退出（不静默产出超限文件）；
- `sharp` 作为 `devDependency`：一次性转码脚本用它最省事，且 `npm ci` 可复现；代价是 `node_modules` 增加约 30MB，不影响运行时包体。

### 3.3 模块结构（`web/src/app/background/`）

| 文件 | 职责 | 依赖 |
| --- | --- | --- |
| `manifestSchema.ts` | manifest 的 zod schema 与类型；缺字段/非法路径在校验期暴露 | `zod` |
| `resolveBackground.ts` | 纯函数：`(scene, ctx, manifest) => { url?: string; fallback: string }`，按精确 key → 组合 key → 场景默认 → 全局默认 → 渐变 顺序解析 | 无 React、无 DOM、无 IO |
| `backgroundProvider.ts` | 拉取 manifest（模块内单次缓存）、按 url 预载并缓存 `HTMLImageElement`、失败即剔除 | `resolveBackground`、`fetch` |
| `SceneBackground.tsx` | 固定定位背景层（`position: fixed; inset: 0; z-index: -1; pointer-events: none`），渐变打底 + 图片 fade-in 200ms；`onError` 回落 | `backgroundProvider` |

约束：
- 不引入 `core` → `app` 反向依赖，新模块只被 `app` 引用，`check:arch` 5 条不变量不受影响；
- `SceneBackground` 接收 `scene` 与 `context`（terrain）作为 props，**不自己读 store**，便于测试与复用；
- 与 `portraitProvider` 保持同构：Provider 返回 handle、组件只认 handle，未来换图集/远程源不动组件。

### 3.4 场景判定

第一阶段只启用 2 个场景，其余保留类型不渲染：

| 场景 | 触发条件 | context |
| --- | --- | --- |
| `main` | `MainMenu` 可见（未入局/读档界面） | 无（第 2 阶段接 `season`） |
| `city` | `GameShell` 内常态背景 | `terrain` = 当前选中城池地形，无选中时 `plain` |
| `battle` / `event` / `diplomacy` / `ending` | 第 2 阶段 | — |

挂载点：`MainMenu` 与 `GameShell` 各挂一个 `<SceneBackground>`。内政、人事、军事、外交、政策、城池抽屉共用 `city` 背景，不各自出图。

### 3.5 manifest（相对 §10.2 的唯一改动）

在 `scenes.city.byTerrain` 中显式增加 `"desert": "city/city_plain.webp"`。理由：`cities.json` 实际存在 `desert` 地形，若不显式声明，它会走「未知 key → 场景默认」的隐式路径，第 2 阶段补 `city_desert.webp` 时缺少挂点，且排查时无法从 manifest 看出该地形被支持。

其余结构、`fallback` 渐变、路径相对 `/backgrounds/` 的约定完全沿用 §10.2/§10.3。

### 3.6 失败、预取与性能

- **失败**：manifest 404 或 schema 校验失败 → 全站渐变 + 一条 `console.debug`，不抛异常、不弹提示；单图 404/解码失败 → 该 url 从缓存剔除并回落到场景默认图。
- **首帧**：渐变先行（`styles.css:33-36` 现有底即兜底层），图片解码完成后 200ms fade-in，不出现白屏。
- **预取**：进入 `GameShell` 后立即预载当前地形图；其余 3 张在 `requestIdleCallback`（不支持时退化为 800ms `setTimeout`）空闲预取。本工程是本地宿主（`127.0.0.1`）分发，预取 4 张合计 ≤1.2MB 无网络成本，换来切城零等待；这是相对「选中才加载」的明确取舍。
- **切换城池**：`terrain` 变化只切 `src`，图片已在缓存中则不重新请求；跨地形切换时保留旧图直到新图 `onload`，避免闪黑。

### 3.7 与立绘的关系

本设计只做背景层。立绘已在 `PortraitProvider` 抽象下等待真实图源，两者共用「Provider + 内存缓存 + 失败回落」范式，但**本期不实现立绘落地**，避免一次改动跨两个资源层。

## 4. 分阶段

| 阶段 | 内容 | 交付物 |
| --- | --- | --- |
| P1（本期） | 代码层 + `main_default` + 4 张 `city_*` | 8 个源文件改动（4 个新模块 + 2 处挂载 + `package.json` + 转码脚本）、`manifest.json` 与 `CREDITS.md`、5 张图、单测与打包实测 |
| P2 | `battle_*`（4）、`event_default`、`diplomacy_default`、`ending_default`、`pass`/`desert` 补图（2）、`main` 四季（4） | 13 张图 + manifest 扩充，零组件改动 |
| P3 | 立绘落地（`portraits/{officerId}/base.webp`）、图集按卷懒加载 | 独立 spec |

## 5. 测试

| 层 | 用例 |
| --- | --- |
| `resolveBackground` | 精确 key 命中；组合 key `city_river`；未知 terrain 回落场景默认；manifest 缺 `city` 回落全局默认；全空回落渐变 |
| `manifestSchema` | 合法 manifest 通过；缺 `scenes`、路径非字符串、`desert` 缺失时的行为 |
| `SceneBackground` | 有图 → `<img>` 且 `alt` 为空；`onError` → 回落到渐变且不抛；Provider 拉取失败 → 渲染渐变 |
| 回归 | `npm test` 不低于现基线 `628 passed`；`npm run check:arch`、`check:docs` 保持通过 |
| 打包 | `package_windows.ps1` 后包内存在 5 张 webp；`/api/health`、`/api/version` 不受影响；首页无 404 |

## 6. 风险与取舍

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| AI 出图风格不统一 | 5 张图观感割裂 | 定标闸门：先 1 张确认，prompt 固定风格前缀与负面词，4 张共用同一 prompt 骨架 |
| 生成器不返回 16:9 或体积超标 | 裁切丢构图、超 300KB | `resize fit:cover` 保比例裁切；逐级降质；仍超限则失败退出并回报，不静默入库 |
| 无人物要求被违反 | 背景出现人脸与立绘冲突 | prompt 显式负面词 + 入包前人工过图（5 张量级可人工把关） |
| 引入 `sharp` 增加安装体积 | CI/本机 `node_modules` 变大 | 仅 devDependency；不进运行时包；若 CI 报错则改用 Docker 内 `cwebp` 的备用路径 |
| 版权与授权不明 | 发布风险 | `CREDITS.md` 登记模型、prompt、日期、授权；与立绘同一套流程 |
| 背景压暗不足导致文字可读性下降 | 玩家读不清面板 | 遮罩在 CSS 层按面板位置叠加，不烘焙在图上；以 1366×768 与 1920×1080 两档实测对比度 |

## 7. 不在本次范围

- 人物立绘的真实图源与图集（P3）；
- 四季、天气、昼夜差分；
- 背景图的转场动画与视差；
- 宿主侧新增背景图 API（背景图是纯静态资源，不进入 `GameState`，不参与存档）；
- 打包脚本改造（`web/dist` 已整体复制，无需改动）。
