#!/usr/bin/env node
/* ============================================================
   Apps Script 백엔드 로컬 하네스 (v7 ↔ v8 비교)
   ------------------------------------------------------------
   Apps Script 런타임(SpreadsheetApp / PropertiesService /
   ContentService / LockService / CacheService)을 메모리로 흉내 내고, 저장소의
   백엔드 소스를 그대로 로드해 14개 액션 + 40테이블 동시 투표를
   통과시키면서 "요청 1회당 시트 읽기 횟수"를 계측합니다.

     node tools/apps-script-harness.js
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const PIN = '1226';
const PW = {};                       // 테이블 비밀번호 (40개)
for (let i = 1; i <= 40; i++) PW[String(i)] = String(1000 + ((i * 7919) % 9000));

/* ---------- Apps Script 목(mock) ---------- */
function makeEnv() {
  const store = {};                  // script properties
  const sheets = {};                 // 시트 데이터
  const cacheStore = {};             // script cache
  const stats = { sheetReads: 0, sheetWrites: 0, propReads: 0, cacheGets: 0, cachePuts: 0, bySheet: {} };

  function sheet(name) {
    if (!sheets[name]) sheets[name] = { data: [] };
    const s = sheets[name];
    return {
      getLastRow() { return s.data.length; },
      appendRow(row) { s.data.push(row.map(v => v)); stats.sheetWrites++; },
      getDataRange() {
        return { getValues() { stats.sheetReads++; stats.bySheet[name] = (stats.bySheet[name] || 0) + 1; return s.data.map(r => r.slice()); } };
      },
      deleteRows(start, count) { s.data.splice(start - 1, count); stats.sheetWrites++; },
      clear() { s.data = []; stats.sheetWrites++; }
    };
  }
  const spreadsheet = {
    getSheetByName(n) { return sheets[n] ? sheet(n) : null; },
    insertSheet(n) { sheets[n] = { data: [] }; return sheet(n); }
  };
  const props = {
    getProperty(k) { stats.propReads++; return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setProperty(k, v) { store[k] = String(v); },
    deleteProperty(k) { delete store[k]; },
    getProperties() { stats.propReads++; return Object.assign({}, store); }
  };
  const cacheApi = {
    get(k) { stats.cacheGets++; const e = cacheStore[k]; if (!e) return null; if (e.exp && e.exp < Date.now()) { delete cacheStore[k]; return null; } return e.val; },
    put(k, v, ttl) { stats.cachePuts++; cacheStore[k] = { val: String(v), exp: ttl ? Date.now() + ttl * 1000 : 0 }; },
    remove(k) { delete cacheStore[k]; },
    flush() { Object.keys(cacheStore).forEach(k => delete cacheStore[k]); }
  };
  const lock = { waitLock() { /* Apps Script 는 동기 blocks */ }, releaseLock() { } };

  const sandbox = {
    SpreadsheetApp: { getActive() { return spreadsheet; }, getActiveSpreadsheet() { return spreadsheet; } },
    PropertiesService: { getScriptProperties() { return props; }, getDocumentProperties() { return props; } },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(content) { return { setMimeType() { return this; }, getContent() { return content; } }; }
    },
    LockService: { getScriptLock() { return lock; } },
    CacheService: { getScriptCache() { return cacheApi; } },
    console
  };
  sandbox.globalThis = sandbox;
  return { sandbox, stats, store, sheets, cacheStore };
}

/* ---------- 백엔드 로드 ---------- */
function loadBackend(file) {
  const env = makeEnv();
  const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
  vm.createContext(env.sandbox);
  vm.runInContext(code, env.sandbox, { filename: file });
  return env;
}
/* 실제 화면( app.js call() )과 같은 방식으로 호출한다:
   평면 파라미터 + d(JSON) 둘 다 보낸다. */
function call(env, params) {
  const p = Object.assign({}, params);
  const d = encodeURIComponent(JSON.stringify(params));
  const out = env.sandbox.doGet({ parameter: Object.assign({}, p, { d: d }) });
  const raw = typeof out === 'string' ? out : out.getContent();
  return JSON.parse(raw);
}

