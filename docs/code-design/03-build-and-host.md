# 03 构建与 C++ 宿主

## 1. CivetWeb 源码包

| 项目 | 内容 |
| --- | --- |
| 文件 | `lib/civetweb-1.15.tar.gz` |
| 版本 | 1.15.0 |
| 解包目录 | `civetweb-1.15/` |
| 许可证 | MIT（见包内 `LICENSE.md`） |
| 关键文件 | `src/civetweb.c`、`include/civetweb.h` |
| 不使用的部分 | Lua、Duktape、SSL、CGI、WebSocket、服务端可执行文件 |

**集成方式：直接编译 `civetweb.c` 为静态库，不用 `add_subdirectory`。**

理由：

- 上游 CMake 会执行 `project()`、设置全局编译选项、默认开启 SSL/测试/服务端可执行文件，容易污染本工程。
- 我们只需要 C API 静态库，直接编译一个 `.c` 文件最可控。
- 关闭 SSL 后不依赖 OpenSSL，Windows/Linux 都只需系统 socket 与线程库。

## 2. 顶层 CMake

```cmake
cmake_minimum_required(VERSION 3.20)
project(sui_end VERSION 0.1.1 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)

set(CIVETWEB_ARCHIVE "${CMAKE_SOURCE_DIR}/lib/civetweb-1.15.tar.gz")
set(CIVETWEB_DEPS    "${CMAKE_BINARY_DIR}/_deps")
set(CIVETWEB_ROOT    "${CIVETWEB_DEPS}/civetweb-1.15")

if(NOT EXISTS "${CIVETWEB_ROOT}/src/civetweb.c")
  message(STATUS "Extracting CivetWeb 1.15 ...")
  file(MAKE_DIRECTORY "${CIVETWEB_DEPS}")
  file(ARCHIVE_EXTRACT INPUT "${CIVETWEB_ARCHIVE}" DESTINATION "${CIVETWEB_DEPS}")
endif()

add_library(civetweb STATIC "${CIVETWEB_ROOT}/src/civetweb.c")
target_include_directories(civetweb PUBLIC "${CIVETWEB_ROOT}/include")
target_compile_definitions(civetweb PRIVATE
  NO_SSL
  NO_CGI
  USE_STACK_SIZE=102400
)

if(WIN32)
  target_link_libraries(civetweb PUBLIC ws2_32)
endif()

find_package(Threads REQUIRED)
target_link_libraries(civetweb PUBLIC Threads::Threads)

option(BUILD_WEB "Build web assets with npm before host" OFF)
add_subdirectory(host)
```

**注意**

- `file(ARCHIVE_EXTRACT)` 在 CMake 3.18+ 可用；本工程要求 3.20。
- 解包发生在 configure 阶段；替换 tar.gz 后需要重新 configure。
- `NO_SSL` 必须定义，否则会尝试链接 OpenSSL。
- `NO_CGI` 必须定义，避免宿主具备执行外部程序的能力。
- MSVC 对 CivetWeb 的旧式 C 代码可能产生警告；对 `civetweb` 目标单独降级警告，不影响宿主代码：

```cmake
if(MSVC)
  target_compile_options(civetweb PRIVATE /W0)
else()
  target_compile_options(civetweb PRIVATE -w)
endif()
```

## 3. 宿主目标

`host/CMakeLists.txt`：

```cmake
add_executable(sui-end-host
  src/main.cpp
  src/cli.cpp
  src/server.cpp
  src/static_files.cpp
  src/api.cpp
  src/platform.cpp
  src/log.cpp
)

target_include_directories(sui-end-host PRIVATE
  ${CMAKE_CURRENT_SOURCE_DIR}/src
  ${CMAKE_BINARY_DIR}/generated
)

target_link_libraries(sui-end-host PRIVATE civetweb)

# 版本头
set(GAME_VERSION "${PROJECT_VERSION}")
string(TIMESTAMP GAME_BUILD_DATE "%Y-%m-%d %H:%M:%S" UTC)
configure_file(
  ${CMAKE_CURRENT_SOURCE_DIR}/src/version.h.in
  ${CMAKE_BINARY_DIR}/generated/version.h
  @ONLY
)

# 构建后把前端产物复制到可执行文件旁
add_custom_command(TARGET sui-end-host POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory
    "${CMAKE_SOURCE_DIR}/web/dist"
    "$<TARGET_FILE_DIR:sui-end-host>/web"
  COMMENT "Copying web/dist next to host"
)
```

