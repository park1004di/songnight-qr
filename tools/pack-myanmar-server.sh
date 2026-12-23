#!/bin/bash
# 고투미얀마 서버 배포 묶음 만들기 → dist/myanmar-server/
#   (이 폴더 통째로 서버에 올리면 된다)
set -e
cd "$(dirname "$0")/.."
OUT=dist/myanmar-server
mkdir -p "$OUT"
cp tools/myanmar-server/server.js "$OUT/server.js"
cp docs/apps-script-backend.js "$OUT/backend.js"
cp dist/songnight-single-php.html "$OUT/app.html"
cp docs/myanmar-server-deploy.md "$OUT/README.md"
echo "완료: $OUT"
ls -la "$OUT"
