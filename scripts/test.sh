#!/bin/bash
# One command for every test. See TESTING.md.
#   scripts/test.sh unit | integration | e2e [playwright arguments] | all
# Nothing here touches your real database: pytest makes its own temporary SQLite file, and "e2e" starts its own backend on one.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
PY="$ROOT/.venv/bin/python"

unit() {
  echo "== Unit: backend"; (cd backend && "$PY" -m pytest -q -W ignore -m unit)
  echo "== Unit: frontend"; (cd frontend && npx vitest run)
}

integration() {
  echo "== Integration: backend API"; (cd backend && "$PY" -m pytest -q -W ignore -m integration)
}

e2e() {
  echo "== End to end: browser"
  for port in 8000 4173; do
    if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then
      echo "Port $port is in use. Stop what runs there first (this script never stops it for you):"
      lsof -nP -iTCP:$port -sTCP:LISTEN
      exit 1
    fi
  done
  WORK="$(mktemp -d)"
  SERVER=""
  # shellcheck disable=SC2329
  cleanup() {
    local result=$?   # the tests' own result: stopping the server must not change it
    if [ -n "$SERVER" ]; then kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; fi
    rm -rf "$WORK"
    exit "$result"
  }
  trap cleanup EXIT
  # These win over backend/.env: a throw-away database and no real email. The AI is fake (backend/tests/e2e_server.py) unless
  # E2E_REAL_AI=1, which runs the plain app with the keys from backend/.env (costs a little).
  export DATABASE_URL="sqlite:///$WORK/e2e.db" EMAIL_BACKEND=console REQUIRE_EMAIL_VERIFICATION=false DEBUG=True
  export CORS_ORIGINS="http://localhost:5173,http://localhost:4173" FRONTEND_URL="http://localhost:4173"
  "$PY" - <<'PYEOF'
from backend.app.core.config import settings
assert settings.DATABASE_URL.startswith("sqlite") and settings.EMAIL_BACKEND == "console", "refusing to run: not a throw-away setup"
PYEOF
  if [ -n "${E2E_REAL_AI:-}" ]; then
    "$PY" -m uvicorn backend.app.main:app --port 8000 >"$WORK/backend.log" 2>&1 &
  else
    "$PY" -m backend.tests.e2e_server >"$WORK/backend.log" 2>&1 &
  fi
  SERVER=$!
  for _ in $(seq 60); do curl -fs localhost:8000/health >/dev/null 2>&1 && break; sleep 0.5; done
  # Ours must be the one that answered: if it could not take the port it has already stopped
  kill -0 "$SERVER" 2>/dev/null && curl -fs localhost:8000/health >/dev/null || { echo "The backend did not start:"; tail -20 "$WORK/backend.log"; exit 1; }
  local chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  if [ -z "${CHROMIUM_PATH:-}" ] && [ -x "$chrome" ]; then export CHROMIUM_PATH="$chrome"; fi
  export E2E_REAL_AI="${E2E_REAL_AI-}"   # empty = fake AI; the one real-AI chat test is then skipped
  (cd frontend && npx playwright test --workers=1 "$@")
}

case "${1:-}" in
  unit) unit ;;
  integration) integration ;;
  e2e) shift; e2e "$@" ;;
  all) unit; integration; e2e; echo "== Everything passed" ;;
  *) sed -n 2,4p "$0"; exit 2 ;;
esac