如果 `web/dist` 不存在，POST_BUILD 会失败。两种处理：

1. 开发者先执行 `npm run build`。
2. 或配置 `-DBUILD_WEB=ON`，让 CMake 先构建前端（见第 9 节）。

**建议**：CI 与发布脚本显式先构建 Web，`BUILD_WEB` 仅作为本地便利开关，避免每次增量构建都跑 `npm ci`。

## 4. 构建产物布局

开发目录：

```
build/
└── host/
    ├── sui-end-host
    └── web/
        ├── index.html
        └── assets/
```

发布包：

```
SuiEnd-Windows-x64/
├── sui-end-host.exe
├── web/
│   ├── index.html
│   └── assets/
├── saves/                 # 首次启动创建
├── logs/                  # 首次启动创建
├── LICENSE-CivetWeb.txt
└── README.txt
```

Linux 同理，可执行文件无 `.exe`，产物为 `tar.gz`。

## 5. 启动流程

```
main
 → cli.parse
 → platform::exeDir()
 → 解析 root: --root 或 exeDir()/web
 → 校验 root/index.html 存在
 → 端口循环 8080..8090:
     mg_start(options)
     成功 → break
     失败 → 下一个
 → 全部失败: 打印错误, 返回 2
 → api::registerRoutes(ctx)
 → 若 --no-browser 未设置: platform::openBrowser(url)
 → 打印 “SuiEnd running at http://127.0.0.1:8080”
 → 等待 SIGINT/SIGTERM 或控制台输入
 → mg_stop(ctx)
```

### 5.1 CivetWeb 选项

```cpp
const std::string rootUtf8 = root.u8string();   // CivetWeb 在 Windows 内部转 UTF-16
const std::string listen   = "127.0.0.1:" + std::to_string(port);

const char *options[] = {
  "document_root",            rootUtf8.c_str(),
  "listening_ports",          listen.c_str(),
  "num_threads",              "4",
  "enable_directory_listing", "no",
  "request_timeout_ms",       "30000",
  "enable_keep_alive",        "yes",
  nullptr
};
```

**注意**：`options` 里的 `c_str()` 指针必须在 `mg_start` 返回前保持有效。不要写成 `("127.0.0.1:" + std::to_string(port)).c_str()`，临时字符串会在数组初始化结束后析构，导致悬垂指针。

- 只绑定 `127.0.0.1`，避免 Windows 防火墙弹窗与局域网暴露。
- `document_root` 指向 `web/`，由 CivetWeb 直接发送静态文件。
- 不启用 `access_log_file`，避免每请求写盘；只记录启动与错误。

### 5.2 路由

```cpp
mg_set_request_handler(ctx, "/api/health",  healthHandler,  this);
mg_set_request_handler(ctx, "/api/version", versionHandler, this);
mg_set_request_handler(ctx, "/api/saves",   savesHandler,   this);
```

CivetWeb 的 handler 支持前缀匹配：`/api/saves` 会匹配 `/api/saves/slot1`。
`savesHandler` 内部按 URI 分发：`/api/saves` 与 `/api/saves/` 走列表，其余解析槽位。
静态文件由 `document_root` 处理；前端使用 Hash 路由（`#/city/luoyang`），不需要 SPA fallback。

