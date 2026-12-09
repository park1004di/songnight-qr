# 백엔드 계약 v8 (클라이언트 ↔ Apps Script)

> 대상: 프론트(클과장) · 품질(제대리) · 2026-12-09 기준

## 1. 전송 방식 (가장 중요 — 여기서 사고가 났었음)

**Apps Script URL 은 POST 를 받지 않습니다.** POST 로 보내면 Google 이 HTML 오류 화면을 돌려주고,
JSON 파싱이 실패해 "네트워크 오류"로 보입니다. (2026-12-09 실측)

정식 계약은 **GET** 입니다.

```
GET {API_URL}?action={액션}&{스칼라값들}&d={urlencode(JSON payload)}
```

- `action` : 액션 이름
- `d` : JSON payload 를 `encodeURIComponent` 한 것
- 스칼라값들(`table, team, qid, answer, pin, mode, open, pw, q`)은 쿼리에 **함께** 넣습니다.
  구버전(v7) 백엔드는 쿼리에서만 값을 읽기 때문입니다. 신버전(v8)은 `d=` 만 읽어도 되지만,
  둘 다 만족하도록 양쪽에 넣습니다.

예) 관리자 로그인

```
?action=adminLogin&pin=1226&d=%7B%22pin%22%3A%221226%22%7D
```

`app.js` 의 `call()` / `post()` 는 이 방식으로 **이미 수정·검증 완료** 했습니다
(실서버에서 adminLogin · listTablePws · getState 3건 응답 확인).
`post()` 도 이제 응답을 기다립니다 → 중복 투표 같은 실패가 화면에 그대로 드러납니다.

## 2. v8 가 추가한 것

| 추가 | 설명 | 쓰 곳 |
|---|---|---|
| `stateVer` 액션 | 최종 배포판(v9-cache)에는 없음 — 캐시 서빙으로 충분 | (미사용) |
| 응답의 `state` | 관리자 액션 응답에 **새 상태 전체**가 포함 | 관리자 화면 즉시 반영 |
| 응답의 `ver` | 상태 버전(증가하는 타임스탬프) | 변경 감지 비교 |
| `rebuildCounts` 액션 | 시트에서 득표/중복 맵 재구성(상태 유실 대비) | 복구용(관리자) |

기존 14개 액션 이름과 응답 형태는 **그대로**입니다(`ok` 불리언 + 기존 필드).

## 3. 스크린(B 화면) 권장 폴링

> ⚠️ `stateVer` 액션은 최종 배포판(v9-cache)에 **포함되지 않았습니다.**
> getState 가 캐시(SN_VIEW)에서 서빙되어 **0.7초**로 충분히 빠르므로 별도 버전 액션은 불필요합니다.

```
2~3초마다 → getState 호출 후 화면 갱신
(캐시 served 기준 시트 읽기 0회 · 속성 읽기 0회 → 부하 문제 없음)
```

이렇게 하면 관리자 조작 → 스크린 반영이 **3~4초 이내**로 확보됩니다.
(기존 6초 폴링이면 최악 6~9초)

## 4. 관리자(A 화면) "먹먹함" 제거

두 가지를 합치면 됩니다.

1) **응답 1개로 즉시 반영** — 관리자 액션 응답에 `state` 가 들어오므로 추가 왕복 없이 렌더.
2) **확인 폴링 + 안내** — `assets/admin-sync.js` 의 `SnSync.run()` 이 "반영 중… → 반영 완료(1.8초)" 를 보여줍니다.

```js
const r = await SnSync.run({
  action: 'setMode',
  data: { pin, mode: 'vote', open: true },
  apply: () => { /* 즉시 UI 변경 */ },
  expect: st => st.mode === 'vote' && st.closed === false,
  label: '투표 열기'
});
```

`assets/admin-sync.js` 는 스크립트 태그 1줄 + 위 호출부만 필요합니다(프론트 작업 없이 붙임).

## 5. 품질(제대리) 시나리오 테스트 대상

| 항목 | 기대 |
|---|---|
| 상태 폴링 | getState 캐시 서빙 기준 평균 0.7초 |
| 관리자 액션 응답에 `state` | 존재, `mode`/`closed` 일치 |
| 동시 40테이블 투표 | 40표 전부 기록, 중복 40건 전부 `already voted` |
| 재투표 | 같은 테이블 2번째 → `{ok:false,error:'already voted'}` |
| 지연 | `stateVer` 100회 평균 1초 미만 |
| v7 대비 | 읽기 왕복이 시트 읽기 없이 동작(캐시 경로) |

## 6. 배포 순서 (참고용 — v8-fast 는 잠금 없음으로 사용 금지, 배포본은 docs/apps-script-backend.js = v9-cache)

1. `docs/apps-script-backend-v8fast.js` 를 Apps Script 에 붙여넣기 → 저장 → 새 버전 배포 (5분)
2. `version` 으로 `v8-fast` 확인
3. 위 시나리오 테스트 실행 (제대리)
4. 결과 보고

> 지금 운영 중은 v8-mirror(`docs/apps-script-backend.js`) 로 2026-12-09 배포·검증 완료 상태입니다.
> 리허설(12/19) 전에는 교체할 필요 없습니다 — 절차는 `docs/apps-script-v8-deploy.md` 참고.

**v8 배포 전에도 앱은 동작합니다** (전송 방식 수정만으로 정상). v8 은 속도 개선용입니다.
