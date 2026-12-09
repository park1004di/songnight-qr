#!/usr/bin/env node
/* ============================================================
   v12 — getState 의 answers(테이블별 답안) 검증 (Apps Script 런타임 모킹)
   ------------------------------------------------------------
   규칙(클과장 요청 16573224):
     · getState 응답에 answers 배열 추가: [{table: 3, answer: "양곤", ts: 1765...}]
     · 현재 출제된 문제의 제출분만, 제출 순서(ts 오름차순)
     · ★ 퀴즈가 마감(정답 공개)된 뒤에만 채운다. 받는 중에는 빈 배열.
       (getState 는 누구나 볼 수 있어서 받는 중에 내려주면 베낄 수 있다)
     · 객관식은 answer = 보기 번호(0부터) 숫자, 주관식은 글자 그대로

     node tools/test-apps-script-answers.js [docs/apps-script-backend.js]
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SRC = path.resolve(process.argv[2] || path.join(__dirname, '../docs/apps-script-backend.js'));
const cacheStore = new Map(), propStore = new Map(), sheets = {};
let lockDepth = 0, maxDepth = 0;
function makeSheet(name) {
  const S = { name, rows: [], fmt: {},
    getLastRow() { return this.rows.length; },
    appendRow(r) { this.rows.push(r.slice()); },
    clear() { this.rows = []; }, clearContents() { this.rows = []; },
    deleteRows(a, n) { this.rows.splice(a - 1, n); },
    getDataRange() { const rows = this.rows; return { getValues: () => rows.map(r => r.slice()) }; },
    getRange(r0, c0, nr, nc) { const sh = this; return {
      setNumberFormat(f) { sh.fmt[c0 + ':' + nc] = f; },
      setValues(v) { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('size mismatch');
        v.forEach((row, i) => { const t = sh.rows[r0 - 1 + i] || (sh.rows[r0 - 1 + i] = []); row.forEach((x, j) => { t[c0 - 1 + j] = x; }); }); } }; } };
  return S;
}
function sheet(n) { return sheets[n] || (sheets[n] = makeSheet(n)); }
const g = {
  CacheService: { getScriptCache: () => ({ put: (k, v) => cacheStore.set(k, String(v)), get: k => cacheStore.has(k) ? cacheStore.get(k) : null, remove: k => cacheStore.delete(k) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => propStore.has(k) ? propStore.get(k) : null, setProperty: (k, v) => propStore.set(k, String(v)), deleteProperty: k => propStore.delete(k), getProperties: () => Object.fromEntries(propStore) }) },
  SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => sheet(n) }) },
  LockService: { getScriptLock: () => ({ waitLock() { lockDepth++; maxDepth = Math.max(maxDepth, lockDepth); }, tryLock() { lockDepth++; return true; }, releaseLock() { lockDepth = Math.max(0, lockDepth - 1); } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (a, t) => Array.from(crypto.createHash('sha256').update(t, 'utf8').digest()) },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ _text: t, setMimeType() { return this; } }) },
  console, Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, parseInt, parseFloat
};
g.globalThis = g; vm.createContext(g);
vm.runInContext(fs.readFileSync(SRC, 'utf8'), g, { filename: path.basename(SRC) });
/* 앱과 같은 방식: 평평한 쿼리 + d(JSON) */
function call(action, params) {
  const q = { action }; Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && typeof v !== 'object') q[k] = String(v); });
  q.d = encodeURIComponent(JSON.stringify(params || {}));
  return JSON.parse(g.doGet({ parameter: q })._text);
}
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x ? ' — ' + x : '')); } }
const PIN = '1226';
const pwOf = n => String(1000 + n * 7);
sheet('tablepw').appendRow(['table', 'pw']);
for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, pwOf(n)]);

console.log('파일: ' + SRC);
ok('version v12 이상(답안 공개 포함)', /^v(1[2-9]|[2-9]\d)(-|$)/.test(call('version').version), call('version').version);
ok('seedDemo 7문제', call('seedDemo', { pin: PIN }).quizCount === 7);

/* ---------- 객관식(q1, 정답 3) ---------- */
let r = call('askQuestion', { pin: PIN, qid: 'q1' });
ok('q1 출제 (mc)', r.ok && r.question.type === 'mc' && r.question.options.length === 4);
let st = call('getState');
ok('답 받는 중 answers 는 빈 배열', Array.isArray(st.answers) && st.answers.length === 0, JSON.stringify(st.answers));
ok('답 받는 중 answers 키 자체가 있음', 'answers' in st);

