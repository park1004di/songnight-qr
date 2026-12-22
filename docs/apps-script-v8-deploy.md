# Apps Script 백엔드 버전 안내 + 배포 절차

> 2026 송년회 QR 시스템 · 2026-12-11 기준
> **배포본: `docs/apps-script-backend.js` (파일 딱 하나 — 표기 `v18-tables`)** — `?action=version` 이 `v18-tables` 이면 반영 완료
> 　· ★ v18-tables: `tableLogin` 성공(QR 입장)·투표·퀴즈 답 제출 시 입장 테이블 번호를 서버에 기록 → `getState.joinedTables` · 관리자 '📱 QR로 입장한 테이블' 표시 · `clearJoined`(PIN) 으로 기록 지우기 · 초기화(시드) 시에도 정리
> 　  ★ 배포 순서: **사이트(프런트)는 이미 반영** → 서버만 붙여넣고 배포하면 바로 동작. 서버가 옛 버전이면 화면에 '—'로 안내만 뜨고 오류는 없음.
> v18-tables = v15-score + **결과 공개 개편** + **후원자 영상(엔딩 크레딧)** + **초청 공연 · 행운권 추첨**
> 　· ★ 초청 공연: `setGuests` (PIN) `{guests:[{group:"한글학교", song:"곡A"}]}` → getState 응답에 `guests:[{group,song}]` (항상 포함). 화면 표기는 `한글학교 - 곡A`.
> 　· ★ 행운권 추첨: `setPrizes` (PIN) `{prizes:[{name:"경품명", number:null}]}` · `setTickets` (PIN) `{tickets:[1,2,3,...]}` → getState 응답에 `prizes`·`tickets`.
> 　  `drawPrize` (PIN) `{index}` → 아직 안 쓰인 번호 중 무작위 1개(중복 없음) · `setPrizeWinner` (PIN) `{index, number}` → 번호 직접 입력(빈 값이면 해제).
> 　  ★ 경품이 수십 개여도 **전체를 한 번에** 내려준다 — getState 응답은 캐시 하나를 화면·폰·관리자가 공유하므로 서버 페이지 분할은 불가. **페이지 나눔(한 10개 + 이전/다음)은 화면 쪽**에서 한다.
> 　  ★ 초기화(seedDemo)해도 초대공연·경품·행운권 번호 목록은 유지된다.
> 　· ★ 점수 비노출: result·winner 모드의 getState 응답에 점수 필드가 아예 없다(final 은 rank·team·song 만). 가리는 게 아니라 '서버 응답에 없는 것'. 내부 계산은 관리자 전용 getJudge 미리보기에만 남는다.
> 　· ★ 공개는 3위까지 한 단계씩: 상태에 revealStep 이 생기고, 관리자가 '다음 순위 공개'를 누를 때마다 낮은 순위부터 한 칸씩 공개된다(팀수−2 단계). '대상 발표' 버튼으로 1위만.
> 　· ★ 후원자 영상(엔딩 크레딧): mode 'credits' 일 때만 `credits:{heading, title, items:[{name,detail}], end, loop, speed, startedAt}` 를 내려준다. 점수·상금 표는 절대 포함하지 않는다.
> 　  저장: 관리자 전용 `setCredits {heading, title, credits(원문), end, speed}` · 읽기: 관리자 전용 `getCredits`(원문 그대로 반환).
> 　  화면 모드: `setMode {mode:'credits', loop:true|false}` — loop=true 가 '후원자 영상(반복)'(무한), false 가 '마무리 화면'(1회·마지막 인사에서 멈춤). '대기 화면으로' 로 언제든 빠져나온다.
> 　  ★ 초기화(seedDemo)해도 후원자 명단은 지워지지 않는다. 해석기는 화면(credits-parse.js)과 서버가 같은 코드다.
> 　· selftest 16항목: 점수 투표 형식 · 공개 단계 · 점수 비노출 · 후원자 영상 · 초청 공연 · 행운권.
> v15-score = v14(현재 운영) + **가왕전 투표를 '테이블당 1팀 1표' → '팀마다 1~10점'으로 변경**
> 　· vote 는 `scores`(팀 수만큼 1~10 정수, 모든 팀 필수)만 받고, 옛 형식(`team` 하나)은 `old format` 으로 거부. 테이블당 1회·수정 불가는 그대로.
> 　· 집계: 팀별 평균 = 점수 합 ÷ 낸 테이블 수. 투표점수 = 평균 ÷ 10 × 투표 비율(만점 대비), 심사점수 = 심사 ÷ 100 × 심사 비율. 동점은 심사 높은 팀, 그래도 같으면 공동 순위.
> 　· 결과 공개(result·winner) 전에는 평균·점수 비공개(낸 테이블 번호만). `getState.voteKind = 'score10'` 으로 새 화면이 서버를 알아본다.
> 　· selftest 11항목(점수 투표 형식 점검 추가). 초기화(seedDemo)는 votes 시트 머리글을 `timestamp, table, scores` 로 새로 쓴다.
> 　· ★ 화면(app.js)은 `voteKind` 가 없으면(v14 이하 서버) 예전 1팀 1표 화면을 그대로 띄운다 → 서버·화면 반영 순서가 엇갈려도 투표가 깨지지 않는다.
> v14 = v13(현재 운영) + **퀴즈 받는 중 정답·해설 비공개**. 기능은 v13과 같고 이 한 가지만 다릅니다.
> v13 = ① **심사위원 점수 저장·비중(%)·결과 공개·우승자 계산**(setJudgeScores·getJudge)
> ★ **정답(answer·answerText) 자체는 퀴즈가 마감된 뒤에만 나갑니다.** 받는 중(quiz_open)에 정답이 나가 있으면
> 　 폰 40대의 네트워크 응답으로 정답을 먼저 볼 수 있어 베끼기 방지가 무의미해집니다. (answers 와 함께 적용)
> ② 그 위 v12 = 퀴즈 마감(정답 공개) 뒤에 **테이블별 답안**(`answers`)을 getState 로 내려준다 — 형식 `[{table: 3, answer: "양곤", ts: 1765...}]`
> 　　★ 답을 받는 중(quiz_open)에는 **항상 빈 배열**이다. getState 는 누구나 볼 수 있어서 받는 중에 내려주면 베낄 수 있다.
> 　　 객관식 `answer` 는 보기 번호(0부터) 숫자, 주관식은 글자 그대로 · 지금 출제된 문제의 제출분만 · 제출 순서(ts 오름차순)
> ② 그 위 v11-qedit = 관리자 화면에서 퀴즈 문제 추가·수정·삭제·순서 변경(saveQuestion·deleteQuestion·moveQuestion)
> ③ 그 위 v10-final = 투표 중 득표수 비공개(최종 결과에서만 공개) + 투표 완료 테이블 목록(`votedTables`, 관리자 미투표 표시용)
> ④ 상태 반영 5초(관리자가 "투표 열기" 를 눌러도 폰이 1분 기다리지 않음) ⑤ 투표 원장(sheet) 재확인(1표 규칙의 마지막 방어선)
> 추가 확인: `?action=selftest` → **데이터를 바꾸지 않고** 13항목 점검(시트·모드·팀·득표 일치·비밀번호 40개·문제 목록·PIN·**답안 공개 규칙**·캐시·락)
> **사용 금지: `docs/apps-script-backend-v8fast.js` (= v8-fast)** — 투표·정답 쓰기에 잠금이 없어 동시 제출 시 유실(tools/test-v9-concurrency.js 로 재현). **배포 금지**, 참고용으로만 보관
> **롤백: `docs/apps-script-backend-v7.js`** — 예전 버전(느림)

