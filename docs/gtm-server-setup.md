# 고투미얀마 서버로 행사 운영하기 (구글·깃허브 없이)

주소: https://songnight.gotomyanmar.com/  (테이블 ?table=N&pw=XXXX · 스크린 ?screen=auto · 관리자 ?admin=1, PIN 동일)

## 설치 (대표님, 약 5분)
1. WinSCP 로 `songnight-gtm.zip` 을 서버 `/root` 에 올린다.
2. `ssh root@180.70.116.140` 접속 후 세 줄을 붙여넣는다.
```
mkdir -p /opt/songnight && cd /opt/songnight
unzip -o /root/songnight-gtm.zip
bash setup.sh
```
3. 마지막에 `{"ok":true,"version":"v19-onephone",...}` 가 나오면 끝. 브라우저로 https://songnight.gotomyanmar.com/?admin=1 확인.

setup.sh 가 하는 일: pm2 `songnight`(포트 8095)로 서버 시작, Caddyfile 맨 끝에 `songnight.gotomyanmar.com` 한 덩어리 추가(검사 실패 시 자동 원복). 기존 gotomyanmar-prod(8080)·기존 Caddy 줄은 건드리지 않는다.

## 데이터
- `/opt/songnight/data/data.json` 한 파일(30초마다 저장, 매시간 `data/backup/` 에 사본).
- 처음 시작할 때 seed.json(2026-12-23 구글 운영 서버의 비밀번호·팀·문제·초청공연·경품·후원 목록)으로 채운다.
- 구글 서버와 데이터가 따로다. 행사 전 어느 쪽을 쓸지 하나로 정하고, 그쪽 관리자 화면에서만 수정한다.
- 화면 코드를 고쳐 다시 올릴 때도 같은 세 줄(데이터 파일은 zip 에 없으므로 유지된다).

## 행사 뒤 정리
```
bash /opt/songnight/remove.sh && rm -rf /opt/songnight
```

## 만들기 (개발)
`python3 tools/build-gtm-server.py` → /tmp/opencode/songnight-gtm.zip (gtm-server/seed.json 필요)
QR: `python3 tools/make-table-qr.py --pws pws.json --base https://songnight.gotomyanmar.com/`
