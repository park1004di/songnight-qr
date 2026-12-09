#!/usr/bin/env node
/* ============================================================
   Apps Script v8 백엔드 로컬 검증 (Apps Script 런타임 모킹)
   ------------------------------------------------------------
   실제 Apps Script 환경을 흉내내어 docs/apps-script-backend-v8fast.js 를
   그대로 실행하고, 완료 기준을 확인한다.
   (지금 운영 중인 버전은 docs/apps-script-backend.js — v8-mirror)

     A) 14개 액션 동작 + 인증 거부
     B) 동시 40테이블 투표 → 40표 기록, 중복 전부 거부
     C) 상태 블롭 단일성(모드 즉시 반영) + 읽기 왕복 측정
     D) 전송 계약: GET ?action=&d= / 쿼리 파라미터 / POST 본문 3종 모두 파싱

   사용법: node tools/test-apps-script-v8.mjs
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'docs/apps-script-backend-v8fast.js');

/* ---------------- Apps Script 런타임 모킹 ---------------- */
const cacheStore = new Map();
const propStore = new Map();

function makeSheet(name) {
  return {
    name,
    rows: [],
    getLastRow() { return this.rows.length; },
    appendRow(r) { this.rows.push(r.slice()); },
    clear() { this.rows = []; },
    deleteRows(start, count) { this.rows.splice(start - 1, count); },
    getDataRange() {
      const rows = this.rows;
      return { getValues: () => rows.map(r => r.slice()) };
    }
  };
}
const sheets = {};
function sheet(name) { if (!sheets[name]) sheets[name] = makeSheet(name); return sheets[name]; }

const globals = {
  CacheService: {
    getScriptCache: () => ({
      put: (k, v, ttl) => cacheStore.set(k, String(v)),
      get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
      remove: (k) => cacheStore.delete(k)
    })
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => (propStore.has(k) ? propStore.get(k) : null),
      setProperty: (k, v) => propStore.set(k, String(v)),
      deleteProperty: (k) => propStore.delete(k)
    })
  },
  SpreadsheetApp: {
    getActive: () => ({
      getSheetByName: (n) => (sheets[n] ? sheets[n] : null),
      insertSheet: (n) => sheet(n)
    })
  },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: (algo, text) => {
      const h = crypto.createHash('sha256').update(text, 'utf8').digest();
      return Array.from(h);
    }
  },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({ _text: text, setMimeType() { return this; } })
  },
  console,
  Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, parseInt, parseFloat,
  Utilities_: null
};
globals.globalThis = globals;

vm.createContext(globals);
vm.runInContext(fs.readFileSync(SRC, 'utf8'), globals, { filename: 'apps-script-backend.js' });

/* ---------------- 호출 헬퍼 ---------------- */
function callGet(query) {
  const out = globals.doGet({ parameter: query || {}, postData: null });
  return JSON.parse(out._text);
}
function callPost(bodyObj) {
  const out = globals.doPost({ parameter: {}, postData: { contents: JSON.stringify(bodyObj) } });
  return JSON.parse(out._text);
}
function enc(o) { return encodeURIComponent(JSON.stringify(o)); }

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t) { console.log('\n▶ ' + t); }

/* ---------------- A) 14개 액션 ---------------- */
section('A) 액션 동작 (모킹된 시트/캐시/속성 위에서)');
sheet('tablepw').appendRow(['table', 'pw']);
for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n)]);
cacheStore.clear(); propStore.clear();

const v = callGet({ action: 'version' });
ok('version', v.ok === true && v.version === 'v8-fast', JSON.stringify(v));

const badLogin = callGet({ action: 'adminLogin', pin: '9999', d: enc({ pin: '9999' }) });
ok('adminLogin (틀린 PIN 거부)', badLogin.ok === false, JSON.stringify(badLogin));

