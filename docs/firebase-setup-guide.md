# Firebase RTDB 셋업 가이드 (5분)

> 2026 송년회 노래자랑 QR 시스템 — Google Apps Script + 구글시트 → Firebase Realtime Database 이전
> 대상: 프로젝트 생성과 규칙 붙여넣기만 하는 담당자 (대표님)
> 소요 시간: 약 5분 · 비용: 무료(Spark) · 로그인: 불필요

왜 바꾸는가: 구 시트 백엔드는 관리자 버튼을 눌러도 화면 반영이 2~10초 늦게 붙고, 그 사이 참석자 화면이 예전 상태를 보여 "먹먹한" 결함이 있었습니다. RTDB 로 옮기면 쓰기가 즉시 반영되고, "테이블당 1표"와 "관리자 PIN"은 규칙이 서버에서 강제합니다.

---

## 0. 준비물

| 항목 | 값 |
|---|---|
| 규칙 파일 | `docs/firebase-rules.json` |
| 초기 데이터 | `docs/firebase-seed.json` (시드 생성기 산출물) |
| 테이블 비밀번호 목록 | `docs/table-passwords.txt` (표지 인쇄용) |
| 설정 파일 | `firebase-config.js` |
| 콘솔 | https://console.firebase.google.com |

---

## 1. Firebase 프로젝트 만들기 (2분)

1. https://console.firebase.google.com 접속 → **프로젝트 추가**
2. 프로젝트 이름: `songnight-qr` (임의, 나중에 변경 가능)
3. Google Analytics: **끄기** (무료 티어 유지에 불필요)
4. **프로젝트 만들기** 클릭

> ⚠️ 결제 카드를 물으라는 화면이 나오면 **건너뛰기** 하세요. Spark(무료) 플랜으로 충분합니다.

## 2. Realtime Database 만들기 (1분)

1. 왼쪽 메뉴 **빌드** → **Realtime Database** 선택
2. **데이터베이스 만들기** 클릭
3. 위치 선택 → 기본값(`us-central1`) 그대로 → 보안 규칙은 **테스트 모드**로 시작(다음 단계에서 바로 교체) → **완료**

> Firestore 는 필요 없습니다. 메뉴에 Realtime Database 이 보이지 않으면 빌드 화면에서 "데이터베이스" 항목의 + 아이콘을 눌러 목록을 펼치세요.

## 3. 보안 규칙 붙여넣기 (1분)

1. Realtime Database 화면 → 상단 **보안 규칙** 탭
2. `docs/firebase-rules.json` 파일 내용을 **전부 복사** (중괄호 `{ "rules": ... }` 포함)
3. 규칙 편집창에 붙여넣기 → **저장**

> 저장하면 화면에 "규칙이 업데이트되었습니다" 표시가 납니다.
> 규칙은 이미 확정되어 있으니 값만 바꾸지 마세요. (경고: 경고 표시가 있어도 규칙 자체는 정상입니다.)

## 4. 초기 데이터 가져오기 (30초)

1. Realtime Database 화면 → 오른쪽 위 **⋮** → **가져오기(Import JSON)**
2. `docs/firebase-seed.json` 선택 → **가져오기**

가져온 데이터 구성:

| 경로 | 내용 | 공개 여부 |
|---|---|---|
| `state/pub/data` | 모드·팀·문제 표시 상태 | 공개 읽기 |
| `secrets/adminPin` | 관리자 PIN 해시 | **비공개** |
| `secrets/tablePws/1~40` | 테이블 비밀번호 + 해시 | 관리자만 읽기 |
| `questions/q1~q7` | 퀴즈 문제 7개(정답 제외) | 공개 읽기 |
| `qanswers/q1~q7` | 정답 | 관리자만 읽기 |

> 가져오기는 콘솔 작업이라 규칙을 건너뜁니다. 그래서 시트에 있던 **비밀번호 평문**이 이 단계에서 RTDB 로 들어갑니다. 이후에는 읽기 규칙 때문에 클라이언트에서 못 읽습니다.

## 5. 연결값 채우기 (30초)

### 5-1. 백엔드 스위치 (한 곳만 고칩니다)

`config.js` 의 `BACKEND` 만 바꾸면 Firebase 모드로 전환됩니다.

```js
window.CONFIG = {
  API_URL: "https://script.google.com/macros/s/.../exec",
  BACKEND: "firebase"        // ← "appsscript"(기본값) → "firebase"
};
```

화면 코드(app.js)는 그대로 두면 됩니다. `call(action, params)` 계약이 같아서
전송 계층만 갈아 끼워집니다. 되돌릴 때도 이 한 줄만 바꾸면 됩니다.

### 5-2. Firebase 연결값

`firebase-config.js` 의 **3곳**만 고칩니다.

```js
window.SongNightConfig = {
  enabled: !!(window.CONFIG && window.CONFIG.BACKEND === 'firebase'),   // ← config.js 의 BACKEND 를 따라감
  baseUrl: "https://songnight-qr-default-rtdb.<region>.firebasedatabase.app",
  projectId: "songnight-qr",
  apiKey: "<Web API 키>",           // 프로젝트 설정 > 일반 > 웹 API 키
  salt: "songnight-2026-mn",        // ⚠️ 바꾸지 마세요 (아래 참고)
  ...
};
```

