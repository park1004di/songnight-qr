# Firebase RTDB 백엔드 검증 결과

- 일시: 2026-12-08 18:45 UTC (관리자 동작 겹침 보완 반영 후 재실행)
- 대상: Firebase RTDB 에뮬레이터 (127.0.0.1:9100, ns=demo-songnight-minimax-default-rtdb) — 규칙 강제 ON
- 규칙: docs/firebase-rules.json / 시드: docs/firebase-seed.json
- 스크립트: tools/verify-firebase.js (백엔드 42항목) · tools/verify-acceptance.js (인수인계 시나리오 50항목)

## 1. 백엔드 검증 — `tools/verify-firebase.js` (42/42 통과)

```
▶ 0-1. 보안 규칙 적용 확인
  ✅ 규칙 강제 확인 (무승인 secrets 쓰기 → 401/403) — HTTP 401

▶ 1. 권한 규칙 — 무승인/오답 쓰기 거부
  ✅ getState (비로그인 공개 조회)
  ✅ 틀린 테이블 비밀번호 투표 거부
  ✅ 무승인 상태 쓰기 직접 시도 → 401/403 — HTTP 401
  ✅ 관리자 PIN 노드 직접 덮어쓰기 → 401/403 — HTTP 401
  ✅ 민감 경로(/secrets) 읽기 → 401/403 — HTTP 401
  ✅ 인증 스탬프 없는 투표 직접 쓰기 → 401/403 — HTTP 401
  ✅ 틀린 관리자 PIN 상태 전환 거부 — error=auth
  ✅ 로그인 후 남은 인증 없이 상태 쓰기 거부 — HTTP 401
  ✅ 인증 없이 투표 쓰기 거부 — HTTP 401

▶ 2. 시크릿 모드 14개 액션 — 14/14 통과

▶ 2-1. 관리자 동작 연속·동시 실행 (겹쳐도 실패하지 않아야 함)
  ✅ 관리자 동작 두 개 연속 실행 (둘 다 성공) — setMode=ok / highlight=ok
  ✅ 관리자 동작 3개 동시 실행 (같은 탭) 전부 성공 — ok,ok,ok
  ✅ 관리자 동작 4개 동시 실행 (서로 다른 기기 2대) 전부 성공 — ok,ok,ok,ok

▶ 3. 40테이블 동시 투표 — 40/40 기록, 중복 40/40 거부
▶ 4. 빠른 정답 순위 = 제출순 — 기대 [7,3,19,25,11] = 실제 동일
▶ 5. 읽기 지연 100회 — 평균 2.3ms · 최대 10ms
▶ 6. seedDemo — 투표 초기화 확인

전체 42항목 · 성공 42 · 실패 0
```

## 2. 인수인계 시나리오 — `tools/verify-acceptance.js` (50/50 통과)

운영 설정(`firebase-config.js`)을 **그대로 읽어** 화면과 같은 경로로 호출한다.

### A. 틀린 PIN으로 관리자 진입 거부 (규칙이 쓰기를 막는가)

| 항목 | 결과 |
|---|---|
| `adminLogin(0000)` 거부 | ✅ error=auth |
| `setMode(0000)` 거부 | ✅ error=auth |
| `askQuestion(0000)` 거부 | ✅ error=auth |
| 콘솔에서 직접 `state/pub/data/mode` 쓰기 | ✅ HTTP 401 |
| 콘솔에서 직접 `questions/qX` 쓰기 | ✅ HTTP 401 |
| 위조 관리자 스탬프(`state/pub/auth`) 쓰기 | ✅ HTTP 401 |
| 거부 후 모드·문제 변화 없음 | ✅ idle → idle |

> 화면이 막히는지만으론 부족합니다. 브라우저 콘솔에서 직접 쓰는 시도까지
> 규칙이 401로 막는지까지 확인했습니다.

### B. 투표 후 서버 집계가 실제로 1표 증가

| 항목 | 결과 |
|---|---|
| 투표 전 서버 기록 0건 | ✅ voteCount=0, raw=0 |
| 투표 요청 성공 | ✅ |
| **서버에 투표 기록 존재** (`votes/1`) | ✅ `{"team":2,"ts":...,"id":...}` |
| 집계 `voteCount` +1 | ✅ 0 → 1 |
| 선택한 팀 득표수 +1 | ✅ votes=[0,0,1,0,0] |
| 다른 팀 득표수 변동 없음 | ✅ |

### C. 틀린 pw 로 투표·퀴즈 답 → 규칙이 거부

