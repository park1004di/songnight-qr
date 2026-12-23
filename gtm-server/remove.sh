#!/usr/bin/env bash
# 행사 뒤 정리: pm2 'songnight' 삭제 + Caddy 에서 songnight 덩어리만 빼기. 폴더는 마지막에 직접 지운다.
#   bash /opt/songnight/remove.sh && rm -rf /opt/songnight
set -u
pm2 delete songnight; pm2 save
CADDY=/etc/caddy/Caddyfile
cp "$CADDY" "$CADDY.bak-before-remove"
awk 'BEGIN{skip=0} /^songnight\.gotomyanmar\.com[ \t]*\{/{skip=1} skip==0{print} skip==1 && /^\}/{skip=0}' "$CADDY.bak-before-remove" > "$CADDY"
caddy validate --config "$CADDY" --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy && echo "정리 완료" || { cp "$CADDY.bak-before-remove" "$CADDY"; echo "Caddy 되돌림"; }
