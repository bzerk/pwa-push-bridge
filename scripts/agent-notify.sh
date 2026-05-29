#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
usage: PUSH_BRIDGE_URL=https://push.example.com PUSH_BRIDGE_ADMIN_TOKEN=... scripts/agent-notify.sh TITLE BODY [URL]

Sends one notification through a private PWA Push Bridge.
EOF
}

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ] || [ "$#" -lt 2 ]; then
  usage
  exit 2
fi

base_url="${PUSH_BRIDGE_URL:-${BRIDGE_URL:-}}"
token="${PUSH_BRIDGE_ADMIN_TOKEN:-${BRIDGE_ADMIN_TOKEN:-}}"

if [ -z "${base_url}" ]; then
  echo "PUSH_BRIDGE_URL is required." >&2
  exit 2
fi

if [ -z "${token}" ]; then
  echo "PUSH_BRIDGE_ADMIN_TOKEN is required." >&2
  exit 2
fi

title="$1"
body="$2"
url="${3:-/}"
source="${PUSH_BRIDGE_SOURCE:-agent}"
target="${PUSH_BRIDGE_TARGET:-default}"

payload="$(
  TITLE="${title}" BODY="${body}" URL="${url}" SOURCE="${source}" TARGET="${target}" python3 - <<'PY'
import json
import os

print(json.dumps({
    "title": os.environ["TITLE"],
    "body": os.environ["BODY"],
    "url": os.environ["URL"],
    "source": os.environ["SOURCE"],
    "target": os.environ["TARGET"],
}, separators=(",", ":")))
PY
)"

curl -fsS -X POST "${base_url%/}/api/notify" \
  -H "Authorization: Bearer ${token}" \
  -H "Content-Type: application/json" \
  --data-binary "${payload}"
