# 스크린(B) ↔ 관리자(A) 모드 계약 (v2 · 2026-12-09)

> 대표님 확정 흐름: **모든 곡을 다 듣고 나서 → 투표 → 마감 → 최종 결과**
> ("노래자랑 투표로 갑자기 넘어가는" 문제의 근본 원인은 이 문서의 v1 규칙이었습니다)

## 0. v1 → v2 바뀐 것 (왜 갑자기 투표가 열렸나)

| | v1 (잘못됨) | v2 (지금) |
|---|---|---|
| [🎤 노래자랑] 버튼 | `mode=vote, open=true` → **투표까지 열림** | `mode=songmain` → **화면만** 교체, 투표는 닫힘 |
| [🎤 마감·집계] | 없음(토글로 겸함) | `mode=vote, open=false` |
| 퀴즈 뒤 [복귀] | `mode=vote, open=true` → **투표가 갑자기 열림** | `mode=songmain` → 투표 닫힌 채로 복귀 |
| 투표가 열리는 순간 | 화면 전환과 동시 | **[🗳 투표 열기]를 눌렀을 때만** (한 방향 지정) |

`setMode` 은 서버에서 **어떤 모드 문자열이든** 받습니다(`<mode>_open` / `<mode>_closed` 로 저장).
즉 화면 종류를 늘리는 데 서버 배포가 필요 없습니다 — **2026-12-09 실서버에서 `songmain`·`quizmain` 수신 확인 완료**.

## 1. 상태(mode) 한 표

`getState` 의 `mode` + `closed` 가 화면을 정합니다. `?screen=auto` 는 이 표를 그대로 따릅니다.

| mode | closed | 스크린(B) 화면 | 참석자 폰(C) |
|---|---|---|---|
| `idle` | true/false | **대기 안내** (2026 송년의 밤) | "운영진이 준비 중입니다" |
| `songmain` | true | **노래자랑 메인** — 출연 팀·노래 목록 + 지금 무대 강조 | "노래자랑이 곧 시작됩니다" |
| `quizmain` | true | **퀴즈 메인** — 도전! 퀴즈 안내 | "퀴즈가 곧 시작됩니다" |
| `vote` | **false** | 노래자랑 투표(팀 이름만, **득표수 비공개**) | 팀 선택 → 투표 |
| `vote` | **true** | 투표 마감 · 집계 안내 | "투표가 마감되었습니다" |
| `quiz` | **false** | 퀴즈 문제 화면 | 문제 풀이 |
| `quiz` | **true** | 정답 공개 화면 | "답 입력이 마감되었습니다" |
| `transit` | — | 준비영상(전환) 화면 | 대기 안내 |
| `result` | — | **최종 결과** — 득표수·심사 합산 순위표(`final`) 공개 | "결과 발표 중" |
| `winner` | — | **우승자(가왕) 화면** — 1위 이름·곡·부상(`prize`), 공동 1위면 모두 | "결과 발표 중" |

### 후원자 영상 · 엔딩 크레딧 (서버 v16-credits)
- `setMode {mode:'credits', open, loop}` — loop=true 반복(식사 시간), false 마무리(1회 후 마지막 인사 정지). 누를 때마다 `startedAt`(ms) 새로.
- `getState` mode 'credits' 일 때만 `credits:{heading,title,items:[{name,detail}],end,loop,speed,startedAt}`. 스크린은 startedAt 기준으로 위치를 계산(여러 스크린 동기, 폴링해도 재시작 없음).
- `setCredits {pin,heading,title,credits(원문),end,speed}` / `getCredits {pin}` → 원문. 해석은 `credits-parse.js`(서버 파일 끝에 같은 코드 포함). seedDemo 로 지워지지 않음.
- 옛 서버(getCredits 가 `{ok:true,mode:'ready'}`)면 관리자에 '서버 업데이트 필요', 스크린은 기본 29곳.

### 가왕전 점수 투표 (서버 v15-score)
- 테이블: `vote {table, pw, scores:"s1|s2|..|sN"}` — 팀 수 N 만큼 1~10 정수, 모든 팀 필수. JSON 배열 글자도 받음. 오류: `bad scores`(개수·범위·빈 칸), `old format`(team 하나만 보냄), `already voted`(이미 냄 — 수정 불가), `closed`, `auth`.
- `getState.voteKind = 'score10'`. 화면은 이 값이 있을 때만 점수 입력 화면을 띄우고, 없으면 예전 1팀 1표 화면.
- `result`/`winner` 에서 `votes` = 팀별 평균(소수 둘째 자리), `final[i]` = `{i,team,song,avg,voters,votePts,judge,judgePts,total,rank}`. 투표점수 = 평균 ÷ 10 × 투표비율(점수 낸 테이블 0이면 0).
- 시트 votes: `timestamp, table, scores("8|7|9|6|10")`.

