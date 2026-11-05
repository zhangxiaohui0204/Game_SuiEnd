# 场景背景图层设计与第一阶段实施（主菜单 + 城池地形）

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-11-05（同日按评审修订） |
| 状态 | 设计已修订，待实施 |
| 对应任务 | P6-01 场景背景图层（新增；实施时写入 `04-phase-tasks.md`） |
| 上游文档 | `GAME_DESIGN.md` §8.1 视觉风格、§8.2 版权登记字段；`code-design/05-backend-interactions.md` §10 背景图路径与 manifest |
| 影响范围 | 新增 `assets/backgrounds/raw/`、`web/public/backgrounds/`（manifest、署名、5 张 WebP）、`web/src/app/background/`（5 个文件）、`scripts/optimize-backgrounds.mjs`、对应单测；改动 `MainMenu.tsx`、`GameShell.tsx`、`styles.css`、`web/package.json`（devDependency `sharp`）；同步 `05-backend-interactions.md` §10、`PROGRESS.md`、`04-phase-tasks.md` |
| 不在本次范围 | 人物立绘落地、`battle`/`event`/`diplomacy`/`ending` 四场景的挂载与出图、四季与天气差分图、图集与按需分卷、背景图音效、宿主缓存策略改动、打包脚本改动 |

## 1. 目标与验收

当前工程已预留背景图规格（`05-backend-interactions.md` §10）与目录约定，但 `web/public/backgrounds/` 不存在，`body` 只有 CSS 渐变底（`web/src/app/styles.css:33-36`），因此所有界面视觉一致但没有场景感。本设计把预留守则变成可运行的一层背景，并接入第一批 5 张图。

| # | 验收项 | 判定方法 |
| --- | --- | --- |
| 1 | 主菜单有场景背景 | `MainMenu` 渲染后背景层有 `<img alt="">`，`src` 以 `backgrounds/main/main_default.webp` 结尾；`body` 渐变仍是无图时的可见底 |
| 2 | 游戏内有地形背景 | 进入 `GameShell` 后，背景层取当前选中城池 `terrain` 在 `byTerrain` 中的图；未选中城池时为 `city/city_plain.webp`。`pass` 取 `city_mountain.webp`，`desert` 取 `city_plain.webp` |
| 3 | 缺图不破版 | 解析链为「精确 → 组合 → 分类 → 场景默认 → 全局默认 → 无图」。无图时不渲染 `<img>`，露出 `body` 渐变。不抛异常、不弹窗、不白屏。应用日志对该次失败只打一条 `console.debug`。浏览器网络面板仍可能出现被请求 URL 的 404，不作为失败条件 |
| 4 | 面板不受影响 | 内政/人事/军事/外交/政策/城池抽屉的组件结构与交互不改。`npm test` 不低于现基线 **631 passed** |
| 5 | 体积与格式达标 | 5 张发布图均为 1920×1080 WebP，单张 ≤300KB。`node scripts/optimize-backgrounds.mjs` 能从 `assets/backgrounds/raw/` 重建它们 |
| 6 | 缓存与现网宿主一致 | 打包后 `GET /backgrounds/main/main_default.webp` 返回 `Cache-Control: no-cache, must-revalidate`，并带 ETag 或 Last-Modified（可 304）。不要求、也不添加 `immutable` |
| 7 | 版权可追溯 | `web/public/backgrounds/CREDITS.md` 随包发布，每张图记录模型、完整 prompt、日期、生成者、授权说明 |
| 8 | 原图不进包 | 发布包内没有 `backgrounds/raw/`，也没有这 5 张的 PNG/JPG 原图 |

## 2. 现状盘点