| 路由 | 方法 | 返回 |
| --- | --- | --- |
| `/api/health` | GET | `{"app":"sui-end","status":"ok","version":"0.1.1"}` |
| `/api/version` | GET | 版本、构建时间、Web 资源 hash |
| `/api/saves` | GET | 3 槽位列表，逐槽读 `<slot>.meta.json` 摘要回传；缺失返回 `exists:false` |
| `/api/saves/:slot` | GET | 存档 JSON（完整 SaveFile）；不存在返回 404 |
| `/api/saves/:slot` | PUT | 写入存档（双文件，见 5.4）；成功 204 |
| `/api/saves/:slot` | DELETE | 删除 `<slot>.json` 与 `<slot>.meta.json`；成功 204 |

列表响应（P1-10a 实现）：

```json
{"slots":[
  {"slot":"slot1","exists":false},
  {"slot":"slot2","exists":true,"summary":{"format":"sui-end-save","version":1,"updatedAt":"...","meta":{}}},
  {"slot":"slot3","exists":true,"summaryMissing":true}
]}
```

- `summary` 就是 `<slot>.meta.json` 的原文；前端读 `summary.meta` 展示槽位卡。
- 全量档存在但摘要缺失/损坏时返回 `summaryMissing:true`，允许删除重写。
- PUT 只校验顶层 `format/version/updatedAt/meta` 并原样保存 `state`，不解析游戏状态。

**槽位校验**：白名单 `slot1|slot2|slot3`；其余一律 400（天然免疫路径穿越）。
**请求体上限**：8MB；超过返回 413。
**Content-Type**：`application/json; charset=utf-8`。

### 5.3 静态缓存

| 资源 | MVP | P4 优化 |
| --- | --- | --- |
| `index.html` | CivetWeb 默认 ETag/Last-Modified | 精确 handler：`Cache-Control: no-cache, must-revalidate` |
| `/assets/*`（文件名带 hash） | 默认 ETag，更新后文件名变化 | 自定义 handler：`public, max-age=31536000, immutable` |
| `/data/*.json` | 默认 ETag，启动时只读一次 | 随版本号加短缓存 |
| `/portraits/*` | 默认 ETag | 按卷长缓存，配合 manifest hash |

- 首版不为了缓存头引入复杂静态 handler；正确性优先。
- P4 再做 `/assets/` 与 `/` 的精确缓存策略，验收标准是“更新版本后浏览器不拿旧 index”。

### 5.4 存档写入

```
读取请求体（分块，累计超过 8MB 立即 413）
 → 校验槽位名（白名单 slot1|slot2|slot3）
 → 写入 saves/<slot>.json.tmp（完整 SaveFile）
 → fsync（可选） → rename(tmp, <slot>.json)
 → 写入 saves/<slot>.meta.json.tmp（meta 摘要副本）
 → rename(tmp, <slot>.meta.json)
 → 204
```

- 先写全量 `<slot>.json`，再写摘要 `<slot>.meta.json`：meta 是完成标记。崩溃最坏情况为“有档但列表缺摘要”，读档以全量文件为准。
- GET `/api/saves` 只回传 meta 摘要文件内容；宿主全程不解析游戏状态。
- 单进程内对同一槽位加 `std::mutex`。
- Windows 上 `rename` 不能覆盖已存在文件，先 `remove` 再 `rename`；或使用 `MoveFileExW(MOVEFILE_REPLACE_EXISTING)`。
- 路径拼接使用 `std::filesystem::path`，禁止字符串拼 `/`。

## 6. 单实例与端口探测

```
for port in 8080..8090:
  if port is free:
      start server on port; break
  else:
      if GET http://127.0.0.1:port/api/health 返回 app=sui-end:
          openBrowser(url); return 0      // 已有实例
      else:
          continue
```

- 端口探测用 CivetWeb 客户端 API `mg_download` 或系统 socket；不依赖 `curl`。
- 若 8080 被其他程序占用，自动尝试 8081–8090。
- 若全部占用，打印“请用 --port 指定端口”并退出。
- 第二个实例检测到已有实例时，只打开浏览器，不再启动服务。

## 7. 打开浏览器

| 平台 | 实现 |
| --- | --- |
| Windows | `ShellExecuteW(nullptr, L"open", wideUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL)` |
| Linux | `fork()` + `execlp("xdg-open", "xdg-open", url.c_str(), nullptr)`；失败再试 `$BROWSER` |
| 失败 | 控制台打印 URL，不视为致命错误 |