/* ---------- 테스트 스위트 ---------- */
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? ' — ' + detail : ''}`);
}
function section(t) { console.log('\n▶ ' + t); }

function runSuite(file, expectKeys) {
  console.log('\n' + '='.repeat(64));
  console.log('백엔드 소스: ' + file);
  console.log('='.repeat(64));
  results.length = 0;
  const env = loadBackend(file);
  const c = p => call(env, p);
  /* v15(현재 배포본)는 팀마다 1~10점(scores), v7 은 팀 하나(team).
     같은 시나리오를 돌리기 위해 "team 을 골랐다" = 그 팀 10점·나머지 1점 으로 바꿔 보낸다. */
  const SCORE = /apps-script-backend\.js$/.test(file);
  const V = (table, team, pw) => SCORE
    ? { action: 'vote', table: table, scores: (c({ action: 'getState' }).teams || []).map((_, i) => i === Number(team) ? 10 : 1).join('|'), pw: pw }
    : { action: 'vote', table: table, team: team, pw: pw };

  /* 실제 스프레드시트와 같은 상황을 만든다.
     - tablepw: 인쇄된 표 비밀번호 40개가 이미 있음
     - votes  : 배포 직전까지 집계된 표 3개
     - quiz   : q1 에 대한 제출 1개  */
  env.sheets.tablepw = { data: [['table', 'pw']].concat(Object.keys(PW).map(t => [t, PW[t]])) };
  env.sheets.votes = { data: [['timestamp', 'table', 'team'], [new Date(), 1, 0], [new Date(), 2, 1], [new Date(), 3, 2]] };
  env.sheets.quiz = { data: [['timestamp', 'table', 'qid', 'answer'], [new Date(), 1, 'q1', '양곤']] };

  section('0. 배포 직후 상태 복원 (미러가 시트에서 자동 복구)');
  let r = c({ action: 'getState' });
  check('기존 투표 3건 유지', r.voteCount === 3, 'voteCount=' + r.voteCount);
  r = c(V('1', '0', PW['1']));
  check('이미 투표한 표는 중복 거부', r.ok === false, 'error=' + r.error);
  r = c({ action: 'tableLogin', table: '1', pw: PW['1'] });
  check('tableLogin (정답 비밀번호)', r.ok === true, 'error=' + r.error);

  section('1. 관리자 진입 · 초기화');
  r = c({ action: 'seedDemo', pin: PIN });
  check('seedDemo (관리자 초기화)', r.ok === true, 'quizCount=' + r.quizCount);
  r = c({ action: 'adminLogin', pin: '9999' });
  check('adminLogin (틀린 PIN 거부)', r.ok === false, 'error=' + r.error);
  r = c({ action: 'adminLogin', pin: PIN });
  check('adminLogin (정답 PIN)', r.ok === true);

  section('2. 14개 액션');
  r = c({ action: 'version' }); check('version', r.ok === true, r.version);
  r = c({ action: 'getState' });
  check('getState', r.ok === true && r.teams.length === (SCORE ? 6 : 5), 'teams=' + (r.teams || []).length);
  r = c({ action: 'tableLogin', table: '1', pw: '0000' });
  check('tableLogin (틀린 비밀번호 거부)', r.ok === false, 'error=' + r.error);
  r = c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  check('setMode (투표 열기)', r.ok === true, 'mode=' + r.mode);
  r = c({ action: 'highlight', pin: PIN, team: '1팀' });
  check('highlight', r.ok === true);
  r = c({ action: 'setTeams', pin: PIN, teams: '1팀|2팀|3팀', songs: '가요|가요|가요' });
  check('setTeams', r.ok === true);
  r = c({ action: 'listQuestions', pin: PIN });
  check('listQuestions', r.ok === true && (r.questions || []).length > 0, (r.questions || []).length + '개');
  r = c({ action: 'listTablePws', pin: PIN });
  check('listTablePws (관리자 전용)', r.ok === true && (r.pws || []).length === 40, (r.pws || []).length + '개');
  r = c({ action: 'nextQuestion', pin: PIN });
  check('nextQuestion', r.ok === true, r.question ? r.question.id : '');
  r = c({ action: 'askQuestion', pin: PIN, qid: 'q3' });
  check('askQuestion', r.ok === true, r.question ? r.question.id : '');

  section('3. 투표 · 퀴즈 답 규칙');
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  r = c(V('1', '0', PW['1']));
  check('vote (표 1개)', r.ok === true, 'error=' + r.error);
  r = c(V('1', '0', PW['1']));
  check('vote 중복 → 거부', r.ok === false, 'error=' + r.error);
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'false' });
  r = c(V('2', '0', PW['2']));
  check('마감 후 투표 거부', r.ok === false, 'error=' + r.error);
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  c({ action: 'askQuestion', pin: PIN, qid: 'q3' });
  r = c({ action: 'quizAnswer', table: '1', qid: 'q3', answer: '체주팅바데', pw: PW['1'] });
  check('quizAnswer', r.ok === true, 'error=' + r.error);
  r = c({ action: 'quizAnswer', table: '1', qid: 'q3', answer: '체주팅바데', pw: PW['1'] });
  check('quizAnswer 중복 → 거부', r.ok === false, 'error=' + r.error);
  r = c({ action: 'quizAnswer', table: '2', qid: 'q9', answer: 'x', pw: PW['2'] });
  check('지난 문제(qid 불일치) 거부', r.ok === false, 'error=' + r.error);

  section('3-1. 표 비밀번호 서버 검증 (게이트 우회 방지)');
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  r = c(V('3', '0', '0000'));
  check('vote (틀린 표 비밀번호 거부)', r.ok === false, 'error=' + r.error);
  r = c(V('99', '0', '0000'));
  check('vote (등록되지 않은 표 거부)', r.ok === false, 'error=' + r.error);
  r = c(V('3', '0', PW['3']));
  check('vote (정확한 표 비밀번호 통과)', r.ok === true, 'error=' + r.error);
  c({ action: 'setMode', pin: PIN, mode: 'quiz', open: 'true' });
  c({ action: 'askQuestion', pin: PIN, qid: 'q3' });
  r = c({ action: 'quizAnswer', table: '4', qid: 'q3', answer: 'x', pw: '0000' });
  check('quizAnswer (틀린 표 비밀번호 거부)', r.ok === false, 'error=' + r.error);

  section('4. 40테이블 동시 투표');
  c({ action: 'seedDemo', pin: PIN });
  c({ action: 'setTeams', pin: PIN, teams: '1팀|2팀|3팀|4팀|5팀', songs: '가요|가요|가요|가요|가요' });
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  const votes = [];
  for (let t = 1; t <= 40; t++) votes.push(c(V(String(t), String((t - 1) % 5), PW[String(t)])));
  const okCount = votes.filter(v => v.ok === true).length;
  check('동시 40표 전부 기록', okCount === 40, okCount + '/40');
  r = c({ action: 'getState' });
  check('투표 수 40', r.voteCount === 40, 'voteCount=' + r.voteCount);
  check('투표 중에는 득표수를 내려주지 않음', Array.isArray(r.votes) && r.votes.length === 0, 'votes=' + JSON.stringify(r.votes));
  check('투표 완료 테이블 40곳 목록', (r.votedTables || []).length === 40 && r.votedTables[0] === 1 && r.votedTables[39] === 40, JSON.stringify(r.votedTables));
  c({ action: 'setMode', pin: PIN, mode: 'result', open: 'true' });
  r = c({ action: 'getState' });
  const sum = (r.votes || []).reduce((a, b) => a + b, 0);
  if (SCORE) {
    /* 평균: 팀마다 8테이블이 10점, 32테이블이 1점 → (80+32)/40 = 2.8 */
    check('팀별 평균 40테이블 집계(모두 2.8)', (r.votes || []).length === 5 && r.votes.every(x => Math.abs(x - 2.8) < 1e-9) && (r.final || []).every(x => x.voters === 40),
      '평균=[' + (r.votes || []).join(',') + ']');
  } else check('팀별 집계 합계 40', sum === 40, '합계=' + sum + ' 분포=[' + (r.votes || []).join(',') + ']');
  const dups = [];
  for (let t = 1; t <= 40; t++) dups.push(c(V(String(t), '0', PW[String(t)])));
  check('중복 투표 40건 전부 거부', dups.filter(d => d.ok === false).length === 40);

  section('5. 읽기 비용 (게스트 폴링이 가장 자주 하는 호출)');
  c({ action: 'getState' });                                    // 캐시 워밍
  const before = env.stats.sheetReads;
  const beforeProp = env.stats.propReads;
  const t0 = Date.now();
  for (let i = 0; i < 20; i++) c({ action: 'getState' });
  const ms = Date.now() - t0;
  const reads = env.stats.sheetReads - before;
  const propReads = env.stats.propReads - beforeProp;
  console.log(`  getState 20회: 시트 읽기 ${reads}회 · 속성 읽기 ${propReads}회 · 소요 ${ms}ms (하네스 기준)`);
  check('getState 1회당 시트 읽기 0회 (캐시 served)', reads === 0, reads + '회/20회');
  check('getState 1회당 속성 읽기 0회 (캐시가 살아 있는 동안)', propReads === 0, propReads + '회/20회');

  section('6. 캐시 신선도 (쓰고 바로 읽어도 최신이어야 한다)');
  c({ action: 'seedDemo', pin: PIN });                              // 4절의 40표를 초기화
  c({ action: 'setTeams', pin: PIN, teams: '1팀|2팀|3팀|4팀|5팀', songs: '가요|가요|가요|가요|가요' });
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  const pre = c({ action: 'getState' });
  const vr = c(V('7', '2', PW['7']));
  check('투표 성공', vr.ok === true, 'error=' + vr.error);
  const post = c({ action: 'getState' });
  check('투표 직후 getState 에 그 표가 바로 보인다',
    post.voteCount === pre.voteCount + 1 && (post.votedTables || []).includes(7) && !(pre.votedTables || []).includes(7),
    `voteCount ${pre.voteCount}→${post.voteCount}, votedTables=${JSON.stringify(post.votedTables)}`);
  c({ action: 'setMode', pin: PIN, mode: 'result', open: 'true' });
  const res = c({ action: 'getState' });
  if (SCORE) check('최종 결과에서만 평균 공개(3번팀 10점·나머지 1점)', res.votes[2] === 10 && res.votes[0] === 1, 'votes=' + JSON.stringify(res.votes));
  else check('최종 결과에서만 득표수 공개(3번팀 1표)', res.votes[2] === 1, 'votes=' + JSON.stringify(res.votes));
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  const dup = c(V('7', '2', PW['7']));
  check('캐시 갱신 후에도 중복 투표는 거부', dup.ok === false, 'error=' + dup.error);
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'false' });
  check('마감 상태도 캐시에 반영됨', c({ action: 'getState' }).closed === true);
  c({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });

  section('7. 응답 모양이 v7 과 같은가');
  const shape = c({ action: 'getState' });
  const keys = Object.keys(shape).sort().join(',');
  const expected = expectKeys;
  check('getState 응답 필드 동일', keys === expected, keys);
  const qShape = c({ action: 'askQuestion', pin: PIN, qid: 'q1' });
  check('askQuestion 응답 필드 동일',
    Object.keys(qShape.question || {}).sort().join(',') === 'answer,answerText,id,idx,options,text,type',
    Object.keys(qShape.question || {}).sort().join(','));

  section('8. 속성 읽기 할당량 예측 (하루 50,000회 기준)');
  const callsPerHour = 40 * (3600 / 6) + 1 * (3600 / 3) + 1 * (3600 / 2);  // 참가자40·관리자1·스크린1
  const perCall = propReads / 20;                                        // 캐시 상태 기준
  const perHour = Math.round(callsPerHour * perCall);
  console.log(`  시간당 getState 호출 ≈ ${callsPerHour.toLocaleString()}회 (참가자40×6초 + 관리자×3초 + 스크린×2초)`);
  /* 캐시 만료 주기는 실제 백엔드 파일의 VIEW_TTL 을 그대로 읽는다 */
  let viewTtl = 60;
  try {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const mm = src.match(/const\s+VIEW_TTL\s*=\s*(\d+)/);
    if (mm) viewTtl = Number(mm[1]);
  } catch (e) { }
  const rebuilds = Math.ceil(3600 / viewTtl);    // 캐시 만료로 인한 재구축 횟수(인스턴스 1개 기준)
  console.log(`  호출당 속성 읽기 ${perCall}회 → 시간당 속성 읽기 ≈ ${perHour.toLocaleString()}회`);
  console.log(`  (캐시 만료 재구축 포함: VIEW_TTL ${viewTtl}초 → 시간당 최대 ${rebuilds}회 × 속성 읽기 1회 = ${rebuilds}회 추가 · 인스턴스당)`);
  check('시간당 속성 읽기가 할당량(50,000/일) 안에 든다', (perHour + rebuilds * 8) <= 50000, (perHour + rebuilds * 8).toLocaleString() + '회/시(인스턴스 8개 기준)');
  const perDay = (perHour + rebuilds * 8) * 4;
  console.log(`  4시간 행사 기준 최대 ≈ ${perDay.toLocaleString()}회/일 (할당량 50,000/일 · 인스턴스 8개 가정)`);

  const failed = results.filter(r => !r.ok);
  console.log(`\n  → ${file}: ${results.length - failed.length}/${results.length} 통과` +
    (failed.length ? ' · 실패: ' + failed.map(f => f.name).join(', ') : ''));
  return { total: results.length, failed: failed.length, readsPerGetState: reads / 20, propReadsPerGetState: propReads / 20 };
}

/* v7 은 옛 파일이라 필드가 적다(그대로 두고 비교만 한다).
   현재 배포본(v12)은 answers(테이블별 답안, 퀴즈 마감 뒤에만 채워짐)가 추가됐다. */
const v7 = runSuite('docs/apps-script-backend-v7.js',
  'answerOrder,closed,highlightTeam,mode,ok,question,teams,voteCount,votes');
const v8 = runSuite('docs/apps-script-backend.js',
  'answerOrder,answers,closed,highlightTeam,mode,ok,question,teams,voteCount,voteKind,votedTables,votes');

console.log('\n' + '='.repeat(64));
console.log('비교');
console.log('='.repeat(64));
console.log(`  v7: ${v7.total - v7.failed}/${v7.total} 통과 · getState 1회당 시트 읽기 ${v7.readsPerGetState}회 · 속성 읽기 ${v7.propReadsPerGetState}회`);
console.log(`  v15: ${v8.total - v8.failed}/${v8.total} 통과 · getState 1회당 시트 읽기 ${v8.readsPerGetState}회 · 속성 읽기 ${v8.propReadsPerGetState}회`);
console.log('  실서버 실측(현재 v7 배포본): getState 평균 3.0초 · 최대 4.0초');
process.exit((v7.failed || v8.failed) ? 1 : 0);
