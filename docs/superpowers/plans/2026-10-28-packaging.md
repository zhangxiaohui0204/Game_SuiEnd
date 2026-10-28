# P4-08/P4-09 双平台打包 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 产出 Windows zip 与 Linux tar.gz，解压后宿主直接运行。

**Architecture:** 复用 CMake 安装布局；Linux 用 bash 暂存/打包/解压冒烟，Windows 用 PowerShell 暂存/Compress-Archive；CI 在 ubuntu/windows matrix 上传 artifact。

**Tech Stack:** CMake / Bash / PowerShell / GitHub Actions。

---

### Task 1: 发布布局

- [x] `install(TARGETS sui-end-host ...)`
- [x] `install(DIRECTORY web/dist DESTINATION web)`
- [x] `install(DIRECTORY DESTINATION saves)`
- [x] `install(FILES scripts/package_README.txt ...)`
- [x] Windows 图标与版本资源
- [x] CMake install 实测

### Task 2: Linux 包

- [x] `scripts/package_linux.sh`
- [x] 暂存 `sui-end-host` + `web/` + `saves/` + `README.txt`
- [x] 解压前宿主冒烟
- [x] tar.gz + SHA256
- [x] 实测通过

### Task 3: Windows 包

- [x] `scripts/package_windows.ps1`
- [x] `sui-end-host.exe` 候选路径
- [x] 暂存/zip/SHA256
- [x] Windows 启动冒烟脚本
- [ ] 本机 Windows exe 生成（环境无 MSVC/MinGW）
- [ ] 干净 Windows VM 验收

### Task 4: CI

- [x] Linux package + upload artifact
- [x] Windows package + upload artifact
- [ ] CI 远端矩阵复跑（本地无远端 CI）
