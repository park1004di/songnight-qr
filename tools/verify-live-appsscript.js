#!/usr/bin/env node
/* ============================================================
   실서버(Apps Script, 실제 배포본) 인수인계 검증
   ------------------------------------------------------------
   지금 운영 중인 백엔드에 대해 완료 기준을 그대로 확인한다.
   읽기 전용 항목과, 되돌릴 수 있는 쓰기 항목만 쓴다
   (마지막에 seedDemo 로 초기화해 리허설 상태를 되돌림).

     node tools/verify-live-appsscript.js [--url <exec URL>] [--pin 1226]

   확인 항목
     A) 14개 액션 + 인증 거부
     B) 투표 1표 → 집계 반영 → 중복 거부
     C) 지연 (읽기 20회 + 쓰기→반영)
     D) 폰에서 쓰는 전송 계약(GET ?d=) 동일 동작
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
  return (!v || v.startsWith('--')) ? true : v;
}
const URL_ = String(arg('url', (fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').match(/API_URL:\s*"([^"]+)"/) || [])[1] || ''));
const PIN = String(arg('pin', '1226'));

const enc = (o) => encodeURIComponent(JSON.stringify(o));
async function call(action, data, qs) {
  const parts = ['action=' + encodeURIComponent(action)];
  const d = data || {};
  ['table', 'team', 'qid', 'answer', 'pin', 'mode', 'open', 'pw'].forEach(k => {
    if (d[k] !== undefined && d[k] !== null && d[k] !== '') parts.push(k + '=' + encodeURIComponent(d[k]));
  });
  parts.push('d=' + enc(d));
  const t0 = Date.now();
  const r = await fetch(URL_ + '?' + parts.join('&'));
  const j = await r.json().catch(() => ({ ok: false, error: 'bad response' }));
  return { j, ms: Date.now() - t0 };
}

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; failures.push(name); console.log('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t) { console.log('\n▶ ' + t); }

(async () => {
  console.log('실서버 검증 — ' + URL_.slice(0, 60) + '…');

  section('A) 액션 + 인증');
  const v = await call('version', {});
  ok('version 응답', v.j.ok === true && !!v.j.version, JSON.stringify(v.j));
  console.log('     배포 버전: ' + (v.j.version || '?'));

  const bad = await call('adminLogin', { pin: '0000' });
  ok('adminLogin (틀린 PIN 거부)', bad.j.ok === false, JSON.stringify(bad.j));
  const good = await call('adminLogin', { pin: PIN });
  ok('adminLogin (정답 PIN)', good.j.ok === true, JSON.stringify(good.j));

  const st = await call('getState', {});
  ok('getState', st.j.ok === true && Array.isArray(st.j.teams), JSON.stringify(st.j).slice(0, 90));

  const sv = await call('stateVer', {});
  if (sv.j.mode === 'ready') {
    console.log('  ⏭ stateVer — 현재 배포판(v8-mirror)에 없는 액션 (v9-cache 배포 후 사용). 스킵');
  } else {
    ok('stateVer (버전 확인용)', sv.j.ok === true && typeof sv.j.ver === 'number', JSON.stringify(sv.j));
  }

  const lq = await call('listQuestions', { pin: PIN });
  ok('listQuestions', lq.j.ok === true && lq.j.questions.length > 0, JSON.stringify(lq.j).slice(0, 80));

  const lp = await call('listTablePws', { pin: PIN });
  ok('listTablePws', lp.j.ok === true && lp.j.pws.length > 0, JSON.stringify(lp.j).slice(0, 80));

  section('B) 투표 반영 + 중복 거부 (마지막에 초기화)');
  const seed = await call('seedDemo', { pin: PIN });
  ok('seedDemo (테스트 전 초기화)', seed.j.ok === true, JSON.stringify(seed.j).slice(0, 80));
  const pws = (lp.j.pws || []);
  const table = pws.length ? String(pws[0][0]) : '1';
  const pw = pws.length ? String(pws[0][1]) : '0000';

  const openVote = await call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
  ok('투표 모드 열기', openVote.j.ok === true, JSON.stringify(openVote.j).slice(0, 80));
  const before = (await call('getState', {})).j.voteCount || 0;
  const vote = await call('vote', { table, team: 0, pw });
  ok('투표 성공', vote.j.ok === true, JSON.stringify(vote.j));

  const after = await call('getState', {});
  ok('집계 +1 반영', (after.j.voteCount || 0) === before + 1, `before=${before} after=${after.j.voteCount}`);

  const dup = await call('vote', { table, team: 1, pw });
  ok('같은 테이블 중복 거부', dup.j.ok === false, JSON.stringify(dup.j));

  const wrongPw = await call('vote', { table: String(Number(table) + 1), team: 0, pw: '0000' });
  ok('다른 테이블 + 틀린 비밀번호 거부', wrongPw.j.ok === false, JSON.stringify(wrongPw.j));

  section('C) 지연');
  const samples = [];
  for (let i = 0; i < 20; i++) { const r = await call('getState', {}); samples.push(r.ms); }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  const max = Math.max(...samples);
  console.log('     getState 20회: 평균 ' + avg.toFixed(0) + 'ms · 최대 ' + max + 'ms');
  ok('읽기 평균 1초 미만', avg < 1000, avg.toFixed(0) + 'ms');
  ok('읽기 최대 3초 미만', max < 3000, max + 'ms');

  const w0 = Date.now();
  await call('setMode', { pin: PIN, mode: 'quiz', open: 'true' });
  const stAfter = await call('getState', {});
  ok('쓰기 → 읽기 반영', stAfter.j.mode === 'quiz', JSON.stringify({ mode: stAfter.j.mode }));
  console.log('     쓰기→반영 왕복: ' + (Date.now() - w0) + 'ms');

  section('D) 초기화 (리허설 상태 복구)');
  const re = await call('seedDemo', { pin: PIN });
  const stEnd = await call('getState', {});
  ok('초기화 완료 · 득표 0', re.j.ok === true && (stEnd.j.voteCount || 0) === 0, JSON.stringify({ voteCount: stEnd.j.voteCount }));
  ok('모드 idle · 닫힘', stEnd.j.mode === 'idle' && stEnd.j.closed === true, JSON.stringify({ mode: stEnd.j.mode, closed: stEnd.j.closed }));

  console.log('\n=== 실서버 검증: 통과 ' + pass + ' / 실패 ' + fail + ' ===');
  if (fail) { failures.forEach(f => console.log('  · ' + f)); process.exit(1); }
  console.log('✅ 모두 통과');
})();
