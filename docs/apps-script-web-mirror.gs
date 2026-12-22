/**
 * 미얀마용 '화면 미러' — Apps Script 가 앱(참석자 폰·스크린·관리자)을 직접 서빙한다.
 * 2026 미얀마 한인회 송년회 QR 참여 시스템
 *
 * 왜 필요한가
 *   - 미얀마 통신망에서 github.io 가 막히면, 인쇄된 QR 의 주소가 그대로 죽는다.
 *   - script.google.com 은 미얀마(모바일 데이터·VPN 해제)에서 정상 동작이므로,
 *     여기서 앱을 띄우면 주소만 바꿔서 다시 쓸 수 있다.
 *
 * 원리
 *   - 앱 본체는 저장소에 미리 만들어 둔 '단일 HTML' 한 파일(dist/songnight-single.html).
 *     이 스크립트가 GitHub 에서 그 파일을 받아(서버 쪽에서 가져오므로 참가자폰은
 *     github.io 를 만지지 않는다) 그대로 돌려준다.
 *   - 주소 매개변수(?table=1&pw=1234 / ?screen=auto / ?admin=1)는 __SN_QS__ 자리에
 *     넣어 전달한다.
 *   - 백엔드(데이터 저장·API)는 지금 쓰는 Apps Script 그대로 두므로,
 *     앱 안의 API 주소는 바꿀 필요가 없다.
 *
 * 설치(대표님 작업 — 딱 3단계)
 *   1) script.google.com → 새 프로젝트(songnight-web) 만들기
 *   2) Code.gs 에 이 파일 내용 통째로 붙여넣기 → 저장
 *   3) Deploy → New deployment → type: Web app
 *        · Execute as: Me
 *        · Who has access: Anyone
 *      → 배포 주소(https://script.google.com/macros/s/…/exec)가 '새 QR 주소'가 된다
 *
 * 확인
 *   새 주소에 ?action=version 을 붙이면 {"ok":true,"version":"…"} 가 떠야 한다
 *   (현재 앱 화면은 ?table=1&pw=#### 로 열면 참가자 폰 화면이 바로 나온다)
 */

var MIRROR_OWNER = 'park1004di';
var MIRROR_REPO = 'songnight-qr';
var MIRROR_REF = 'main';
var MIRROR_FILE = 'dist/songnight-single.html';

/* 앱 원본을 가져올 주소들(앞에서부터 시도 — 하나라도 되면 그걸 쓴다) */
var MIRROR_SOURCES = [
  'https://raw.githubusercontent.com/park1004di/songnight-qr/main/dist/songnight-single.html',
  'https://cdn.jsdelivr.net/gh/park1004di/songnight-qr@main/dist/songnight-single.html',
  'https://github.com/park1004di/songnight-qr/raw/main/dist/songnight-single.html'
];

/* 앱에 넘겨줄 쿼리 키 (그 밖은 무시) */
var MIRROR_KEYS = ['table', 'pw', 'screen', 'admin'];

/* 에러 화면에도 나오는 백엔드 주소(확인용) */
var BACKEND_HINT = 'https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec';

function doGet(e) {
  var p = (e && e.parameter) || {};
  var html;
  try {
    html = mirrorHtml(p);
  } catch (err) {
    html = errorHtml(err);
  }
  return HtmlService.createHtmlOutput(html)
    .setTitle('2026 미얀마 한인회 송년회')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

function mirrorHtml(p) {
  var html = null;
  var errs = [];
  for (var i = 0; i < MIRROR_SOURCES.length; i++) {
    var url = MIRROR_SOURCES[i];
    try {
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
      if (res.getResponseCode() !== 200) {
        errs.push(url + ' → HTTP ' + res.getResponseCode());
        continue;
      }
      var body = res.getContentText();
      if (!body || body.indexOf('__SN_QS__') < 0) {
        errs.push(url + ' → 형식 다름');
        continue;
      }
      html = body;
      break;
    } catch (e) {
      errs.push(url + ' → ' + ((e && e.message) || e));
    }
  }
  if (html === null) {
    throw new Error('앱 원본을 가져오지 못했습니다: ' + errs.join(' | '));
  }
  var parts = [];
  for (var i2 = 0; i2 < MIRROR_KEYS.length; i2++) {
    var k = MIRROR_KEYS[i2];
    var v = p[k];
    if (v !== undefined && v !== null && String(v) !== '') {
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
    }
  }
  var qs = parts.length ? ('?' + parts.join('&')) : '';
  return html.split('__SN_QS__').join(qs.replace(/"/g, '&quot;'));
}

function errorHtml(err) {
  var msg = String((err && err.message) || err);
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>미러 오류</title></head><body style="font-family:sans-serif;padding:24px;line-height:1.7">' +
    '<h3 style="margin:0 0 10px">화면을 불러오지 못했습니다</h3>' +
    '<p>미러 서버가 앱 원본을 가져오지 못했습니다. 백엔드(서버)는 정상입니다.</p>' +
    '<p><a href="' + BACKEND_HINT + '?action=version">서버 상태 확인</a></p>' +
    '<pre style="white-space:pre-wrap;font-size:12px;background:#f4f2f8;padding:10px;border-radius:8px">' +
    msg.replace(/</g, '&lt;') + '</pre></body></html>';
}