## 지금 운영 중인 버전이 정상인지 (실측 · 2026-12-09)

| 항목 | v7 (배포 전) | 현재 운영 중 (v11-qedit) |
|---|---|---|
| `getState` 왕복 | 평균 3015ms · 최대 3975ms | **평균 741ms · 중앙 745ms · 최소 600ms · 최대 1030ms** (12/09 재실측) |
| 같은 날 다른 시점 재실측 | — | 평균 778ms · 중앙 799ms · 최소 557ms · 최대 939ms (8회) |
| 요청당 시트 읽기 | 2~4회 | **0회** (기록용 쓰기만) |

| 항목 | 배포 전 | 배포 후(v13) |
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
5. 아래 주소로 확인 → `{"ok":true,"version":"v18-tables",...}` 이면 끝.
   https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec?action=version

붙여넣어도 **팀명·노래곡·출제 중 문제·빠른 정답 순위·테이블 비밀번호는 유지**됩니다.
v15 는 표 형식이 바뀌므로 배포 직후 관리자에서 **초기화(seedDemo)를 한 번** 해 주세요(남은 옛 1표 기록은 평균에서 빠지고 selftest 가 경고합니다).
문제가 생기면 `docs/apps-script-backend-v7.js` 로 같은 절차로 롤백하면 됩니다.

## 하루 사용 한도 (공식 표 기준) — 교체 이유

- 공식 할당량 표: https://developers.google.com/apps-script/guides/services/quotas
  - **Properties read/write: 50,000 / day (개인 계정) · 500,000 / day (Workspace)**
  - **CacheService 행은 표에 없음** → 캐시 읽기의 일일 한도는 문서화된 것이 아닙니다.
- 속성 읽기는 v13 기준 **요청당 0회**(캐시 1회) → 속성 한도에서는 자유입니다.
- **'하루 90분 / 6시간'은 웹앱 요청 한도가 아닙니다.** 공식 표에서 이 값의 행 이름은 `Triggers total runtime`(시간·이벤트 트리거로 도는 실행)입니다.
  우리 서버는 트리거가 아니라 웹앱(doGet) 요청으로만 돌고, 웹앱 요청의 일일 총 실행시간은 표에 수치가 없습니다.
  또 726ms 는 미얀마→Google 왕복 시간이라 서버가 실제로 계산한 시간은 이보다 훨씬 짧습니다
  (실서버 `?action=selftest` 의 `readMsAvg` = **65ms**).
  그래서 "개인 계정이면 불가능"·"56분 만에 소진" 같은 계산은 근거가 없습니다.
