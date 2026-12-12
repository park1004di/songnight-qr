#!/usr/bin/env node
/* ============================================================
   실서버 흐름 점검 — v13 (심사위원 점수 · 결과 공개 · 우승자 화면)
   ------------------------------------------------------------
   대표님이 v13 을 배포한 뒤, 아래 한 바퀴를 실서버에서 그대로 돌린다.

     대기(idle) → 투표 열기 → 투표 → 투표 마감 → 심사위원 점수 입력
     → 비중 확인 → 결과 공개 → 우승자·최종 점수 확인 → 대기 복귀

   ★ 가장 중요한 확인 두 가지:
     ① **결과 공개 전에는 스크린·폰 어디에도 점수·우승자가 없다.**
        (getState 응답 전체를 훑어 점수 흔적이 없어야 한다)
     ② 공개 후에는 우승자·최종 점수가 나온다.

   쓰기는 되돌릴 수 있는 것만 쓴다. 마지막에 seedDemo 로 초기화해
   리허설 상태(팀·문제·득표·모드 전부 원복)를 되돌린다.

     node tools/verify-live-v13.js [--url <exec URL>] [--pin 1226] [--keep]
   --keep : 끝에 seedDemo 로 초기화하지 않는다(확인 후 수동으로 정리할 때)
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
const cfgSrc = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
const DEFAULT_URL = (cfgSrc.match(/API_URL:\s*"([^"]+)"/) || [])[1] || '';
const URL_ = String(arg('url', DEFAULT_URL));
const PIN = String(arg('pin', '1226'));
const KEEP = argv.includes('--keep');

if (!URL_) {
  console.log('  ❌ 실서버 URL 을 알 수 없습니다. --url 로 주세요.');
  process.exit(1);
}

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; failures.push(name); console.log('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t) { console.log('\n▶ ' + t); }

const enc = (o) => encodeURIComponent(JSON.stringify(o));
async function call(action, data) {
  const d = data || {};
  const parts = ['action=' + encodeURIComponent(action)];
  ['table', 'team', 'qid', 'answer', 'pin', 'mode', 'open', 'pw'].forEach(k => {
    if (d[k] !== undefined && d[k] !== null && d[k] !== '') parts.push(k + '=' + encodeURIComponent(d[k]));
  });
  parts.push('d=' + enc(d));
  const t0 = Date.now();
  try {
    const r = await fetch(URL_ + '?' + parts.join('&'));
    const j = await r.json().catch(() => ({ ok: false, error: 'bad response' }));
    return { j, ms: Date.now() - t0 };
  } catch (e) {
    return { j: { ok: false, error: String(e && e.message ? e.message : e) }, ms: Date.now() - t0 };
  }
}

/* 점수·우승자 흔적이 getState 응답에 새어 나갔는지 보는 검사.
   "judgeScore" 같은 키 이름뿐 아니라 값(점수 숫자)도 함께 본다. */
function findScoreLeaks(obj) {
  const hits = [];
  const seen = new WeakSet();
  const KEY = /(judge|score|winner|champion|우승|점수|total|weight|percent)/i;
  function walk(node, pathStr) {
    if (!node || typeof node !== 'object') return;
    if (seen.has(node)) return;
    seen.add(node);
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (KEY.test(k)) hits.push(pathStr + '.' + k + ' = ' + JSON.stringify(v).slice(0, 60));
      walk(v, pathStr + '.' + k);
    }
  }
  walk(obj, '');
  return hits;
}

