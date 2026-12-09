# Apps Script 백엔드 버전 안내 + 배포 절차

> 2026 송년회 QR 시스템 · 2026-12-09 기준
> **배포본: `docs/apps-script-backend.js` (= v9-cache)** — `?action=version` 이 `v9-cache` 이면 반영 완료
> **사용 금지: `docs/apps-script-backend-v8fast.js` (= v8-fast)** — 투표·정답 쓰기에 잠금이 없어 동시 제출 시 유실(tools/test-v9-concurrency.js 로 재현). 참고용으로만 보관
> **롤백: `docs/apps-script-backend-v7.js`** — 예전 버전(느림)

## 지금 운영 중인 버전이 정상인지 (실측 · 2026-12-09)

붙여넣기 후 실서버로 확인한 값입니다.

| 항목 | v7 (배포 전) | v8-mirror (배포 후) |
|---|---|---|
| `getState` 왕복 | 평균 2319ms · 최대 3142ms | **평균 1402ms · 중앙 885ms · 최소 648ms** |
| 요청당 시트 읽기 | 2~4회 | **0회** (기록용 쓰기만) |
| 팀명·노래곡 | 유지 | **유지** (5팀 + 노래곡 그대로) |
| 출제 중 문제 | 유지 | **유지** (q1 그대로) |
| 관리자 PIN | 정상 | **정상** (adminLogin ok) |
| 테이블 로그인 | 정상 | **정상** (틀린 비번호 → ok:false) |

버튼 반응 지연의 원인이었던 "요청마다 시트를 읽던 것"이 사라진 상태입니다.
**지금 붙여넣으신 버전 그대로 사용하시면 됩니다. 추가 배포는 필요 없습니다.**

## 차기판(v8-fast)을 나중에 배포한다면 — 5단계

1. 코드 복사 — `https://raw.githubusercontent.com/park1004di/songnight-qr/main/docs/apps-script-backend-v8fast.js` 를 브라우저에서 열어 전체 복사.
2. `https://script.google.com` → 기존 "2026 송년회 QR" 스크립트 열기.
3. 편집기 기존 코드 **전부 지우고** 복사한 코드 붙여넣기 → 저장(Ctrl+S).
4. 배포관리 → 새 버전 → 연필 → 버전 "새 버전" → 배포. (배포 대상·URL은 그대로)
5. 아래 주소로 확인 → `{"ok":true,"version":"v8-fast",...}` 이면 끝. (옛 값 `v8-mirror` 면 4단계 재확인)
   `https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec?action=version`

v8-fast 를 붙여넣어도 **팀명·노래곡·득표·출제 중 문제·빠른 정답 순위는 자동 이관**됩니다
(v7 상태를 첫 요청 때 읽어 옮김 — `tools/test-apps-script-v8.js` E절 8항목).

## v8-mirror 와 v8-fast 의 차이

| | v8-mirror (운영 중) | v8-fast (차기) |
|---|---|---|
| 읽기 지연 | 시트 0회, 스크립트 속성 4개 | 시트 0회, 캐시 블롭 1개 |
| `stateVer` 액션 | 없음 | 있음 (스크린이 1.5초마다 상태버전만 확인 → 3초 이내 반영) |
| 관리자 액션 응답 | 응답만 | **새 `state` 포함** (관리자 화면 즉시 갱신) |
| v7 상태 자동 이관 | 속성 유지 방식(상속) | `migrateLegacy` 로 명시적 이관 |
| 관리자 액션 인증 | 유지 | 유지 (`listQuestions` 인증 추가) |

**v8-fast 의 실질 이득은 화면 쪽 폴링을 바꿀 때 나옵니다.** 지금 붙여넣은 버전으로도
지연 목표는 이미 충족되어서, 12/19 리허설 전에는 교체할 이유가 없습니다.

## 검증

`node tools/test-apps-script-v8.js` → **53/53 통과**
(14액션 · 동시 40표 40/40 · 중복 40/40 거부 · 모드 즉시 반영 · 전송계약 3종 ·
v7→v8 이관 8 · 운영 화면 계약(쿼리 전용) 6 · 관리자 전용 액션 인증 3 · v7 PIN 이관 2)
