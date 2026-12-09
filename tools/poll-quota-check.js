#!/usr/bin/env node
/* ============================================================
   폴링 부하 ↔ Apps Script 할당량 계산기
   ------------------------------------------------------------
   행사 당일 "40대 폰이 몇 초마다 서버를 부르는가" 를 계산해서
   속성 읽기(하루 50,000회, 공식 문서 기준) 한도에 얼마나 걸리는지
   숫자로 보여줍니다. CacheService 는 공식 할당량 표에 일일 읽기 한도가
   없으므로 사용량만 표시합니다(경고 기준 아님).

     node tools/poll-quota-check.js            # 40대 기준
     node tools/poll-quota-check.js --phones 25 --hours 4

   입력값은 app.js 의 폴링 상수에서 자동으로 읽습니다.
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : Number(argv[i + 1]); };

const PHONES = arg('phones', 40);
const HOURS = arg('hours', 4);

/* ---- app.js 폴링 상수 ---- */
let app = '';
try { app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'); } catch (e) { }
function num(re, def) { const m = app.match(re); return m ? Number(m[1]) : def; }
const GUEST_MS = num(/GUEST_POLL_MS\s*=\s*(\d+)/, 5000);
const GUEST_JITTER = num(/GUEST_JITTER_MS\s*=\s*(\d+)/, 0);
const ADMIN_MS = num(/ADMIN_POLL_MS\s*=\s*(\d+)/, 3000);
const SCREEN_MS = num(/SCREEN_POLL_MS\s*=\s*(\d+)/, 2000);

const guestAvgMs = GUEST_MS + GUEST_JITTER / 2;
const guestPerHour = PHONES * (3600000 / guestAvgMs);
const adminPerHour = 3600000 / ADMIN_MS;
const screenPerHour = 3600000 / SCREEN_MS;
const totalPerHour = guestPerHour + adminPerHour + screenPerHour;

const PROP_DAILY = 50000;   // Apps Script 스크립트 속성 읽기
const CACHE_DAILY = Infinity; // CacheService: 공식 할당량 표에 일일 한도 없음(2026-12-09 확인)

console.log('폴링 설정 (app.js 에서 자동 판독)');
console.log(`  참석자 ${PHONES}대 · ${GUEST_MS}ms + 흔들기 0~${GUEST_JITTER}ms (평균 ${guestAvgMs.toFixed(0)}ms)`);
console.log(`  관리자 1대 ${ADMIN_MS}ms · 스크린 1대 ${SCREEN_MS}ms`);
console.log(`  → 시간당 요청 ≈ ${Math.round(totalPerHour).toLocaleString()}회 (참석자 ${Math.round(guestPerHour).toLocaleString()} + 관리자 ${adminPerHour.toLocaleString()} + 스크린 ${screenPerHour.toLocaleString()})`);
console.log(`  → ${HOURS}시간 행사 기준 ≈ ${Math.round(totalPerHour * HOURS).toLocaleString()}회\n`);

function line(label, propPerCall, cachePerCall) {
  const prop = propPerCall * totalPerHour * HOURS;
  const cache = cachePerCall * totalPerHour * HOURS;
  const pWarn = prop > PROP_DAILY;
  const cWarn = cache > CACHE_DAILY;
  const pTxt = propPerCall ? `${Math.round(prop).toLocaleString()}회${pWarn ? ' ⚠️ 한도 초과' : ' ✓'}` : '0회';
  const cTxt = cachePerCall ? `${Math.round(cache).toLocaleString()}회${cWarn ? ' ⚠️ 한도 초과' : ' ✓'}` : '0회';
  const minToHit = propPerCall ? Math.floor(PROP_DAILY / (propPerCall * totalPerHour) * 60) : null;
  console.log(`  ${label}`);
  console.log(`    속성 읽기 ${propPerCall}회/요청 → 행사 전체 ${pTxt}`);
  console.log(`    캐시 읽기 ${cachePerCall}회/요청 → 행사 전체 ${cTxt}` +
    (minToHit !== null && minToHit > 0 ? `   (속성 한도는 시작 후 약 ${minToHit}분 만에 소진)` : ''));
}
console.log('백엔드별 하루 사용량 추정');
line('v8 속성 미러판(5d7a6f5, 참고용) — 시트 0회 · 속성 3회 · 캐시 0회', 3, 0);
line('v9-cache (main 의 현 파일, version=v9-cache) — 시트 0회 · 속성 0회 · 캐시 1회', 0, 1);
console.log('\n참석자 폴링 주기를 10초로 바꾸면 시간당 요청이 ' +
  Math.round(totalPerHour).toLocaleString() + '회 → ' +
  Math.round(PHONES * 360 + adminPerHour + screenPerHour).toLocaleString() + '회로 줄어듭니다.');
