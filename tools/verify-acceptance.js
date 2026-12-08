#!/usr/bin/env node
/* ============================================================
   인수인계 시나리오 검증 — Firebase 모드 (운영 설정 그대로)
   ------------------------------------------------------------
   이 스크립트는 "운영에서 실제로 켜는 설정"(firebase-config.js)을
   그대로 읽어 같은 경로로 호출한다. 즉 화면 코드와 동일한 조건이다.

   통과 기준 (클과장 요청):
     A) 틀린 PIN으로 관리자 진입 거부
        - 규칙이 setMode·askQuestion에 해당하는 쓰기를 거부한다
          (브라우저를 가로질러 콘솔에서 직접 써도 막혀야 한다)
     B) 투표 후 서버 집계가 실제로 1표 증가
        - 서버에 투표 기록이 생기고, 집계(+1)가 실제로 반영된다
     C) vote·quizAnswer 의 pw 검사
        - 틀린 pw 로 쓰면 규칙이 거부하고 아무것도 남지 않는다

   사용법:
     # 에뮬레이터
     node tools/verify-acceptance.js --url "http://127.0.0.1:9100?ns=demo-songnight-minimax-default-rtdb" --pin 1226
     # 실서버 (시드가 이미 적재되어 있고 로컬에 docs/firebase-seed.json 이 있을 때)
     node tools/verify-acceptance.js --url "https://<project>-default-rtdb.firebaseio.com" --pin 1226 --no-seed
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const FBApi = require('../firebase-api.js');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (!v || v.startsWith('--')) ? true : v;
}

const URL_ = String(arg('url', 'http://127.0.0.1:9100?ns=demo-songnight-minimax-default-rtdb'));
const PIN = String(arg('pin', '1226'));
const WRONG_PIN = String(arg('wrong-pin', '0000'));
const SEED_FILE = path.resolve(ROOT, String(arg('seed', 'docs/firebase-seed.json')));
const DO_SEED = arg('no-seed', false) !== true;
const IS_EMULATOR = /^https?:\/\/127\.0\.0\.1|^https?:\/\/localhost/.test(URL_);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail !== undefined && detail !== '' ? ' — ' + detail : ''}`);
}
function section(t) { console.log('\n▶ ' + t); }

/* ---------- 브라우저 설정 파일을 그대로 읽는다 ---------- */
function loadWindowConfig() {
  const sandbox = { window: { CONFIG: { BACKEND: 'firebase' } } };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'firebase-config.js'), 'utf8'), sandbox);
  return sandbox.window.SongNightConfig;
}

const base = URL_.split('?')[0];
const query = URL_.includes('?') ? URL_.split('?')[1] : '';

