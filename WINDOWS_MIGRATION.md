# Windows 迁移说明

## 包内容

- 完整源码、docs、tests、scripts、CMake 与 CivetWeb 依赖
- `.git` 历史，当前分支 `feat/p0-scaffold`
- 已构建的 `web/dist` 静态资源（可重新构建）
- 不包含 Linux 的 `web/node_modules`、`build/`、`build-web/`、`dist/`、`logs/`、`saves/`

## 环境要求

- Windows 10/11 x64
- Visual Studio 2022，安装“使用 C++ 的桌面开发”工作负载
- CMake 3.20+
- Node.js 20+、npm 10+
- PowerShell 5.1+ / PowerShell 7（打包脚本）
- 可选：Git for Windows

## 首次构建

```powershell
# 解压后在项目根目录执行
cd web
npm ci
npm run build
cd ..

cmake -S . -B build -A x64
cmake --build build --config Release

# 运行
.\build\host\Release\sui-end-host.exe
```

浏览器访问 `http://127.0.0.1:8080/`；端口占用会自动尝试 8081–8090。

## 测试

```powershell
cd web
npm run typecheck
npm test
npm run lint
cd ..
```

宿主冒烟：

```powershell
$process = Start-Process .\build\host\Release\sui-end-host.exe `
  -ArgumentList '--no-browser','--port','18080' -PassThru
Start-Sleep -Seconds 2
(Invoke-RestMethod http://127.0.0.1:18080/api/health)
Stop-Process $process
```

## 生成 Windows 发布包

```powershell
pwsh -ExecutionPolicy Bypass -File scripts/package_windows.ps1 -BuildDir build -OutDir dist
```

产物：

```text
dist/sui-end-0.1.0-windows-x64.zip
dist/sui-end-0.1.0-windows-x64.zip.sha256
```

## 说明

- `web/dist` 已包含，可直接被 CMake POST_BUILD 复制；如果修改前端，重新 `npm run build`。
- `package_windows.ps1` 需要能启动本机宿主并访问 18082 端口；如端口冲突可用 `-SkipSmoke`。
- 发布包内包含 `web/`、`saves/`、`README.txt` 和宿主 exe。
- Linux 侧的 `build/` 不可复制到 Windows，必须重新构建。
- 若使用 Git，当前分支为 `feat/p0-scaffold`；`git status` 应干净。

## 可选：从 git bundle 恢复

如果 zip 中 `.git` 丢失，可使用同目录的 `sui-end-2026-10-28.bundle`：

```powershell
git clone sui-end-2026-10-28.bundle sui-end-project
cd sui-end-project
git checkout feat/p0-scaffold
```
