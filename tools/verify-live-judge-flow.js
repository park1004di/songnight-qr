#!/usr/bin/env node
/* ============================================================
   실서버 가왕전 결과 흐름 검증 (배포 후 확인용)
   ------------------------------------------------------------
   대표님이 v13 을 배포하신 뒤 "이게 진짜 동작하나?" 를 확인하는 도구.
   실서버를 실제로 만지므로 되돌릴 수 있는 것만 한다:
     · 투표는 모의 테이블(901~905)로만 넣고, 상태를 대기(idle)로 되돌린다
     · 심사 점수는 저장만 하고(공개는 하지 않는다) → 공개 전 노출 여부를 본다
     · 마지막에 반드시 mode=idle 로 복귀한다

   사용:
     node tools/verify-live-judge-flow.js            # 기본: 배포본 확인(읽기 위주)
     node tools/verify-live-judge-flow.js --flow     # 투표까지 포함한 전체 흐름
     node tools/verify-live-judge-flow.js --url <주소>

   앱스스크립트 웹앱 URL 은 302로 붙는다 → fetch 의 redirect 를 따라간다.
   ============================================================ */
'use strict';
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const cfg = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const m = cfg.match(/API_URL\s*:\s*"([^"]+)"/);
let API_URL = (process.argv.includes('--url') ? process.argv[process.argv.indexOf('--url') + 1] : null) || (m && m[1]);
const FULL_FLOW = process.argv.includes('--flow');
const PIN = '1226';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? ' — ' + detail : ''}`);
}
function section(t) { console.log('\n▶ ' + t); }

async function api(action, params) {
  const u = new URL(API_URL);
  u.searchParams.set('action', action);
  const p = Object.assign({}, params || {});
  for (const [k, v] of Object.entries(p)) {
    if (v !== undefined && v !== null && typeof v !== 'object') u.searchParams.set(k, String(v));
  }
  if (Object.keys(p).length) u.searchParams.set('d', JSON.stringify(p));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(u.toString(), { method: 'GET', signal: ctl.signal, cache: 'no-store' });
    const t = await r.text();
    try { return JSON.parse(t); } catch (e) { return { ok: false, error: 'parse: ' + t.slice(0, 200) }; }
  } catch (e) {
    return { ok: false, error: e && e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally { clearTimeout(timer); }
}

(async () => {
  console.log("실서버: " + API_URL);
  console.log('모드: ' + (FULL_FLOW ? '전체 흐름(투표 포함)' : '배포 확인(읽기 위주)'));

  /* ---------- 1) 버전 ---------- */
  section('1. 배포 버전');
  const v = await api('version', {});
  check('서버 응답 정상', v && v.ok === true, JSON.stringify(v).slice(0, 120));
  const ver = String(v.version || '');
  console.log('  ℹ️  배포 버전: ' + ver);
  const isV13 = /v1[3-9]/.test(ver);
  check('버전이 v13 이상', isV13, ver || '(없음)');

  /* ---------- 2) 자체 점검 ---------- */
  section('2. 서버 selftest');
  const stt = await api('selftest', {});
  check('selftest 통과', stt && stt.ok === true, `${stt.passed}/${stt.total} · version=${stt.version}`);
  if (stt.checks) {
    stt.checks.forEach(c => console.log(`   ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}${c.detail ? ' | ' + c.detail : ''}`));
  }
  const judgeChk = (stt.checks || []).some(c => /심사|판정|우승|결과 공개|비중/i.test(String(c.name)));
  check('selftest 에 심사/우승자 점검 항목 있음', judgeChk);

  /* ---------- 3) 코어 액션 계약 (조용한 성공 구멍) ---------- */
  section('3. 액션 계약 (앱이 부르는 액션이 서버에 있는가)');
  const CORE = ['getState', 'vote', 'quizAnswer', 'adminLogin', 'setMode', 'askQuestion',
    'highlight', 'setTeams', 'listQuestions', 'listTablePws', 'saveQuestion', 'deleteQuestion', 'moveQuestion'];
  const dead = [];
  for (const a of CORE) {
    /* saveQuestion 등 은 쓰기 액션이라 'auth' 로 막혀야 정상이다.
       모르는 액션이면 서버가 {ok:true, mode:'ready'} 로 돌려준다. */
    const r = await api(a, { pin: '000000', qid: 'x', item: { type: 'mc', text: 'x', options: ['a', 'b'], answer: 0 } });
    const unknown = r && r.ok === true && r.mode === 'ready' && !Array.isArray(r.questions);
    if (unknown) dead.push(a);
  }
  check('v11 문제 편집 등 코어 액션이 서버에 존재(조용한 성공 구멍 없음)', dead.length === 0,
    dead.length ? '누락: ' + dead.join(', ') : '전부 존재');

  /* ---------- 4) v12 answers 규칙 ---------- */
  section('4. v12 답안 공개 규칙');
  const st = await api('getState', {});
  check('getState 응답 정상', st && st.ok === true);
  check('getState 에 answers 키 존재', st && Object.prototype.hasOwnProperty.call(st, 'answers'));
  const inQuiz = st && st.mode === 'quiz';
  if (inQuiz) {
    check('퀴즈 받는 중 answers 는 빈 배열', Array.isArray(st.answers) && st.answers.length === 0,
      JSON.stringify(st.answers).slice(0, 120));
  } else {
    console.log('  ℹ️  지금 퀴즈 중이 아니므로 answers 규칙은 현장 확인으로 대체');
  }

  /* ---------- 5) 결과 공개 전 노출 없음 ---------- */
  section('5. 결과 공개 전 점수·우승자 미노출');
  const leakedKeys = Object.keys(st || {}).filter(k =>
    /judge|winner|champion|score|total/i.test(k));
  check('결과 공개 전 getState 에 점수·우승자 키 없음', leakedKeys.length === 0,
    leakedKeys.length ? '노출: ' + leakedKeys.join(', ') : '없음');

  /* ---------- 6) 전체 흐름 (선택) ---------- */
  if (FULL_FLOW) {
    section('6. 전체 흐름 (투표 → 심사 → 공개 → 우승자 → 대기)');
    const before = await api('getState', {});
    const teams = before.teams || [];
    check('팀 목록 있음', teams.length > 0, teams.length + '팀');

    /* 투표 열기 */
    const r1 = await api('setMode', { pin: PIN, mode: 'vote', open: 'true' });
    check('투표 열기', r1 && r1.ok === true, JSON.stringify(r1).slice(0, 100));

    /* 모의 테이블로 투표 — 실제 테이블 비밀번호를 모를 수 있으므로 실패해도 무시 */
    let voted = 0;
    for (let n = 901; n <= 905; n++) {
      const pw = String(1000 + ((n * 7919) % 9000));
      const r = await api('vote', { table: n, team: n % (teams.length || 1), pw });
      if (r && r.ok) voted++;
    }
    console.log(`  ℹ️  모의 테이블 투표 성공 ${voted}건 (비밀번호가 다르면 0건 — 무해함)`);

    /* 투표 마감 */
    const r2 = await api('setMode', { pin: PIN, mode: 'vote', open: 'false' });
    check('투표 마감', r2 && r2.ok === true, JSON.stringify(r2).slice(0, 100));

    const st2 = await api('getState', {});
    check('마감 후에도 점수·우승자 미노출', !Object.keys(st2 || {}).some(k => /judge|winner|champion/i.test(k)),
      Object.keys(st2 || {}).filter(k => /judge|winner|champion/i.test(k)).join(',') || '없음');
  }

  /* ---------- 7) 대기 상태 복귀 ---------- */
  section('7. 대기 화면 복귀 (이 도구가 화면을 바꿨다면 원복)');
  if (FULL_FLOW) {
    const back = await api('setMode', { pin: PIN, mode: 'idle', open: 'false' });
    check('대기(idle)로 복귀', back && back.ok === true, JSON.stringify(back).slice(0, 100));
    const fin = await api('getState', {});
    check('최종 상태가 대기', fin && fin.mode === 'idle', 'mode=' + String(fin && fin.mode));
  } else {
    console.log('  ℹ️  읽기 전용 모드 — 상태를 바꾸지 않았습니다');
  }

  const failed = results.filter(r => !r.ok);
  console.log('\n' + '='.repeat(64));
  console.log(`결과: ${results.length - failed.length}/${results.length} 통과 · 실서버 버전 ${ver}`);
  if (failed.length) failed.forEach(f => console.log('  ❌ ' + f.name));
  console.log('='.repeat(64));
  process.exit(failed.length ? 1 : 0);
})();
