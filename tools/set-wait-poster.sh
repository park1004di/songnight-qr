#!/usr/bin/env bash
# ============================================================
#  대기화면(포스터) 교체 스크립트
# ------------------------------------------------------------
#  쓰임:
#    tools/set-wait-poster.sh <새 gif 또는 mp4 또는 png 파일>
#
#  하는 일:
#    1) 새 파일을 아래 이름으로 저장한다 (이름이 고정돼 있어 화면 코드를 안 건드려도 된다)
#         assets/waiting.gif   ← 움직이는 버전 슬롯 (있으면 이것을 먼저 쓴다)
#         assets/wait-poster.jpg ← 정지 버전 (gif 가 없을 때 배경으로 쓴다)
#    2) index.html 의 ?v= 값 갱신 → 스크린·관리자 화면이 1분 안에 새 버전으로 재적용
#
#  주의: gif 는 그대로 두면 용량이 수십 MB 가 된다. 팔레트로 압축해 준다.
#  화면 코드는 건드리지 않는다. 이 스크립트만 돌리면 끝.
# ============================================================
set -euo pipefail

SRC="${1:-}"
if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "사용법: tools/set-wait-poster.sh <새 gif 또는 mp4 또는 png 파일>" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p assets

GIF_OUT="assets/waiting.gif"
JPG_OUT="assets/wait-poster.jpg"

case "$(printf '%s' "$SRC" | tr 'A-Z' 'a-z')" in
  *.gif)
    echo "· gif → 최적화(팔레트 압축) + 정지 버전(jpg) 추출"
    ffmpeg -y -i "$SRC" -vf "fps=8,scale=1280:-2:flags=lanczos,palettegen=max_colors=192:stats_mode=diff" -y /tmp/sn_pal.png >/dev/null 2>&1
    ffmpeg -y -i "$SRC" -i /tmp/sn_pal.png -lavfi "fps=8,scale=1280:-2:flags=lanczos,paletteuse=dither=bayer:bayer_scale=3" -loop 0 "$GIF_OUT" >/dev/null 2>&1
    rm -f /tmp/sn_pal.png
    ffmpeg -y -i "$SRC" -vf "select=eq(n\,0),scale=1920:-2:flags=lanczos" -frames:v 1 -q:v 3 "$JPG_OUT" >/dev/null 2>&1
    ;;
  *.mp4|*.mov|*.webm)
    echo "· 영상 → gif(움직이는 버전) + jpg(정지 버전)"
    ffmpeg -y -i "$SRC" -vf "fps=8,scale=960:-2:flags=lanczos,palettegen=max_colors=192:stats_mode=diff" -y /tmp/sn_pal.png >/dev/null 2>&1
    ffmpeg -y -i "$SRC" -i /tmp/sn_pal.png -lavfi "fps=8,scale=960:-2:flags=lanczos,paletteuse=dither=bayer:bayer_scale=3" -loop 0 "$GIF_OUT" >/dev/null 2>&1
    rm -f /tmp/sn_pal.png
    ffmpeg -y -i "$SRC" -vf "select=eq(n\,0),scale=1920:-2:flags=lanczos" -frames:v 1 -q:v 3 "$JPG_OUT" >/dev/null 2>&1
    ;;
  *.png|*.jpg|*.jpeg|*.webp)
    echo "· 이미지 → jpg 변환(용량 절감)"
    ffmpeg -y -i "$SRC" -vf "scale=1920:-2:flags=lanczos" -frames:v 1 -q:v 3 "$JPG_OUT" >/dev/null 2>&1
    ;;
  *)
    echo " gif · mp4 · png 만 됩니다: $SRC" >&2
    exit 1
    ;;
esac

# index.html 의 ?v= 갱신 (스크린·관리자 화면 자동 재적용)
NEWV="$(date +%Y%m%d%H%M)"
python3 - "$NEWV" <<'PY'
import re, pathlib, sys
v = sys.argv[1]
p = pathlib.Path('index.html')
s = p.read_text()
p.write_text(re.sub(r'\?v=\d{12,14}', '?v=' + v, s))
print('· index.html ?v= =', v)
PY

ls -la "$GIF_OUT" "$JPG_OUT" 2>/dev/null | awk '{print "  " $9, $5 " bytes"}'
echo
echo "완료. 저장소 반영하려면:"
echo "  git add assets/waiting.gif assets/wait-poster.jpg index.html"
echo "  git commit -m 'feat(media): 대기화면 포스터 교체'"
echo "  git push origin main"
echo "  (push 하면 스크린·관리자 화면이 1분 안에 자동으로 바뀝니다)"
