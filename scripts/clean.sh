#!/usr/bin/env bash
# 清理编译与发布产物，把工作区还原成"只有源码"的状态。
#
# 默认删除：build/、web/dist/、dist/、web/sim-output/
#   --all      连 web/node_modules 一起删（重新构建前需 npm ci）
#   --graph    连 graphify-out 一起删（图谱与抽取缓存）
#   --dry-run  只列出将要删除的内容与体积
#
# 永不删除：lib/*.tar.gz（第三方源码包）、.git、docs、src
#
# 用法：
#   bash scripts/clean.sh --dry-run
#   bash scripts/clean.sh
#   bash scripts/clean.sh --all --graph

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ ! -f CMakeLists.txt ]]; then
  echo "未找到工程根目录（$ROOT），请在仓库内的 scripts/ 下运行本脚本" >&2
  exit 2
fi

DRY_RUN=0
TARGETS=(build web/dist dist web/sim-output)

for arg in "$@"; do
  case "$arg" in
    --all) TARGETS+=(web/node_modules) ;;
    --graph) TARGETS+=(graphify-out) ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "未知参数：$arg（可用：--all --graph --dry-run）" >&2; exit 2 ;;
  esac
done

echo ""
echo "工程根目录：$ROOT"
[[ $DRY_RUN -eq 1 ]] && echo "模式：预演（不会真的删除）"
echo ""

human() { numfmt --to=iec --suffix=B "$1" 2>/dev/null || echo "$1 B"; }

FREED=0
for rel in "${TARGETS[@]}"; do
  if [[ ! -e "$rel" ]]; then
    printf '  跳过（不存在）：%s\n' "$rel"
    continue
  fi

  # 安全闸：只允许删除仓库根目录内部的路径
  resolved="$(cd "$(dirname "$rel")" && pwd)/$(basename "$rel")"
  case "$resolved" in
    "$ROOT"/*) ;;
    *) echo "拒绝删除仓库外的路径：$resolved" >&2; exit 2 ;;
  esac

  size="$(du -sb "$rel" 2>/dev/null | cut -f1 || echo 0)"
  if [[ $DRY_RUN -eq 1 ]]; then
    printf '  将删除：%s（%s）\n' "$rel" "$(human "$size")"
  else
    rm -rf "$rel"
    printf '  已删除：%s（%s）\n' "$rel" "$(human "$size")"
  fi
  FREED=$((FREED + size))
done

echo ""
if [[ $DRY_RUN -eq 1 ]]; then
  echo "可释放 $(human "$FREED")"
else
  echo "已释放 $(human "$FREED")"
  echo ""
  echo "恢复构建："
  if [[ -d web/node_modules ]]; then
    echo "  (cd web && npm run build)"
  else
    echo "  (cd web && npm ci && npm run build)"
  fi
  echo "  cmake -S . -B build -DCMAKE_BUILD_TYPE=Release"
  echo "  cmake --build build"
fi
