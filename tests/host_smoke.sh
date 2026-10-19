#!/usr/bin/env bash
set -euo pipefail

HOST_PATH="${1:-./build/host/sui-end-host}"
PORT="${2:-18080}"
BASE_URL="http://127.0.0.1:${PORT}"
LOG_FILE="$(mktemp -t sui-end-host.XXXXXX.log)"

if [[ ! -x "${HOST_PATH}" ]]; then
  echo "host not executable: ${HOST_PATH}" >&2
  exit 1
fi

"${HOST_PATH}" --no-browser --port "${PORT}" >"${LOG_FILE}" 2>&1 &
HOST_PID=$!

cleanup() {
  kill "${HOST_PID}" 2>/dev/null || true
  wait "${HOST_PID}" 2>/dev/null || true
  rm -f "${LOG_FILE}"
}
trap cleanup EXIT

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

STATUS="$(curl -s -o /dev/null -w '%{http_code}' "${BASE_URL}/does-not-exist")"
if [[ "${STATUS}" != "404" ]]; then
  echo "expected 404, got ${STATUS}" >&2
  exit 1
fi

echo "host smoke OK (${BASE_URL})"
