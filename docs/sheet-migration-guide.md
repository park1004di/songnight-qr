# 구글시트 → Firebase RTDB 마이그레이션 가이드

> 2026 송년회 노래자랑 QR 시스템
> 기존 Apps Script + 구글시트 데이터를 RTDB 로 옮기는 절차. **시트는 삭제하지 않습니다** (되돌리기용).

---

## 1. 무엇이 어디로 옮겨지는가

| 기존 위치 (구글시트) | 내용 | 새 위치 (RTDB) | 공개 여부 |
|---|---|---|---|
| `state` 탭 `teams`/`songs` | 팀 이름 / 노래曲目 | `state/pub/data.teams[]` | 공개 |
| `state` 탭 `mode`/`closed` | 모드 / 마감 여부 | `state/pub/data.mode` / `.closed` | 공개 |
| `state` 탭 `question` | 출제 중인 문제 | `state/pub/data.question` | 공개 |
| `state` 탭 `highlightTeam` | 화면 강조 팀 | `state/pub/data.highlightTeam` | 공개 |
| `questions` 탭 (7문제) | 문제 + 정답 | `questions/q1~q7` (정답 제외) + `qanswers/q1~q7` (정답) | 문제 공개 / 정답 관리자 전용 |
| `tablepw` 탭 (40행) | 테이블 비밀번호 | `secrets/tablePws/{번호}` (`pw` + `h`) | 관리자만 읽기 |
| `state` 탭 `pin` | 관리자 PIN | `secrets/adminPin.h` (해시) | 비공개 |
| `votes` 탭 | 투표 기록 | `votes/{테이블번호}` | 공개 |
| `quiz` 탭 | 퀴즈 답 기록 | `quizans/{qid}/{테이블번호}` | 공개 |

시트에 없던 변화 2가지:

1. **비밀번호는 평문이 아니라 SHA-256 해시로 비교합니다.** 규칙은 해시를 계산할 수 없어서, 클라이언트가 `salt|문맥|비밀번호`를 해시해 보내면 규칙이 저장된 해시와 같은지 비교합니다. 평문은 관리자 전용 경로(`secrets/tablePws/{n}.pw`)에만 남겨 표지 인쇄용으로 둡니다.
2. **모드는 `vote`/`quiz`/`idle` + `closed` 플래그**로 분리했습니다. 기존 시트의 `vote_open`/`idle_closed` 문자열을 그대로 옮기지 않습니다.

---

## 2. 1단계 — 시트에서 데이터 꺼내기

1. 구글시트 열기 → 각 탭을 확인합니다.
   - `questions`: 7문제 (id / idx / type / text / options / answer / answerText)
   - `tablepw`: 40행 (테이블 번호 / 4자리 비밀번호)
   - `state`: 팀 목록 / 노래 목록 / PIN
2. **비밀번호만** JSON 으로 옮겨 `tools/table-pws.json` 으로 저장합니다. (다른 탭은 시드 생성기가 기본 데모값을 씁니다)

```json
{ "1": "1234", "2": "5678", "3": "9012" }
```

3. 문제를 시트와 동일하게 쓰려면 `tools/make-seed.js` 의 `QUESTIONS` 배열을 시트 내용으로 바꾸고 4단계를 다시 실행합니다.

## 3. 2단계 — 시드 생성

```bash
node tools/make-seed.js --pws tools/table-pws.json --pin 1226
```

산출물:

| 파일 | 용도 |
|---|---|
| `docs/firebase-seed.json` | RTDB Import JSON 용 |
| `docs/table-passwords.txt` | 테이블 표지 인쇄용 (`번호<TAB>비밀번호`) |

> `--salt` 를 바꾸지 마세요. 기본값 `songnight-2026-mn` 은 `firebase-config.js` 와 동일해야 합니다.

## 4. 3단계 — RTDB 로 가져오기

Firebase 콘솔 → Realtime Database → **⋮ → 가져오기(Import JSON)** → `docs/firebase-seed.json` 선택.

> 가져오기는 규칙을 건너뛰므로 관리자 PIN 해시와 테이블 비밀번호가 함께 들어갑니다. 이후 클라이언트에서는 읽을 수 없습니다.

## 5. 4단계 — 검증

