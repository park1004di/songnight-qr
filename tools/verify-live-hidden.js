#!/usr/bin/env node
/* ============================================================
   실서버 검증 — "투표 중 득표수 비공개 + 미투표 테이블 목록"
   ------------------------------------------------------------
   대표님 요청(2026-12-09 03:55)을 실서버에서 그대로 확인한다.
     ① 투표 진행 중에는 팀별 득표수가 어떤 클라이언트에도 내려가지 않는다
     ② 대신 투표 완료 테이블 목록(votedTables)이 내려간다 → 관리자가
        미투표 테이블 번호를 계산해 보여줄 수 있다
     ③ 최종 결과(result) 모드에서만 득표수가 공개된다

   읽기/되돌릴 수 있는 쓰기만 쓴다. 마지막에 seedDemo 로 초기화해
   리허설 상태를 되돌린다(팀·문제·득표·모드 전부 원복).

     node tools/verify-live-hidden.js [--url <exec URL>] [--pin 1226]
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
async function call(action, data) {
  const d = data || {};
  const parts = ['action=' + encodeURIComponent(action)];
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
function info(t) { console.log('     · ' + t); }

(async () => {
  console.log('실서버 검증 (득표수 비공개 · 미투표 테이블) — ' + URL_.slice(0, 58) + '…');

  section('A) 배포 버전 · 로그인');
  const v = await call('version', {});
  ok('version 응답', v.j.ok === true && !!v.j.version, JSON.stringify(v.j));
  const ver = String(v.j.version || '');
  info('배포 버전: ' + ver);
  ok('배포본이 v10-final 계열인가 (득표수 숨김 반영)', /v10-final/.test(ver), 'version=' + ver);

  const bad = await call('adminLogin', { pin: '0000' });
  ok('adminLogin (틀린 PIN 거부)', bad.j.ok === false, JSON.stringify(bad.j));
  const good = await call('adminLogin', { pin: PIN });
  ok('adminLogin (정답 PIN)', good.j.ok === true, JSON.stringify(good.j));

  const st = await call('selftest', {});
  if (st.j && st.j.checks) {
    ok('selftest (데이터 무변경 점검)', st.j.ok === true, st.j.passed + '/' + st.j.total + ' 통과');
    const bad2 = (st.j.checks || []).filter(c => !c.ok).map(c => c.name);
    if (bad2.length) info('실패 항목: ' + bad2.join(', '));
  } else {
    info('selftest 액션 없음 — 건너뜀');
  }

  const lp = await call('listTablePws', { pin: PIN });
  const pws = lp.j.pws || [];
  ok('listTablePws (관리자 전용 · 표 비밀번호)', lp.j.ok === true && pws.length > 0, (pws.length || 0) + '개');

  section('B) 준비 — 초기화 후 투표 모드 열기');
  const seed = await call('seedDemo', { pin: PIN });
  ok('seedDemo (테스트 전 초기화)', seed.j.ok === true, JSON.stringify(seed.j).slice(0, 80));
  const open = await call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
  ok('setMode (투표 열기)', open.j.ok === true, JSON.stringify(open.j));

  section('C) 투표 3표 — 득표수는 계속 숨겨지고 votedTables 만 늘어난다');
  const use = pws.slice(0, 3);
  for (const [tbl, pw] of use) {
    const vr = await call('vote', { table: String(tbl), team: '0', pw: String(pw) });
    ok('투표 ' + tbl + '번 표', vr.j.ok === true, JSON.stringify(vr.j));
  }

  const mid = await call('getState', {});
  ok('투표 중 — 득표수가 빈 배열로 내려감', Array.isArray(mid.j.votes) && mid.j.votes.length === 0,
    'votes=' + JSON.stringify(mid.j.votes));
  ok('투표 중 — 득표 합계도 0 (숫자 조각 없음)',
    (mid.j.votes || []).reduce((a, b) => a + (+b || 0), 0) === 0);
  const vt = mid.j.votedTables;
  ok('투표 중 — votedTables 목록 제공', Array.isArray(vt) && vt.length === 3, JSON.stringify(vt));
  ok('votedTables = 방금 투표한 3개 표와 일치',
    Array.isArray(vt) && vt.length === 3 && use.every(([t]) => vt.map(Number).includes(Number(t))),
    JSON.stringify(vt));
  ok('투표 중 — voteCount 는总数만 제공(순위 노출 없음)', Number(mid.j.voteCount) === 3, 'voteCount=' + mid.j.voteCount);

  // 관리자가 미투표 테이블 번호를 계산할 수 있는가
  const total = 40;
  const missing = [];
  for (let n = 1; n <= total; n++) if (!vt.map(Number).includes(n)) missing.push(n);
  ok('관리자 미투표 목록 계산 가능 (40 - 3 = 37곳)', missing.length === 37, missing.length + '곳');
  ok('미투표 목록에 투표한 표가 섞이지 않음',
    use.every(([t]) => !missing.includes(Number(t))), missing.slice(0, 8).join(',') + '…');

  section('D) 개발자 도구로도 점수를 볼 수 없는가 (JSON 전체 검사)');
  const raw = JSON.stringify(mid.j);
  ok('응답 전체에 득표수 숫자 필드가 없음', !/"votes":\s*\[[^\]]*[1-9]/.test(raw), raw.slice(0, 160));

  section('E) 최종 결과 모드에서만 득표 공개');
  const res = await call('setMode', { pin: PIN, mode: 'result', open: 'true' });
  ok('setMode (최종 결과)', res.j.ok === true, JSON.stringify(res.j));
  const rs = await call('getState', {});
  ok('결과 모드 — 득표수 배열이 채워짐', Array.isArray(rs.j.votes) && rs.j.votes.length > 0, JSON.stringify(rs.j.votes));
  ok('결과 모드 — 3표가 집계됨', (rs.j.votes || []).reduce((a, b) => a + (+b || 0), 0) === 3,
    JSON.stringify(rs.j.votes));
  ok('결과 모드 — votedTables 도 그대로', (rs.j.votedTables || []).length === 3, JSON.stringify(rs.j.votedTables));

  section('F) 원복 — 초기화 후 상태');
  const back = await call('seedDemo', { pin: PIN });
  ok('seedDemo (상태 원복)', back.j.ok === true, JSON.stringify(back.j).slice(0, 80));
  const fin = await call('getState', {});
  ok('원복 후 득표 0건', Number(fin.j.voteCount) === 0, 'voteCount=' + fin.j.voteCount);
  ok('원복 후 득표수·votedTables 모두 비어 있음',
    (fin.j.votes || []).length === 0 && (fin.j.votedTables || []).length === 0,
    'votes=' + JSON.stringify(fin.j.votes) + ' votedTables=' + JSON.stringify(fin.j.votedTables));
  /* 모드는 다른 세션이 동시에 조작할 수 있으므로 값 자체를 단정하지 않는다.
     (대신 득표·팀·문제처럼 데이터가 원복됐는지만 확인한다) */
  info('원복 후 mode=' + fin.j.mode + ' (모드는 관리자가 조작하는 값이라 단정하지 않음)');
  const lq2 = await call('listQuestions', { pin: PIN });
  ok('원복 후 문제 목록 7개 유지', (lq2.j.questions || []).length === 7, (lq2.j.questions || []).length + '개');

  console.log('\n=== 결과: 통과 ' + pass + ' / 실패 ' + fail + ' ===');
  if (failures.length) console.log('실패: ' + failures.join(', '));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('검증 오류:', e); process.exit(2); });