- `baseUrl`: RTDB 화면 상단의 URL 을 그대로 사용 (아래 형식)
  - 신규 콘솔: `https://<프로젝트ID>-default-rtdb.<region>.firebasedatabase.app`
  - 구버전: `https://<프로젝트ID>.firebaseio.com`
- `apiKey`: 비워두어도 동작합니다(규칙이 권한을 관리). 채워두면 요청에 붙습니다.
- `salt`: **행사 당일에는 절대 바꾸지 마세요.** 비밀번호 해시를 만들 때 쓰는 값이라 바꾸면 저장된 해시와 어긋나 모든 비밀번호가 깨집니다.
- ⚠️ `paths` 는 **규칙 파일(`docs/firebase-rules.json`)과 반드시 일치**해야 합니다.
  여기서 경로가 어긋나면 규칙이 적용되지 않은 경로로读写되어
  **팀 목록이 비고 항상 "대기"로 보이는** 증상이 납니다.
  `tools/verify-acceptance.js` 가 이 정합을 자동으로 검사합니다.

## 6. 5분 안에 동작 확인 (1분)

저장소에 그대로 두고 로컬에서 확인:

```bash
# 1) Firebase CLI 설치 (최초 1회)
npm i -g firebase-tools

# 2) 에뮬레이터 기동 + 검증 자동 실행 (규칙 그대로)
bash tools/run-local-verify.sh
# → 백엔드 42항목 + 인수인계 시나리오 67항목 검증

# 인수인계 시나리오만 따로 돌리기
node tools/verify-acceptance.js \
  --url "http://127.0.0.1:9100?ns=demo-songnight-minimax-default-rtdb" --pin 1226
```

기대 출력 마지막 줄: `전체 42항목 · 성공 42 · 실패 0` / `전체 67항목 · 성공 67 · 실패 0`

관리자 3탭 UI가 실제 Firebase 어댑터와 붙어서 도는지까지 확인하려면(관리자·스크린·폰 실제 구동):

```bash
bash tools/run-ui-firebase-e2e.sh
# → UI↔Firebase E2E: 전부 통과 (17항목)
```

> ⚠️ **네임스페이스 주의 (가장 큰 함정)**
> 에뮬레이터가 실제로 여는 네임스페이스는 `<프로젝트ID>-default-rtdb` 입니다.
> `?ns=` 에 프로젝트ID 를 그대로 넣으면 **규칙이 없는 다른 네임스페이스**가 열려
> 권한이 전혀 막히지 않은 상태가 됩니다(검증은 통과해 버리는 거짓 성공).
> 두 검증 스크립트는 시작할 때 규칙 적용 여부를 먼저 확인하고,
> 적용되지 않았으면 즉시 중단합니다.

실서버로 확인하려면:

```bash
node tools/verify-firebase.js --url "https://songnight-qr-default-rtdb.firebaseio.com" --pin 1226 --no-seed
node tools/verify-acceptance.js --url "https://songnight-qr-default-rtdb.firebaseio.com" --pin 1226 --no-seed
```

## 7. GitHub Pages 배포

```bash
git add -A && git commit -m "feat: Firebase RTDB 백엔드 이전"
git push
```

GitHub Pages 는 정적 사이트라 별도 빌드가 필요 없습니다. 배포 후 `https://park1004di.github.io/songnight-qr/?admin=1` 에서 관리자 로그인(PIN `1226`)이 되는지 확인하세요.

---

## 문제 해결

| 증상 | 원인 | 조치 |
|---|---|---|
| 모든 요청이 401 | 규칙이 안 붙었거나 URL 이 다른 프로젝트 | 3단계 다시 확인, `baseUrl` 재확인 |
| **팀 목록이 비고 항상 "대기"로 보임** | `firebase-config.js` 의 `paths` 가 규칙 파일과 어긋남 | `paths` 를 규칙에 맞게 수정 (검증 스크립트가 검사) |
| `Permission denied` on `/secrets` | 정상 (비공개) | 관리자 화면의 비밀번호 목록 기능으로만 확인 |
| 투표가 "이미 투표함"으로만 뜸 | 모드가 `vote` 가 아님 | 관리자 → 노래자랑 투표 열기 |
| 암호가 다르다고 함 | `salt` 불일치 | `firebase-config.js` 의 salt 와 시드 생성 salt 일치 확인 |
| 느리게 느껴짐 | 리전/네트워크 | 같은 리전의 DB 사용, 불필요한 폴링 줄이기 |
| 검증은 통과하는데 실제로는 막히지 않음 | 규칙 없는 네임스페이스에 접속 | `?ns=` 를 `<프로젝트ID>-default-rtdb` 로 맞춘다 (6단계 주의) |

## 되돌리기

`config.js` 의 `BACKEND: "firebase"` 를 `"appsscript"` 로 바꾸면 기존 Apps Script 모드로
즉시 되돌아갑니다(구글시트 데이터는 그대로 보존). 전환 당일에는 이 스위치만으로
롤백할 수 있게 하였습니다.
