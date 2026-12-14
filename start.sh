#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ -x .venv/bin/python ]] || python3 -m venv .venv
if [[ ! -f .venv/.installed || requirements.txt -nt .venv/.installed ]]; then
  .venv/bin/python -m pip install -r requirements.txt
  touch .venv/.installed
fi
[[ -f ml/tree.json && -f ml/metrics.json ]] || .venv/bin/python ml/train_tinyml.py
[[ -x frontend/node_modules/.bin/vite ]] || (cd frontend && npm ci)

# Stop any previous SHAMS-Guard backend/frontend instance cleanly
pkill -f "uvicorn backend.main:app.*--port 8000" 2>/dev/null || true
pkill -f "shams-guard/frontend/node_modules/vite" 2>/dev/null || true
sleep 0.4

echo "Starting SHAMS-Guard -> http://127.0.0.1:5173 (API: http://127.0.0.1:8000)"
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 &
api=$!
(cd frontend && exec node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort) &
ui=$!
trap 'kill "$api" "$ui" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
wait -n "$api" "$ui"