- **실제로 걸리는 부하 (실서버 실측 · 2026-12-09)**
  | 항목 | 실측/계산 | 문서화된 한도 | 여유 |
  |---|---|---|---|
  | Properties read/write | 3,000회/4시간 (캐시 5초 만료로 전역 재구축 2,880 + 쓰기 120) | 50,000/일(개인) · 500,000/일(Workspace) | **6% ✅** |
  | Script runtime | 건당 0.065초 | 6분/실행 | 0.02% ✅ |
  | 동시 실행 | 40대가 한꺼번에 호출 → 오류 0건 | 30/user | ✅ |
  - 실서버 40대 동시 부하: **160회 요청 · 성공 160 · 오류 0 · 할당량 초과 0건** · 지연 p50 740ms / p95 1014ms
  - 재현 도구: `node tools/load-test-live.js --phones 40` (읽기 전용, 상태 불변) · `node tools/apps-script-runtime-quota.js --server-ms 65`
- **정정 기록**: 이전 배포 안내에 "428%·56분 만에 한도 소진"·"개인 계정이면 행사 불가"를 적었으나,
  위 두 단계(트리거 한도 오인용 + 왕복 시간을 서버 소모로 계산)가 모두 잘못된 전제였습니다. 철회합니다.
- 참석자 폰 폴링은 **5초 + 0~1.5초**로 유지합니다. 대기 60초로 늦추면 '투표 열기'·'문제 출제' 후 폰이 최대 1분 늦게 바뀌고,
  퀴즈 '빠른 제출' 순위가 폴링 타이밍 운에 좌우됩니다.
- **계정 유형(개인/Workspace)은 알아 두면 좋지만 리허설을 막는 요소는 아닙니다.** 리허설(12/19)에서 40대로 실측하면 확정됩니다.

## v11-qedit(운영 중) 와 v13(배포본) 의 차이 — 정확한 목록

| | v11-qedit (운영 중) | v13 (배포본) |
|---|---|---|
| 읽기 경로 | 시트 0회 · **속성 0회 · 캐시 1회** | **동일** |
| 표 비밀번호 | 미등록 표 거부 + 동시 로그인 미러 병합 | **동일** |
| 관리자 쓰기 | 락 안에서 처리 (화면 재생성 순서 역전 방지) | **동일** |
| 화면 캐시 | SN_VIEW 1개 (**5초** 만료, 쓰기 직후 재생성) | **동일** |
| 투표 원장 재확인 | 있음 (1표 규칙의 마지막 방어선) | **동일** |
| 투표 중 득표수 | 안 내려줌 (최종 결과에서만 공개) | **동일** |
| 투표 완료 테이블 목록 | `votedTables` (관리자 미투표 표시용) | **동일** |
| 관리자 문제 편집 | 있음 (saveQuestion·deleteQuestion·moveQuestion · 최대 50문제) | **동일** |
| 테이블별 답안(`answers`) | **없음** | **있음** — 퀴즈 마감(정답 공개) 뒤에만 채워짐 · 받는 중엔 빈 배열 |
| `selftest` 액션 | 있음 (9항목, 데이터 무변경) | **있음 (13항목)** — '답안 공개 규칙' 항목 추가 |
| 배포 확인 문자열 | `v11-qedit` | `v14` (v13 + 받는 중 정답 비공개) |
| 심사위원 점수·결과 공개·우승자 | 없음 | 있음 — `setJudgeScores`·`getJudge` (관리자 PIN) |

> `stateVer` · 관리자 응답 `state` · `migrateLegacy` 는 **v8-fast 파일 전용**이며
> 배포본(v13)에는 없습니다. 스크린 폴링은 5초 그대로입니다.

## 검증

```
node tools/apps-script-harness.js       # 42/42 (getState 1회당 시트 0 · 속성 0 · 득표수 숨김 · votedTables)
node tools/test-apps-script-answers.js  # 30/30 (v12 답안: 마감 뒤에만 · ts 순 · 객관식 번호·주관식 글자)
node tools/test-apps-script-judge.js      # 71/71 (v15 점수 투표·평균·심사 합산·결과 공개·우승자·v14 회귀)
node tools/test-apps-script-noanswer-leak.js # 11/11 (받는 중 정답 answer·answerText 가 안 나감)
node tools/test-v9-concurrency.js       # 14/14 (동시 쓰기 · 표 비밀번호 · 득표수 숨김)
node tools/poll-quota-check.js          # 속성/캐시 읽기 한도 산출
node tools/apps-script-runtime-quota.js --server-ms 65   # 서버 실행시간 기준 부하 (트리거 한도 아님)
node tools/verify-live-hidden.js        # 27/27 실서버 (득표수 비공개 · 미투표 테이블)
node tools/load-test-live.js --phones 40                # 실서버 40대 동시 부하 (오류 0 확인)
python3 tests/ui_flow_test.py           # 47/47 실제 화면 흐름 (실백엔드 대상: node tools/apps-script-backend-server.js . 8951)
```
