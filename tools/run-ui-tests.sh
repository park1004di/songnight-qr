#!/bin/bash
# 화면 테스트 전체 실행 — 매번 '빈 포트 + 새 모의 서버' 를 쓰고 끝나면 확실히 종료한다.
#   ★ 중요: 모의 서버를 남겨 두면 다음 실행이 옛 버전에 붙는다(프로세스 누적 → 엉뚱한 실패).
#     예전에 190개가 쌓여 있었고, 그 때문에 '경품 목록이 안 뜨는' 것처럼 보이는 오검출이 났다.
#     실행: tools/run-ui-tests.sh
cd /home/user/repos/songnight-qr
OK=0; BAD=""; TOTAL=0
for T in tests/ui_*.py; do
  n=$(basename "$T" .py)
  [ "$n" = "ui_firebase_e2e" ] && continue
  TOTAL=$((TOTAL+1))
  PORT=$(python3 -c "import socket;s=socket.socket();s.bind(('',0));print(s.getsockname()[1]);s.close()")
  node tests/mock-server.mjs . "$PORT" 300 > "/tmp/opencode/mock-$PORT.log" 2>&1 &
  MPID=$!
  sleep 1.5
  OUT=$(SN_BASE="http://127.0.0.1:$PORT/" timeout 400 python3 "$T" 2>&1)
  kill -9 $MPID 2>/dev/null
  if echo "$OUT" | grep -qE "ERRORS:?\s*\[\]|ERRORS: 0|결과: [0-9]+ 통과 / 0 실패|결과: 모두 통과|점검 항목: [0-9]+ 통과 / 0 실패"; then
    printf "  ✅ %-28s %s\n" "$n" "$(echo "$OUT" | grep -oE '점검 항목: [0-9]+ 통과|결과: [0-9]+ 통과|ERRORS: 0' | tail -1)"
    OK=$((OK+1))
  else
    printf "  ❌ %s\n" "$n"; BAD="$BAD $n"
    echo "$OUT" | grep -E "FAIL|ERRORS|Traceback|Error" | head -4
  fi
done
echo; echo "화면 테스트: $OK/$TOTAL 통과${BAD:+ 실패:$BAD}"