const goodLogin = callGet({ action: 'adminLogin', pin: '1226', d: enc({ pin: '1226' }) });
ok('adminLogin (정답 PIN)', goodLogin.ok === true, JSON.stringify(goodLogin));

const seed = callGet({ action: 'seedDemo', pin: '1226', d: enc({ pin: '1226' }) });
ok('seedDemo', seed.ok === true && seed.quizCount === 7, JSON.stringify(seed).slice(0, 100));

const st0 = callGet({ action: 'getState', d: enc({}) });
ok('getState — 팀 5개/문제 7개/득표 0', st0.ok === true && st0.teams.length === 5 && st0.voteCount === 0, JSON.stringify(st0).slice(0, 120));

const sv = callGet({ action: 'stateVer', d: enc({}) });
ok('stateVer', sv.ok === true && typeof sv.ver === 'number', JSON.stringify(sv));

const open = callGet({ action: 'setMode', pin: '1226', mode: 'vote', open: 'true', d: enc({ pin: '1226', mode: 'vote', open: true }) });
ok('setMode(vote open) + 응답에 state 포함', open.ok === true && open.state && open.state.mode === 'vote' && open.state.closed === false, JSON.stringify(open).slice(0, 120));

const vote1 = callGet({ action: 'vote', table: '1', team: '0', d: enc({ table: '1', team: 0 }) });
ok('vote (정상)', vote1.ok === true, JSON.stringify(vote1));

const voteDup = callGet({ action: 'vote', table: '1', team: '1', d: enc({ table: '1', team: 1 }) });
ok('vote 중복 거부', voteDup.ok === false && voteDup.error === 'already voted', JSON.stringify(voteDup));

const voteBad = callGet({ action: 'vote', table: '2', team: '9', d: enc({ table: '2', team: 9 }) });
ok('vote 잘못된 팀 거부', voteBad.ok === false, JSON.stringify(voteBad));

const voteClosed = callGet({ action: 'setMode', pin: '1226', mode: 'vote', open: 'false', d: enc({ pin: '1226', mode: 'vote', open: false }) });
const voteAfterClose = callGet({ action: 'vote', table: '3', team: '0', d: enc({ table: '3', team: 0 }) });
ok('마감 후 투표 거부', voteAfterClose.ok === false && voteAfterClose.error === 'closed', JSON.stringify(voteAfterClose));

const ask = callGet({ action: 'askQuestion', pin: '1226', qid: 'q1', d: enc({ pin: '1226', qid: 'q1' }) });
ok('askQuestion(q1)', ask.ok === true && ask.question && ask.question.id === 'q1', JSON.stringify(ask).slice(0, 100));

const ans = callGet({ action: 'quizAnswer', table: '5', qid: 'q1', answer: '2', d: enc({ table: '5', qid: 'q1', answer: 2 }) });
ok('quizAnswer (정상)', ans.ok === true, JSON.stringify(ans));

const ansDup = callGet({ action: 'quizAnswer', table: '5', qid: 'q1', answer: '3', d: enc({ table: '5', qid: 'q1', answer: 3 }) });
ok('quizAnswer 중복 거부', ansDup.ok === false && ansDup.error === 'already', JSON.stringify(ansDup));

const ansStale = callGet({ action: 'quizAnswer', table: '6', qid: 'q7', answer: '0', d: enc({ table: '6', qid: 'q7', answer: 0 }) });
ok('quizAnswer 다른문제 거부', ansStale.ok === false, JSON.stringify(ansStale));

const next = callGet({ action: 'nextQuestion', pin: '1226', d: enc({ pin: '1226' }) });
ok('nextQuestion (다음 문제로 이동)', next.ok === true && next.question.id !== 'q1', JSON.stringify(next).slice(0, 100));

const hl = callGet({ action: 'highlight', pin: '1226', team: '테스트팀', d: enc({ pin: '1226', team: '테스트팀' }) });
ok('highlight + state 포함', hl.ok === true && hl.state && hl.state.highlightTeam === '테스트팀', JSON.stringify(hl).slice(0, 100));