```bash
# 로컬 에뮬레이터
firebase emulators:start --only database --project demo-songnight
node tools/verify-firebase.js --url "http://127.0.0.1:9001?ns=demo-songnight-default-rtdb"

# 실서버 (가져오기 완료 후)
node tools/verify-firebase.js --url "https://<실서버 URL>" --pin 1226 --no-seed
```

검증 항목(36개): 14개 액션 동작 / 권한 규칙 거부 / 40테이블 동시 투표 / 중복 투표 거부 / 빠른 정답 순위 / 읽기 지연 100회 측정.

## 6. 5단계 — 전환

1. `firebase-config.js`:
   ```js
   enabled: true,
   baseUrl: "https://<projectId>-default-rtdb.<region>.firebasedatabase.app",
   projectId: "<projectId>",
   apiKey: "<Web API 키>",
   salt: "songnight-2026-mn",   // 바꾸지 마세요
   ```
2. 관리자 화면(`?admin=1`)으로 로그인 → 노래자랑 투표 열기 → 참석자 QR(`?table=1`)에서 투표 → 화면 집계 반영 확인.
3. `git push` 후 GitHub Pages 확인.

## 7. 6단계 — 전환 당일 체크리스트

- [ ] 관리자 로그인(PIN) 동작
- [ ] 노래자랑 투표 열기 → 참석자 투표 → 스크린 집계 반영
- [ ] 같은 테이블 재투표 시 "이미 투표" 표시
- [ ] 다른 테이블 비밀번호로 투표 시도 시 거부
- [ ] 퀴즈 출제 → 빠른 정답 순위 표시 → 정답 공개
- [ ] 테이블 표지 인쇄 (`docs/table-passwords.txt`)

---

## 되돌리기 (전환 당일 장애 시)

`firebase-config.js` 의 `enabled: false` → 기존 Apps Script 모드로 즉시 복귀. 구 시트 데이터는 삭제하지 않았으므로 그대로 동작합니다.

## 관리자 PIN 변경 방법

PIN 은 RTDB 에 해시로 저장되어 있어 화면에서 직접 수정이 되지 않습니다. 두 가지 방법 중 하나를 씁니다.

- **임시(가장 빠름)**: 시드 생성기를 새 PIN 으로 다시 돌려 `secrets/adminPin` 만 콘솔에서 Import 하면 됩니다.
  ```bash
  node tools/make-seed.js --pin 4821 --out docs/firebase-seed-pin-only.json
  ```
  (이 경우 `secrets/adminPin.h` 값만 콘솔에 직접 입력하세요.)
- **정식**: 규칙에 이미 "현재 PIN 해시를 알고 있으면 교체 가능" 경로를 넣어 두었습니다(`secrets/adminPin` 의 `oldH` 검증). 관리자 화면에서 PIN 변경 기능이 붙으면 그 경로를 사용합니다.

> PIN 해시는 4자리라 사실상 역추적 가능하므로, 행사 종료 후에는 PIN 을 변경하고 RTDB 접근 권한도 정리하는 것을 권장합니다.

## 테이블 비밀번호 변경 방법

`secrets/tablePws/{번호}.pw` 와 `.h` 를 함께 교체해야 합니다(규칙이 `h` 를 비교하므로 둘이 어긋나면 해당 테이블은 로그인이 안 됩니다).

```bash
node tools/make-seed.js --pws tools/table-pws.json   # 시트 평문 기준으로 재생성
```

## 알려진 제약 / 다음 버전에서 볼 것

- PIN·비밀번호는 4자리라 온라인 추측이 이론적으로 가능합니다(기존 시트 백엔드와 동일한 수준). 시도 횟수 제한은 없으므로 행사 당일 인터넷 노출을 최소화하고, 종료 후 PIN 을 변경하세요.
- 규칙은 서버가 아니라 **규칙 엔진**이 강제합니다. 앱 서버를 두지 않는 구조(무료 티어 유지)라, 규칙 표현식을 바꾸려면 반드시 `node tools/verify-firebase.js` 를 다시 돌리세요.
- 화면용 실시간 갱신은 현재 6초 폴링입니다. 나중에 RTDB 실시간 리스너로 바꾸면 지연은 더 줄어듭니다.