| 事实 | 位置 | 对本设计的影响 |
| --- | --- | --- |
| 背景图目录、manifest 格式、解析优先级、规格已写定 | `code-design/05-backend-interactions.md` §10 | 目录与五级回落沿用。本期明确偏离两处，实施时写回 §10：城池 `pass`/`desert` 的别名，以及城池场景预取全部 4 张地形图 |
| `ActivePanel` 只有 `'map' \| 'city'`，内政等是页签/子视图 | `web/src/app/store/gameStore.ts` | 内政/人事等不是独立场景，共用一层 `city` 背景 |
| 面板通过 `activeView` 与 `CityDrawer` 五页签切换 | `web/src/app/game/GameShell.tsx` | 背景层挂在外壳一次，面板组件不改 |
| 城池 `terrain` 含 §10.2 未单列或本期无图的取值 | `TerrainSchema`：`plain` / `hill` / `mountain` / `river` / `pass` / `desert`。`cities.json`：river 14 / plain 12 / hill 7 / mountain 5 / pass 1 / desert 1 | `byTerrain` 必须显式列出全部 6 个键。本期没有 `city_pass.webp` 与 `city_desert.webp` |
| 立绘 Provider 与图片缓存是分开的 | `portraitProvider.ts` 同步返回占位 handle；`portraitCache.ts` 另做 LRU | 背景层只借用「调用方拿 handle、失败不弹错」。不把 manifest 拉取、解码缓存和 handle 合成一个与立绘同构的类型 |
| 工程内无图像转码工具 | `web/package.json` 无 `sharp` | 转码脚本用 `sharp`，放在 devDependency |
| 长缓存按路径前缀，不按扩展名 | `host/src/static_files.cpp` 的 `classify()`：`/assets/`、`/portraits/` 为一年 `immutable`；其余已存在文件走 `no-cache` | `/backgrounds/*.webp` 文件名稳定，替换后必须能被重新验证。本期不改宿主 |
| `#root` 有 `overflow-x: hidden` | `styles.css` | `#root` 成为滚动容器后自成叠层。`body::before` 的网格（`z-index: -1`）画在这个叠层之外，不透明背景图会把它挡住 |
| Vite 会把 `public/` 整份拷进 `web/dist` | `web/public/`，打包脚本再整份复制 `web/dist` | 原图不能放在 `web/public/backgrounds/` 下，否则会进发布包 |

## 3. 设计

### 3.1 资产目录与命名

原图放在 `public/` 之外，发布物才进 `web/public/backgrounds/`。

```
assets/backgrounds/raw/          # 提交到仓库，供脚本重建；不进 public，不进发布包
├── main_default.png
├── city_plain.png
├── city_hill.png
├── city_river.png
└── city_mountain.png

web/public/backgrounds/
├── manifest.json
├── CREDITS.md                   # 玩家可见署名
├── main/main_default.webp
└── city/
    ├── city_plain.webp
    ├── city_hill.webp
    ├── city_river.webp
    └── city_mountain.webp
```

映射算法（不维护第二份清单）：

1. 取 `assets/backgrounds/raw/*.{png,jpg}` 的文件名主干（去掉扩展名）。
2. 在第一个 `_` 处切开。左段是目录，整段主干是文件名。
3. 写出 `web/public/backgrounds/{目录}/{主干}.webp`。
4. 例：`main_default.png` → `main/main_default.webp`；`city_plain.png` → `city/city_plain.webp`。
5. 没有 `_`，或目录不是本期允许的 `main` / `city`，脚本报错退出，不静默跳过。P2 再把允许目录扩到 `battle` / `event` / `diplomacy` / `ending`。

打包脚本不改。`web/dist` 只含 `public/` 的拷贝，因此只含 WebP、manifest 和 `CREDITS.md`。

### 3.2 画面规格与生成流程

| 项目 | 规范 |
| --- | --- |
| 尺寸/格式 | 1920×1080、WebP。质量从 80 起，单张 ≤300KB |
| 风格 | 水墨淡彩 + 绢帛底纹，低饱和土黄/青绿（§8.1） |
| 内容红线 | 不含人物、文字、UI 元素、印章款识；不出现可识别人名地名 |
| 构图 | 中央 60% 为安全区，留给面板与文字；上下留白 |
| 遮罩 | 不烘焙进图。组件在图片之上铺一层视口大小的 `#0f0d0b`、透明度 0.35，对齐 §10.4 的 35% 压暗。全视口一层，不按面板分块 |

**定标闸门**：只先生成 `main_default` 一张，确认风格后，再出余下 4 张。

**生成登记**：每张图的模型名、完整 prompt、生成日期、生成者、授权说明写入 `web/public/backgrounds/CREDITS.md`。字段与 `GAME_DESIGN.md` §8.2 对立绘的要求相同。立绘落点 `assets/CREDITS.md` 本期不新建；背景署名是玩家可见副本，放在会随包发布的路径。

**转码**：`scripts/optimize-backgrounds.mjs`

- 输入 `assets/backgrounds/raw/*.{png,jpg}`，按 §3.1 写出 WebP；
- `resize(1920, 1080, { fit: 'cover' })`，再 `webp({ quality })`；
- 打印每张的尺寸与字节数；超过 300KB 时按 80 → 70 → 60 降质重试，仍超限则报错退出，不留下超限文件；
- 本期预期恰好 5 张输入，少一张也报错退出；
- `sharp` 为 `web` 的 devDependency。它使 `npm ci` 能复现转码，约增加 30MB `node_modules`，不进运行时包。CI 若无法安装 `sharp`，再改用容器内的 `cwebp`，不作为本期默认路径。

