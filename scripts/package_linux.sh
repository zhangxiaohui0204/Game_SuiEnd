#!/usr/bin/env bash
# P4-09：生成 Linux 发布包。
# 用法：bash scripts/package_linux.sh [build_dir] [out_dir]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="${1:-${ROOT}/build}"
OUT_DIR="${2:-${ROOT}/dist}"
VERSION="$(sed -n 's/^project(sui_end VERSION \([0-9][0-9.]*\).*/\1/p' "${ROOT}/CMakeLists.txt" | head -1)"
HOST="${BUILD_DIR}/host/sui-end-host"
WEB="${ROOT}/web/dist"

if [[ -z "${VERSION}" ]]; then
  echo "无法从 CMakeLists.txt 读取版本号" >&2
  exit 1
fi
if [[ ! -x "${HOST}" ]]; then
  echo "宿主不存在或不可执行：${HOST}" >&2
  echo "请先运行：cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j" >&2
  exit 1
fi
if [[ ! -f "${WEB}/index.html" ]]; then
  echo "前端产物不存在：${WEB}/index.html" >&2
  echo "请先运行：cd web && npm ci && npm run build" >&2
  exit 1
fi

case "$(uname -m)" in
  x86_64|amd64) ARCH="x64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) ARCH="$(uname -m)" ;;
esac

STAGE_NAME="sui-end-${VERSION}-linux-${ARCH}"
STAGE="${OUT_DIR}/${STAGE_NAME}"
ARCHIVE="${OUT_DIR}/${STAGE_NAME}.tar.gz"
mkdir -p "${OUT_DIR}"
rm -f "${ARCHIVE}" "${ARCHIVE}.sha256"
# 发布目录常被玩家直接当运行目录使用（存档默认写在可执行文件同级 saves/）。
# 旧存档先移到 stage 外，打包完成后再还原：发布包内必须保持干净的 saves/，
# 否则玩家的私人存档会被打进 tar 包随包分发。
PRESERVED_SAVES=""
if [[ -d "${STAGE}/saves" ]]; then
  PRESERVED_SAVES="${OUT_DIR}/.preserve-saves-$$"
  rm -rf "${PRESERVED_SAVES}"
  cp -R "${STAGE}/saves" "${PRESERVED_SAVES}"
  echo "检测到已有发布目录：存档已暂存，打包后会还原到 ${STAGE}/saves"
fi

# 打包失败时也要把存档放回，避免玩家启动游戏看到空槽。
restore_saves() {
  if [[ -n "${PRESERVED_SAVES}" ]] && [[ -d "${PRESERVED_SAVES}" ]]; then
    mkdir -p "${STAGE}/saves"
    if cp -R "${PRESERVED_SAVES}/." "${STAGE}/saves/"; then
      rm -rf "${PRESERVED_SAVES}"
      echo "已还原玩家存档：${STAGE}/saves"
    else
      echo "警告：存档还原失败，暂存目录保留在 ${PRESERVED_SAVES}" >&2
    fi
  fi
}
trap restore_saves EXIT

rm -rf "${STAGE}"
mkdir -p "${STAGE}/web" "${STAGE}/saves"

cp "${HOST}" "${STAGE}/sui-end-host"
chmod +x "${STAGE}/sui-end-host"
cp -R "${WEB}/." "${STAGE}/web/"
cp "${ROOT}/scripts/package_README.txt" "${STAGE}/README.txt"
# 玩家向文档（P5-05）：操作说明与故障排查随包分发
mkdir -p "${STAGE}/docs"
cp "${ROOT}/docs/release/player-guide.md" "${STAGE}/docs/player-guide.md"
cp "${ROOT}/docs/release/troubleshooting.md" "${STAGE}/docs/troubleshooting.md"
touch "${STAGE}/saves/.keep"

if [[ "${SKIP_SMOKE:-0}" != "1" ]]; then
  echo "运行发布包冒烟测试 ..."
  if ! bash "${ROOT}/tests/host_smoke.sh" "${STAGE}/sui-end-host" "${SMOKE_PORT:-18081}"; then
    echo "发布包冒烟失败：${STAGE}" >&2
    exit 1
  fi
  rm -rf "${STAGE}/logs"
fi

tar --sort=name --mtime='UTC 2026-01-01' --owner=0 --group=0 \
  -czf "${ARCHIVE}" -C "${OUT_DIR}" "${STAGE_NAME}"
(cd "${OUT_DIR}" && sha256sum "${STAGE_NAME}.tar.gz" > "${STAGE_NAME}.tar.gz.sha256")

# 存档还原由 EXIT trap（restore_saves）在压缩之后统一执行。

echo "Linux 包：${ARCHIVE}"
echo "校验和：${ARCHIVE}.sha256"
