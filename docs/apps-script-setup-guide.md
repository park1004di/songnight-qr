# Apps Script 연결 가이드 (5분)
1. https://sheets.new 로 새 구글시트 생성 → 이름: "2026송년회QR데이터"
2. 확장 프로그램 > Apps Script 클릭
3. 기본 코드 삭제 → docs/apps-script-backend.js 내용 전체 붙여넣기 → 저장
4. 배포 > 새 배포 > 유형 "웹앱" > "실행 대상: 나" / "액세스 권한: 모든 사용자" → 배포
5. 표시된 웹앱 URL(https://script.google.com/macros/s/.../exec) 복사
6. 이 대화에 URL을 알려주면 config.js에 반영해 재배포
