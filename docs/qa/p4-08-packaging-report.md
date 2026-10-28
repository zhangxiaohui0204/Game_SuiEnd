# P4-08/P4-09 打包验收记录

日期：2026-10-28  
基线：`4fbb811` + 本轮工作区

## 结论

| 任务 | 状态 | 说明 |
| --- | --- | --- |
| P4-09 Linux 打包 | DONE | 已生成 `dist/sui-end-0.1.0-linux-x64.tar.gz`，解压冒烟通过 |
| P4-08 Windows 打包 | PARTIAL | 打包脚本、图标、版本资源、CI 任务已就绪；本机无 Windows 交叉编译器，未生成/验证 zip |

## Linux 包

产物：

```text
dist/sui-end-0.1.0-linux-x64.tar.gz
dist/sui-end-0.1.0-linux-x64.tar.gz.sha256
```

包内布局：

```text
sui-end-0.1.0-linux-x64/
  sui-end-host
  web/
  saves/.keep
  README.txt
```

验证：

- `bash scripts/package_linux.sh build dist` 通过；
- 解压后宿主 `/api/health`、`/api/version`、首页、存档双文件、8MB 上限、路径穿越、404 均通过；
- `cmake --install build --prefix ...` 布局通过；
- 宿主启动日志与版本号 `0.1.0` 正常；
- SPA 无扩展名路径返回 200，带扩展名资源与未知 API 返回 404；
- SHA256 文件已生成。

## Windows 包

已落地：

- `scripts/package_windows.ps1`；
- `host/resources/app.ico`；
- `host/resources/version.rc.in`（ProductName/FileDescription/FileVersion/Icon）；
- CMake WIN32 版本资源接入；
- CI 的 Windows package/upload artifact 任务。

未验证：

- 本机没有 `x86_64-w64-mingw32-g++`、MSVC 或 PowerShell；
- 未生成 `sui-end-0.1.0-windows-x64.zip`；
- 未在干净 Windows 虚拟机解压运行。

Windows 验收需要：

```powershell
cmake -S . -B build -A x64
cmake --build build --config Release
pwsh scripts/package_windows.ps1 -BuildDir build -OutDir dist
```

或在 GitHub Actions `windows-latest` 运行并下载 `sui-end-windows-x64` artifact。

## 测试

- Linux 发布包冒烟：通过；
- CMake install 布局：通过；
- 前端全量测试：515 passed（本轮未改前端规则）；
- `bash -n tests/host_smoke.sh`：通过；
- `bash -n scripts/package_linux.sh`：通过；
- Windows PowerShell 脚本：未执行，需 Windows/CI。
