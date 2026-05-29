#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
if [ ! -f ./.local/dev.env ]; then
  npm run dev:env >/dev/null
fi
set -a
. ./.local/dev.env
set +a

base="http://${BRIDGE_HOST}:${BRIDGE_PORT}"
server_pid=""

cleanup() {
  if [ -n "${server_pid}" ]; then
    kill "${server_pid}" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if ! curl -fsS "${base}/healthz" >/dev/null 2>&1; then
  node src/server.mjs >/tmp/pwa-push-bridge-smoke-server.log 2>&1 &
  server_pid="$!"
  for _ in $(seq 1 25); do
    if curl -fsS "${base}/healthz" >/dev/null 2>&1; then
      break
    fi
    sleep 0.2
  done
fi

printf 'health: '
curl -fsS "${base}/healthz" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const j=JSON.parse(s); console.log(j.ok && j.vapid_configured ? "ok" : "bad")})'

printf 'public-key: '
curl -fsS "${base}/api/public-key" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const j=JSON.parse(s); console.log(j.ok && j.public_key ? "ok" : "bad")})'

printf 'subscribe without token: '
code="$(curl -sS -o /tmp/pwa-push-bridge-smoke.json -w '%{http_code}' -X POST "${base}/api/subscribe" -H 'Content-Type: application/json' -d '{}')"
test "${code}" = "401"
echo ok

printf 'invalid subscription with token: '
code="$(curl -sS -o /tmp/pwa-push-bridge-smoke.json -w '%{http_code}' -X POST "${base}/api/subscribe" -H "Authorization: Bearer ${BRIDGE_CLIENT_TOKEN}" -H 'Content-Type: application/json' -d '{}')"
test "${code}" = "400"
echo ok

printf 'notify empty store: '
curl -fsS -X POST "${base}/api/notify" \
  -H "Authorization: Bearer ${BRIDGE_ADMIN_TOKEN}" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Smoke","body":"No subscriptions yet.","url":"/"}' \
  | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const j=JSON.parse(s); console.log(j.ok && Array.isArray(j.results) ? "ok" : "bad")})'
