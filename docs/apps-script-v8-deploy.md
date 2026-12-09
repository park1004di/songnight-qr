# Apps Script 백엔드 버전 안내 + 배포 절차

> 2026 송년회 QR 시스템 · 2026-12-09 기준
> **배포본: `docs/apps-script-backend.js` (= v9-cache)** — `?action=version` 이 `v9-cache` 이면 반영 완료
> **사용 금지: `docs/apps-script-backend-v8fast.js` (= v8-fast)** — 투표·정답 쓰기에 잠금이 없어 동시 제출 시 유실(tools/test-v9-concurrency.js 로 재현). 참고용으로만 보관
> **롤백: `docs/apps-script-backend-v7.js`** — 예전 버전(느림)

## 지금 운영 중인 버전이 정상인지 (실측 · 2026-12-09)

붙여넣기 후 실서버로 확인한 값입니다.

| 항목 | v7 (배포 전) | v8-mirror (배포 후) |
|---|---|---|
| `getState` 왕복 | 평균 3015ms · 최대 3975ms | **평균 741ms · 중앙 745ms · 최소 600ms · 최대 1030ms** (12/09 재실측) |
| 요청당 시트 읽기 | 2~4회 | **0회** (기록용 쓰기만) |
| 팀명·노래곡 | 유지 | **유지** (5팀 + 노래곡 그대로) |
| 출제 중 문제 | 유지 | **유지** (q1 그대로) |
| 관리자 PIN | 정상 | **정상** (adminLogin ok) |
| 테이블 로그인 | 정상 | **정상** (틀린 비번호 → ok:false) |

버튼 반응 지연의 원인이었던 "요청마다 시트를 읽던 것"이 사라진 상태입니다.
**지금 붙여넣으신 버전 그대로 사용하시면 됩니다. 추가 배포는 필수가 아닙니다.**
(선택으로 v9-cache 를 붙여넣으면 표 비밀번호 검증이 보강되고 화면 폴링 최적화가 됩니다.)

## 권장 배포본(v9-cache)을 붙여넣는다면 — 5단계

> 현재 운영 중인 v8-mirror 로도 **지연 목표는 이미 충족**됩니다(평균 0.74초).
> 아래는 "표 비밀번호 검증 보강 + stateVer + 화면 즉시반응"까지 챙기는 선택지입니다.
> **아래 파일이 v9-cache 입니다(v8-fast 아님).**

1. 코드 복사 — https://raw.githubusercontent.com/park1004di/songnight-qr/main/docs/apps-script-backend.js 를 브라우저에서 열어 전체 복사.
2. https://script.google.com → 기존 "2026 송년회 QR" 스크립트 열기.
3. 편집기 기존 코드 **전부 지우고** 복사한 코드 붙여넣기 → 저장(Ctrl+S).
4. 배포관리 → 새 버전 → 연필 → 버전 "새 버전" → 배포. (배포 대상·URL은 그대로)
5. 아래 주소로 확인 → `{"ok":true,"version":"v9-cache",...}` 이면 끝.
   https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec?action=version

붙여넣어도 **팀명·노래곡·득표·출제 중 문제·빠른 정답 순위·테이블 비밀번호는 자동 이관**됩니다.
문제가 생기면 `docs/apps-script-backend-v7.js` 로 같은 절차로 롤백하면 됩니다.

## v8-mirror(운영 중) 와 v9-cache(권장 배포본) 의 차이

| | v8-mirror (운영 중) | v9-cache (권장) |
|---|---|---|
| 읽기 지연 | 시트 0회, 스크립트 속성 4개 | 시트 0회, 캐시 블롭 1개 |
| `stateVer` 액션 | 없음 | 있음 (스크린이 1.5초마다 상태버전만 확인 → 3초 이내 반영) |
| 관리자 액션 응답 | 응답만 | **새 `state` 포함** (관리자 화면 즉시 갱신) |
| 표 비밀번호 검증 | 미등록 표는 아무 4자리 통과(⚠️) | **미등록 표 거부** (v9에서 보강) |
| 동시 쓰기 안전성 | 통과 | 통과 (락 처리 포함) |
| v7 상태 자동 이관 | 속성 유지 방식(상속) | `migrateLegacy` 로 명시적 이관 |

## 검증

`node tools/test-apps-script-v8.js` → **53/53 통과**
(14액션 · 동시 40표 40/40 · 중복 40/40 거부 · 모드 즉시 반영 · 전송계약 3종 ·
v7→v8 이관 8 · 운영 화면 계약(쿼리 전용) 6 · 관리자 전용 액션 인증 3 · v7 PIN 이관 2)
