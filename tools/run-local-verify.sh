#!/usr/bin/env bash
# ============================================================
# 로컬 Firebase RTDB 에뮬레이터로 백엔드 검증 실행 (격리 포트 사용)
#   bash tools/run-local-verify.sh
# - 다른 작업 세션의 에뮬레이터와 겹치지 않도록 9100 포트 + 별도 네임스페이스 사용
# - 에뮬레이터는 이 스크립트 안에서만 살아있습니다(샌드박스 제약)
#
# ⚠️ 네임스페이스 주의 (가장 큰 함정):
#   에뮬레이터가 실제로 여는 네임스페이스는 "<프로젝트ID>-default-rtdb" 입니다.
#   프로젝트ID 를 'demo-songnight-minimax' 로 주면 네임스페이스는
#   'demo-songnight-minimax-default-rtdb' 가 됩니다.
#   여기서 '?ns=demo-songnight-minimax' 처럼 프로젝트ID 를 그대로 넣으면
#   규칙이 없는 다른 네임스페이스가 열려 "권한이 전혀 막히지 않는" 상태가 됩니다.
#   (그 상태에서는 권한 거부 테스트가 통과해 버려 검증이 무의미해진다)
# ============================================================
set -u
cd "$(dirname "$0")/.."
REPO="$(pwd)"

PORT=9100
PROJECT=demo-songnight-minimax
NS=${PROJECT}-default-rtdb
DB="http://127.0.0.1:${PORT}"
EMU_DIR=/tmp/opencode/emu-minimax
LOG=/tmp/opencode/emulator-run.log
mkdir -p "$EMU_DIR/docs" /tmp/opencode
# 규칙 파일을 에뮬레이터 설정 폴더로 복사하고 상대경로로 참조한다.
# (절대경로를 쓰면 체크아웃 위치에 따라 경로가 깨진다)
cp "${REPO}/docs/firebase-rules.json" "$EMU_DIR/docs/firebase-rules.json"

cat > "$EMU_DIR/firebase.json" <<EOF
{
  "database": { "rules": "docs/firebase-rules.json" },
  "emulators": { "database": { "port": ${PORT} }, "ui": { "enabled": false } }
}
EOF
cat > "$EMU_DIR/.firebaserc" <<EOF
{ "projects": { "default": "${PROJECT}" } }
EOF

cleanup() {
  if [ -n "${EMU_PID:-}" ]; then kill "$EMU_PID" 2>/dev/null; wait "$EMU_PID" 2>/dev/null; fi
}
trap cleanup EXIT

echo "▶ 에뮬레이터 기동 (포트 ${PORT}, 프로젝트 ${PROJECT}, ns=${NS})"
(cd "$EMU_DIR" && firebase emulators:start --only database --project "$PROJECT" >"$LOG" 2>&1) &
EMU_PID=$!

READY=""
for i in $(seq 1 45); do
  APORT=$(grep -oE "127\.0\.0\.1:[0-9]+" "$LOG" 2>/dev/null | grep -oE "[0-9]+$" | head -1)
  if [ -n "$APORT" ]; then DB="http://127.0.0.1:${APORT}"; fi
  if curl -s -m 2 "${DB}/.json?ns=${NS}" -o /dev/null; then READY=1; break; fi
  sleep 1
done
if [ -z "$READY" ]; then echo "!! 에뮬레이터 기동 실패"; tail -20 "$LOG"; exit 1; fi
echo "  준비 완료: ${DB} (ns=${NS})"

echo "▶ 검증 1) 백엔드 규칙·액션 (tools/verify-firebase.js)"
node tools/verify-firebase.js --url "${DB}?ns=${NS}" --pin 1226
RC1=$?

echo ""
echo "▶ 검증 2) 인수인계 시나리오 (tools/verify-acceptance.js)"
node tools/verify-acceptance.js --url "${DB}?ns=${NS}" --pin 1226
RC2=$?

echo ""
if [ "$RC1" -eq 0 ] && [ "$RC2" -eq 0 ]; then
  echo "▶ 두 검증 모두 통과"
  exit 0
fi
echo "▶ 검증 실패 (verify-firebase=$RC1, verify-acceptance=$RC2)"
exit 1
