<?php
/* 송년회 QR 앱(참석자 폰 · 스크린 · 관리자)을 이 서버에서 내보낸다.
   - app.html = 앱 전체를 한 파일로 묶은 것(CSS·JS·대기 포스터까지 인라인)
   - __SN_API__ 자리는 이 서버의 /api 주소로 바꿔 넣는다(백엔드 프록시)
   - 주소 매개변수(?table=1&pw=1234)는 일반 웹페이지라 그대로 전달된다. */
$html = file_get_contents(__DIR__ . '/app.html');
if ($html === false) { http_response_code(500); die('app.html 없음'); }
$scheme = (!empty($_SERVER['HTTPS']) && strtolower($_SERVER['HTTPS']) !== 'off') ? 'https' : 'http';
$host   = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : 'localhost';
$base   = str_replace('\\', '/', dirname(isset($_SERVER['SCRIPT_NAME']) ? $_SERVER['SCRIPT_NAME'] : '/'));
$base   = rtrim($base, '/');
$api    = $scheme . '://' . $host . $base . '/api';
$html   = str_replace('__SN_API__', $api, $html);
$html   = str_replace('__SN_QS__', '', $html);   // 일반 웹페이지라 주소 매개변수는 location.search 로 온다
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
echo $html;