### 3.3 模块结构（`web/src/app/background/`）

| 文件 | 职责 | 依赖 |
| --- | --- | --- |
| `manifestSchema.ts` | manifest 的 zod schema 与类型。路径、场景、6 种地形缺一即校验失败 | `zod` |
| `resolveBackground.ts` | 纯函数，见 §3.6。返回 manifest 相对路径，不拼域名、不读 `import.meta` | 无 React、无 DOM、无 IO |
| `backgroundUrl.ts` | `joinBackgroundUrl(base, relativePath)`。`base` 来自 `import.meta.env.BASE_URL`，保证只有一个斜杠 | 无 |
| `backgroundProvider.ts` | 拉取并缓存一份 manifest；按解析结果预载图片；失败 URL 记入 skip 后重新解析 | `resolveBackground`、`backgroundUrl`、`fetch` |
| `SceneBackground.tsx` | 只根据 props 渲染背景层，不读 store，不自己 `fetch` | provider 给出的 handle |

`joinBackgroundUrl` 放在单独文件里，避免 `resolveBackground` 读 `import.meta`。解析函数保持纯函数，Node 单测直接调用。

Handle 只有两种：`{ kind: 'image'; url: string }` 与 `{ kind: 'none' }`。组件认 handle。图片解码缓存留在 provider 内，上限 16 条，够本期 5 张加 P2 的十余张。这与立绘不同：立绘 provider 是同步占位，解码缓存在另一个模块。

约束：

- 新模块只被 `app` 引用，不产生 `core` → `app`。`check:arch` 的 5 条不变量保持通过；
- `SceneBackground` 的 props 是 `scene` 与 `context`（至少含可选 `terrain`）。`GameShell` 自己从 `selectedCityId` 取出地形再传入；未选中时传入 `plain`。

### 3.4 层级

自下而上：

1. `body` 现有渐变（含径向高光），无图时玩家看见的就是它。
2. `SceneBackground` 根节点：`position: fixed; inset: 0; z-index: -1; pointer-events: none`。它放在 `#root` 内，因此在面板正常流之下、`body` 背景之上。
3. 该层内部依次为：`<img alt="">`、透明度 0.35 的 `#0f0d0b` 遮罩、再复制一份 `body::before` 的 48px 网格（`opacity: 0.22`）。网格必须做在组件内，因为 `#root` 的滚动容器叠层会把 `body::before` 压在不透明图片下面。
4. 面板与文字保持今天的正常流，不为背景单独加 `z-index`。

图片解码完成后 200ms 淡入。`prefers-reduced-motion: reduce` 时淡入时间为 0。无图时组件不设置自己的 `background-image`，避免盖住 `body` 的径向高光。`manifest.fallback` 仍由解析函数返回，供测试锁定字符串，不在组件上再铺一层。

层根节点 `aria-hidden="true"`。图片 `alt=""`。

### 3.5 场景判定

第一阶段只挂载 2 个场景。解析器仍实现 §3.6 的完整优先级，这样 P2 只加图和 manifest 项。

| 场景 | 触发条件 | context |
| --- | --- | --- |
| `main` | `MainMenu` 可见 | 无。P2 再传 `season` |
| `city` | `GameShell` 内 | `terrain` = 当前选中城池地形；无选中时 `plain` |
| `battle` / `event` / `diplomacy` / `ending` | 本期不挂载 | 解析器保留对应分支，没有调用方 |

挂载点：`MainMenu` 与 `GameShell` 各一个 `<SceneBackground>`。内政、人事、军事、外交、政策、城池抽屉共用 `city` 背景。

### 3.6 manifest 与解析

发布用 manifest 在 §10.2 的结构上只改 `scenes.city.byTerrain`：

| 键 | 本期路径 | 说明 |
| --- | --- | --- |
| `plain` | `city/city_plain.webp` | 与 §10.2 相同 |
| `hill` | `city/city_hill.webp` | 与 §10.2 相同 |
| `mountain` | `city/city_mountain.webp` | 与 §10.2 相同 |
| `river` | `city/city_river.webp` | 与 §10.2 相同 |
| `pass` | `city/city_mountain.webp` | 本期无 `city_pass.webp`。隘口别名到山地，避免选中隘口城时先 404 |
| `desert` | `city/city_plain.webp` | §10.2 没有此键。沙漠别名到平原。P2 再改为独立文件 |

其余场景保持 §10.2 的条目（含尚未提供文件的 `bySeason`、`battle`、`event`、`diplomacy`、`ending`）。本期不挂载这些场景，也不预取它们的 URL。