const stt = callGet({ action: 'setTeams', pin: '1226', d: enc({ pin: '1226', teams: ['가', '나', '다', '라', '마'], songs: 'a|b|c|d|e' }) });
ok('setTeams', stt.ok === true && stt.state.teams[0].name === '가', JSON.stringify(stt).slice(0, 100));

const lq = callGet({ action: 'listQuestions', pin: '1226', d: enc({ pin: '1226' }) });
ok('listQuestions (7문제)', lq.ok === true && lq.questions.length === 7, JSON.stringify(lq).slice(0, 100));

const lp = callGet({ action: 'listTablePws', pin: '1226', d: enc({ pin: '1226' }) });
ok('listTablePws (관리자만)', lp.ok === true && lp.pws.length === 40, JSON.stringify(lp).slice(0, 80));
const lpBad = callGet({ action: 'listTablePws', pin: '0000', d: enc({ pin: '0000' }) });
ok('listTablePws (PIN 오류 거부)', lpBad.ok === false, JSON.stringify(lpBad));

const tl = callGet({ action: 'tableLogin', table: '1', pw: '1001', d: enc({ table: '1', pw: '1001' }) });
ok('tableLogin (정답)', tl.ok === true, JSON.stringify(tl));
const tlBad = callGet({ action: 'tableLogin', table: '1', pw: '9999', d: enc({ table: '1', pw: '9999' }) });
ok('tableLogin (오답 거부)', tlBad.ok === false, JSON.stringify(tlBad));

const rb = callGet({ action: 'rebuildCounts', pin: '1226', d: enc({ pin: '1226' }) });
ok('rebuildCounts (복구)', rb.ok === true, JSON.stringify(rb).slice(0, 80));

/* ---------------- B) 동시 40테이블 투표 ---------------- */
section('B) 동시 40테이블 투표');
callGet({ action: 'seedDemo', pin: '1226', d: enc({ pin: '1226' }) });
callGet({ action: 'setMode', pin: '1226', mode: 'vote', open: 'true', d: enc({ pin: '1226', mode: 'vote', open: true }) });
const results = [];
for (let n = 1; n <= 40; n++) {
  results.push(callGet({ action: 'vote', table: String(n), team: String(n % 5), d: enc({ table: String(n), team: n % 5 }) }));
}
const okCount = results.filter(r => r.ok).length;
ok('40표 전부 기록', okCount === 40, '성공 ' + okCount + '/40');
const stB = callGet({ action: 'getState', d: enc({}) });
const sum = (stB.votes || []).reduce((a, b) => a + b, 0);
ok('집계 합계 40', sum === 40, JSON.stringify(stB.votes));
const dups = [];
for (let n = 1; n <= 40; n++) {
  dups.push(callGet({ action: 'vote', table: String(n), team: '0', d: enc({ table: String(n), team: 0 }) }));
}
const rejected = dups.filter(r => r.ok === false).length;
ok('중복 40건 전부 거부', rejected === 40, '거부 ' + rejected + '/40');

/* ---------------- C) 단일성 + 속도 ---------------- */
section('C) 상태 즉시 반영 + 속도');
const t0 = Date.now();
callGet({ action: 'setMode', pin: '1226', mode: 'quiz', open: 'true', d: enc({ pin: '1226', mode: 'quiz', open: true }) });
const stC = callGet({ action: 'getState', d: enc({}) });
const elapsed = Date.now() - t0;
ok('모드 전환 즉시 반영 (쓰기→읽기)', stC.mode === 'quiz', JSON.stringify({ mode: stC.mode }));
ok('쓰기→읽기 왕복 100ms 이내 (모킹 환경)', elapsed < 100, elapsed + 'ms');
const samples = [];
for (let i = 0; i < 100; i++) { const a = Date.now(); callGet({ action: 'stateVer', d: enc({}) }); samples.push(Date.now() - a); }
const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
ok('stateVer 100회 평균 10ms 이내', avg < 10, avg.toFixed(2) + 'ms');

