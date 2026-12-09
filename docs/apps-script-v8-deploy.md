# Apps Script 백엔드 버전 안내 + 배포 절차

> 2026 송년회 QR 시스템 · 2026-12-09 기준
> **배포본: `docs/apps-script-backend.js` (파일 딱 하나 — 표기 `v10-final`)** — `?action=version` 이 `v10-final` 이면 반영 완료
> v10-final = ① 투표 중 득표수 비공개(최종 결과에서만 공개) + 투표 완료 테이블 목록(`votedTables`, 관리자 미투표 표시용)
> ② 상태 반영 5초(관리자가 "투표 열기" 를 눌러도 폰이 1분 기다리지 않음) ③ 투표 원장(sheet) 재확인(1표 규칙의 마지막 방어선)
> 추가 확인: `?action=selftest` → **데이터를 바꾸지 않고** 9항목 점검(시트·모드·팀·득표 일치·비밀번호 40개·문제 목록·PIN·캐시·락)
> **사용 금지: `docs/apps-script-backend-v8fast.js` (= v8-fast)** — 투표·정답 쓰기에 잠금이 없어 동시 제출 시 유실(tools/test-v9-concurrency.js 로 재현). **배포 금지**, 참고용으로만 보관
> **롤백: `docs/apps-script-backend-v7.js`** — 예전 버전(느림)

## 지금 운영 중인 버전이 정상인지 (실측 · 2026-12-09)

| 항목 | v7 (배포 전) | v8-mirror (현재 운영 중) |
|---|---|---|
| `getState` 왕복 | 평균 3015ms · 최대 3975ms | **평균 741ms · 중앙 745ms · 최소 600ms · 최대 1030ms** (12/09 재실측) |
| 같은 날 다른 시점 재실측 | — | 평균 778ms · 중앙 799ms · 최소 557ms · 최대 939ms (8회) |
| 요청당 시트 읽기 | 2~4회 | **0회** (기록용 쓰기만) |

| 항목 | 배포 전 | 배포 후(v10-final) |
|---|---|---|
| 팀명·노래곡 | 유지 | **유지** (5팀 + 노래곡 그대로) |
| 출제 중 문제 | 유지 | **유지** (q1 그대로) |
| 관리자 PIN | 정상 | **정상** (adminLogin ok) |
| 테이블 로그인 | 정상 | **정상** (틀린 비번호 → ok:false) |

버튼 반응 지연의 원인이었던 "요청마다 시트를 읽던 것"이 사라진 상태입니다.

## 배포 5단계

> **아래 파일이 배포본입니다 (v8-fast 아님).**

1. 코드 복사 — https://raw.githubusercontent.com/park1004di/songnight-qr/main/docs/apps-script-backend.js 를 브라우저에서 열어 전체 복사.
2. https://script.google.com → 기존 "2026 송년회 QR" 스크립트 열기.
3. 편집기 기존 코드 **전부 지우고** 복사한 코드 붙여넣기 → 저장(Ctrl+S).
4. 배포관리 → 새 버전 → 연필 → 버전 "새 버전" → 배포. (배포 대상·URL은 그대로)
5. 아래 주소로 확인 → `{"ok":true,"version":"v10-final",...}` 이면 끝.
   https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec?action=version

붙여넣어도 **팀명·노래곡·득표·출제 중 문제·빠른 정답 순위·테이블 비밀번호는 유지**됩니다.
문제가 생기면 `docs/apps-script-backend-v7.js` 로 같은 절차로 롤백하면 됩니다.

## 하루 사용 한도 (공식 표 기준) — 교체 이유

- 공식 할당량 표: https://developers.google.com/apps-script/guides/services/quotas
  - **Properties read/write: 50,000 / day (개인 계정) · 500,000 / day (Workspace)**
  - **CacheService 행은 표에 없음** → 캐시 읽기의 일일 한도는 문서화된 것이 아닙니다.