r = call('quizAnswer', { table: 7, pw: pwOf(7), qid: 'q1', answer: 3 });
ok('7번 답 제출(정답)', r.ok === true, JSON.stringify(r));
r = call('quizAnswer', { table: 3, pw: pwOf(3), qid: 'q1', answer: 1 });
ok('3번 답 제출(오답)', r.ok === true);
r = call('quizAnswer', { table: 12, pw: pwOf(12), qid: 'q1', answer: 3 });
ok('12번 답 제출(정답)', r.ok === true);
st = call('getState');
ok('제출해도(마감 전) answers 는 빈 배열', Array.isArray(st.answers) && st.answers.length === 0, JSON.stringify(st.answers));
ok('제출한 표는 answerOrder 에만 보임', st.answerOrder.length === 3 && st.answerOrder.includes(7));

/* 마감(정답 공개) */
r = call('setMode', { pin: PIN, mode: 'quiz', open: false });
ok('퀴즈 마감', r.ok === true && r.mode === 'quiz_closed', JSON.stringify(r));
st = call('getState');
ok('마감 후 answers 3건', Array.isArray(st.answers) && st.answers.length === 3, JSON.stringify(st.answers));
ok('answers 형식 {table,answer,ts}', st.answers.every(x => typeof x.table === 'number' && 'answer' in x && typeof x.ts === 'number'), JSON.stringify(st.answers));
ok('객관식 answer 는 보기 번호 숫자', st.answers.find(x => x.table === 7).answer === 3 && typeof st.answers.find(x => x.table === 7).answer === 'number', JSON.stringify(st.answers));
ok('오답도 번호로 그대로', st.answers.find(x => x.table === 3).answer === 1);
ok('제출 순서(ts 오름차순)', st.answers.map(x => x.table).join(',') === '7,3,12', st.answers.map(x => x.table).join(','));
ok('ts 는 숫자', st.answers.every(x => x.ts > 0));
/* 캐시에 담겨도 그대로 */
const st2 = call('getState');
ok('캐시 히트에도 answers 유지', st2.answers.length === 3 && JSON.stringify(st2.answers) === JSON.stringify(st.answers));

/* 다른 문제 출제 → 이전 답 사라짐 */
r = call('askQuestion', { pin: PIN, qid: 'q2' });
ok('q2 출제', r.ok === true);
st = call('getState');
ok('새 문제 받으면 answers 다시 빈 배열', Array.isArray(st.answers) && st.answers.length === 0, JSON.stringify(st.answers));

/* ---------- 주관식(q3) ---------- */
r = call('askQuestion', { pin: PIN, qid: 'q3' });
ok('q3 출제 (dt)', r.ok && r.question.type === 'dt');
call('quizAnswer', { table: 2, pw: pwOf(2), qid: 'q3', answer: '체주팅바데' });
call('quizAnswer', { table: 5, pw: pwOf(5), qid: 'q3', answer: '체주 팅 바 데' });
st = call('getState');
ok('주관식 받는 중에도 빈 배열', st.answers.length === 0);
call('setMode', { pin: PIN, mode: 'quiz', open: false });
st = call('getState');
ok('주관식 마감 후 2건', st.answers.length === 2, JSON.stringify(st.answers));
ok('주관식 answer 는 글자 그대로', st.answers.find(x => x.table === 2).answer === '체주팅바데' && st.answers.find(x => x.table === 5).answer === '체주 팅 바 데', JSON.stringify(st.answers));

/* ---------- 다른 모드에서는 답안 없음 ---------- */
call('setMode', { pin: PIN, mode: 'result', open: false });
st = call('getState');
ok('result 모드에서는 answers 비어 있음(마감 후 새로 공개된 문제만)', st.answers.length === 0, JSON.stringify(st.answers));

/* ---------- 정답 공개 상태에서 문제 편집(진행은 그대로) ---------- */
call('askQuestion', { pin: PIN, qid: 'q1' });
call('quizAnswer', { table: 9, pw: pwOf(9), qid: 'q1', answer: 0 });
call('setMode', { pin: PIN, mode: 'quiz', open: false });
r = call('saveQuestion', { pin: PIN, item: { id: 'q1', type: 'mc', text: '고친 문제', options: ['A', 'B'], answer: 1 } });
ok('지금 공개된 문제 수정 성공', r.ok === true);
st = call('getState');
ok('문제 고쳐도 출제/진행은 그대로', st.mode === 'quiz' && st.question.id === 'q1');
ok('문제 고쳐도 답안은 그대로(1건)', st.answers.length === 1 && st.answers[0].table === 9, JSON.stringify(st.answers));

/* ---------- 자체 점검 ---------- */
const stt = call('selftest', {});
ok('selftest 통과', stt.ok === true && stt.version === call('version').version, JSON.stringify(stt.checks || stt).slice(0, 200));
ok('selftest 답안 규칙 항목 있음', (stt.checks || []).some(c => String(c.name).indexOf('답안') >= 0));

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
