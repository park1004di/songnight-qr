#!/usr/bin/env bash
# ============================================================
#   관리자 3탭 UI ↔ Firebase RTDB 실연동 E2E (로컬 에뮬레이터)
#   ------------------------------------------------------------
#   관리자 화면 + 스크린 + 테이블 폰을 실제로 띄우고 Firebase 경유 동작을 확인한다.
#   (모의 서버 기준 테스트는 tests/ui_flow_test.py — 이건 실 백엔드 검증)
# ============================================================
set -u
cd "$(dirname "$0")/.."
REPO="$(pwd)"

PORT=9100
PROJECT=demo-songnight-minimax
NS=${PROJECT}-default-rtdb
EMU_DIR=/tmp/opencode/emu-uifb
LOG=/tmp/opencode/emulator-uifb.log
WEB=/tmp/opencode/ui-fb
mkdir -p "$EMU_DIR" /tmp/opencode

cat > "$EMU_DIR/firebase.json" <<JSON
{
  "database": { "rules": "${REPO}/docs/firebase-rules.json" },
  "emulators": { "database": { "port": ${PORT} }, "ui": { "enabled": false } }
}
JSON
cat > "$EMU_DIR/.firebaserc" <<JSON
{ "projects": { "default": "${PROJECT}" } }
JSON

cleanup() {
  [ -n "${EMU_PID:-}" ] && kill "$EMU_PID" 2>/dev/null
  [ -n "${WEB_PID:-}" ] && kill "$WEB_PID" 2>/dev/null
  wait 2>/dev/null
}
trap cleanup EXIT

echo "▶ 에뮬레이터 기동 (포트 ${PORT}, ns=${NS})"
(cd "$EMU_DIR" && firebase emulators:start --only database --project "$PROJECT" >"$LOG" 2>&1) &
EMU_PID=$!
DB="http://127.0.0.1:${PORT}"
READY=""
for i in $(seq 1 45); do
  APORT=$(grep -oE "127\.0\.0\.1:[0-9]+" "$LOG" 2>/dev/null | grep -oE "[0-9]+$" | head -1)
  [ -n "$APORT" ] && DB="http://127.0.0.1:${APORT}"
  if curl -s -m 2 "${DB}/.json?ns=${NS}" -o /dev/null; then READY=1; break; fi
  sleep 1
done
[ -z "$READY" ] && { echo "!! 에뮬레이터 기동 실패"; tail -20 "$LOG"; exit 1; }
echo "  준비 완료: ${DB}"

echo "▶ 시드 적재"
curl -s -m 10 -X PUT -H "Authorization: Bearer owner" -H "Content-Type: application/json" \
  --data @"${REPO}/docs/firebase-seed.json" "${DB}/.json?ns=${NS}" -o /dev/null -w "  HTTP %{http_code}\n"

echo "▶ UI 사본 준비 (Firebase 모드)"
rm -rf "$WEB"; mkdir -p "$WEB"
cp -r "${REPO}/app.js" "${REPO}/index.html" "${REPO}/assets" "${REPO}/firebase-api.js" "$WEB"/
python3 - "$REPO" "$WEB" <<'PY'
import sys, re, pathlib
repo, web = sys.argv[1], sys.argv[2]
cfg = pathlib.Path(repo, 'config.js').read_text(encoding='utf-8')
cfg = cfg.replace('BACKEND: "appsscript"', 'BACKEND: "firebase"')
pathlib.Path(web, 'config.js').write_text(cfg, encoding='utf-8')
fb = pathlib.Path(repo, 'firebase-config.js').read_text(encoding='utf-8')
fb = re.sub(r'baseUrl:\s*"[^"]*"', 'baseUrl: "http://127.0.0.1:9100?ns=demo-songnight-minimax-default-rtdb"', fb)
pathlib.Path(web, 'firebase-config.js').write_text(fb, encoding='utf-8')
print('  config.js BACKEND=firebase / firebase-config.js baseUrl=에뮬레이터')
PY

echo "▶ 정적 서버 기동 (8788)"
(cd "$WEB" && python3 -m http.server 8788 --bind 127.0.0.1 >/tmp/opencode/web.log 2>&1) &
WEB_PID=$!
for i in $(seq 1 10); do curl -s -m 2 http://127.0.0.1:8788/ -o /dev/null && break; sleep 1; done

echo "▶ UI E2E 실행"
python3 tests/ui_firebase_e2e.py
exit $?