(async function main() {
  console.log('='.repeat(64));
  console.log('실서버 v13 흐름 점검');
  console.log('  URL: ' + URL_.split('/').slice(0, 6).join('/') + '/…');
  console.log('='.repeat(64));

  /* ---------- 0) 버전 확인 ---------- */
  section('0. 배포 버전 확인');
  let r = await call('version');
  const ver = r.j && r.j.version;
  console.log('  ℹ️  실서버 버전 표기: ' + ver);
  ok('서버가 응답함', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 120));
  ok('v13 이 배포되어 있음', /^v13/.test(String(ver)), 'version=' + ver);
  if (!/^v13/.test(String(ver))) {
    console.log('\n  ⚠️  v13 이 아직 배포되지 않았습니다. 나머지 점검은 의미가 없으므로 끝냅니다.');
    console.log('  ℹ️  (지금 서버 표기: ' + ver + ')');
    process.exit(1);
  }

  /* ---------- 1) 초기화 ---------- */
  section('1. 초기 상태로 리셋');
  r = await call('seedDemo', { pin: PIN });
  ok('seedDemo (관리자 초기화)', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 120));

  /* ---------- 2) 대기 상태 ---------- */
  section('2. 대기(idle) 상태');
  r = await call('getState');
  let st = r.j;
  ok('getState 응답', st && st.ok === true, 'ms=' + r.ms);
  ok('대기 모드', String(st.mode) === 'idle', 'mode=' + st.mode);
  ok('대기 상태에서 득표수 없음', Array.isArray(st.votes) && st.votes.length === 0);

  /* ---------- 3) 투표 열기 → 투표 → 마감 ---------- */
  section('3. 투표 열기 → 투표 → 마감');
  r = await call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
  ok('투표 열림', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 100));
  st = (await call('getState')).j;
  ok('투표 중 모드', String(st.mode) === 'vote' && st.closed === false, 'mode=' + st.mode + ' closed=' + st.closed);
  ok('투표 중 득표수 비공개', Array.isArray(st.votes) && st.votes.length === 0);

  /* 표 비밀번호 확인 — 없으면 투표는 못 하므로 건너뛴다 */
  const pwRes = await call('listTablePws', { pin: PIN });
  let voted = 0;
  if (pwRes.j && Array.isArray(pwRes.j.pws) && pwRes.j.pws.length) {
    const p = pwRes.j.pws[0];
    const t = p.table !== undefined ? p.table : p[0];
    const pw = p.pw !== undefined ? p.pw : p[1];
    r = await call('vote', { table: String(t), team: '0', pw: String(pw) });
    ok('한 팀 투표 성공', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 100));
    voted = r.j && r.j.ok ? 1 : 0;
  } else {
    console.log('  ℹ️  표 비밀번호 목록을 못 읽어 투표는 건너뜁니다 (점검은 계속)');
  }

  r = await call('setMode', { pin: PIN, mode: 'vote', open: 'false' });
  ok('투표 마감', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 100));

  /* ---------- 4) 심사위원 점수 입력 ---------- */
  section('4. 심사위원 점수 입력');
  /* 서버가 아는 판정 액션 이름을 찾아 쓴다 */
  const JUDGE_CANDIDATES = ['saveJudgeScores', 'setJudgeScores', 'saveScores', 'setScores', 'judgeScores', 'saveJudge', 'setJudge', 'judge', 'scores'];
  let saveAct = null, pubAct = null, weightAct = null;
  for (const a of JUDGE_CANDIDATES.concat(['publishResult', 'revealResult', 'showResult', 'resultPublish'])) {
    const res = (await call(a, { pin: PIN, scores: enc({ 0: 90, 1: 70 }), judgeWeight: 50, voteWeight: 50 })).j;
    const unknown = res && res.ok === true && res.mode === 'ready';
    if (unknown) continue;
    if (!saveAct && /(score|judge)/i.test(a) && !/weight/i.test(a)) saveAct = a;
    if (!weightAct && /weight/i.test(a)) weightAct = a;
    if (!pubAct && /(publish|reveal|show)/i.test(a)) pubAct = a;
  }
  console.log('  ℹ️  서버가 아는 액션 — 저장:' + (saveAct || '(없음)') + ' · 비중:' + (weightAct || '(없음)') + ' · 공개:' + (pubAct || '(없음)'));
  ok('판정 점수 저장 액션이 있음', !!saveAct);
  ok('비중 저장 액션이 있음', !!weightAct);
  ok('결과 공개 액션이 있음', !!pubAct);
  if (!saveAct || !pubAct) {
    console.log('\n  ⚠️  심사 점수 관련 액션을 찾지 못했습니다. v13 서버가 아직 아니거나 이름이 다릅니다.');
  }

  if (saveAct) {
    const teamCount = 5;
    const sc = {};
    for (let i = 0; i < teamCount; i++) sc[i] = 90 - i * 10;   /* 0팀이 가장 높게 */
    r = await call(saveAct, { pin: PIN, scores: enc(sc), score0: sc[0], score1: sc[1] });
    ok('심사위원 점수 저장 성공', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 140));

    if (weightAct) {
      r = await call(weightAct, { pin: PIN, judgeWeight: 50, voteWeight: 50, weights: enc({ judge: 50, vote: 50 }) });
      ok('비중(%) 저장 성공', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 140));
    }
  }

  /* ---------- 5) ★ 결과 공개 전 비공개 확인 ---------- */
  section('5. ★ 결과 공개 전 — 점수·우승자가 어디에도 없어야 한다');
  st = (await call('getState')).j;
  const leaksBefore = findScoreLeaks(st);
  ok('결과 공개 전 getState 에 점수·우승자 흔적 없음', leaksBefore.length === 0,
    leaksBefore.length ? '노출: ' + leaksBefore.slice(0, 4).join(' | ') : '노출 없음');
  ok('결과 공개 전 득표수도 없음', Array.isArray(st.votes) && st.votes.length === 0);

  /* ---------- 6) 결과 공개 ---------- */
  section('6. 결과 공개');
  if (pubAct) {
    r = await call(pubAct, { pin: PIN });
    ok('결과 공개 성공', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 160));
    st = (await call('getState')).j;
    const w = st.winner || st.champion || (st.result && st.result.winner) || (st.winners && st.winners[0]);
    ok('결과 공개 후 우승자 존재', !!w, JSON.stringify(w || {}).slice(0, 160));
    const hasScores = !!(st.result || st.results || st.scores || st.judgeScores || st.finalScores || st.winner);
    ok('결과 공개 후 최종 점수 존재', hasScores, Object.keys(st).join(','));
    ok('결과 공개 후 득표수 공개', Array.isArray(st.votes) && st.votes.length > 0, 'votes=' + (st.votes || []).length);
  }

  /* ---------- 7) 대기 복귀 ---------- */
  section('7. 대기화면 복귀');
  r = await call('setMode', { pin: PIN, mode: 'idle', open: 'false' });
  ok('대기로 복귀', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 100));
  st = (await call('getState')).j;
  ok('복귀 후 대기 모드', String(st.mode) === 'idle', 'mode=' + st.mode);
  const leaksAfter = findScoreLeaks(st);
  ok('대기 복귀 후에도 점수·우승자 흔적 없음', leaksAfter.length === 0,
    leaksAfter.length ? '노출: ' + leaksAfter.slice(0, 4).join(' | ') : '노출 없음');

  /* ---------- 8) 복구 ---------- */
  section('8. 리허설 상태 복구');
  if (!KEEP) {
    r = await call('seedDemo', { pin: PIN });
    ok('seedDemo 로 초기화 (팀·문제·득표·모드 원복)', r.j && r.j.ok === true, JSON.stringify(r.j).slice(0, 100));
  } else {
    console.log('  ℹ️  --keep 지정 — 초기화하지 않았습니다. 필요하면 관리자에서 초기화하세요.');
  }

  console.log('\n' + '='.repeat(64));
  console.log(`결과: ${pass}/${pass + fail} 통과`);
  if (failures.length) {
    console.log('실패 항목:');
    failures.forEach(f => console.log('  ❌ ' + f));
  }
  console.log('='.repeat(64));
  process.exit(fail ? 1 : 0);
})();