路径都相对 `backgrounds/` 目录，无前导斜杠、无域名。最终请求 URL 为 `joinBackgroundUrl(import.meta.env.BASE_URL, relativePath)`。

`resolveBackground(scene, ctx, manifest, skip?)` 返回 `{ url?: string; fallback: string }`。`fallback` 恒为 `manifest.fallback`。`url` 取下面第一条未出现在 `skip` 中的路径：

1. **精确**：`scenes[scene].byEvent[eventId]`，或 `scenes[scene].byEnding[endingId]`（仅当对应 id 有值且字段存在）。
2. **组合**：`scene === 'battle'` 且 `terrain`、`weather` 都有值时，`scenes.battle.byTerrainWeather[`${terrain}_${weather}`]`。
3. **分类**：`scenes.main.bySeason[season]`，或 `scenes.city.byTerrain[terrain]`。
4. **场景默认**：`scenes[scene].default`。
5. **全局默认**：`manifest.default`。
6. 都没有则 `url` 为 `undefined`。

城池地形走第 3 步的 `byTerrain`，不是一个名为 `city_river` 的组合键。`byTerrain.river` 的值才是 `city/city_river.webp`。未知地形键跳过第 3 步，落到场景默认。

schema 要求：

- 存在 `version`、`default`、`fallback`、`scenes`；
- `scenes` 含 `main` / `city` / `battle` / `event` / `diplomacy` / `ending`，且各有字符串 `default`；
- `scenes.city.byTerrain` 恰好含 `plain`、`hill`、`mountain`、`river`、`pass`、`desert` 六个字符串值，缺 `pass` 或 `desert` 都校验失败；
- 所有路径匹配 `^(main|city|battle|event|diplomacy|ending)/[a-z0-9_]+\.webp$`。`..`、前导 `/`、绝对 URL 失败。

### 3.7 失败、预取与缓存

- **manifest**：404 或 schema 失败时，模块记住这次失败，全页使用 `kind: 'none'`，打一条 `console.debug`，不抛异常、不弹提示。
- **单张图**：`Image` 解码失败或 404 时，从内存缓存剔除该 URL，把它放入 `skip`，再调用 `resolveBackground`。下一张已在缓存中则直接切换；没有 `url` 时改为 `kind: 'none'`。每一条失败 URL 一条 `console.debug`。
- **首帧**：先看见 `body` 渐变，图片完成后再淡入，不出现白屏。
- **预取（相对 §10.4 的明确偏离）**：§10.4 写的是只预取当前场景。本期城池图只有 4 张、合计 ≤1.2MB，且由本机 `127.0.0.1` 分发。进入 `GameShell` 后立即预载当前地形；另外 3 张在 `requestIdleCallback` 中预载，没有该 API 时用 800ms 的 `setTimeout`。切城因此不再等待网络。实施时把这句写回 §10.4，避免上游仍写「只预取当前场景」。不预取未挂载场景的路径。
- **切换城池**：`terrain` 变化只改目标 URL。新图 `onload` 之前保留旧图；失败则走 `skip` 链。不把背景闪成空层。
- **HTTP 缓存**：不改 `static_files.cpp`。`/backgrounds/*.webp` 走现有 no-cache 分支（`server.cpp` 的 `static_file_cache_control`），即 `no-cache, must-revalidate`，由 CivetWeb 带 ETag / Last-Modified。文件名不含内容 hash，不能用 `/portraits/` 那条一年 `immutable`。

### 3.8 与立绘的关系

本期只做背景层，不接入立绘图源。两边相同的只有这一条：界面拿资源 handle，加载失败时回落、不弹错误。立绘的 LRU、图集和 `PortraitProvider` 接口本期不动。

## 4. 分阶段

| 阶段 | 内容 | 交付物 |
| --- | --- | --- |
| P1（本期） | 解析与背景层、`main_default`、4 张 `city_*`、`pass`/`desert` 别名 | 背景模块与单测、两处挂载、`styles.css` 遮罩与网格、`package.json`、转码脚本、`manifest.json`、`CREDITS.md`、5 张 WebP、5 张原图（在 `assets/backgrounds/raw/`）。文档：§10、`PROGRESS.md`、`04-phase-tasks.md` 写入 P6-01 |
| P2 | `battle_*`（4）、`event_default`、`diplomacy_default`、`ending_default`、`city_pass` 与 `city_desert` 独立图、`main` 四季（4） | 13 张图 + manifest 把别名改成独立文件。组件不改的前提是 P1 已实现 §3.6 的完整优先级，并由单测锁住 `byEvent`、`byTerrainWeather`、`bySeason` |
| P3 | 立绘落地与图集懒加载 | 独立 spec |

