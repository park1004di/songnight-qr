# 미얀마용 '화면 미러' — Google 서버에서 앱을 직접 띄우는 방법 (2안)

## 왜 필요한가

미얀마 통신망에서 `github.io` 주소가 열리지 않는 것을 확인했다(2026-12-22, 휴대폰 데이터·VPN 해제).
`script.google.com` 은 같은 회선에서 **정상 동작**하므로, **구글 서버가 앱(참석자 폰·스크린·관리자)을
직접 서빙**하게 하면 주소만 바꿔서 계속 쓸 수 있다.

| | 지금(1안) | 2안(미러) |
|---|---|---|
| 주소 | `https://park1004di.github.io/songnight-qr/?table=1&pw=####` | `https://script.google.com/macros/s/<새배포ID>/exec?table=1&pw=####` |
| 미얀마 접속 | ✕ 막힘(회선별) | ✓ (script.google.com 은 열림) |
| QR 스티커 | 인쇄됨 | **다시 인쇄 필요** |
| 백엔드(데이터) | 동일 | 동일 (손댈 것 없음) |

## 준비물 (저장소에 있음)

| 파일 | 역할 |
|---|---|
| `dist/songnight-single.html` | 앱 전체를 한 파일로 묶은 것(CSS·JS·대기화면 포스터까지 인라인). 미러가 이 파일을 서빙한다 |
| `docs/apps-script-web-mirror.gs` | Apps Script 에 붙여넣을 미러 스크립트(약 60줄) |
| `tools/build-single-html.py` | `dist/songnight-single.html` 다시 만드는 스크립트 |
| `tools/test-web-mirror.js` | 미러 스크립트 로직 검증(로컬 실행) |

## 대표님 작업 — 3단계

1. **새 프로젝트 만들기**
   - <https://script.google.com> 접속 → `새 프로젝트` → 이름 `songnight-web`
2. **붙여넣기**
   - `코드.gs` 탭 → `docs/apps-script-web-mirror.gs` 의 내용 **전체 복사** → 붙여넣기 → 저장
3. **배포**
   - `배포` → `새 배포` → 종류: **웹 앱**
     - 실행 계정: **나**
     - 접근 권한: **모든 사용자** (또는 'anyone')
   - 배포 후 나오는 주소가 **새 QR 주소**다
     (`https://script.google.com/macros/s/<배포ID>/exec`)

## 확인 방법

- 새 주소 뒤에 `?action=version` 을 붙여 브라우저로 열면 `{"ok":true,"version":"v18-tables",…}` 가 나와야 한다
- 새 주소에 `?table=1&pw=8836`(1번 테이블 실제 비밀번호)을 붙이면 **참석자 폰 화면**이 바로 떠야 한다
  - 실제 비밀번호는 `docs/table-passwords.txt` 참고
- `?screen=auto` → 스크린 화면, `?admin=1` → 관리자 화면

## 새 주소로 QR 스티커 다시 만들기

```bash
python3 tools/make-table-qr.py \
  --pws docs/table-passwords.txt \
  --base "https://script.google.com/macros/s/<새배포ID>/exec" \
  --outdir /tmp/opencode/qr_mirror
```

→ `/tmp/opencode/qr_mirror/테이블별QR-1~40.pdf` (A4 4장 · 40개) 를 인쇄하면 끝.
(기존 스티커는 그대로 두고, **QR 안의 주소만 바뀐 버전**을 새로 뽑는다.)

## 문제가 생겼을 때

- 미러가 앱 원본을 못 가져오면(저장소 비공개/브랜치 변경) **안내 화면**이 뜬다
  (빈 화면이 아니라 '화면을 불러오지 못했습니다' + 서버 확인 링크가 나온다)
- 원본이 바뀌면(저장소 수정) 미러는 **다음 요청 때 자동으로 새 파일을 가져온다**
  (캐시를 쓰지 않으므로 배포 도정이 필요 없다)

## 현장 비상 대응 순서 (안 되면 아래 순서로)

1. **휴대폰 데이터(와이파이 끄기)로 QR 주소 한 번 더 확인** — 사무실 와이파이 문제일 수 있다
2. **2안(미러 주소)로 QR 교체** — 인쇄본이 남은 만큼만 먼저 적용
3. **미러도 안 열리면 백엔드 주소로 직접 안내** — 서버(API)는 항상 살아 있으므로
   가림막 없는 참여는 '관리자가 번호를 불러 주기' 방식으로 전환
4. 최악의 경우: **화면 3대는 계속 서버 폴링**(스크린은 현장 인터넷만 되면 정상 동작)

## 로컬에서 미리 확인하기

```bash
python3 tools/build-single-html.py          # 단일 HTML 재생성
node tools/test-web-mirror.js               # 미러 로직 검증
node tests/static-etag-server.mjs dist 8903 # 지역에서 확인
#   http://127.0.0.1:8903/songnight-single.html  (파라미터는 __SN_QS__ 로 전달됨)
```