/* ---------------- D) 전송 계약 ---------------- */
section('D) 전송 계약 3종 파싱');
const q1 = callGet({ action: 'version', d: enc({}) });
ok('GET ?action=&d=', q1.ok === true && q1.version === 'v8-fast', JSON.stringify(q1));
const q2 = callGet({ action: 'adminLogin', pin: '1226', d: enc({ pin: '1226' }) });
ok('GET 쿼리 pin + d= 동시 (구버전 호환)', q2.ok === true, JSON.stringify(q2));
const q3 = callPost({ action: 'version' });
ok('POST 본문 JSON', q3.ok === true && q3.version === 'v8-fast', JSON.stringify(q3));
const q4 = callPost({ action: 'adminLogin', pin: '1226' });
ok('POST 본문 + pin', q4.ok === true, JSON.stringify(q4));

/* ---------------- E) v7 → v8 상태 이관 (배포 직후 유실 없음) ---------------- */
section('E) v7 → v8 상태 이관 (배포 직후 첫 요청)');
/* 대표님이 v8 붙여넣기 직후의 상황을 흉내낸다:
   - v8 상태(캐시·속성)는 비어 있고, v7 상태(SN_STATE)만 남아 있다.
   - 득표·퀴즈 기록은 시트에 남아 있다. */
cacheStore.clear();
propStore.clear();
propStore.set('SN_STATE', JSON.stringify({
  mode: 'vote_closed',
  question: JSON.stringify({ id: 'q3', idx: 3, type: 'dt', text: '이관 확인 문제', options: [], answer: 0, answerText: '체주팅바데' }),
  pin: '1226',
  teams: '깐대수|박미영|이동현|최수진|정대호',
  songs: '내 사랑|하늘을 달리다|아로요|그리움의 약속|아 버지',
  highlightTeam: '깐대수'
}));
sheet('votes').rows = [['timestamp', 'table', 'team'], [new Date(), '1', 0], [new Date(), '2', 1]];
sheet('quiz').rows = [['timestamp', 'table', 'qid', 'answer'], [new Date(), '7', 'q3', 0]];

const mig = callGet({ action: 'getState', d: enc({}) });
ok('팀명 5개 이관', mig.teams && mig.teams.length === 5 && mig.teams[0].name === '깐대수', JSON.stringify(mig.teams || []).slice(0, 100));
ok('노래곡 이관', mig.teams && mig.teams[0].song === '내 사랑', JSON.stringify((mig.teams || [])[0] || {}));
ok('모드/마감 이관 (vote + closed)', mig.mode === 'vote' && mig.closed === true, JSON.stringify({ mode: mig.mode, closed: mig.closed }));
ok('출제 중 문제 이관', mig.question && mig.question.id === 'q3', JSON.stringify(mig.question || {}).slice(0, 80));
ok('득표 복원 (시트에서)', mig.voteCount === 2 && (mig.votes || [])[0] === 1 && (mig.votes || [])[1] === 1, JSON.stringify(mig.votes));
ok('빠른정답 순위 이관', Array.isArray(mig.answerOrder) && mig.answerOrder.length === 1 && Number(mig.answerOrder[0]) === 7, JSON.stringify(mig.answerOrder));
ok('하이라이트 이관', mig.highlightTeam === '깐대수', String(mig.highlightTeam));
const migPin = callGet({ action: 'adminLogin', pin: '1226', d: enc({ pin: '1226' }) });
ok('이관 후 관리자 로그인 유지 (PIN 1226)', migPin.ok === true, JSON.stringify(migPin));

