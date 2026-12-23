#!/usr/bin/env bash
# 송년의 밤 행사 서버 설치·업데이트 (고투미얀마 서버, root 로 실행)
#   cd /opt/songnight && unzip -o /root/songnight-gtm.zip && bash setup.sh
# 하는 일: ① pm2 'songnight' 로 서버 시작(이미 있으면 재시작) ② Caddy 에 songnight.gotomyanmar.com 한 덩어리 추가(처음 한 번)
# 기존 고투미얀마 사이트(gotomyanmar-prod·8080)와 Caddy 의 기존 줄은 건드리지 않는다.
set -u
cd "$(dirname "$0")"
APP_DIR="$(pwd)"
PORT=8095
NAME=songnight
DOMAIN=songnight.gotomyanmar.com
CADDY=/etc/caddy/Caddyfile

echo "== 1) 행사 서버 시작 ($NAME, 포트 $PORT)"
if pm2 describe "$NAME" >/dev/null 2>&1; then
  pm2 restart "$NAME" --update-env
else
  if ss -ltn 2>/dev/null | grep -q ":$PORT "; then
    echo "!! 포트 $PORT 를 이미 다른 프로그램이 쓰고 있습니다. 여기서 멈춥니다(아무것도 바꾸지 않았습니다)."; exit 1
  fi
  pm2 start "$APP_DIR/server.js" --name "$NAME" --cwd "$APP_DIR" -- "$PORT"
fi
pm2 save >/dev/null 2>&1
sleep 2
if curl -fsS "http://127.0.0.1:$PORT/api?action=version" ; then echo; else echo "!! 서버가 응답하지 않습니다: pm2 logs $NAME --lines 30"; exit 1; fi

echo "== 2) Caddy 에 $DOMAIN 추가"
if grep -q "^$DOMAIN" "$CADDY"; then
  echo "이미 들어 있습니다 — 건너뜀"
else
  cp "$CADDY" "$CADDY.bak-songnight"
  printf '\n%s {\n\tencode gzip\n\treverse_proxy 127.0.0.1:%s\n}\n' "$DOMAIN" "$PORT" >> "$CADDY"
  if caddy validate --config "$CADDY" --adapter caddyfile >/dev/null 2>&1; then
    systemctl reload caddy && echo "Caddy 다시 읽기 완료"
  else
    cp "$CADDY.bak-songnight" "$CADDY"
    echo "!! Caddy 설정 확인에서 문제가 나서 원래대로 되돌렸습니다(기존 사이트 영향 없음)."; exit 1
  fi
fi

echo "== 3) 확인"
sleep 3
curl -fsS "https://$DOMAIN/api?action=version" && echo && echo "완료: https://$DOMAIN/?admin=1" || echo "(인증서 발급에 1분쯤 걸릴 수 있습니다. 잠시 뒤 브라우저로 https://$DOMAIN/?admin=1 을 열어 보세요)"