async function rawWrite(pathname, body, method) {
  const url = `${base}/${String(pathname).replace(/^\/+/, '')}.json${query ? '?' + query : ''}`;
  const r = await fetch(url, {
    method: method || 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.status, text: await r.text() };
}
async function rawRead(pathname) {
  const url = `${base}/${String(pathname).replace(/^\/+/, '')}.json${query ? '?' + query : ''}`;
  const r = await fetch(url, { method: 'GET' });
  let data = null;
  try { data = JSON.parse(await r.text()); } catch (e) { /* noop */ }
  return { status: r.status, data };
}
const denied = (r) => r.status === 401 || r.status === 403;

(async function main() {
  console.log('인수인계 시나리오 검증 (Firebase 모드) — 대상: ' + URL_);

  /* ---------- 0. 규칙 적용 확인 ---------- */
  section('0. 보안 규칙 적용 확인');
  const probe = await rawWrite('secrets/adminPin', { h: 'probe' }, 'PUT');
  check('규칙 강제 확인 (무승인 secrets 쓰기 → 401/403)', denied(probe), 'HTTP ' + probe.status);
  if (!denied(probe)) {
    console.log('  ⛔ 규칙이 적용되지 않는 상태입니다. ?ns 값이 "<프로젝트ID>-default-rtdb" 와 일치하는지 확인하세요.');
    process.exit(2);
  }

  /* ---------- 1. 운영 설정 정합 ---------- */
  section('1. 운영 설정(firebase-config.js) 정합');
  const cfg = loadWindowConfig();
  const paths = cfg.paths || {};
  Object.keys(FBApi.DEFAULT_PATHS).forEach((k) => {
    check(`경로 정합 ${k}`, paths[k] === FBApi.DEFAULT_PATHS[k], `config=${paths[k]} / 기본값=${FBApi.DEFAULT_PATHS[k]}`);
  });
  check('백엔드 스위치 = config.js 의 CONFIG.BACKEND', cfg.enabled === true, 'enabled=' + cfg.enabled);

  /* ---------- 2. 시드 ---------- */
  section('2. 초기 데이터');
  if (DO_SEED && IS_EMULATOR) {
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    const r = await fetch(`${base}/.json${query ? '?' + query : ''}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer owner' },
      body: JSON.stringify(seed)
    });
    check('시드 적재', r.status === 200, 'HTTP ' + r.status);
  }
  const seedJson = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  const tablePws = {};
  Object.keys((seedJson.secrets && seedJson.secrets.tablePws) || {}).forEach((k) => {
    tablePws[k] = seedJson.secrets.tablePws[k].pw;
  });
  const PW = {};
  for (let i = 1; i <= 40; i++) PW[i] = tablePws[String(i)];

  /* 운영 설정 그대로의 어댑터(= 화면이 부르는 것과 동일) */
  const api = FBApi.create({
    baseUrl: URL_, salt: cfg.salt, apiKey: cfg.apiKey, timeoutMs: 15000, paths: cfg.paths
  });

  /* ---------- 3. A) 틀린 PIN 관리자 진입 거부 ---------- */
  section('A. 틀린 PIN으로 관리자 진입 거부 (규칙이 쓰기를 막는가)');
  await api.call('seedDemo', { pin: PIN });
  const before = await api.call('getState');

  const badLogin = await api.call('adminLogin', { pin: WRONG_PIN });
  check(`adminLogin(틀린 PIN ${WRONG_PIN}) 거부`, badLogin.ok === false, 'error=' + badLogin.error);

  const badMode = await api.call('setMode', { pin: WRONG_PIN, mode: 'vote', open: true });
  check('setMode(틀린 PIN) 거부', badMode.ok === false, 'error=' + badMode.error);

  const badAsk = await api.call('askQuestion', { pin: WRONG_PIN, qid: 'q1' });
  check('askQuestion(틀린 PIN) 거부', badAsk.ok === false, 'error=' + badAsk.error);

  /* 브라우저를 가로질러 직접 쓰는 시도 — 규칙이 막아야 한다 */
  const rawMode = await rawWrite('state/pub/data/mode', 'transit');
  check('직접 쓰기 state/pub/data/mode → 401/403', denied(rawMode), 'HTTP ' + rawMode.status);
  const rawQuestion = await rawWrite('questions/qX', { id: 'qX', idx: 99, type: 'mc', text: '탈출구', options: [] });
  check('직접 쓰기 questions/qX → 401/403', denied(rawQuestion), 'HTTP ' + rawQuestion.status);
  const rawStamp = await rawWrite('state/pub/auth', { h: 'forged' });
  check('위조 관리자 스탬프 쓰기 → 401/403', denied(rawStamp), 'HTTP ' + rawStamp.status);

  const after = await api.call('getState');
  check('거부 후 모드 변화 없음', after.mode === before.mode, `${before.mode} → ${after.mode}`);
  check('거부 후 문제 미출제', !after.question, after.question ? JSON.stringify(after.question) : '');

  /* ---------- 4. B) 투표 후 서버 집계 +1 ---------- */
  section('B. 투표 후 서버 집계가 실제로 1표 증가');
  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  await api.call('seedDemo', { pin: PIN });
  await api.call('adminLogin', { pin: PIN });
  await api.call('setTeams', {
    pin: PIN,
    teams: '1팀|2팀|3팀|4팀|5팀',
    songs: '가요|가요|가요|가요|가요'
  });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });

  const st0 = await api.call('getState');
  const raw0 = await rawRead('votes');
  check('투표 전 서버 기록 0건', st0.voteCount === 0 && Object.keys(raw0.data || {}).length === 0,
    'voteCount=' + st0.voteCount + ' raw=' + Object.keys(raw0.data || {}).length);

  const v1 = await api.call('vote', { table: 1, team: 2, pw: PW[1] });
  check('투표 요청 성공', v1.ok === true, 'error=' + v1.error);

  const raw1 = await rawRead('votes/1');
  check('서버에 투표 기록 존재 (votes/1)', !!(raw1.data && raw1.data.team !== undefined),
    raw1.data ? JSON.stringify(raw1.data) : '없음');
  check('기록된 팀 번호 일치', raw1.data && Number(raw1.data.team) === 2, 'team=' + (raw1.data && raw1.data.team));

  const st1 = await api.call('getState');
  check('집계 voteCount +1', st1.voteCount === st0.voteCount + 1, `${st0.voteCount} → ${st1.voteCount}`);
  check('선택한 팀 득표수 +1', (st1.votes || [])[2] === 1, 'votes=[' + (st1.votes || []).join(',') + ']');
  check('다른 팀 득표수 변동 없음', (st1.votes || []).filter((v, i) => i !== 2).every((v) => v === 0),
    'votes=[' + (st1.votes || []).join(',') + ']');

  /* ---------- 5. C) pw 검사 ---------- */
  section('C. 틀린 pw 로 투표·퀴즈 답 → 규칙이 거부');
  const badVote = await api.call('vote', { table: 2, team: 0, pw: '0000' });
  check('vote(틀린 pw) 거부', badVote.ok === false, 'error=' + badVote.error);
  check('vote(틀린 pw) 사유 = auth', badVote.error === 'auth', 'error=' + badVote.error);
  const rawBadVote = await rawRead('votes/2');
  check('vote(틀린 pw) 서버 기록 없음', !rawBadVote.data, rawBadVote.data ? JSON.stringify(rawBadVote.data) : '없음');

  const stAfterBad = await api.call('getState');
  check('vote(틀린 pw) 후 집계 변화 없음', stAfterBad.voteCount === st1.voteCount,
    `${st1.voteCount} → ${stAfterBad.voteCount}`);

  /* 규칙을 직접 우회해 보려는 시도 — 인증 스탬프 없이 쓰기 */
  const rawVote = await rawWrite('votes/2', { team: 0, ts: 1 });
  check('인증 없이 votes/2 직접 쓰기 → 401/403', denied(rawVote), 'HTTP ' + rawVote.status);

  /* 중복 투표 */
  const dupVote = await api.call('vote', { table: 1, team: 3, pw: PW[1] });
  check('같은 테이블 중복 투표 거부', dupVote.ok === false, 'error=' + dupVote.error);
  check('중복 투표 사유 = already voted', dupVote.error === 'already voted', 'error=' + dupVote.error);
  const stDup = await api.call('getState');
  check('중복 투표 후 집계 그대로', stDup.voteCount === st1.voteCount, `voteCount=${stDup.voteCount}`);

  /* 마감 후 투표 */
  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: false });
  const closedVote = await api.call('vote', { table: 3, team: 0, pw: PW[3] });
  check('마감 후 투표 거부', closedVote.ok === false, 'error=' + closedVote.error);
  check('마감 후 투표 사유 = closed', closedVote.error === 'closed', 'error=' + closedVote.error);
  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });

  /* 퀴즈 답 */
  await api.call('adminLogin', { pin: PIN });
  const ask = await api.call('askQuestion', { pin: PIN, qid: 'q1' });
  check('관리자 문제 출제(정답 PIN) 성공', ask.ok === true, 'error=' + ask.error);

  const qaBad = await api.call('quizAnswer', { table: 2, qid: 'q1', answer: '양곤', pw: '0000' });
  check('quizAnswer(틀린 pw) 거부', qaBad.ok === false, 'error=' + qaBad.error);
  check('quizAnswer(틀린 pw) 사유 = auth', qaBad.error === 'auth', 'error=' + qaBad.error);
  const rawBadQ = await rawRead('quizans/q1/2');
  check('quizAnswer(틀린 pw) 서버 기록 없음', !rawBadQ.data, rawBadQ.data ? JSON.stringify(rawBadQ.data) : '없음');

  const qaOk = await api.call('quizAnswer', { table: 1, qid: 'q1', answer: '양곤', pw: PW[1] });
  check('quizAnswer(정답 pw) 성공', qaOk.ok === true, 'error=' + qaOk.error);
  const rawOkQ = await rawRead('quizans/q1/1');
  check('서버에 퀴즈 답 기록 존재', !!(rawOkQ.data && rawOkQ.data.answer), rawOkQ.data ? JSON.stringify(rawOkQ.data) : '없음');
  const rawNoProofQ = await rawWrite('quizans/q1/3', { qid: 'q1', answer: '양곤' });
  check('인증 없이 quizans/q1/3 직접 쓰기 → 401/403', denied(rawNoProofQ), 'HTTP ' + rawNoProofQ.status);

  const qaDup = await api.call('quizAnswer', { table: 1, qid: 'q1', answer: '양곤', pw: PW[1] });
  check('같은 테이블 중복 답 거부', qaDup.ok === false, 'error=' + qaDup.error);
  const qaStale = await api.call('quizAnswer', { table: 3, qid: 'q2', answer: '떡국', pw: PW[3] });
  check('지난 문제(q2)에 답 거부', qaStale.ok === false, 'error=' + qaStale.error);
  check('지난 문제 사유 = stale question', qaStale.error === 'stale question', 'error=' + qaStale.error);

  /* ---------- 6. 정답 공개 ---------- */
  section('D. 정답 공개 (마감 전에는 정답이 보이지 않는다)');
  const openSt = await api.call('getState');
  check('출제 중에는 정답 본문 비공개', !!(openSt.question && !openSt.question.answerText),
    'answerText=' + JSON.stringify(openSt.question && openSt.question.answerText));
  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'quiz', open: false });
  const closedSt = await api.call('getState');
  check('마감 후 정답 공개', !!(closedSt.question && closedSt.question.answerText),
    'answerText=' + JSON.stringify(closedSt.question && closedSt.question.answerText));
  check('마감 상태 표시', closedSt.closed === true, 'closed=' + closedSt.closed);
  await api.call('adminLogin', { pin: PIN });
  await api.call('askQuestion', { pin: PIN, qid: 'q2' });
  const newSt = await api.call('getState');
  check('새 문제 출제 시 이전 정답 제거', !!(newSt.question && !newSt.question.answerText),
    'answerText=' + JSON.stringify(newSt.question && newSt.question.answerText));

  /* ---------- 7. 화면 계약 (모드값 · 오류 이름) ---------- */
  section('E. 화면 계약 — 모드 저장값과 오류 이름');
  await api.call('adminLogin', { pin: PIN });

  const transit = await api.call('setMode', { pin: PIN, mode: 'transit', open: true });
  const transitRaw = await rawRead('state/pub/data/mode');
  const transitSt = await api.call('getState');
  check('setMode transit → 저장값 transit_open', transit.ok === true && transit.mode === 'transit_open' && transitRaw.data === 'transit_open',
    '저장=' + JSON.stringify(transitRaw.data));
  check('getState transit → mode=transit, closed=false', transitSt.mode === 'transit' && transitSt.closed === false,
    `mode=${transitSt.mode} closed=${transitSt.closed}`);

  const result = await api.call('setMode', { pin: PIN, mode: 'result', open: true });
  const resultRaw = await rawRead('state/pub/data/mode');
  const resultSt = await api.call('getState');
  check('setMode result → 저장값 result_open', result.ok === true && result.mode === 'result_open' && resultRaw.data === 'result_open',
    '저장=' + JSON.stringify(resultRaw.data));
  check('getState result → mode=result, closed=false', resultSt.mode === 'result' && resultSt.closed === false,
    `mode=${resultSt.mode} closed=${resultSt.closed}`);

  const transitVote = await api.call('vote', { table: 4, team: 0, pw: PW[4] });
  check('transit 모드에서 투표 → closed', transitVote.ok === false && transitVote.error === 'closed', 'error=' + transitVote.error);

  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  const voteRaw = await rawRead('state/pub/data/mode');
  const voteSt = await api.call('getState');
  check('setMode vote → 저장값 vote_open', voteRaw.data === 'vote_open', '저장=' + JSON.stringify(voteRaw.data));
  check('getState vote → mode=vote, closed=false', voteSt.mode === 'vote' && voteSt.closed === false,
    `mode=${voteSt.mode} closed=${voteSt.closed}`);

  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: false });
  const closedRaw = await rawRead('state/pub/data/mode');
  const closedSt2 = await api.call('getState');
  check('setMode 마감 → 저장값 vote_closed', closedRaw.data === 'vote_closed', '저장=' + JSON.stringify(closedRaw.data));
  check('getState 마감 → mode=vote, closed=true', closedSt2.mode === 'vote' && closedSt2.closed === true,
    `mode=${closedSt2.mode} closed=${closedSt2.closed}`);

  /* 오류 이름 5종 */
  const errTableLogin = await api.call('tableLogin', { table: 5, pw: '0000' });
  check('tableLogin(틀린 pw) 사유 = auth', errTableLogin.ok === false && errTableLogin.error === 'auth', 'error=' + errTableLogin.error);

  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  const errAuth = await api.call('vote', { table: 5, team: 0, pw: '0000' });
  check('vote(틀린 pw) 사유 = auth', errAuth.ok === false && errAuth.error === 'auth', 'error=' + errAuth.error);
  const okVote = await api.call('vote', { table: 5, team: 1, pw: PW[5] });
  check('vote(정상) 성공', okVote.ok === true, 'error=' + okVote.error);
  const errDup = await api.call('vote', { table: 5, team: 1, pw: PW[5] });
  check('vote(중복) 사유 = already voted', errDup.ok === false && errDup.error === 'already voted', 'error=' + errDup.error);
  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: false });
  const errClosed = await api.call('vote', { table: 6, team: 1, pw: PW[6] });
  check('vote(마감) 사유 = closed', errClosed.ok === false && errClosed.error === 'closed', 'error=' + errClosed.error);

  await api.call('adminLogin', { pin: PIN });
  await api.call('askQuestion', { pin: PIN, qid: 'q2' });
  const errStale = await api.call('quizAnswer', { table: 6, qid: 'q3', answer: '체주팅바데', pw: PW[6] });
  check('quizAnswer(지난 문제) 사유 = stale question', errStale.ok === false && errStale.error === 'stale question', 'error=' + errStale.error);
  const okQa = await api.call('quizAnswer', { table: 6, qid: 'q2', answer: 0, pw: PW[6] });
  check('quizAnswer(정상) 성공', okQa.ok === true, 'error=' + okQa.error);
  const errAlready = await api.call('quizAnswer', { table: 6, qid: 'q2', answer: 0, pw: PW[6] });
  check('quizAnswer(중복) 사유 = already', errAlready.ok === false && errAlready.error === 'already', 'error=' + errAlready.error);

  /* ---------- 결과 ---------- */
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + '='.repeat(58));
  console.log(`전체 ${results.length}항목 · 성공 ${results.length - failed.length} · 실패 ${failed.length}`);
  if (failed.length) {
    console.log('실패 항목:');
    failed.forEach((f) => console.log('  ✗ ' + f.name + (f.detail ? ' — ' + f.detail : '')));
  }
  console.log('='.repeat(58));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('검증 스크립트 오류:', e);
  process.exit(2);
});
