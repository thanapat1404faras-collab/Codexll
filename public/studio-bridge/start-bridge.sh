#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required. Install it from https://nodejs.org and run this script again."
  exit 1
fi
echo "Starting Roblox AI Studio Flow bridge on http://127.0.0.1:4848"
exec node bridge.mjs