/* ---------------- F) 운영 화면(app.js) 계약 호환 ----------------
   실제 운영 화면의 call() 은 쿼리 파라미터만 보낸다(d= 없음).
   값 일부만 받는 구현이면 pw·teams·songs 가 조용히 사라져
   "테이블 로그인 실패", "팀 저장인데 반영 안 됨" 으로 이어진다. */
section('F) 운영 화면 계약 (쿼리 파라미터만, d= 없음)');
callGet({ action: 'seedDemo', pin: '1226', d: enc({ pin: '1226' }) });
const tlQ = callGet({ action: 'tableLogin', table: '1', pw: '1001' });
ok('tableLogin (쿼리 전용 — pw 전달)', tlQ.ok === true, JSON.stringify(tlQ));
const tlQBad = callGet({ action: 'tableLogin', table: '1', pw: '9999' });
ok('tableLogin 오답 거부 (쿼리 전용)', tlQBad.ok === false, JSON.stringify(tlQBad));
const stQ = callGet({ action: 'setTeams', pin: '1226', teams: '가반|나반|다반|라반|마반', songs: 's1|s2|s3|s4|s5' });
ok('setTeams (쿼리 전용 — teams·songs 전달)', stQ.ok === true && stQ.state.teams[0].name === '가반' && stQ.state.teams[4].song === 's5', JSON.stringify(stQ.state && stQ.state.teams).slice(0, 120));
callGet({ action: 'setMode', pin: '1226', mode: 'vote', open: 'true' });
const vQ = callGet({ action: 'vote', table: '3', team: '1', pw: '1003' });
ok('vote (쿼리 전용 — table·team·pw)', vQ.ok === true, JSON.stringify(vQ));
callGet({ action: 'askQuestion', pin: '1226', qid: 'q1' });
const aQ = callGet({ action: 'quizAnswer', table: '4', qid: 'q1', answer: '1', pw: '1004' });
ok('quizAnswer (쿼리 전용)', aQ.ok === true, JSON.stringify(aQ));
const hQ = callGet({ action: 'highlight', pin: '1226', team: '가반' });
ok('highlight (쿼리 전용)', hQ.ok === true && hQ.state.highlightTeam === '가반', JSON.stringify(hQ).slice(0, 100));

/* ---------------- G) 보안: 관리자 전용 액션은 PIN 필요 ---------------- */
section('G) 관리자 전용 액션 인증');
const lqNo = callGet({ action: 'listQuestions' });
ok('listQuestions (PIN 없이 거부)', lqNo.ok === false && lqNo.error === 'auth', JSON.stringify(lqNo));
const lqYes = callGet({ action: 'listQuestions', pin: '1226' });
ok('listQuestions (PIN 있으면 통과)', lqYes.ok === true && lqYes.questions.length === 7, JSON.stringify(lqYes).slice(0, 80));
const rbNo = callGet({ action: 'rebuildCounts' });
ok('rebuildCounts (PIN 없이 거부)', rbNo.ok === false && rbNo.error === 'auth', JSON.stringify(rbNo));

/* ---------------- H) 예전(v7) 관리자 PIN 이관 ---------------- */
section('H) v7 관리자 PIN 이관 (자체 PIN 쓰는 경우)');
cacheStore.clear(); propStore.clear();
propStore.set('SN_STATE', JSON.stringify({
  mode: 'idle_closed', question: '', pin: '7391',
  teams: '가|나|다|라|마', songs: '||||', highlightTeam: ''
}));
const pinOld = callGet({ action: 'adminLogin', pin: '7391' });
ok('기존 PIN(7391)으로 로그인 가능', pinOld.ok === true, JSON.stringify(pinOld));
const pinDef = callGet({ action: 'adminLogin', pin: '1226' });
ok('기본 PIN(1226)은 거부', pinDef.ok === false, JSON.stringify(pinDef));

console.log('\n=== 결과: 통과 ' + pass + ' / 실패 ' + fail + ' ===');
process.exit(fail ? 1 : 0);
