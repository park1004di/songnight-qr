# 대기화면(포스터) — 나중에 갈아끼우는 방법

대표님 요청: "대기화면도 남색 금색으로 디자인해줘. 움직이는 느낌으로. 한인회 송년의 밤
포스터 디자인으로 하되 일시·시간·장소는 지우고 가운데 '함께한 한 해, 더 빛나는 내일을 위해'
'한인회 송년의 밤'".

## 무엇이 만들어졌나

- **배경**: 남색 밤하늘 + 금빛 산수(수묵화 톤) 포스터 — `assets/wait-poster.jpg`
  (화면 가득, 아주 천천히 떠다니는 줌 애니메이션)
- **가운데 문구** (화면이 직접 그려서 글자가 또렷함):
  - `함께한 한 해, 더 빛나는 내일을 위해`
  - `한인회 송年的 밤` — 금빛 명조글씨
- **움직이는 느낌**: 배경 천천히 확대/이동 + 위로 떠오르는 금빛 입자 8개 + 제목 은은한 명멸
- **일시·시간·장소는 넣지 않음** (대표님 지시)

## 화면 코드를 안 건드리고 바꾸는 법

파일 이름이 고정돼 있어 **같은 이름으로 덮어쓰기만 하면** 됩니다.

| 파일 | 용도 |
|---|---|
| `assets/waiting.gif` | 움직이는 버전 슬롯. 있으면 이것을 먼저 쓴다 |
| `assets/wait-poster.jpg` | 정지 버전(현재 남색·금빛 포스터) |
| `assets/waiting.mp4` | 영상 대체본 |

### 교체 방법 (권장)

```bash
tools/set-wait-poster.sh <새 gif 또는 mp4 또는 png 파일>
```
이 스크립트가 하는 일:
1. 새 파일을 `assets/waiting.gif` + `assets/wait-poster.jpg` 로 변환·저장
   (gif 는 192색 팔레트로 압축 — 그대로 두면 수십 MB 가 됩니다)
2. `index.html` 의 `?v=` 값 갱신 → 스크린·관리자 화면이 1분 안에 새 버전으로 재적용

그다음 저장소 반영:
```bash
git add assets/waiting.gif assets/wait-poster.jpg index.html
git commit -m "feat(media): 대기화면 포스터 교체"
git push origin main
```

### GitHub 웹 화면에서 직접 올리는 법

1. 저장소 `park1004di/songnight-qr` → `assets` 폴더 → `Add file` → `Upload files`
2. 새 파일 이름을 **`waiting.gif`** (움직이는 버전) 또는 **`wait-poster.jpg`** 로 바꿔 올리기
3. `Commit changes`

끝. 스크린·관리자 화면이 1분 안에 새 파일로 바뀝니다.

> gif 를 올리면 gif 안에 문구가 들어 있으므로 화면이 따로 그리는 가운데 문구는 자동으로
> 숨겨집니다(겹쳐 보이지 않게). 이미지(jpg)를 올리면 화면이 직접 문구를 그립니다.

## 반영되는 데 걸리는 시간

- 스크린·관리자 화면은 **1분 안에** 새 파일로 바뀐다.
  (`index.html` 의 `?v=` 값이 바뀌면 1분 주기 감시 로직이 새 버전을 감지해 재적용)

## 로컬에서 먼저 확인하기

```bash
node tests/mock-server.mjs . 8787 300      # 앱 + 모의 서버
node tests/static-etag-server.mjs . 8913   # GitHub Pages 흉내(ETag·HEAD 지원)
# 브라우저에서 http://127.0.0.1:8787/?screen=auto
# assets/wait-poster.jpg 를 다른 내용으로 덮어쓰고 60초 뒤 화면이 바뀌는지 확인
```

검증 스크립트: `python3 tests/ui_wait_poster_test.py` (포스터 배경·가운데 문구·일시/장소 없음·움직임)

## 준비영상(transit) 화면 배경 영상 — 2026-12-22

`assets/transit-video.mp4` 는 **이미 들어 있다**(20초·1920x1080·2.9MB·끊김 없이 반복).
- 배경: `assets/wait-poster.jpg` (대기화면과 같은 남색·금빛 밤 산수)
- 효과: 아주 느린 왕복 줌 + 위로 떠오르는 금빛 입자 + 지평선에서 올라오는 따뜻한 빛
- 화면 가운데에는 "준비중입니다 / 잠시만 기다려주십시오" 가 얹힌다(영상 위 오버레이)
- 다시 만들고 싶으면: `python3 tools/make-transit-video.py`
