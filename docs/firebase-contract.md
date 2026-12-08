# 화면 ↔ 백엔드 계약 (Firebase RTDB 모드)

> 관리자 3탭 UI(클과장) · 인수인계 시나리오(제대리) · Firebase 어뮬레이터(MiniMax) 공통 계약.
> 모든 액션은 `call(action, params)` 한 가지 호출로만 이루어진다.
> 응답은 `{ ok: true, ... }` 또는 `{ ok: false, error: '<이름>' }` 형태다.

## 1. getState — 공개 상태 조회

호출: `call('getState')` (인자 없음). 로그인 없이 읽힌다.

| 필드 | 타입 | 설명 |
|---|---|---|
| `mode` | string | `idle` · `vote` · `quiz` · `transit`(준비영상) · `result`(최종 결과) |
| `closed` | boolean | true = 마감/답 입력 종료 |
| `question` | object\|null | `{ id, idx, type, text, options[], answer, answerText }` |
| `question.options` | string[] | 선택지 (mc) |
| `question.answer` | number\|string\|null | mc = 정답 인덱스, dt = 정답 문자열. **퀴즈를 마감(closed)하기 전에는 null** |
| `question.answerText` | string | 정답 공개 문구. **마감 전에는 빈 문자열** |
| `teams` | object[] | `{ name, song }` |
| `votes` | number[] | 팀별 득표수 (teams 인덱스와 1:1) |
| `voteCount` | number | 전체 투표 수 |
| `answerOrder` | number[] | 현재 문제의 제출 순서(테이블 번호), 빠를수록 앞 |
| `highlightTeam` | string | 강조된 팀 이름, 없으면 `''` |

> 정답은 퀴즈를 **마감할 때만** 공개 상태(`state/pub/data/revealed`)로 복사된다.
> 마감 전에는 참가자 단말에 정답이 노출되지 않는다. 관리자는 `listQuestions`(PIN)로 언제든 정답을 본다.

## 2. 모드 값

- **저장값(RTDB `/state/pub/data/mode`)**: `<mode>_open` 또는 `<mode>_closed`
  예) `idle_closed` · `vote_open` · `quiz_open` · `transit_open` · `result_open`
  (Apps Script 백엔드와 동일한 표기라 두 백엔드를 그대로 바꿀 수 있다)
- **화면이 받는 `mode`**: 접미사를 떼고 `closed` 플래그로 분리 → `vote` · `quiz` · `transit` · `result` · `idle`
- 관리자가 모드를 바꾸는 방법: `call('setMode', { pin, mode: 'transit', open: true })`
  - `open: true` → 저장값 `transit_open`, `closed: false`
  - `open: false` → 저장값 `vote_closed` (마감), `closed: true`

| 화면 모드 | 저장값 | 테이블 투표 | 퀴즈 답 |
|---|---|---|---|
| idle | `idle_closed` | 불가 (closed) | 불가 (closed) |
| vote | `vote_open` | 가능 | 불가 (closed) |
| vote(마감) | `vote_closed` | 불가 (closed) | 불가 (closed) |
| quiz | `quiz_open` | 불가 (closed) | 가능 |
| quiz(마감) | `quiz_closed` | 불가 (closed) | 불가 (closed) |
| transit | `transit_open` | 불가 (closed) | 불가 (closed) |
| result | `result_open` | 불가 (closed) | 불가 (closed) |

> 규칙(RTDB 보안 규칙)이 모드를 서버에서 강제한다. 화면은 서버 판단 없이 그대로 표시만 한다.
> 모드 저장값이 `transit_open`/`result_open` 이면 투표·답 쓰기는 규칙에서 거부된다.

## 3. 테이블(참석자) 액션

| 액션 | 파라미터 | 성공 | 실패 `error` |
|---|---|---|---|
| `tableLogin` | `{ table, pw }` | `{ ok:true }` | `auth` |
| `vote` | `{ table, team, pw }` | `{ ok:true }` | `closed` · `already voted` · `auth` |
| `quizAnswer` | `{ table, qid, answer, pw }` | `{ ok:true }` | `closed` · `stale question` · `already` · `auth` |

- `closed`: 투표/답 입력이 닫혀 있음(마감, 다른 모드)
- `already voted`: 이 테이블이 이미 투표함 (테이블당 1표)
- `already`: 이 테이블이 이미 이 문제에 답함
- `stale question`: 지금 떠 있는 문제와 `qid` 가 다름 (화면이 곧바로 갱신되지 않은 경우)
- `auth`: 비밀번호 불일치 또는 권한 없음

## 4. 관리자 액션 (전부 `pin` 동봉)

| 액션 | 파라미터 | 비고 |
|---|---|---|
| `adminLogin` | `{ pin }` | 성공 시 세션에 pin 보관(다음 액션에서 생략 가능) |
| `setMode` | `{ pin, mode, open }` | `mode` = idle·vote·quiz·transit·result |
| `askQuestion` | `{ pin, qid }` | 문제 출제 + quiz 모드 전환, 이전 정답 제거 |
| `highlight` | `{ pin, team }` | 빈 문자열 = 강조 해제 |
| `setTeams` | `{ pin, teams, songs }` | `|` 구분 문자열 또는 배열 |
| `listQuestions` | `{ pin }` | 정답 포함 반환 |
| `listTablePws` | `{ pin }` | `[[번호,비밀번호], ...]` 40개 |
| `seedDemo` | `{ pin }` | 데모 시드 + 투표/답 초기화 |

> `nextQuestion` 은 새 화면에서 쓰지 않는다(기존 계약에 남아 있으나 동작만 보장).

## 5. 폴링 주기

| 화면 | 주기 |
|---|---|
| 관리자 | 3초 |
| 스크린(무대) | 2초 |
| 테이블 폰 | 6초 |

RTDB 읽기 지연은 실서버에서도 평균 200ms 이내이므로 위 주기면 충분하다.
실시간 구독(`onValue`)으로 바꾸면 더 빠르지만 1차는 주기 조회로 갑니다.

## 6. 저장 경로 (참고)

```
state/pub/data    공개 상태 (mode·closed·question·revealed·teams·songs·highlightTeam·qSeq)
state/pub/auth    관리자 인증 스탬프 (비공개·단회)
secrets/adminPin  관리자 PIN 해시 (비공개)
secrets/tablePws  테이블 비밀번호 (관리자만 읽기)
proof/tbl/{n}     테이블 비밀번호 검증 스탬프 (비공개·단회)
votes/{n}         투표 기록 (공개)
quizans/{qid}/{n} 퀴즈 답 기록 (공개)
questions/{qid}   문제 (정답 제외, 공개) / qanswers/{qid} 정답 (관리자만)
```

## 7. 검증 방법

```bash
# 백엔드 규칙·액션 + 인수인계 시나리오 (에뮬레이터)
bash tools/run-local-verify.sh

# 관리자 3탭 UI ↔ Firebase 실연동 (Playwright, 관리자·스크린·폰 실제 구동)
bash tools/run-ui-firebase-e2e.sh

# 앱스크립트 모의 서버 기준 UI 흐름 (22항목)
node tests/mock-server.mjs . 8787 300 & python3 tests/ui_flow_test.py
```
