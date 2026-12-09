# Apps Script 백엔드 버전 안내 + 배포 절차

> 2026 송년회 QR 시스템 · 2026-12-09 기준
> **배포본: `docs/apps-script-backend.js` (= v9-cache)** — `?action=version` 이 `v9-cache` 이면 반영 완료
> **사용 금지: `docs/apps-script-backend-v8fast.js` (= v8-fast)** — 투표·정답 쓰기에 잠금이 없어 동시 제출 시 유실(tools/test-v9-concurrency.js 로 재현). **배포 금지**, 참고용으로만 보관
> **롤백: `docs/apps-script-backend-v7.js`** — 예전 버전(느림)

## 지금 운영 중인 버전이 정상인지 (실측 · 2026-12-09)

| 항목 | v7 (배포 전) | v8-mirror (현재 운영 중) |
|---|---|---|
| `getState` 왕복 | 평균 3015ms · 최대 3975ms | **평균 741ms · 중앙 745ms · 최소 600ms · 최대 1030ms** (12/09 재실측) |
| 같은 날 다른 시점 재실측 | — | 평균 778ms · 중앙 799ms · 최소 557ms · 최대 939ms (8회) |
| 요청당 시트 읽기 | 2~4회 | **0회** (기록용 쓰기만) |
| 요청당 스크립트 속성 읽기 | 2회 | 5d7a6f5 면 3회 · 7b93314 면 0회 (v9-cache 는 0회) |
| 팀명·노래곡 | 유지 | **유지** (5팀 + 노래곡 그대로) |
| 출제 중 문제 | 유지 | **유지** (q1 그대로) |
| 관리자 PIN | 정상 | **정상** (adminLogin ok) |
| 테이블 로그인 | 정상 | **정상** (틀린 비번호 → ok:false) |

버튼 반응 지연의 원인이었던 "요청마다 시트를 읽던 것"이 사라진 상태입니다.
**행사 전 v9-cache 로 한 번 더 붙여넣어야 합니다(필수).** 미등록 테이블이 아무 4자리로 로그인되는 결함이 v9-cache 에서만 막혀 있습니다.

> 주의: `version` 이 `v8-mirror` 로 나오는 판은 두 가지입니다 — 5d7a6f5(속성 미러, 요청당 속성 3회)와 7b93314(SN_VIEW 캐시판, 속성 0회, 표기만 옛 문자열). 12/09 03:33 UTC 배포는 7b93314 안내 직후라 후자일 가능성이 높고, 응답만으로는 구분되지 않습니다. 그래서 확인 문자열을 `v9-cache` 로 바꿨습니다.

## 권장 배포본(v9-cache)을 붙여넣는다면 — 5단계

> 현재 운영 중인 판으로도 **지연 목표는 이미 충족**됩니다(평균 0.74초).
> 아래는 표 비밀번호 결함 수정과 배포 확인 표기를 위한 **필수** 절차입니다.
> **아래 파일이 v9-cache 입니다(v8-fast 아님).**

1. 코드 복사 — https://raw.githubusercontent.com/park1004di/songnight-qr/main/docs/apps-script-backend.js 를 브라우저에서 열어 전체 복사.
2. https://script.google.com → 기존 "2026 송년회 QR" 스크립트 열기.
3. 편집기 기존 코드 **전부 지우고** 복사한 코드 붙여넣기 → 저장(Ctrl+S).
4. 배포관리 → 새 버전 → 연필 → 버전 "새 버전" → 배포. (배포 대상·URL은 그대로)
5. 아래 주소로 확인 → `{"ok":true,"version":"v9-cache",...}` 이면 끝.
   https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec?action=version

붙여넣어도 **팀명·노래곡·득표·출제 중 문제·빠른 정답 순위·테이블 비밀번호는 유지**됩니다.
문제가 생기면 `docs/apps-script-backend-v7.js` 로 같은 절차로 롤백하면 됩니다.

## 하루 사용 한도 (공식 표 기준) — 교체 이유

- 공식 할당량 표: https://developers.google.com/apps-script/guides/services/quotas
  - **Properties read/write: 50,000 / day (개인 계정) · 500,000 / day (Workspace)**
  - **CacheService 행은 표에 없음** → 캐시 읽기의 일일 한도는 문서화된 것이 아닙니다.
- 폴링 부하 계산 (`node tools/poll-quota-check.js` — app.js 폴링 상수를 자동 판독):
  참석자 40대 × 평균 5.75초 + 관리자 3초 + 스크린 2초 → **시간당 약 28,043회**
  → 4시간 행사 기준 **속성 읽기 약 33.6만 회** (v8-mirror = 요청당 3회)
  → 개인 계정(하루 5만 회) 기준이면 **행사 시작 35분 만에 한도 소진**. Workspace 라도
    리허설·연습·본 행사를 하루에 몰아하면 위험합니다.
- v9-cache 는 **요청당 속성 0회·캐시 1회** → 속성 한도에서 자유가 됩니다.
- **폴링 주기는 5초 그대로 둡니다.** 캐시 읽기 일일 한도는 공식 표에 없고(근거 없음),
  투표 화면 반영이 최대 10초까지 밀리는 손해가 큽니다.

## v8-mirror(운영 중) 와 v9-cache(권장 배포본) 의 차이 — 정확한 목록

| | v8-mirror (운영 중) | v9-cache (권장 배포본) |
|---|---|---|
| 읽기 경로 | 시트 0회 · **속성 3회** (5d7a6f5 기준) | 시트 0회 · **속성 0회 · 캐시 1회** |
| 표 비밀번호 | 미등록 표가 아무 4자리 통과 ⚠️ | **미등록 표 거부** + 동시 로그인 미러 병합 |
| 관리자 쓰기 | 락 없이 처리 | **락 안에서 처리** (화면 재생성 순서 역전 방지) |
| 화면 캐시 | 없음 | SN_VIEW 1개 (1분 만료, 쓰기 직후 재생성) |
| `stateVer` 액션 | 없음 | **없음** — v8-fast 전용 기능이라 v9-cache 에 들어가지 않았습니다 |
| 관리자 액션 응답의 `state` | 없음 | **없음** — v8-fast 전용 |
| v7 상태 유지 | SN_STATE 상속 | SN_STATE 상속 (v8-fast 의 `migrateLegacy` 는 미포함) |
| 배포 확인 문자열 | `v8-mirror` | `v9-cache` |

> `stateVer` · 관리자 응답 `state` · `migrateLegacy` 는 **v8-fast 파일 전용**이며
> 배포본(v9-cache)에는 없습니다. 스크린 폴링은 지금대로 getState 5초+흔들기 그대로입니다.

## 검증

```
node tools/apps-script-harness.js       # 35/35 (getState 1회당 시트 0 · 속성 0)
node tools/test-v9-concurrency.js       # 13/13 (동시 쓰기 · 표 비밀번호)
node tools/poll-quota-check.js          # 폴링 부하 ↔ 하루 한도 산출
```