- 不使用 `system("start ...")`，避免命令注入与引号问题。
- URL 固定为 `http://127.0.0.1:<port>/`，不含用户输入。

## 8. 日志

```cpp
enum class LogLevel { Debug, Info, Warn, Error };

class Logger {
public:
  static Logger& instance();
  void init(const fs::path& dir, LogLevel level);
  void info(const std::string& msg);
  void warn(const std::string& msg);
  void error(const std::string& msg);
};
```

- 输出到控制台与 `logs/host.log`。
- 单文件 2MB 滚动，保留 3 份。
- 记录：启动参数、端口、静态根、API 存档操作、错误。
- 不记录每个静态请求，避免日志膨胀。
- 多线程写入加互斥锁。

## 9. CMake 与 Web 构建

推荐流程（CI/发布）：

```bash
# Linux
cd web && npm ci && npm run build && cd ..
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j
```

```powershell
# Windows
cd web; npm ci; npm run build; cd ..
cmake -S . -B build -A x64
cmake --build build --config Release
```

可选的 `BUILD_WEB`：

```cmake
if(BUILD_WEB)
  find_program(NPM_EXECUTABLE NAMES npm npm.cmd REQUIRED)
  add_custom_target(web-build ALL
    COMMAND "${NPM_EXECUTABLE}" ci
    COMMAND "${NPM_EXECUTABLE}" run build
    WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}/web"
    COMMENT "Building web assets"
  )
  add_dependencies(sui-end-host web-build)
endif()
```

- `npm ci` 需要 `web/package-lock.json` 已提交。
- 开发日常用 `npm run dev`，不要每次都走 CMake 构建前端。
- 生产必须验证“CMake 构建 + 静态产物”这条路径，不能只测 Vite。

## 10. Windows / Linux 差异

| 项目 | Windows | Linux |
| --- | --- | --- |
| 编译器 | MSVC 2019/2022 | GCC 11+ / Clang 14+ |
| 字符集 | 源码 UTF-8，`/utf-8` | UTF-8 |
| 路径 | `std::filesystem::path`，宽字符转换 | 直接使用 |
| Socket | 链接 `ws2_32` | 系统 socket |
| 线程 | `Threads::Threads` | `Threads::Threads`（pthread） |
| 打开浏览器 | `ShellExecuteW` | `xdg-open` |
| 控制台 | 保留控制台便于排错 | 终端 |
| 发布包 | zip | tar.gz |
| 防火墙 | 绑定回环，通常不弹窗 | 无 |

**Windows 细节**

- 源码文件保存为 UTF-8；MSVC 加 `/utf-8`。
- 路径统一用 `std::filesystem::path`，传给 CivetWeb 时用 `u8string()`；CivetWeb 在 Windows 内部用 `_wfopen` 转 UTF-16，可处理中文安装路径。
- 不把窗口程序设为 `/SUBSYSTEM:WINDOWS`，首版保留控制台，方便看启动错误。
- 版本资源（图标、公司名）可在 P4 补。

**Linux 细节**

- 不假设 `xdg-open` 一定存在；失败时打印 URL。
- 可执行文件加执行位；tar.gz 保留权限。
- 如需兼容旧发行版，可 `-static-libstdc++ -static-libgcc`，但不静态链接 glibc。

## 11. 开发模式

| 模式 | 启动 | 说明 |
| --- | --- | --- |
| 纯前端 | `cd web && npm run dev` | Vite 5173，热更新；数据从 `public/data` 读取 |
| 前后端联调 | Vite 5173 + 宿主 8080 | Vite `server.proxy` 把 `/api` 转发到 8080 |
| 生产验证 | `cmake --build` 后运行宿主 | 必须验证静态文件、缓存、存档 API |

`vite.config.ts` 代理示例：

```ts
server: {
  proxy: {
    '/api': 'http://127.0.0.1:8080'
  }
}
```

