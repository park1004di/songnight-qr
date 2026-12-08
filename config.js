/* 백엔드 전환 스위치는 여기 한 곳에서 한다.
   BACKEND: 'appsscript' (기존 Apps Script, 기본값) | 'firebase' (Firebase RTDB)
   'firebase' 로 바꾸면 firebase-config.js 의 설정(경로·salt·URL)을 그대로 쓰고,
   화면 코드는 손대지 않는다 — call(action, params) 계약이 같으므로 갈아 끼워진다. */
window.CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec",
  BACKEND: "appsscript"
};
