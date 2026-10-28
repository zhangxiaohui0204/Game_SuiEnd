#!/usr/bin/env bash
set -euo pipefail

HOST_PATH="${1:-./build/host/sui-end-host}"
PORT="${2:-18080}"
BASE_URL="http://127.0.0.1:${PORT}"
LOG_FILE="$(mktemp -t sui-end-host.XXXXXX.log)"
SAVES_DIR="$(mktemp -d -t sui-end-saves.XXXXXX)"
SAVE_FILE="$(mktemp -t sui-end-save.XXXXXX.json)"
BIG_FILE="$(mktemp -t sui-end-big.XXXXXX.json)"

if [[ ! -x "${HOST_PATH}" ]]; then
  echo "host not executable: ${HOST_PATH}" >&2
  exit 1
fi

cat >"${SAVE_FILE}" <<'EOF'
{"format":"sui-end-save","version":1,"createdAt":"2026-10-22T00:00:00Z","updatedAt":"2026-10-22T01:00:00Z","meta":{"factionId":"tang","factionName":"唐","date":{"year":617,"month":2},"playtimeSec":120,"scenarioId":"sui617","turnCount":2,"thumbnail":""},"state":{"date":{"year":617,"month":2}},"checksum":"deadbeef"}
EOF
dd if=/dev/zero of="${BIG_FILE}" bs=1024 count=8193 2>/dev/null

"${HOST_PATH}" --no-browser --port "${PORT}" --saves "${SAVES_DIR}" >"${LOG_FILE}" 2>&1 &
HOST_PID=$!

cleanup() {
  kill "${HOST_PID}" 2>/dev/null || true
  wait "${HOST_PID}" 2>/dev/null || true
  rm -f "${LOG_FILE}" "${SAVE_FILE}" "${BIG_FILE}"
  rm -rf "${SAVES_DIR}"
}
trap cleanup EXIT

expect_status() {
  local expected="$1"
  local label="$2"
  shift 2
  local actual
  actual="$(curl -s -o /dev/null -w '%{http_code}' "$@")"
  if [[ "${actual}" != "${expected}" ]]; then
    echo "expected ${expected} for ${label}, got ${actual}" >&2
    exit 1
  fi
}

for _ in $(seq 1 30); do
  if curl -fsS "${BASE_URL}/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.2
done

HEALTH="$(curl -fsS "${BASE_URL}/api/health")"
echo "${HEALTH}" | grep -q '"app":"sui-end"'
echo "${HEALTH}" | grep -q '"status":"ok"'

VERSION="$(curl -fsS "${BASE_URL}/api/version")"
echo "${VERSION}" | grep -q '"version"'

INDEX="$(curl -fsS "${BASE_URL}/")"
echo "${INDEX}" | grep -q 'id="root"'

# 无扩展名的未知路径回落到 index.html（Hash 路由兼容），带扩展名/API 仍 404
STATUS="$(curl -s -o /dev/null -w '%{http_code}' "${BASE_URL}/does-not-exist")"
if [[ "${STATUS}" != "200" ]]; then
  echo "expected 200 SPA fallback, got ${STATUS}" >&2
  exit 1
fi
expect_status 404 "missing extension asset" "${BASE_URL}/does-not-exist.js"
expect_status 404 "unknown api" "${BASE_URL}/api/unknown"

# 空槽列表：3 个槽位都存在但 exists=false
LIST="$(curl -fsS "${BASE_URL}/api/saves")"
echo "${LIST}" | grep -q '"slot":"slot1","exists":false'
echo "${LIST}" | grep -q '"slot":"slot2","exists":false'
echo "${LIST}" | grep -q '"slot":"slot3","exists":false'
curl -fsS "${BASE_URL}/api/saves/" | grep -q '"slots"'

# PUT / GET / 双文件
expect_status 204 "PUT slot1" -X PUT -H 'Content-Type: application/json; charset=utf-8' \
  --data-binary @"${SAVE_FILE}" "${BASE_URL}/api/saves/slot1"
[[ -f "${SAVES_DIR}/slot1.json" ]]
[[ -f "${SAVES_DIR}/slot1.meta.json" ]]

GET_SAVE="$(curl -fsS "${BASE_URL}/api/saves/slot1")"
if [[ "${GET_SAVE}" != "$(cat "${SAVE_FILE}")" ]]; then
  echo "GET slot1 did not round-trip" >&2
  exit 1
fi
META_FILE="$(cat "${SAVES_DIR}/slot1.meta.json")"
echo "${META_FILE}" | grep -q '"format":"sui-end-save"'
echo "${META_FILE}" | grep -q '"factionName":"唐"'
echo "${META_FILE}" | grep -q '"turnCount":2'
if echo "${META_FILE}" | grep -q '"state"'; then
  echo "meta summary must not contain state" >&2
  exit 1
fi

# 列表与摘要一致
LIST="$(curl -fsS "${BASE_URL}/api/saves")"
echo "${LIST}" | grep -q '"slot":"slot1","exists":true'
echo "${LIST}" | grep -q '"factionName":"唐"'
echo "${LIST}" | grep -q '"slot":"slot2","exists":false'

# 非法槽位、路径穿越、无档读取
expect_status 400 "invalid slot" "${BASE_URL}/api/saves/slot4"
TRAVERSAL_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is \
  "${BASE_URL}/api/saves/%2e%2e")"
if [[ "${TRAVERSAL_STATUS}" != "400" && "${TRAVERSAL_STATUS}" != "404" ]]; then
  echo "path traversal must be rejected, got ${TRAVERSAL_STATUS}" >&2
  exit 1
fi
expect_status 404 "missing slot" "${BASE_URL}/api/saves/slot2"
expect_status 400 "nested slot path" "${BASE_URL}/api/saves/slot1/extra"

# 方法 / 类型 / 体积校验
expect_status 405 "POST saves list" -X POST "${BASE_URL}/api/saves"
expect_status 415 "PUT without JSON type" -X PUT --data-binary @"${SAVE_FILE}" \
  "${BASE_URL}/api/saves/slot1"
expect_status 413 "oversized save" -X PUT -H 'Content-Type: application/json' \
  --data-binary @"${BIG_FILE}" "${BASE_URL}/api/saves/slot1"

# 缺少 meta 的包络被拒绝，且不破坏已有存档
printf '{"format":"sui-end-save","version":1}' >"${SAVE_FILE}.bad"
expect_status 400 "invalid envelope" -X PUT -H 'Content-Type: application/json' \
  --data-binary @"${SAVE_FILE}.bad" "${BASE_URL}/api/saves/slot2"
rm -f "${SAVE_FILE}.bad"

# DELETE 幂等与清理
expect_status 204 "DELETE slot1" -X DELETE "${BASE_URL}/api/saves/slot1"
[[ ! -f "${SAVES_DIR}/slot1.json" ]]
[[ ! -f "${SAVES_DIR}/slot1.meta.json" ]]
expect_status 404 "GET deleted slot1" "${BASE_URL}/api/saves/slot1"
LIST="$(curl -fsS "${BASE_URL}/api/saves")"
echo "${LIST}" | grep -q '"slot":"slot1","exists":false'

echo "host smoke OK (${BASE_URL})"
