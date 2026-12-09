#!/usr/bin/env node
/* ============================================================
   실서버(Apps Script) 응답 지연 측정
   ------------------------------------------------------------
   배포 전/후 비교용. 읽기 전용(getState, version)만 호출하므로
   시트 데이터는 변하지 않습니다.

     node tools/apps-script-latency.js                 # config.js 의 URL 사용
     node tools/apps-script-latency.js --n 20
     node tools/apps-script-latency.js --url "https://script.google.com/macros/s/.../exec"

   기준: getState 평균 1초 미만 · 최대 3초 미만 (행사 현장 기준)
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (!v || v.startsWith('--')) ? true : v;
}
const N = Number(arg('n', 10));

function urlFromConfig() {
  try {
    const s = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
    const m = s.match(/API_URL:\s*"([^"]+)"/);
    return m ? m[1] : null;
  } catch (x) { return null; }
}
const URL_ = String(arg('url', urlFromConfig() || ''));
if (!URL_) {
  console.error('사용법: node tools/apps-script-latency.js [--url <Apps Script URL>] [--n 10]');
  process.exit(1);
}

async function timed(action) {
  const t0 = Date.now();
  const r = await fetch(URL_ + '?action=' + encodeURIComponent(action), { cache: 'no-store' });
  const text = await r.text();
  return { ms: Date.now() - t0, status: r.status, len: text.length };
}

(async () => {
  console.log('대상: ' + URL_.slice(0, 60) + '…');
  const v = await timed('version');
  console.log(`version 1회: HTTP ${v.status} · ${v.ms}ms`);
  if (v.status !== 200) {
    console.error('  ⚠️ 백엔드가 응답하지 않습니다. 배포 URL 을 확인하세요.');
    process.exit(2);
  }
  const times = [];
  for (let i = 0; i < N; i++) {
    const r = await timed('getState');
    times.push(r.ms);
    process.stdout.write(String(r.ms) + ' ');
  }
  const sorted = times.slice().sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const max = sorted[sorted.length - 1];
  const med = sorted[Math.floor(sorted.length / 2)];
  console.log('\ngetState ' + N + '회 지연(ms): ' + times.join(' '));
  console.log(`  평균 ${avg.toFixed(0)}ms · 중앙 ${med}ms · 최소 ${sorted[0]}ms · 최대 ${max}ms`);
  console.log(`  기준: 평균 < 1000ms ${avg < 1000 ? '✅ 통과' : '❌ 초과'} · 최대 < 3000ms ${max < 3000 ? '✅ 통과' : '❌ 초과'}`);
  console.log('\n(참고) v7 배포본 실측: 평균 3015ms · 최대 3975ms');
  process.exit(avg < 1000 && max < 3000 ? 0 : 1);
})().catch(e => { console.error('측정 실패:', e.message); process.exit(2); });