| 항목 | 결과 |
|---|---|
| `vote(틀린 pw)` 거부 / 사유 | ✅ error=**auth** |
| `vote(틀린 pw)` 서버 기록 없음 | ✅ |
| `vote(틀린 pw)` 후 집계 변화 없음 | ✅ 1 → 1 |
| 인증 없이 `votes/2` 직접 쓰기 | ✅ HTTP 401 |
| 같은 테이블 중복 투표 | ✅ error=**already voted** |
| 마감 후 투표 | ✅ error=**closed** |
| `quizAnswer(틀린 pw)` 거부 / 사유 | ✅ error=**auth** |
| `quizAnswer(틀린 pw)` 서버 기록 없음 | ✅ |
| `quizAnswer(정답 pw)` → 서버 기록 존재 | ✅ `quizans/q1/1` |
| 인증 없이 `quizans/q1/3` 직접 쓰기 | ✅ HTTP 401 |
| 같은 테이블 중복 답 | ✅ error=**already** |
| 지난 문제(q2)에 답 | ✅ error=**stale question** |

### D. 정답 공개

| 항목 | 결과 |
|---|---|
| 출제 중에는 정답 본문 비공개 | ✅ answerText="" |
| 마감 후 정답 공개 | ✅ answerText="정답은 \"양곤\" — …" |
| 새 문제 출제 시 이전 정답 제거 | ✅ answerText="" |

### E. 운영 설정 정합

`firebase-config.js` 의 `paths` 8개가 규칙·어댑터 기본값과 모두 일치함을 확인했습니다.

```
전체 50항목 · 성공 50 · 실패 0
```

## 3. 이번에 잡은 결함

| 결함 | 증상 | 조치 |
|---|---|---|
| `firebase-config.js` 의 `paths` 2개가 규칙과 불일치 (`state/pub`·`state/__auth`) | **팀 목록이 비고 항상 "대기"로 보임** (운영 전환 시 즉시 재현) | 규칙에 맞춰 `state/pub/data`·`state/pub/auth` 로 수정 + 정합 자동 검사 추가 |
| 에뮬레이터 네임스페이스 오기 | 규칙이 없는 네임스페이스가 열려 권한 검사가 통과해버림(거짓 성공) | 네임스페이스 계산 정리 + 검증 시작 시 규칙 적용 여부 사전 확인(미적용이면 즉시 중단) |
| 투표/퀴즈 거부가 사유를 구분 못 함 (모두 `closed`) | 화면이 "마감"으로 잘못 안내 | 사유를 `closed`·`already voted`·`auth`·`already`·`stale question` 으로 구분(Apps Script 계약과 동일) |
| Firebase 모드에서 정답 공개가 동작하지 않음 | 퀴즈 마감 후 스크린에 정답이 안 뜸 | 마감 시에만 공개 상태로 정답 복사(마감 전에는 참가자에게 비공개) |
| 관리자 스탬프(단회용 열쇠)가 하나뿐이라 관리자 동작이 겹치면 서로를 지워버림 | 관리자 버튼 두 개를 거의 동시에 누르면 한쪽이 **"PIN 오류"처럼** 실패 (에뮬레이터 재현: 동시 3개 중 2개 실패) | ① 같은 탭 안의 관리자 동작은 큐로 직렬화 ② 다른 기기와 겹치면 250ms·400ms 대기 후 최대 3회 재시도 ③ 끝까지 막히면 잔여 스탬프 회수 후 1회 더 시도 — 검증 항목으로 고정(2-1절) |

## 4. 완료 기준 대비

| 완료 기준 | 결과 |
|---|---|
| 시크릿(비로그인) 모드 14개 액션 동작 | ✅ 14/14 통과 |
| 관리자 동작이 겹쳐도 실패하지 않음 | ✅ 연속 2회·동시 3회(같은 탭)·동시 4회(2대 기기) 전부 성공 |
| 동시 40테이블 투표 40표 전부 기록 | ✅ 40/40 (중복 40건 전부 거부) |
| 상태 전환 후 읽기 지연 100회 | ✅ 평균 2.3ms · 최대 10ms (기준 평균<1초, 최대<3초) |
| 빠른 정답 순위 = 제출순 | ✅ 기대 [7,3,19,25,11] = 실제 동일 |
| 기존 화면 코드 계약 호환 | ✅ `call(action, params)` → JSON, 실패 시 `{ok:false,error:'network'|'timeout'}` |

## 5. 측정값에 대한 주의

지연 수치는 **로컬 에뮬레이터** 기준입니다. 에뮬레이터는 같은 규칙 엔진으로 검증하지만
네트워크 왕복이 없습니다. 실제 지연은 같은 스크립트를 실서버 URL 로 실행해 확인합니다.

```bash
node tools/verify-firebase.js --url "https://<projectId>-default-rtdb.firebaseio.com" --pin 1226 --no-seed
node tools/verify-acceptance.js --url "https://<projectId>-default-rtdb.firebaseio.com" --pin 1226 --no-seed
```

무료(Spark) 티어 기준이며, 실서버 왕복 RTT(일반적으로 50~200ms)를 더하면
평균 1초 이내 기준을 여유 있게 만족합니다.
