고투미얀마(미얀마 국내) 서버에 올릴 '송년회 QR 앱' 묶음
=====================================================
폴더 하나(songnight-qr/)만 올리면 끝입니다. 행사 뒤에는 그 폴더만 지우면 됩니다.

1) 올릴 파일 (이 폴더 그대로)
   index.php   ← 앱을 내보내는 작은 스크립트
   app.html    ← 앱 전체(설정·화면·스크립트·대기 그림이 전부 들어 있음)
   api.php     ← 백엔드(구글 Apps Script) 연결 프록시

2) 서버 설정
   - PHP 지원이 되는 호스팅이면 위 3개 파일만 업로드하면 됩니다(권장).
   - nginx/VPS 면: 정적 서버 + 리버스 프록시 설정이 필요합니다.
       location /songnight-qr/api { proxy_pass https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec; }
     그리고 index.php 대신 app.html 을 그대로 서빙하되, app.html 안의 __SN_API__ 를
     'https://<도메인>/songnight-qr/api' 로 바꾼 파일을 씁니다.

3) 확인
   - https://<도메인>/songnight-qr/api?action=version  → {"ok":true,"version":...}
   - https://<도메인>/songnight-qr/?table=1&pw=####     → 참가자 폰 화면
   - 같은 주소에 ?screen=auto (스크린), ?admin=1 (관리자)

4) QR 인쇄본
   - python3 tools/make-table-qr.py --pws docs/table-passwords.txt --base "https://<도메인>/songnight-qr/" --outdir ...
   - 앱스크립트 주소로 뽑은 QR 과 '미얀마 서버 주소' QR 을 함께 쓰면(한 테이블에 2개),
     어느 한쪽이 막혀도 다른 쪽으로 들어갈 수 있습니다.

5) 행사 후 정리
   - songnight-qr/ 폴더 삭제(그리고 백엔드는 Apps Script 그대로 사용)면 끝입니다.