### 심사위원 점수 합산 (서버 v13, v15 에서 투표점수 계산만 바뀜)
- 관리자: `setJudgeScores {pin, scores:[0~100|'' ×팀수], voteWeight:0~100 정수, prize}` (부분 저장 가능), `getJudge {pin}` → `{judge:{scores,weights:{vote,judge},prize}, preview}` — preview(미리 계산)는 투표가 열려 있지 않을 때만.
- `getState` 는 `mode` 가 `result`/`winner` 일 때만 `final:[{i,team,song,votes,votePts,judge,judgePts,total,rank}]`, `weights`, `prize` 를 담는다. 그 밖의 모드에선 필드 자체가 없다.
- 계산: 투표점수 = 득표 ÷ 최다 득표 × 투표비율(표 0이면 0), 심사점수 = 심사 ÷ 100 × (100-투표비율), 합계 100점. 각 값 소수 첫째 자리 반올림. 동점이면 심사점수 높은 팀 우선, 그래도 같으면 공동 순위(다음 순위는 건너뜀). 심사 빈 칸은 0점.
- 초기화(seedDemo) 때 심사 점수 비움·비율 50·부상 기본값, setTeams 로 팀 수가 바뀌면 길이 맞춤.

> `songmain` / `quizmain` 에서는 **투표·퀴즈 제출 API 가 전부 거부**됩니다(`error: 'closed'`).
> 실서버 확인: `songmain` 중 vote → `closed`, `quizmain` 중 quizAnswer → `closed`.

## 2. 관리자 버튼 → 호출 (모두 한 방향 지정, 토글 아님)

| 관리자 버튼 | 호출 | 결과 |
|---|---|---|
| [📺 노래자랑 메인화면] | `setMode {mode:'songmain', open:false}` | 스크린=노래자랑 메인, 투표 닫힘 |
| [📺 퀴즈 메인화면] | `setMode {mode:'quizmain', open:false}` | 스크린=퀴즈 메인, 투표 닫힘 |
| 팀 카드 클릭 | `highlight {team}` | 스크린 "지금 무대" 강조 (득표와 무관) |
| [🗳 투표 열기] | `setMode {mode:'vote', open:true}` | **투표 개시** — 폰에 투표 화면, 득표수는 숨김 |
| [🗳 투표 마감하기] | `setMode {mode:'vote', open:false}` | 투표 마감, 집계 대기 |
| [❓ 문제 출제] | `askQuestion {qid}` | 모드 `quiz` (열림) |
| [✔ 정답 공개 · 마감] | `setMode {mode:'quiz', open:false}` | 정답 공개, 제출 마감 |
| [↩ 노래자랑 메인으로] | `setMode {mode:'songmain', open:false}` | **투표 열지 않고** 노래자랑 메인으로 |
| [🎬 준비영상] | `setMode {mode:'transit', open:true}` | 준비영상 송출 |
| [🏆 최종 결과] | `setMode {mode:'result', open:true}` | 득표수 공개 |
| [⏸ 전체 대기] | `setMode {mode:'idle', open:false}` | 대기화면 송출 |

**토글 금지** — 같은 버튼을 두 번 눌러 상태를 뒤집지 않습니다. 닫으려면 그 상태에 대응하는
별도 버튼(마감·대기)을 누릅니다.

## 3. 당일 운영 순서 (확정)

```
노래자랑 메인 띄움 → 팀 카드(지금 무대 강조) → 곡마다 강조 전환
        ↘ 중간 퀴즈: [퀴즈 메인화면] → [문제 출제] → [정답 공개] → [↩ 노래자랑 메인으로]
모든 곡 종료 → [🗳 투표 열기] → (폰 투표, 득표수는 화면에 안 보임)
             → [🗳 투표 마감하기] → [🏆 최종 결과] → 시상
```

- 투표는 **모든 곡이 끝난 뒤에만** 열립니다. 공연 중에는 어떤 경로로도 투표가 열리지 않습니다.
- 관리자 화면에는 **아직 투표하지 않은 테이블 번호**가 표시됩니다(서버 `votedTables` 필요).

## 4. 득표수 비공개 규칙

- 투표 중: 폰·스크린·관리자 어디에서도 팀별 득표수가 보이지 않습니다.
  서버가 `votes` 를 내리지 않고(`result` 모드에서만 내려줌) + 화면도 가립니다.
- 미투표 테이블 목록은 관리자 화면에만, **테이블 번호로** 표시합니다.
- 득표수는 **최종 결과 화면**에서만 공개됩니다.

## 5. 반영 시간

