#!/usr/bin/env bash
# Start the FastAPI backend (port 8000) and the Vite dev server (port 5173) together.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
(cd "$ROOT/backend" && uv sync -q && uv run uvicorn app.main:app --reload --port 8000) &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT
cd "$ROOT/frontend"
[ -d node_modules ] || npm install
npm run dev
