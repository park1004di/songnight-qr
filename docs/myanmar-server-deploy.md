# 고투미얀마 서버 배포 안내 (Node)

고투미얀마(미얀마 국내) 서버 **하나**에서 앱(참석자 폰·스크린·관리자)과
투표·퀴즈 데이터를 모두 처리하는 방법입니다. 구글·깃허브를 경유하지 않습니다.

## 1) 묶음 만들기(저장소에서)

```bash
tools/pack-myanmar-server.sh     # → dist/myanmar-server/ (server.js · backend.js · app.html)
```

## 2) 서버에 올리기

`dist/myanmar-server/` 폴더를 서버에 업로드(예: `/home/songnight-qr`)하고 실행합니다.

```bash
cd /home/songnight-qr
node server.js                    # 기본 8787 포트
PORT=80 node server.js            # 포트 지정(nginx 등 다른 포트를 쓰면 지정)
```

- Node 18 이상이 필요합니다(`node -v` 로 확인).
- 계속 켜두려면 systemd/pm2 를 씁니다(예시):
  ```ini
  # /etc/systemd/system/songnight.service
  [Unit]
  Description=Songnight QR
  After=network.target
  [Service]
  WorkingDirectory=/home/songnight-qr
  ExecStart=/usr/bin/node server.js
  Environment=PORT=8080
  Restart=always
  [Install]
  WantedBy=multi-user.target
  ```
  ```bash
  sudo systemctl enable --now songnight
  ```

## 3) 테이블 비밀번호

처음 실행하면 **빈 비밀번호 상태**이므로 아래 중 하나로 채웁니다(한 번만).

| 방법 | 방법 |
|---|---|
| 자동(권장) | 실행 중인 앱스크립트 서버에서 내려받기(관리자 PIN 필요). 기본 동작 |
| 파일 | `SN_PWS=/path/table-passwords.txt node server.js` (형식: `1\t8836`) |
| 테스트 | `SN_SEED_MOCK_PWS=1 node server.js` (모의 서버용 공식 비밀번호) |

확인: 브라우저에서 `http://<서버주소>:8787/api?action=listTablePws&pin=1226` 을 열면 40개가 나옵니다.
**값이 `8836` 처럼 비밀번호 4자리만 보여야 정상입니다.** `1,8836` 처럼 번호와 붙어 보이면
이전 버그로 저장된 상태이니 서버를 최신 묶음으로 다시 올리고 `data/state.json` 을 지운 뒤 재실행하세요.

## 4) 주소

| 용도 | 주소 |
|---|---|
| 참가자(QR) | `http://<서버주소>/?table=1&pw=####` |
| 스크린 | `http://<서버주소>/?screen=auto` |
| 관리자 | `http://<서버주소>/?admin=1` |
| API 확인 | `http://<서버주소>/api?action=version` |
| 상태 확인 | `http://<서버주소>/healthz` |

- 앱의 API 주소는 접속한 도메인에 맞춰 서버가 자동으로 넣습니다(`__SN_API__` 자리).
- 도메인이 있으면 nginx/caddy 를 앞에 두어 **HTTPS** 로 쓰는 것을 권합니다
  (QR 스캔 → 주소가 https 로 시작하면 브라우저가 안전하게 처리).

## 5) QR 인쇄본 다시 만들기

```bash
python3 tools/make-table-qr.py \
  --pws docs/table-passwords.txt \
  --base "http://<서버주소>/" \
  --outdir /tmp/opencode/qr_gotomyanmar
```

→ `/tmp/opencode/qr_gotomyanmar/테이블별QR-1~40.pdf` (A4 4장) 인쇄.

## 6) 데이터

- `data/state.json` 하나가 전부입니다(투표·문제·결과·경품·크레딧·비밀번호).
  - **백업**: 행사 전에 `data/state.json` 을 복사해 두세요.
  - 서버가 바뀌면(사양이 바뀌면) 이 파일만 옮기면 됩니다.
- 기존 앱스크립트 서버의 데이터(예: 지금 저장된 팀·문제·점수 문서)를 옮겨오려면
  관리자 화면의 팀/문제 편집으로 옮기거나, `data/state.json` 을 직접 복사하면 됩니다.

## 7) 행사 뒤 정리

```bash
sudo systemctl disable --now songnight
rm -rf /home/songnight-qr      # 폴더 하나만 지우면 끝
```

기존 앱스크립트 서버는 그대로 두면 다시 돌아갈 수 있습니다(전환이므로 동시에 두지 마세요).

## 8) 자주 있는 문제

| 증상 | 확인할 것 |
|---|---|
| 화면은 뜨는데 "연결을 기다리는 중" | `/api?action=version` 이 열리는지(=서버가 살아 있는지) |
| 참가자 폰에서 표 번호가 안 먹힘 | `data/state.json` 에 표 비밀번호 40개가 있는지(`/api?action=listTablePws&pin=1226`) |
| 뭐가 꼬인 것 같음 | `node server.js` 를 직접 실행하면 오류가 화면에 찍힌다 |

## 참고: 이 서버는 무엇을|How it works

- 백엔드 로직은 Apps Script 원본(`backend.js`)을 **그대로** 쓰고,
  Apps Script 서비스(속성·시트·락·캐시)만 로컬 JSON 저장소로 바꿔 붙였습니다.
  → 화면·투표·퀴즈 동작이 앱스크립트 서버와 같습니다.
- 검증: `python3 tests/myanmar_server_test.py` (24항목) — 투표·중복 차단·입장 기록·
  문제·정답 공개·팀·초청공연·경품 추첨·크레딧·점수 비노출·**재시작 후 데이터 유지**까지 확인.