## 12. 打包

### Windows

```powershell
# scripts/package_windows.ps1
cmake -S . -B build -A x64
cmake --build build --config Release
New-Item -ItemType Directory -Force dist/SuiEnd-Windows-x64
Copy-Item build/host/Release/sui-end-host.exe dist/SuiEnd-Windows-x64/
Copy-Item -Recurse build/host/Release/web dist/SuiEnd-Windows-x64/web
Copy-Item lib/civetweb-1.15/LICENSE.md dist/SuiEnd-Windows-x64/LICENSE-CivetWeb.txt
Compress-Archive -Path dist/SuiEnd-Windows-x64/* -DestinationPath dist/SuiEnd-Windows-x64.zip
```

### Linux

```bash
# scripts/package_linux.sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j
mkdir -p dist/SuiEnd-Linux-x64
cp build/host/sui-end-host dist/SuiEnd-Linux-x64/
cp -r build/host/web dist/SuiEnd-Linux-x64/web
cp lib/civetweb-1.15/LICENSE.md dist/SuiEnd-Linux-x64/LICENSE-CivetWeb.txt
tar -czf dist/SuiEnd-Linux-x64.tar.gz -C dist SuiEnd-Linux-x64
```

发布包不包含 `node_modules`、源码、构建中间产物。

## 13. CI

```yaml
name: build
on: [push, pull_request]
jobs:
  build:
    strategy:
      matrix:
        os: [windows-latest, ubuntu-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - name: Web build
        working-directory: web
        run: npm ci && npm run build
      - name: Configure
        run: cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
      - name: Build
        run: cmake --build build --config Release
      - name: Smoke test (Linux)
        if: runner.os == 'Linux'
        run: |
          ./build/host/sui-end-host --no-browser --port 18080 &
          PID=$!
          sleep 1
          curl -fsS http://127.0.0.1:18080/api/health
          kill $PID
      - name: Smoke test (Windows)
        if: runner.os == 'Windows'
        shell: pwsh
        run: |
          $p = Start-Process -FilePath .\build\host\Release\sui-end-host.exe `
            -ArgumentList '--no-browser','--port','18080' -PassThru
          Start-Sleep -Seconds 2
          Invoke-RestMethod http://127.0.0.1:18080/api/health
          Stop-Process $p
```

## 14. 宿主验收清单

| 检查 | 通过标准 |
| --- | --- |
| 双平台构建 | MSVC 与 GCC 均无错误 |
| 启动 | 打印 URL，浏览器自动打开 |
| 健康检查 | `/api/health` 返回 `app=sui-end` |
| 静态资源 | `/` 返回 index，`/assets/*` 返回正确 MIME |
| 目录列表 | 访问 `/` 子目录不出现文件列表 |
| 路径穿越 | `/../`、`%2e%2e/` 返回 404 |
| 端口占用 | 8080 被占时自动用 8081 |
| 单实例 | 第二次启动只开浏览器，不重复监听 |
| 存档 | PUT/GET/DELETE 往返一致；`/api/saves` 列表与双文件一致；非法槽名 400 |
| 大请求 | 超过 8MB 返回 413 |
| 退出 | Ctrl+C / SIGTERM 后端口释放 |

## 15. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 链接报 OpenSSL 符号 | 未定义 `NO_SSL` | 检查 `target_compile_definitions` |
| Windows 链接 `WSAStartup` 失败 | 未链接 `ws2_32` | 加 `target_link_libraries(civetweb PUBLIC ws2_32)` |
| CMake 找不到 tar 包 | 路径不对 | 确认 `lib/civetweb-1.15.tar.gz` 存在 |
| 浏览器打开空白 | `web/` 未复制 | 检查 POST_BUILD 与 `--root` |
| 中文路径乱码 | 未按 UTF-8 处理 | 统一 `std::filesystem::path` + `/utf-8` |
| 端口全部被占 | 其他程序占用 | `--port 9000` |
| 杀毒软件报警 | 本地监听 | 只绑定回环，发布说明注明用途 |
