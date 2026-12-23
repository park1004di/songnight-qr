<?php
/* 고투미얀마(또는 다른 미얀마 서버) → Apps Script 백엔드 프록시.
   참가자폰은 이 서버(국내)만 만지고, 여기서 구글 서버로 물어본다.
   GET만 쓴다(Apps Script 웹앱은 POST 본문을 못 읽는다). */
$BACKEND = 'https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec';
$q = isset($_SERVER['QUERY_STRING']) ? $_SERVER['QUERY_STRING'] : '';
$url = $BACKEND . ($q !== '' ? '?' . $q : '');

$ch = curl_init($url);
curl_setopt_array($ch, array(
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_FOLLOWLOCATION => true,
  CURLOPT_MAXREDIRS      => 5,
  CURLOPT_TIMEOUT        => 40,
  CURLOPT_HTTPHEADER     => array('User-Agent: Mozilla/5.0 (songnight-qr)')
));
$body = curl_exec($ch);
$code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$err  = curl_error($ch);
curl_close($ch);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Cache-Control: no-store');
if ($body === false) {
  http_response_code(502);
  echo json_encode(array('ok' => false, 'error' => 'proxy: ' . $err));
  exit;
}
http_response_code($code ? $code : 200);
echo $body;
