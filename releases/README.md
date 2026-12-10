# 发布产物 `releases/`

本目录集中存放交付给最终用户的构建产物，随源码一同版本管理。`dist/` 仍是本地构建/打包输出目录（已被 `.gitignore` 忽略），发布时把定稿产物复制到本目录再提交。

## 收录规则

- 只收录**已定稿**的交付包，即通过双平台冒烟、校验和可验证的产物。
- 每个产物同时提交对应 `.sha256` 校验文件。
- 文件名包含版本号与平台，例如 `sui-end-<version>-windows-x64.zip`。
- 单包体积按设计约束控制在 30MB 以内；超出时改用 GitHub Release 附件，不提交进仓库。

## 当前产物

| 文件 | 版本 | 平台 | 大小 | SHA256 |
| --- | --- | --- | --- | --- |
| `sui-end-0.1.7-windows-x64.zip` | 0.1.7 | Windows x64 | 20.9 MB | 见同名 `.sha256` |

构建时间 2026-11-18，对应源码提交 `d50fe27`。校验：

```bash
sha256sum -c sui-end-0.1.7-windows-x64.zip.sha256
```

## 安装

解压后运行 `sui-end-host.exe`，浏览器会自动打开。存档保存在 `%LOCALAPPDATA%\SuiEnd\saves`，覆盖解压到旧目录不会影响存档。详细说明见包内 `README.txt` 与 `docs/`。