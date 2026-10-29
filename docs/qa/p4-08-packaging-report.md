# P4-08/P4-09 打包验收记录

日期：2026-10-28（Windows 复验至 2026-10-29）
基线：`ea6bd63` + 本轮工作区

## 结论

| 任务 | 状态 | 说明 |
| --- | --- | --- |
| P4-09 Linux 打包 | DONE | 已生成 `dist/sui-end-0.1.0-linux-x64.tar.gz`，解压冒烟通过 |
| P4-08 Windows 打包 | DONE | MinGW-w64 本机实测：`dist/sui-end-0.1.0-windows-x64.zip` 生成、解压后独立运行通过；MSVC 产物由 CI `windows-latest` 验证 |

## Windows：工具链（本机无 MSVC、无 CMake、无 pwsh）

| 组件 | 版本 | 获取方式 |
| --- | --- | --- |
| CMake | 4.4.4 | `pip install --user cmake`（`python -m cmake`） |
| Ninja | 1.13.2 | `pip install --user ninja` |
| MinGW-w64 | GCC 16.2.0（UCRT / POSIX / SEH，Brecht Sanders r3） | 官方 zip 解压到 `%LOCALAPPDATA%\mingw64`，SHA256 `3c69305…6d4b6a1` 与 winget 清单一致 |

`winget install Kitware.CMake` 在本机启动后长时间无产物并自行退出，故改用 pip 用户级安装；编译器改用 WinLibs 官方 zip，避免依赖 MSI 与提权。

## Windows：构建

```powershell
$env:Path = "$env:LOCALAPPDATA\mingw64\bin;$env:APPDATA\Python\Python313\Scripts;" + $env:Path
python -m cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
python -m cmake --build build
```

产物 `build/host/sui-end-host.exe`，3396 KB。POST_BUILD 已把 `web/dist` 复制到 `build/host/web`。

## Windows：自包含验证

`objdump -p build/host/sui-end-host.exe` 的导入表只有系统库：

```
KERNEL32.dll, SHELL32.dll, WS2_32.dll, api-ms-win-crt-*.dll
```

无 `libstdc++-6.dll` / `libgcc_s_seh-1.dll` / `libwinpthread-1.dll`，即使干净机器也不需要额外运行库（`host/CMakeLists.txt` 的 `if(MINGW) -static`）。

## Windows：宿主冒烟

```
bash tests/host_smoke.sh ./build/host/sui-end-host.exe 18080
→ host smoke OK
```

覆盖：`/api/health`、`/api/version`、首页、无扩展名 SPA 回落 200、`.js` 与未知 API 404、3 槽位空列表、PUT/GET 往返、`slot.json` + `slot.meta.json` 双文件、摘要不含 `state`、非法槽位 400、路径穿越拒绝、方法 405、类型 415、体积 413、DELETE 幂等。

## Windows：发布包

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package_windows.ps1 -BuildDir build -OutDir dist
```

产物：

```text
dist/sui-end-0.1.0-windows-x64.zip          0.97 MB · 23 条目
dist/sui-end-0.1.0-windows-x64.zip.sha256   18c902ec…1d4479（zip 含时间戳，重打包后以文件为准）
```

包内布局：`sui-end-host.exe` + `web/`（assets/data/index.html）+ `saves/.keep` + `README.txt`。

解压到独立目录后实测：`/api/health` ok、`/api/version` `0.1.0`、首页含 `id="root"`、`/assets/index-*.js` 200 且 `Cache-Control: public, max-age=31536000, immutable`。

## 本轮修复的 Windows 缺陷

| # | 现象 | 位置 | 修法 |
| --- | --- | --- | --- |
| 1 | `if(WIN32)` 分支给 GCC 传 MSVC 的 `/W0`，MinGW 把它当输入文件名，配置阶段就失败 | `cmake/CivetWeb.cmake` | 改为按编译器分支：`MSVC` → `/W0`，其余 → `-w` |
| 2 | `file(ARCHIVE_EXTRACT)` 报 `Pathname can't be converted from CP936 to current locale`，整包解不了 | `cmake/CivetWeb.cmake` | 根因是包内 `test/nonlatin/这是中文示例文本.html`；Windows 分支改用系统 `tar`（只对该文件告警），并以 `src/civetweb.c` 存在与否做最终校验 |
| 3 | `package_windows.ps1` 在 Windows PowerShell 5.1 下语法错误（中文串被打散） | `scripts/package_windows.ps1` | 文件写入 UTF-8 BOM；5.1 与 7 均可解析（CI 的 `pwsh` 不受影响） |
| 4 | zip 条目名带反斜杠（`web\assets\x.js`），不符合 ZIP 规范，Linux `unzip` 会解出畸形文件名 | `scripts/package_windows.ps1` | 不用 `Compress-Archive`，改 `ZipFile.Open` + 显式正斜杠条目；重打包后 `backslash_entries=0` |

## 未覆盖 / 遗留

- **MSVC 产物**：本机无 MSVC，`windows-latest` CI 仍是唯一验证 MSVC 的路径；MSVC 默认 `/MD` 依赖 `vcruntime140.dll`，干净机器可能缺——若要离线分发，需改 `/MT` 或随包附带运行库（本轮未改）。
- **真实干净 Windows VM**：本轮为同机解压运行；exe 无第三方 DLL 依赖，风险较低，但严格验收仍建议在干净虚拟机复跑一次。
- Linux 包本轮未重跑（上次记录保持有效）。

## Linux 包（上次记录）

产物 `dist/sui-end-0.1.0-linux-x64.tar.gz` + `.sha256`；解压后 `/api/health`、`/api/version`、首页、存档双文件、8MB 上限、路径穿越、404 全部通过；`cmake --install` 布局通过。