- **총 실행시간: 90분 / day (개인 계정) · 6시간 / day (Workspace)** ← 여기가 실제로 걸리는 한도입니다.
- 속성 읽기는 v10-final 기준 **요청당 0회**(캐시 1회) → 속성 한도에서는 자유입니다.
  (5초 캐시 만료 재구축만 시간당 최대 720회 × 인스턴스 수 — 4시간 행사 최대 약 23,000회/일)
- **문제는 총 실행시간입니다.** 실서버 실측 726ms/호-call 기준:
  | 참석자 폰 폴링 | 4시간 소요 | Workspace(360분) 대비 | 개인(90분) 대비 |
  |---|---|---|---|
  | 고르게 5초 (구버전) | 1,539분 | 428% ❌ | 1,710% ❌ |
  | **진행 중 10초 · 대기 60초 (현재)** | **407분** | **113% ❌** | 452% ❌ |
  | 고르게 60초 | 186분 | 52% ✅ | 207% ❌ |
  - 계산: `node tools/apps-script-runtime-quota.js --call-ms 726 --account workspace --active-hours 1 --active-poll 10 --idle-poll 60`
- ⇒ **계정이 개인(consumer)인지 Workspace인지 확인이 필요합니다.**
  개인 계정이면 40대 × 4시간 구조는 어떤 폴링 간격으로도 불가능합니다(90분 한도).
  Workspace 여부 확인: script.google.com 로그인 계정의 도메인이 회사 도메인(Workspace)인지, gmail.com(개인)인지.
- ⇒ 적응형 폴링으로 5초 고르게 → 3배 감소했고, 스크린(2초)·관리자(3초)는 사람이 결과를 바로
  봐야 하므로 그대로 둡니다. 남는 차이는 **진행 중인 시간이 길수록** 소모가 커집니다.
  행사 당일 "노래자랑 + 퀴즈 + 투표" 구간이 길어질 계획이면 한도를 더 줄여야 합니다
  (진행 중 폴링 10→15초, 또는 Backend 스크립트 실행시간 자체 단축).

## v8-mirror(운영 중) 와 v10-final(배포본) 의 차이 — 정확한 목록

| | v8-mirror (운영 중) | v10-final (배포본) |
|---|---|---|
| 읽기 경로 | 시트 0회 · **속성 3회** | 시트 0회 · **속성 0회 · 캐시 1회** |
| 표 비밀번호 | 미등록 표가 아무 4자리 통과 ⚠️ | **미등록 표 거부** + 동시 로그인 미러 병합 |
| 관리자 쓰기 | 락 없이 처리 | **락 안에서 처리** (화면 재생성 순서 역전 방지) |
| 화면 캐시 | 없음 | SN_VIEW 1개 (**5초** 만료, 쓰기 직후 재생성) |
| 투표 원장 재확인 | 없음 | **있음** (1표 규칙의 마지막 방어선) |
| 투표 중 득표수 | 내려줌 | **안 내려줌** (최종 결과에서만 공개) |
| 투표 완료 테이블 목록 | 없음 | **`votedTables`** (관리자 미투표 표시용) |
| `selftest` 액션 | 없음 | **있음** (9항목, 데이터 무변경) |
| `stateVer` 액션 | 없음 | **없음** — v8-fast 전용 기능이라 배포본에 들어가지 않았습니다 |
| 관리자 액션 응답의 `state` | 없음 | **없음** — v8-fast 전용 |
| v7 상태 유지 | SN_STATE 상속 | SN_STATE 상속 (v8-fast 의 `migrateLegacy` 는 미포함) |
| 배포 확인 문자열 | `v8-mirror` | `v10-final` |

> `stateVer` · 관리자 응답 `state` · `migrateLegacy` 는 **v8-fast 파일 전용**이며
> 배포본(v10-final)에는 없습니다. 스크린 폴링은 지금대로 getState 2초 그대로입니다.

## 검증

```
node tools/apps-script-harness.js       # 35/35 (getState 1회당 시트 0 · 속성 0)
node tools/test-v9-concurrency.js       # 13/13 (동시 쓰기 · 표 비밀번호)
node tools/poll-quota-check.js          # 폴링 부하 ↔ 하루 한도 산출
```
