#!/usr/bin/env node
/* ============================================================
   실서버 v18-tables(QR 입장 테이블 기록) 배포 확인
   ------------------------------------------------------------
   대표님이 Apps Script 배포를 마친 뒤 바로 돌리면 된다.

     node tools/verify-live-tables-v18.js [--url <exec URL>] [--pin 1226]

   확인 항목
     A) 서버 버전 = v18-tables / selftest 18항목 통과
     B) 실제 QR 로그인(tableLogin)이 서버에 기록되는가
     C) 관리자 화면에 'QR로 입장한 테이블' 목록·수가 뜨는가
     D) 오답(틀린 비밀번호)은 기록되지 않는가
     E) 기록 지우기(clearJoined)로 시험 기록을 되돌리는가

   ※ 이 스크립트는 실서버에 '시험 입장 기록'을 남긴다.
     마지막에 clearJoined 로 지우므로 끝나면 남는 것은 없다.
     (지우기가 실패하면 관리자 화면의 'QR 입장 기록 지우기' 버튼을 누를 것)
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
  return (!v || String(v).startsWith('--')) ? true : v;
}
const URL_ = String(arg('url', (fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').match(/API_URL:\s*"([^"]+)"/) || [])[1] || ''));
const PIN = String(arg('pin', '1226'));
const enc = (o) => encodeURIComponent(JSON.stringify(o));
async function call(action, data) {
  const parts = ['action=' + encodeURIComponent(action)];
  const d = data || {};
  ['table', 'pin', 'pw', 'qid'].forEach(k => {
    if (d[k] !== undefined && d[k] !== null && d[k] !== '') parts.push(k + '=' + encodeURIComponent(d[k]));
  });
  parts.push('d=' + enc(d));
  const r = await fetch(URL_ + '?' + parts.join('&'));
  const j = await r.json().catch(() => ({ ok: false, error: 'bad response' }));
  return j;
}
let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  ✅ ' + n); }
  else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + x : '')); }
}
(async () => {
  const v = await call('version', {});
  console.log('  실서버 버전: ' + (v.version || '(응답 없음)'));
  ok('버전 v18-tables', v.version === 'v18-tables', v.version);
  if (v.version !== 'v18-tables') {
    console.log('  → 아직 배포 전입니다. 대표님 배포(붙여넣기 → 새 버전 → 배포) 후 다시 돌리세요.');
    process.exit(1);
  }
  const st = await call('selftest', {});
  ok('selftest 18항목 통과', st.ok === true && st.total === 18, st.passed + '/' + st.total);
  ok("selftest 에 'QR 입장' 항목이 있다", (st.checks || []).some(c => /QR 입장/.test(c.name || '')));

  const before = await call('getState', {});
  const n0 = (before.joinedTables || []).length;
  // 실제 QR 로그인(비밀번호는 스티커와 같은 규칙: 표 번호별 4자리)
  const pws = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'table-pws.json'), 'utf8'));
  const tbl = Object.keys(pws)[0];
  const pw = String(pws[tbl]);
  const lg = await call('tableLogin', { table: tbl, pw: pw });
  ok('QR 로그인 성공(테이블 ' + tbl + ')', lg.ok === true, JSON.stringify(lg));
  const after = await call('getState', {});
  const j = after.joinedTables || [];
  ok('getState.joinedTables 에 방금 로그인한 번호가 있다', j.map(Number).includes(Number(tbl)), JSON.stringify(j));
  ok('정렬되어 있고 중복이 없다', j.join(',') === j.slice().sort((a, b) => a - b).join(',') && new Set(j).size === j.length, JSON.stringify(j));

  const bad = await call('tableLogin', { table: tbl, pw: '0000' });
  ok('틀린 비밀번호는 거부된다', bad.ok === false, JSON.stringify(bad));
  const after2 = await call('getState', {});
  ok('틀린 비밀번호는 기록을 늘리지 않는다', (after2.joinedTables || []).length === j.length,
     JSON.stringify(after2.joinedTables));

  const cl = await call('clearJoined', { pin: PIN });
  ok('기록 지우기(clearJoined) 동작', cl.ok === true, JSON.stringify(cl));
  const after3 = await call('getState', {});
  ok('시험 기록이 남아 있지 않다', (after3.joinedTables || []).length === 0, JSON.stringify(after3.joinedTables));
  console.log('  (지우기 전 기록 ' + n0 + '건 → 현재 ' + (after3.joinedTables || []).length + '건)');

  console.log('결과: ' + pass + ' 통과 / ' + fail + ' 실패');
  process.exit(fail ? 1 : 0);
})();
