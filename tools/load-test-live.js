#!/usr/bin/env node
/* ============================================================
   실서버 부하 확인 — 12/19 리허설용
   ------------------------------------------------------------
   "실제 부하는 40대로 확인하는 것이 가장 확실하다" 를 숫자로 남긴다.
   서버 부하를 실제로 걸어서 아래를 관측한다.

     A) 동시 부하 — 40대가 한꺼번에 부르면 오류가 나는가
     B) 지속 부하 — N대가 실제 폴링 간격으로 계속 부르면 오류·지연이 생기는가
     C) 오류 유형 판별 — 할당량 초과("too much computer time")인지 다른 것인지

   읽기 전용(getState)만 쓴다. 투표·모드 변경 등 상태를 바꾸지 않는다.

     node tools/load-test-live.js --phones 40 --rounds 5
     node tools/load-test-live.js --phones 40 --duration 180
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = argv[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
}
const num = (n, d) => { const v = Number(arg(n, d)); return Number.isFinite(v) ? v : d; };

const URL_ = String(arg('url', (fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').match(/API_URL:\s*"([^"]+)"/) || [])[1] || ''));
const PHONES = num('phones', 40);
const ROUNDS = num('rounds', 5);
const DURATION = num('duration', 0);      // >0 이면 지속 부하(초)
const POLL_MS = num('poll-ms', 5750);     // 폰 폴링 간격(app.js 5000+0~1500 흔들기 평균)

if (!URL_) { console.error('config.js 에서 API_URL 을 찾지 못했습니다.'); process.exit(2); }

/* Google Apps Script 할당량 초과 오류 문자열 — 이게 나오면 진짜 한도 문제다 */
const QUOTA_ERRORS = [
  'Service using too much computer time',
  'Limit exceeded',
  'Service invoked too many times',
  'there are too many scripts running simultaneously',
  'Script invoked too many times per second',
  'Exceeded maximum execution time',
];

const lat = [];
const errors = [];
const quotaHits = [];

async function one(i, round) {
  const t0 = Date.now();
  try {
    const res = await fetch(URL_ + '?action=getState&_=' + Date.now());
    const txt = await res.text();
    const ms = Date.now() - t0;
    if (!res.ok) { errors.push({ i, round, status: res.status, body: txt.slice(0, 120) }); return; }
    if (txt.trim().startsWith('<')) { errors.push({ i, round, status: 'html', body: txt.slice(0, 120) }); return; }
    let j;
    try { j = JSON.parse(txt); } catch (e) { errors.push({ i, round, status: 'badjson', body: txt.slice(0, 120) }); return; }
    if (j.ok !== true) { errors.push({ i, round, status: 'notok', body: JSON.stringify(j).slice(0, 120) }); return; }
    lat.push(ms);
    for (const q of QUOTA_ERRORS) {
      if (txt.includes(q)) quotaHits.push({ i, round, msg: q });
    }
  } catch (e) {
    errors.push({ i, round, status: 'fetch', body: String(e && e.message || e).slice(0, 120) });
  }
}

function pct(a, p) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

(async () => {
  console.log('실서버 부하 확인 — ' + URL_.slice(0, 56) + '…');
  console.log('대상: getState (읽기 전용) · ' + PHONES + '대');

  console.log('\n▶ A) 동시 부하 — ' + PHONES + '대가 한꺼번에 호출 (' + ROUNDS + '회)');
  for (let r = 1; r <= ROUNDS; r++) {
    const before = errors.length;
    await Promise.all(Array.from({ length: PHONES }, (_, i) => one(i, r)));
    const batch = lat.length;
    console.log('   라운드 ' + r + ': 오류 ' + (errors.length - before) + '건' +
      (batch ? '  · 지연 p50 ' + pct(lat, 0.5) + 'ms / p95 ' + pct(lat, 0.95) + 'ms / max ' + Math.max.apply(null, lat) + 'ms' : ''));
    await new Promise(r2 => setTimeout(r2, 2000));
  }

  if (DURATION > 0) {
    console.log('\n▶ B) 지속 부하 — ' + PHONES + '대가 ' + POLL_MS + 'ms 간격으로 ' + DURATION + '초간 지속 호출');
    const t0 = Date.now();
    let ticks = 0;
    while (Date.now() - t0 < DURATION * 1000) {
      await Promise.all(Array.from({ length: PHONES }, (_, i) => one(i, 'sustained')));
      ticks++;
      const el = Math.round((Date.now() - t0) / 1000);
      if (ticks % 10 === 0) {
        console.log('   ' + el + '초 경과 · 누적 ' + lat.length + '회 성공 / 오류 ' + errors.length +
          '건 · p95 ' + pct(lat, 0.95) + 'ms');
      }
      await new Promise(r3 => setTimeout(r3, POLL_MS));
    }
    console.log('   지속 부하 종료 — 라운드 ' + ticks + '회');
  }

  console.log('\n▶ C) 결과');
  const total = lat.length + errors.length;
  console.log('   총 요청     : ' + total + '회 (성공 ' + lat.length + ' / 오류 ' + errors.length + ')');
  if (lat.length) {
    console.log('   지연        : p50 ' + pct(lat, 0.5) + 'ms · p95 ' + pct(lat, 0.95) + 'ms · max ' + Math.max.apply(null, lat) + 'ms');
  }
  console.log('   할당량 초과 : ' + quotaHits.length + '건' + (quotaHits.length ? ' → ' + JSON.stringify(quotaHits.slice(0, 3)) : ''));
  if (errors.length) {
    console.log('   오류 상세   :');
    const byKind = {};
    errors.forEach(e => { byKind[e.status] = (byKind[e.status] || 0) + 1; });
    Object.keys(byKind).forEach(k => console.log('     · ' + k + ' × ' + byKind[k]));
    console.log('     예시: ' + JSON.stringify(errors.slice(0, 3)));
  }

  const verdict = errors.length === 0 && quotaHits.length === 0;
  console.log('\n   판정: ' + (verdict
    ? '✅ 오류 없음 — 40대 부하에서 서버가 버딘다'
    : '❌ 오류 발생 — 아래 오류 유형을 확인 (할당량 초과인지 다른 원인인지)'));
  console.log('\n   ※ 이 도구는 상태를 바꾸지 않습니다(읽기 전용).');
  console.log('   ※ 실리허설에서 40대가 실제로 폴링하는 상황을 그대로 재현하려면');
  console.log('     폰 40대 + 스크린 + 관리자를 동시에 켜고 10분 이상 두면 됩니다.');
  process.exit(verdict ? 0 : 1);
})();
