#!/bin/bash
# v18-tables(QR 입장 테이블 기록) 독립 검증 — 실 백엔드 + 모의 서버를 띄우고 돌린 뒤 정리한다.
#   bash tools/run-joined-verify.sh
set -u
cd "$(dirname "$0")/.."
AP=${AP:-8793}; MP=${MP:-8794}
node tools/apps-script-backend-server.js . $AP > /tmp/opencode/rb-joined.log 2>&1 &
RB=$!
node tests/mock-server.mjs . $MP 300 > /tmp/opencode/mk-joined.log 2>&1 &
MK=$!
cleanup() { kill -9 $RB $MK 2>/dev/null; }
trap cleanup EXIT
for i in $(seq 1 20); do
  curl -s -m 2 "http://127.0.0.1:$AP/api?action=version" | grep -q version && break
  sleep 0.5
done
SN_BASE="http://127.0.0.1:$MP/" SN_API_BASE="http://127.0.0.1:$AP/api" \
  timeout 300 python3 tests/ui_tables_joined_verify_test.py
