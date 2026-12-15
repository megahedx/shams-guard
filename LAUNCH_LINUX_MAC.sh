#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

WOKWI_URL="https://wokwi.com/projects/new/esp32"
if [[ -f "wokwi/WOKWI_LINK.txt" ]]; then
  WOKWI_URL="$(tr -d '\r\n' < wokwi/WOKWI_LINK.txt)"
fi

open_url() {
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$1" >/dev/null 2>&1 &
  fi
}

echo "Starting SHAMS-Guard and opening browser tabs..."
(
  sleep 3
  open_url "http://127.0.0.1:5173"
  open_url "$WOKWI_URL"
  open_url "file://$(pwd)/report/SHAMS-Guard_Report.html"
) &

exec ./start.sh