- 스크린 폴링 2초 · 캐시(`SN_VIEW`) 기준 응답 0.7초 → **관리자 조작 → 스크린 반영 최대 약 3초**
- 참석자 폰 폴링 5초(+0~1.5초 흔들기) → 폰 반영 최대 약 7초
- 캐시 TTL 5초 → 다른 인스턴스에서 만든 상태도 최대 5초 뒤 반영

## 6. v15-reveal — 결과 공개 단계 (2026-12-11 추가)

- `getState` 는 `result`/`winner` 모드에서도 **점수 필드를 아예 내리지 않는다.**
  `final` 항목은 `rank`·`team`·`song` 세 칸뿐이고, `votes`(팀별 평균)·`weights`·`votePts`·`judgePts`·`total`·`avg`·`voters` 는 응답에 없다.
  (가리는 게 아니라 '서버 응답에 없는 것' — 개발자도구로도 안 보인다.)
- 공개는 **3위까지 한 단계씩**: 상태에 `revealStep` 이 있고, 관리자가 [다음 순위 공개]를 누를 때마다 낮은 순위부터 한 칸씩 공개된다.
  `getState.reveal = {step, teams, revealCount, remaining, targetReady, last}` 로 진행 상황을 내려준다.
- [🏆 결과 공개] → 공개 0단계(화면에는 아무것도 안 뜬다). [▶ 다음 순위 공개] 를 6팀이면 4번(6등→5등→4등→3등).
- [👑 대상 발표] → `winner` 모드. **1위 팀만** 내려준다(2위 이름도 응답에 없다). 3위까지 공개하기 전에는 버튼이 막힌다.

| 관리자 버튼 | 호출 | 결과 |
|---|---|---|
| [🏆 결과 공개] | `setMode {mode:'result', open:true}` | 공개 0단계부터 시작 |
| [▶ 다음 순위 공개] | `revealNext` | 낮은 순위부터 한 칸씩 공개 |
| [👑 대상 발표] | `setMode {mode:'winner', open:true}` | 1위(대상) 화면 |

## 7. 마무리(후원 크레딧) 화면 — credits (2026-12-11 추가)

**내려받는 형식** — `getState` 가 `mode='credits'` 일 때만 아래를 담는다. 다른 모드에서는 `credits` 자체가 없다.

```
credits: {
  heading: '2026 미얀마 한인회 송분의 밤',   // 원문 첫 줄 '[...]' 의 괄호 안
  title:   '❤️함께해주시는 분들❤️',          // 원문의 하트 줄
  items: [ {name:'한인회 서원호 회장', detail:'대한항공 서울 왕복 티켓 1매'}, ... ],
  end:     '올해 한 해 수고 많으셨습니다. 감사합니다.',
  loop:    false
}
```

- `items` 는 항상 `name`·`detail` 두 칸. 순서는 원문 그대로(영화 크레딧 스타일, 번호는 표시에서 제거).
- **점수·상금 표는 이 응답에 절대 들어가지 않는다.**
- `heading`·`title` 은 원문에서 뽑되, 관리자가 따로 저장한 칸이 있으면 그 값이 우선한다.

**파싱 규칙** — 서버에 `docs/parse-credits.js`(클과장 제공 ES5)를 '한 글자도 그대로' 넣었다.
관리자 미리보기도 **같은 함수**를 써야 미리보기와 스크린이 어긋나지 않는다.
  · `1\.` 처럼 채팅 복사로 붙은 역슬래시(`\`)는 제거 · 번호가 있는 줄 = 새 항목 · 번호 없는 줄은 앞 항목에 이어붙임(들여쓴 줄)
  · 구분자: 한쪽만 띄운 `-` · `:` · 숫자 앞 `-` (이름 안의 `-` 는 안 잘린다) · 없으면 직함 뒤 · 끝의 금액

**관리자 API** (둘 다 PIN 필요)

| 호출 | 넣는 값 | 받는 값 |
|---|---|---|
| `setCredits` | `{heading, title, credits(원문), end}` | `{ok, saved, credits, count}` |
| `getCredits` | — | `{ok, credits(원문 그대로), heading, title, end, loop, parsed}` |

**모드** — `setMode {mode:'credits', open:true, loop:true|false}`

| 관리자 버튼 | 호출 | 결과 |
|---|---|---|
| [🎬 후원자 영상(반복)] | `setMode {mode:'credits', open:true, loop:true}` | 무한 반복(식사 중 틀어두기) |
| [🎬 마무리 화면] | `setMode {mode:'credits', open:true, loop:false}` | 한 번 올라가고 마지막 인사에서 멈춤 |
| [⏸ 대기 화면으로] | `setMode {mode:'idle', open:false}` | 언제든 빠져나옴 |

`loop` 은 서버에 저장되어 `credits.loop` 로 내려온다. 화면이 5초마다 상태를 받아도 내용이 같으면 스크롤을 처음부터 다시 시작하지 않는다.
