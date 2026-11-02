# 构建/打包脚本

- `package_linux.sh`：Linux tar.gz + SHA256 + 解压冒烟
- `package_windows.ps1`：Windows zip + SHA256 + 启动冒烟
- `package_README.txt`：发布包内 README 模板
- `check-arch.mjs`：架构不变量断言（`npm run check:arch`），规则见
  `docs/superpowers/specs/2026-10-29-arch-governance-design.md`
- `clean.sh` / `clean.ps1`：清理构建产物

两个打包脚本都会把 `docs/release/` 下的玩家向文档（`player-guide.md`、
`troubleshooting.md`）拷进包的 `docs/` 目录。

当前构建命令见根目录 `README.md`；玩家文档见 `docs/release/`。
