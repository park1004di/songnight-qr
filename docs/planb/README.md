# 비상 2안 — github.io 가 막히면 화면을 구글(Apps Script)에서 직접 띄우기 (v19-planb)

## 언제
미얀마에서 park1004di.github.io 가 열리지 않고, 구글 서버 주소(script.google.com/.../exec)는 열릴 때.

## 할 일 (약 15~20분 + QR 인쇄)
1. Apps Script 편집기에서 `코드.gs` 전체를 `docs/apps-script-backend.js` 로 바꿔 붙여넣고 저장.
2. 왼쪽 파일 목록 ＋ → HTML → 이름 `app` → 안의 내용을 지우고 `docs/planb/app.html` 전체 붙여넣기 → 저장.
3. 같은 방법으로 HTML 파일 `poster` 를 만들고 `docs/planb/poster.html` 붙여넣기 → 저장(없어도 동작, 스크린 대기화면 그림만 빠짐).
4. 배포 → 배포 관리 → 기존 배포 연필(수정) → 버전 '새 버전' → 배포.
   **새 배포를 만들지 말 것** — 기존 배포를 고치면 주소가 그대로라 아래 QR 과 config.js 가 그대로 맞는다.
5. 확인: `.../exec?action=version` → `v19-planb`, `.../exec?action=selftest` → ok:true.
6. 새 QR 인쇄: `python3 tools/make-table-qr.py --planb` → `테이블별QR-1~40 (비상 2안 구글 주소).pdf`

## 새 주소
- 테이블: `https://script.google.com/macros/s/<배포ID>/exec?table=N&pw=XXXX`
- 스크린: `.../exec?screen=auto`
- 관리자: `.../exec?admin=1`
- 서버 호출(action=...)은 예전 그대로 → github.io 가 다시 열리면 기존 QR 도 계속 쓸 수 있다(둘 다 같은 데이터).

## 제약
- 준비영상(mp4)은 구글이 못 보내므로 2안에서는 대기 포스터(줄인 그림) + '준비중입니다' 문구로 대신한다.
- 대기 포스터는 스크린에만 실린다(폰은 데이터 절약).
- 화면을 열 때마다 구글이 약 240KB 를 보내므로 첫 화면이 github.io 보다 1~3초 늦을 수 있다. 열린 뒤 속도는 같다.
- 구글이 화면 위에 "다른 사용자가 만든 앱" 같은 회색 안내줄을 띄울 수 있다(계정 종류에 따라). 스크린은 F11 전체화면으로.
- QR 주소가 길어(약 120자) 점이 촘촘하다 — 스티커를 너무 작게 줄이지 말 것.