## 5. 测试

| 层 | 用例 |
| --- | --- |
| `resolveBackground` | `byEvent[eventId]` 命中精确项；`byTerrainWeather.plain_clear` 命中组合项；`byTerrain.river` 返回 `city/city_river.webp`；`bySeason.spring` 命中；未知 `terrain` 落到场景 `default`；缺少该 `scene` 时落到 `manifest.default`；无任何路径时 `url` 为 `undefined` 且 `fallback` 为 manifest 渐变字符串；`skip` 含当前 URL 时返回下一条。返回值不含域名与 `BASE_URL` |
| `joinBackgroundUrl` | `base` 为 `/` 与 `/game/` 时都得到单个斜杠，结果以 `backgrounds/` 加相对路径结尾 |
| `manifestSchema` | 合法 manifest 通过；缺 `scenes` 失败；路径非字符串失败；缺 `desert` 失败；缺 `pass` 失败；含 `..`、前导 `/` 或 `https:` 失败 |
| `SceneBackground` | 有图时存在 `alt=""` 的 `<img>`，层为 `aria-hidden`；当前图失败且下一条可用时改 `src` 且不抛；全部失败或 provider 失败时不渲染 `<img>`、不抛。渲染只依赖 props |
| 可读性（人工） | 1366×768 与 1920×1080 各看主菜单和城池面板：0.35 遮罩下，顶栏与面板正文仍可阅读 |
| 回归 | `npm test` 不低于 **631 passed**；`npm run check:arch`、`check:docs` 通过 |
| 打包 | `package_windows.ps1` 之后包内有 5 张 WebP，没有 `raw/` 和 PNG 原图；`GET` 一张 WebP 的 `Cache-Control` 为 `no-cache, must-revalidate`；`/api/health`、`/api/version` 不受影响；首页不因背景层出现未捕获异常 |

## 6. 风险与取舍

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| AI 出图风格不统一 | 5 张图观感割裂 | 定标闸门：先确认 1 张。4 张共用同一 prompt 骨架和负面词 |
| 生成器不返回 16:9 或体积超标 | 裁切丢构图、超过 300KB | `resize fit:cover`；逐级降质；仍超限则失败退出 |
| 画面出现人物 | 与日后立绘抢主体 | prompt 写明负面词；5 张在入库前人工看过 |
| `sharp` 增大安装体积 | CI 或本机 `node_modules` 变大 | 只放 devDependency。安装失败时的备用路径是容器内 `cwebp`，不进本期默认流程 |
| 授权说不清 | 发布风险 | `CREDITS.md` 记录模型、prompt、日期、生成者、授权，并随包发布 |
| 文字压在花背景上 | 面板难读 | 图内不烘焙遮罩；组件统一铺 0.35 的 `#0f0d0b`。以 §5 的两档分辨率人工看主菜单和城池面板 |
| 固定文件名被一年缓存钉死 | 换图后客户端仍显示旧图 | 使用现有 `no-cache, must-revalidate`，不把 `/backgrounds/` 放进 `immutable` |
| P2 才发现解析器只写了地形 | 补图还要改组件 | P1 单测锁住 `byEvent`、`byTerrainWeather`、`bySeason`，即使本期没有调用方 |

## 7. 不在本次范围

- 人物立绘的真实图源与图集（P3）；
- 四季、天气、昼夜的独立图片，以及 `battle` / `event` / `diplomacy` / `ending` 的挂载；
- 背景图的转场动画与视差；
- 宿主新接口，以及 `static_files.cpp` 的缓存分层改动（背景图不进入 `GameState`，不参与存档）；
- 打包脚本改造（原图不在 `public/`，`web/dist` 整份复制即可）。

## 8. 实施时要写回的上游句子

避免 §10 与本文再次各写一套：

1. §10.2 `byTerrain` 补上 `desert`，并把本期的 `pass`、`desert` 写成上表的别名路径。
2. §10.3 的优先级改写成 §3.6 的字段顺序（`byEvent` / `byEnding` → `byTerrainWeather` → `bySeason` / `byTerrain` → 场景 `default` → `manifest.default` → 无 url）。
3. §10.4 的预取补一句：城池场景在空闲时预取全部已发布地形图；其他场景仍只预取当前将要进入的那张。
4. §10.4 或 `03-build-and-host.md` §5.3 注明：`/backgrounds/*` 使用 `no-cache, must-revalidate`，因为文件名稳定。
