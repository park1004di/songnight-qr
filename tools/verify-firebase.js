#!/usr/bin/env node
/* ============================================================
   Firebase RTDB 로컬 검증 스크립트
   ------------------------------------------------------------
  Firebase RTDB 에뮬레이터(또는 실서버) 를 대상으로
   완료 기준을 그대로 검증합니다.

     1) 시크릿(비로그인) 모드에서 14개 액션 전부 동작
     2) 관리자 동작 두 개 연속/동시 실행 → 겹쳐도 실패하지 않음 (PIN 오류 방지)
     3) 동시 40테이블 투표 → 40표 전부 기록, 중복 투표 전부 거부
     4) 권한 규칙 — 틀린 비밀번호 / 무승인 쓰기 / 민감 경로 접근 거부
     5) 상태 전환 후 읽기 지연 100회 측정 (평균 1초 미만, 최대 3초)
     6) 빠른 정답 순위가 제출순과 정확히 일치

   사용법:
     # 에뮬레이터 (권장)
     npx firebase emulators:start --only database --project demo-songnight
     node tools/verify-firebase.js

     # 실서버
     node tools/verify-firebase.js --url "https://<project>-default-rtdb.firebaseio.com" \
        --pin 1226 --no-seed
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const FBApi = require('../firebase-api.js');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (!v || v.startsWith('--')) ? true : v;
}

const URL_ = arg('url', 'http://127.0.0.1:9000?ns=demo-songnight');
const PIN = String(arg('pin', '1226'));
const SALT = String(arg('salt', 'songnight-2026-mn'));
const SEED_FILE = path.resolve(ROOT, String(arg('seed', 'docs/firebase-seed.json')));
const DO_SEED = arg('no-seed', false) !== true;
const IS_EMULATOR = /^https?:\/\/127\.0\.0\.1|^https?:\/\/localhost/.test(URL_);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail !== undefined && detail !== '' ? ' — ' + detail : ''}`);
}
function section(t) { console.log('\n▶ ' + t); }

const api = FBApi.create({ baseUrl: URL_, salt: SALT, apiKey: '', timeoutMs: 15000 });

/* 에뮬레이터 관리자 우회 (owner 토큰) — 규칙 무시 시드용 */
async function adminWrite(pathname, body, method) {
  const base = URL_.split('?')[0];
  const query = URL_.includes('?') ? URL_.split('?')[1] : '';
  const url = `${base}/${String(pathname).replace(/^\/+/, '')}.json${query ? '?' + query : ''}`;
  const r = await fetch(url, {
    method: method || 'PUT',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer owner' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.status, text: await r.text() };
}

async function rawWrite(pathname, body, method, auth) {
  const base = URL_.split('?')[0];
  const query = URL_.includes('?') ? URL_.split('?')[1] : '';
  const url = `${base}/${String(pathname).replace(/^\/+/, '')}.json${query ? '?' + query : ''}`;
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers['Authorization'] = 'Bearer ' + auth;
  const r = await fetch(url, {
    method: method || 'PUT',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.status, text: await r.text() };
}

async function rawRead(pathname) {
  const base = URL_.split('?')[0];
  const query = URL_.includes('?') ? URL_.split('?')[1] : '';
  const url = `${base}/${String(pathname).replace(/^\/+/, '')}.json${query ? '?' + query : ''}`;
  const r = await fetch(url, { method: 'GET' });
  let data = null;
  try { data = JSON.parse(await r.text()); } catch (e) { /* noop */ }
  return { status: r.status, data };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async function main() {
  console.log('Firebase RTDB 검증 — 대상: ' + URL_);
  console.log('(에뮬레이터 규칙 강제 ON / 실서버는 동일 규칙 적용)');

  /* ---------- 0. 시드 ---------- */
  section('0. 초기 데이터 준비');

  /* ---------- 0-1. 규칙 적용 확인 (네임스페이스 함정 방지) ---------- */
  section('0-1. 보안 규칙 적용 확인');
  /* 탐침은 secrets/tablePws/0 을 쓴다.
     secrets/adminPin 에 쓰면, 규칙이 적용되지 않은 네임스페이스(거짓 성공 상태)에서
     관리자 PIN 해시까지 덮어써 버리기 때문이다. 표 비밀번호 한 칸이 그보다 낫다. */
  const ruleProbe = await rawWrite('secrets/tablePws/0', { h: 'probe' }, 'PUT');
  const rulesOn = ruleProbe.status === 401 || ruleProbe.status === 403;
  check('규칙 강제 확인 (무승인 secrets 쓰기 → 401/403)', rulesOn, 'HTTP ' + ruleProbe.status);
  if (!rulesOn) {
    console.log('  ⛔ 규칙이 적용되지 않는 네임스페이스입니다.');
    console.log('     에뮬레이터가 여는 네임스페이스는 "<프로젝트ID>-default-rtdb" 입니다.');
    console.log('     ?ns 에 프로젝트ID 를 그대로 넣으면 규칙 없는 네임스페이스가 열립니다.');
    process.exit(2);
  }

  if (DO_SEED) {
    if (!IS_EMULATOR) {
      console.log('  ⚠️  실서버에서는 시드를 건너뜁니다 (콘솔 Import JSON 사용)');
    } else {
      const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
      const r = await adminWrite('', seed, 'PUT');
      check('시드 적재', r.status === 200, 'HTTP ' + r.status);
    }
  }

  const seedPw = (() => {
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    const pws = {};
    const node = (seed.secrets && seed.secrets.tablePws) || seed.tablePws || {};
    Object.keys(node).forEach((k) => { pws[k] = node[k].pw; });
    return pws;
  })();

  /* ---------- 1. 권한 규칙 (투표 전 상태에서) ---------- */
  section('1. 권한 규칙 — 무승인/오답 쓰기 거부');
  const st0 = await api.call('getState');
  check('getState (비로그인 공개 조회)', st0.ok === true, JSON.stringify(st0).slice(0, 80));

  const badVote = await api.call('vote', { table: 1, team: 0, pw: '0000' });
  check('틀린 테이블 비밀번호 투표 거부', badVote.ok === false, 'error=' + badVote.error);

  const noAuthMode = await rawWrite('state/pub/data/mode', 'vote', 'PUT');
  check('무승인 상태 쓰기 직접 시도 → 401/403', noAuthMode.status === 401 || noAuthMode.status === 403, 'HTTP ' + noAuthMode.status);

  const noAuthPin = await rawWrite('secrets/adminPin', { h: 'forged' }, 'PUT');
  check('관리자 PIN 노드 직접 덮어쓰기 → 401/403', noAuthPin.status === 401 || noAuthPin.status === 403, 'HTTP ' + noAuthPin.status);

  const secretRead = await rawRead('secrets');
  check('민감 경로(/secrets) 읽기 → 401/403', secretRead.status === 401 || secretRead.status === 403, 'HTTP ' + secretRead.status);

  const noProofVote = await rawWrite('votes/1', { team: 0, ts: 1 }, 'PUT');
  check('인증 스탬프 없는 투표 직접 쓰기 → 401/403', noProofVote.status === 401 || noAuthMode.status === 403, 'HTTP ' + noProofVote.status);

  const wrongPinMode = await api.call('setMode', { pin: '9999', mode: 'vote', open: true });
  check('틀린 관리자 PIN 상태 전환 거부', wrongPinMode.ok === false, 'error=' + wrongPinMode.error);

  /* 스탬프가 남아있지 않아야 남은 인증으로 상태를 못 바꾼다 */
  const leftover = await rawWrite('state/pub/data', { mode: 'vote', closed: false }, 'PUT');
  check('로그인 후 남은 인증 없이 상태 쓰기 거부', leftover.status === 401 || leftover.status === 403, 'HTTP ' + leftover.status);
  const leftoverVote = await rawWrite('votes/1', { team: 0, ts: 1 }, 'PUT');
  check('인증 없이 투표 쓰기 거부', leftoverVote.status === 401 || leftoverVote.status === 403, 'HTTP ' + leftoverVote.status);

  /* ---------- 2. 14개 액션 ---------- */
  section('2. 시크릿 모드 14개 액션');
  const acts = {};

  acts.version = await api.call('version');
  check('version', acts.version.ok === true, acts.version.version);

  acts.getState = await api.call('getState');
  check('getState', acts.getState.ok === true && Array.isArray(acts.getState.teams), `mode=${acts.getState.mode} teams=${(acts.getState.teams || []).length}`);

  acts.tableLogin = await api.call('tableLogin', { table: 1, pw: seedPw['1'] });
  check('tableLogin (정답 비밀번호)', acts.tableLogin.ok === true);
  const tableLoginBad = await api.call('tableLogin', { table: 1, pw: '0000' });
  check('tableLogin (틀린 비밀번호 거부)', tableLoginBad.ok === false, 'error=' + tableLoginBad.error);

  acts.adminLogin = await api.call('adminLogin', { pin: PIN });
  check('adminLogin (정답 PIN)', acts.adminLogin.ok === true);
  const adminLoginBad = await api.call('adminLogin', { pin: '9999' });
  check('adminLogin (틀린 PIN 거부)', adminLoginBad.ok === false, 'error=' + adminLoginBad.error);
  acts.adminLogin = await api.call('adminLogin', { pin: PIN });

  acts.setMode = await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  check('setMode (투표 열기)', acts.setMode.ok === true);

  acts.highlight = await api.call('highlight', { pin: PIN, team: '1팀' });
  check('highlight', acts.highlight.ok === true);

  acts.setTeams = await api.call('setTeams', { pin: PIN, teams: '1팀|2팀|3팀', songs: '가요|가요|가요' });
  check('setTeams', acts.setTeams.ok === true);

  acts.listQuestions = await api.call('listQuestions', { pin: PIN });
  check('listQuestions', acts.listQuestions.ok === true && (acts.listQuestions.questions || []).length > 0, `${(acts.listQuestions.questions || []).length}개`);

  acts.listTablePws = await api.call('listTablePws', { pin: PIN });
  check('listTablePws (관리자 전용 읽기)', acts.listTablePws.ok === true && (acts.listTablePws.pws || []).length === 40, `${(acts.listTablePws.pws || []).length}개`);

  acts.nextQuestion = await api.call('nextQuestion', { pin: PIN });
  check('nextQuestion', acts.nextQuestion.ok === true, acts.nextQuestion.question ? acts.nextQuestion.question.id : '');

  acts.askQuestion = await api.call('askQuestion', { pin: PIN, qid: 'q3' });
  check('askQuestion', acts.askQuestion.ok === true, acts.askQuestion.question ? acts.askQuestion.question.id : '');

  /* 투표는 mode=vote 일 때만 서버가 받아준다 (규칙이 서버에서 강제) */
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  acts.vote = await api.call('vote', { table: 1, team: 0, pw: seedPw['1'] });
  check('vote (표 1개)', acts.vote.ok === true, 'error=' + acts.vote.error);

  const dupVote = await api.call('vote', { table: 1, team: 0, pw: seedPw['1'] });
  check('vote 중복 → 거부', dupVote.ok === false, 'error=' + dupVote.error);

  await api.call('setMode', { pin: PIN, mode: 'vote', open: false });
  const closedVote = await api.call('vote', { table: 2, team: 0, pw: seedPw['2'] });
  check('마감 후 투표 거부', closedVote.ok === false, 'error=' + closedVote.error);
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });

  await api.call('askQuestion', { pin: PIN, qid: 'q3' });
  acts.quizAnswer = await api.call('quizAnswer', { table: 1, qid: 'q3', answer: '체주팅바데', pw: seedPw['1'] });
  check('quizAnswer', acts.quizAnswer.ok === true, 'error=' + acts.quizAnswer.error);
  const dupAnswer = await api.call('quizAnswer', { table: 1, qid: 'q3', answer: '체주팅바데', pw: seedPw['1'] });
  check('quizAnswer 중복 → 거부', dupAnswer.ok === false, 'error=' + dupAnswer.error);

  /* ---------- 2-1. 관리자 동작 연속·동시 실행 ---------- */
  section('2-1. 관리자 동작 연속·동시 실행 (겹쳐도 실패하지 않아야 함)');
  const seq1 = await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  const seq2 = await api.call('highlight', { pin: PIN, team: '연속팀' });
  check('관리자 동작 두 개 연속 실행 (둘 다 성공)',
    seq1.ok === true && seq2.ok === true,
    `setMode=${seq1.ok ? 'ok' : seq1.error} / highlight=${seq2.ok ? 'ok' : seq2.error}`);

  /* 관리자 스탬프는 "단회용 열쇠"라, 동작이 겹치면 서로를 지워서 한쪽이
     'auth'(화면에는 PIN 오류로 보임)로 실패했다.
     지금은 ① 같은 탭 안의 관리자 동작은 큐로 직렬화하고
             ② 다른 기기와 겹치면 짧게(250ms·400ms) 기다렸다가 다시 시도한다. */
  const sameTab = await Promise.all([
    api.call('setMode', { pin: PIN, mode: 'quiz', open: true }),
    api.call('highlight', { pin: PIN, team: '동시팀' }),
    api.call('setTeams', { pin: PIN, teams: 'A팀|B팀|C팀', songs: '가요|가요|가요' })
  ]);
  check('관리자 동작 3개 동시 실행 (같은 탭) 전부 성공',
    sameTab.every((r) => r.ok === true),
    sameTab.map((r) => (r.ok ? 'ok' : r.error)).join(','));

  /* 별도 클라이언트 = 서로 다른 기기(노트북 + 폰)로 보는 시나리오 */
  const api2 = FBApi.create({ baseUrl: URL_, salt: SALT, apiKey: '', timeoutMs: 15000 });
  const twoDevices = await Promise.all([
    Promise.all([
      api.call('setMode', { pin: PIN, mode: 'vote', open: true }),
      api.call('highlight', { pin: PIN, team: '기기1팀' })
    ]),
    Promise.all([
      api2.call('setTeams', { pin: PIN, teams: 'D팀|E팀|F팀', songs: '가요|가요|가요' }),
      api2.call('highlight', { pin: PIN, team: '기기2팀' })
    ])
  ]);
  const flatDevices = twoDevices.reduce((a, b) => a.concat(b), []);
  check('관리자 동작 4개 동시 실행 (서로 다른 기기 2대) 전부 성공',
    flatDevices.every((r) => r.ok === true),
    flatDevices.map((r) => (r.ok ? 'ok' : r.error)).join(','));

  /* ---------- 3. 40테이블 동시 투표 ---------- */
  section('3. 40테이블 동시 투표');
  await api.call('adminLogin', { pin: PIN });
  /* 앞 단계에서 1번 테이블이 이미 투표했으므로 기록을 초기화한 뒤 시작한다 */
  await api.call('seedDemo', { pin: PIN });
  /* 실제 행사 조건(5팀) 으로 되돌려 집계가 온전한지 확인한다 */
  await api.call('setTeams', {
    pin: PIN,
    teams: '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)',
    songs: '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지'
  });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });

  const tables = Array.from({ length: 40 }, (_, i) => i + 1);
  const voteResults = await Promise.all(tables.map((t) =>
    api.call('vote', { table: t, team: (t - 1) % 5, pw: seedPw[String(t)] })
  ));
  const voted = voteResults.filter((r) => r.ok === true).length;
  check('동시 40표 전부 기록', voted === 40, `${voted}/40 성공`);

  const stAfter = await api.call('getState');
  check('투표 수 40', stAfter.voteCount === 40, 'voteCount=' + stAfter.voteCount);
  const sum = (stAfter.votes || []).reduce((a, b) => a + b, 0);
  check('팀별 집계 합계 40', sum === 40, `합계=${sum} 분포=[${(stAfter.votes || []).join(',')}]`);

  const dupResults = await Promise.all(tables.map((t) =>
    api.call('vote', { table: t, team: (t - 1) % 5, pw: seedPw[String(t)] })
  ));
  const rejected = dupResults.filter((r) => r.ok === false).length;
  check('중복 투표 40건 전부 거부', rejected === 40, `${rejected}/40 거부`);

  const stAfterDup = await api.call('getState');
  check('중복 후에도 투표 수 40 유지', stAfterDup.voteCount === 40, 'voteCount=' + stAfterDup.voteCount);

  /* ---------- 4. 빠른 정답 순위 ---------- */
  section('4. 빠른 정답 순위 (서버 타임스탬프 = 제출순)');
  await api.call('adminLogin', { pin: PIN });
  await api.call('askQuestion', { pin: PIN, qid: 'q5' });
  const order = [7, 3, 19, 25, 11];
  for (const t of order) {
    await api.call('quizAnswer', { table: t, qid: 'q5', answer: '대한항공 왕복 항공권', pw: seedPw[String(t)] });
    await sleep(120);
  }
  const stQ = await api.call('getState');
  const got = (stQ.answerOrder || []).slice(0, order.length);
  check('빠른 정답 순위 = 제출순', JSON.stringify(got) === JSON.stringify(order), `기대 ${JSON.stringify(order)} / 실제 ${JSON.stringify(got)}`);

  /* ---------- 5. 읽기 지연 ---------- */
  section('5. 상태 전환 후 읽기 지연 100회 측정');
  await api.call('adminLogin', { pin: PIN });
  await api.call('setMode', { pin: PIN, mode: 'vote', open: true });
  const lat = [];
  for (let i = 0; i < 100; i++) {
    const t0 = Date.now();
    await api.call('getState');
    lat.push(Date.now() - t0);
  }
  const avg = lat.reduce((a, b) => a + b, 0) / lat.length;
  const max = Math.max.apply(null, lat);
  const min = Math.min.apply(null, lat);
  console.log(`  평균 ${avg.toFixed(1)}ms · 최소 ${min}ms · 최대 ${max}ms (n=${lat.length})`);
  check('읽기 지연 평균 1초 미만', avg < 1000, avg.toFixed(1) + 'ms');
  check('읽기 지연 최대 3초 미만', max < 3000, max + 'ms');

  /* ---------- 6. seedDemo ---------- */
  section('6. seedDemo (초기화)');
  await api.call('adminLogin', { pin: PIN });
  const seedRes = await api.call('seedDemo', { pin: PIN });
  check('seedDemo', seedRes.ok === true, 'quizCount=' + seedRes.quizCount);
  const stSeed = await api.call('getState');
  check('seedDemo 후 투표 초기화', stSeed.voteCount === 0, 'voteCount=' + stSeed.voteCount);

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
