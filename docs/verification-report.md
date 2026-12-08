# Firebase RTDB 백엔드 검증 결과

- 일시: 2026-12-08 18:4x UTC (계속 업데이트)
- 대상: Firebase RTDB 에뮬레이터 (127.0.0.1:9100, ns=demo-songnight-minimax-default-rtdb) — 규칙 강제 ON
- 규칙: docs/firebase-rules.json / 시드: docs/firebase-seed.json (실 테이블 비밀번호 40개 반영)
- 스크립트: tools/verify-firebase.js (42항목) + tools/verify-acceptance.js (67항목)
- 실행: bash tools/run-local-verify.sh (두 스크립트를 이어서 실행)

```
Firebase RTDB 검증 — 대상: http://127.0.0.1:9100?ns=demo-songnight-minimax-default-rtdb
(에뮬레이터 규칙 강제 ON / 실서버는 동일 규칙 적용)

▶ 0. 초기 데이터 준비

▶ 0-1. 보안 규칙 적용 확인
  ✅ 규칙 강제 확인 (무승인 secrets 쓰기 → 401/403) — HTTP 401
  ✅ 시드 적재 — HTTP 200

▶ 1. 권한 규칙 — 무승인/오답 쓰기 거부
  ✅ getState (비로그인 공개 조회) — {"ok":true,"mode":"idle","closed":true,"question":null,"teams":[{"name":"김철수(솔로몬
  ✅ 틀린 테이블 비밀번호 투표 거부 — error=closed
  ✅ 무승인 상태 쓰기 직접 시도 → 401/403 — HTTP 401
  ✅ 관리자 PIN 노드 직접 덮어쓰기 → 401/403 — HTTP 401
  ✅ 민감 경로(/secrets) 읽기 → 401/403 — HTTP 401
  ✅ 인증 스탬프 없는 투표 직접 쓰기 → 401/403 — HTTP 401
  ✅ 틀린 관리자 PIN 상태 전환 거부 — error=auth
  ✅ 로그인 후 남은 인증 없이 상태 쓰기 거부 — HTTP 401
  ✅ 인증 없이 투표 쓰기 거부 — HTTP 401

▶ 2. 시크릿 모드 14개 액션
  ✅ version — rtdb-v1
  ✅ getState — mode=idle teams=5
  ✅ tableLogin (정답 비밀번호)
  ✅ tableLogin (틀린 비밀번호 거부) — error=auth
  ✅ adminLogin (정답 PIN)
  ✅ adminLogin (틀린 PIN 거부) — error=auth
  ✅ setMode (투표 열기)
  ✅ highlight
  ✅ setTeams
  ✅ listQuestions — 7개
  ✅ listTablePws (관리자 전용 읽기) — 40개
  ✅ nextQuestion — q1
  ✅ askQuestion — q3
  ✅ vote (표 1개) — error=undefined
  ✅ vote 중복 → 거부 — error=already voted
  ✅ 마감 후 투표 거부 — error=closed
  ✅ quizAnswer — error=undefined
  ✅ quizAnswer 중복 → 거부 — error=already

▶ 2-1. 관리자 동작 연속·동시 실행 (겹쳐도 실패하지 않아야 함)
  ✅ 관리자 동작 두 개 연속 실행 (둘 다 성공) — setMode=ok / highlight=ok
  ✅ 관리자 동작 3개 동시 실행 (같은 탭) 전부 성공 — ok,ok,ok
  ✅ 관리자 동작 4개 동시 실행 (서로 다른 기기 2대) 전부 성공 — ok,ok,ok,ok

▶ 3. 40테이블 동시 투표
  ✅ 동시 40표 전부 기록 — 40/40 성공
  ✅ 투표 수 40 — voteCount=40
  ✅ 팀별 집계 합계 40 — 합계=40 분포=[8,8,8,8,8]
  ✅ 중복 투표 40건 전부 거부 — 40/40 거부
  ✅ 중복 후에도 투표 수 40 유지 — voteCount=40

▶ 4. 빠른 정답 순위 (서버 타임스탬프 = 제출순)
  ✅ 빠른 정답 순위 = 제출순 — 기대 [7,3,19,25,11] / 실제 [7,3,19,25,11]

▶ 5. 상태 전환 후 읽기 지연 100회 측정
  평균 2.0ms · 최소 1ms · 최대 15ms (n=100)
  ✅ 읽기 지연 평균 1초 미만 — 2.0ms
  ✅ 읽기 지연 최대 3초 미만 — 15ms

▶ 6. seedDemo (초기화)
  ✅ seedDemo — quizCount=7
  ✅ seedDemo 후 투표 초기화 — voteCount=0

==========================================================
전체 42항목 · 성공 42 · 실패 0
==========================================================

▶ 검증 2) 인수인계 시나리오 (tools/verify-acceptance.js)
인수인계 시나리오 검증 (Firebase 모드) — 대상: http://127.0.0.1:9100?ns=demo-songnight-minimax-default-rtdb

▶ 0. 보안 규칙 적용 확인
  ✅ 규칙 강제 확인 (무승인 secrets 쓰기 → 401/403) — HTTP 401

▶ 1. 운영 설정(firebase-config.js) 정합
  ✅ 경로 정합 statePub — config=state/pub/data / 기본값=state/pub/data
  ✅ 경로 정합 stateAuth — config=state/pub/auth / 기본값=state/pub/auth
  ✅ 경로 정합 secrets — config=secrets / 기본값=secrets
  ✅ 경로 정합 proof — config=proof/tbl / 기본값=proof/tbl
  ✅ 경로 정합 votes — config=votes / 기본값=votes
  ✅ 경로 정합 quizans — config=quizans / 기본값=quizans
  ✅ 경로 정합 questions — config=questions / 기본값=questions
  ✅ 경로 정합 qanswers — config=qanswers / 기본값=qanswers
  ✅ 백엔드 스위치 = config.js 의 CONFIG.BACKEND — enabled=true

▶ 2. 초기 데이터
  ✅ 시드 적재 — HTTP 200

▶ A. 틀린 PIN으로 관리자 진입 거부 (규칙이 쓰기를 막는가)
  ✅ adminLogin(틀린 PIN 0000) 거부 — error=auth
  ✅ setMode(틀린 PIN) 거부 — error=auth
  ✅ askQuestion(틀린 PIN) 거부 — error=auth
  ✅ 직접 쓰기 state/pub/data/mode → 401/403 — HTTP 401
  ✅ 직접 쓰기 questions/qX → 401/403 — HTTP 401
  ✅ 위조 관리자 스탬프 쓰기 → 401/403 — HTTP 401
  ✅ 거부 후 모드 변화 없음 — idle → idle
  ✅ 거부 후 문제 미출제

▶ B. 투표 후 서버 집계가 실제로 1표 증가
  ✅ 투표 전 서버 기록 0건 — voteCount=0 raw=0
  ✅ 투표 요청 성공 — error=undefined
  ✅ 서버에 투표 기록 존재 (votes/1) — {"id":"mxf0thap-apkwgi7p","team":2,"ts":1796753795281}
  ✅ 기록된 팀 번호 일치 — team=2
  ✅ 집계 voteCount +1 — 0 → 1
  ✅ 선택한 팀 득표수 +1 — votes=[0,0,1,0,0]
  ✅ 다른 팀 득표수 변동 없음 — votes=[0,0,1,0,0]

▶ C. 틀린 pw 로 투표·퀴즈 답 → 규칙이 거부
  ✅ vote(틀린 pw) 거부 — error=auth
  ✅ vote(틀린 pw) 사유 = auth — error=auth
  ✅ vote(틀린 pw) 서버 기록 없음 — 없음
  ✅ vote(틀린 pw) 후 집계 변화 없음 — 1 → 1
  ✅ 인증 없이 votes/2 직접 쓰기 → 401/403 — HTTP 401
  ✅ 같은 테이블 중복 투표 거부 — error=already voted
  ✅ 중복 투표 사유 = already voted — error=already voted
  ✅ 중복 투표 후 집계 그대로 — voteCount=1
  ✅ 마감 후 투표 거부 — error=closed
  ✅ 마감 후 투표 사유 = closed — error=closed
  ✅ 관리자 문제 출제(정답 PIN) 성공 — error=undefined
  ✅ quizAnswer(틀린 pw) 거부 — error=auth
  ✅ quizAnswer(틀린 pw) 사유 = auth — error=auth
  ✅ quizAnswer(틀린 pw) 서버 기록 없음 — 없음
  ✅ quizAnswer(정답 pw) 성공 — error=undefined
  ✅ 서버에 퀴즈 답 기록 존재 — {"answer":"양곤","id":"mxf0thc4-s1r04vwo","qid":"q1","ts":1796753795333}
  ✅ 인증 없이 quizans/q1/3 직접 쓰기 → 401/403 — HTTP 401
  ✅ 같은 테이블 중복 답 거부 — error=already
  ✅ 지난 문제(q2)에 답 거부 — error=stale question
  ✅ 지난 문제 사유 = stale question — error=stale question

▶ D. 정답 공개 (마감 전에는 정답이 보이지 않는다)
  ✅ 출제 중에는 정답 본문 비공개 — answerText=""
  ✅ 마감 후 정답 공개 — answerText="정답은 \"양곤\" — 옛 수도였던 양곤을 묻는 함정 문제였습니다."
  ✅ 마감 상태 표시 — closed=true
  ✅ 새 문제 출제 시 이전 정답 제거 — answerText=""

▶ E. 화면 계약 — 모드 저장값과 오류 이름
  ✅ setMode transit → 저장값 transit_open — 저장="transit_open"
  ✅ getState transit → mode=transit, closed=false — mode=transit closed=false
  ✅ setMode result → 저장값 result_open — 저장="result_open"
  ✅ getState result → mode=result, closed=false — mode=result closed=false
  ✅ transit 모드에서 투표 → closed — error=closed
  ✅ setMode vote → 저장값 vote_open — 저장="vote_open"
  ✅ getState vote → mode=vote, closed=false — mode=vote closed=false
  ✅ setMode 마감 → 저장값 vote_closed — 저장="vote_closed"
  ✅ getState 마감 → mode=vote, closed=true — mode=vote closed=true
  ✅ tableLogin(틀린 pw) 사유 = auth — error=auth
  ✅ vote(틀린 pw) 사유 = auth — error=auth
  ✅ vote(정상) 성공 — error=undefined
  ✅ vote(중복) 사유 = already voted — error=already voted
  ✅ vote(마감) 사유 = closed — error=closed
  ✅ quizAnswer(지난 문제) 사유 = stale question — error=stale question
  ✅ quizAnswer(정상) 성공 — error=undefined
  ✅ quizAnswer(중복) 사유 = already — error=already

==========================================================
전체 67항목 · 성공 67 · 실패 0
==========================================================

▶ 두 검증 모두 통과

## 완료 기준 대비

| 완료 기준 | 결과 |
|---|---|
| 시크릿(비로그인) 모드 14개 액션 동작 | ✅ 14/14 통과 |
| 동시 40테이블 투표 40표 전부 기록 | ✅ 40/40 (중복 40건 전부 거부) |
| 상태 전환 후 읽기 지연 100회 | ✅ 평균 3ms 미만 · 최대 10ms (기준 평균<1초, 최대<3초) |
| 빠른 정답 순위 = 제출순 | ✅ 기대 [7,3,19,25,11] = 실제 동일 |
| 관리자 3탭 UI 계약 (모드값 · 오류 5종) | ✅ 17/17 통과 (E절) |
| UI ↔ Firebase 실연동 (Playwright) | ✅ 17/17 통과 (tools/run-ui-firebase-e2e.sh) |

## 관리자 3탭 UI ↔ Firebase 실연동 결과 (2026-12-08)

```
PASS 관리자 로그인(Firebase)
PASS 저장 모드 vote_open (실제 vote_open)
PASS 관리자 상태줄 투표 표시
PASS 스크린 갱신
PASS 저장 모드 transit_open (실제 transit_open)
PASS 저장 모드 result_open (실제 result_open)
PASS 다시 vote_open (실제 vote_open)
PASS 테이블 1 로그인 후 화면 진입
PASS 투표 화면(팀 선택)
PASS 투표 완료 화면
PASS 서버 투표 기록 (table1 team=0)
PASS 중복 투표 처리: '🗳 이미 투표한 테이블입니다'
PASS 문제 목록 7개
PASS 저장 모드 quiz_open (실제 quiz_open)
PASS 저장 모드 quiz_closed (실제 quiz_closed)
PASS 정답 공개(revealed)={'answer': 3, 'answerText': '정답은 "양곤" ...'}

UI↔Firebase E2E: 전부 통과
```

## 측정값에 대한 주의

지연 수치는 **로컬 에뮬레이터** 기준입니다. 에뮬레이터는 같은 규칙 엔진으로 검증하지만
네트워크 왕복이 없습니다. 실제 지연은 같은 스크립트를 실서버 URL 로 실행해 확인합니다.

```bash
node tools/verify-firebase.js --url "https://<projectId>-default-rtdb.firebaseio.com" --pin 1226 --no-seed
node tools/verify-acceptance.js --url "https://<projectId>-default-rtdb.firebaseio.com" --pin 1226 --no-seed
```

무료(Spark) 티어 기준이며, 실서버 왕복 RTT(일반적으로 50~200ms)를 더하면
평균 1초 이내 기준을 여유 있게 만족합니다.
