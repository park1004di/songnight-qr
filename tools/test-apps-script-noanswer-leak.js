#!/usr/bin/env node
/* 정답 누출 방지 회귀 테스트 — 퀴즈 받는 중에는 정답(answer·answerText)이
   getState 응답에 없어야 한다. 마감(정답 공개) 뒤에만 다시 내려간다.
   사용: node tools/test-apps-script-noanswer-leak.js [백엔드파일] */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SRC = path.resolve(process.argv[2] || path.join(__dirname, '../docs/apps-script-backend.js'));
const cacheStore = new Map(), propStore = new Map(), sheets = {};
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
  LockService: { getScriptLock: () => ({ waitLock() { }, tryLock() { return true; }, releaseLock() { } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (a, t) => Array.from(crypto.createHash('sha256').update(t, 'utf8').digest()) },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ _text: t, setMimeType() { return this; } }) },
  console, Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, parseInt, parseFloat
};
g.globalThis = g; vm.createContext(g);
vm.runInContext(fs.readFileSync(SRC, 'utf8'), g, { filename: path.basename(SRC) });
function call(action, params) {
  const q = { action }; Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && typeof v !== 'object') q[k] = String(v); });
  q.d = encodeURIComponent(JSON.stringify(params || {}));
  return JSON.parse(g.doGet({ parameter: q })._text);
}
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x ? ' — ' + x : '')); } }
const PIN = '1226';
sheet('tablepw').appendRow(['table', 'pw']); for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n * 7)]);

console.log('파일: ' + SRC);
call('seedDemo', { pin: PIN });

/* 객관식 q1 (정답 3) */
call('askQuestion', { pin: PIN, qid: 'q1' });
let st = call('getState');
ok('받는 중: question.answer 없음', st.question.answer === undefined, 'answer=' + JSON.stringify(st.question.answer));
ok('받는 중: question.answerText 없음', st.question.answerText === undefined, 'answerText=' + JSON.stringify(st.question.answerText));
ok('받는 중: 본문·보기·타입은 그대로',
  st.question.text && st.question.options && st.question.options.length === 4 && st.question.type === 'mc',
  JSON.stringify(st.question));
ok('받는 중: answers 는 빈 배열', Array.isArray(st.answers) && st.answers.length === 0);

/* 정답이 JSON 어디에도 안 박혀 있는지 — 문자열 전체를 훑는다 */
const raw = JSON.stringify(st);
ok('받는 중: 응답 전체에 정답 번호 문자열이 없음', raw.indexOf('"answer"') === -1, raw.slice(0, 200));

/* 마감하면 정답이 다시 내려온다 (스크린 정답 공개에 필요) */
call('setMode', { pin: PIN, mode: 'quiz', open: 'false' });
st = call('getState');
ok('마감 후: question.answer 다시 나옴', st.question.answer !== undefined && String(st.question.answer) === '3', 'answer=' + JSON.stringify(st.question.answer));
ok('마감 후: question.answerText 다시 나옴', !!st.question.answerText);
ok('마감 후: answers 는 여전히 그때 제출분', Array.isArray(st.answers));

/* 다른 모드에서는 정답이 계속 가려져 있다 */
call('setMode', { pin: PIN, mode: 'songmain', open: 'false' });
st = call('getState');
ok('songmain: question.answer 없음', st.question === null || st.question.answer === undefined, JSON.stringify(st.question));

/*主观式 q3 */
call('askQuestion', { pin: PIN, qid: 'q3' });
st = call('getState');
ok('주관식 받는 중: 정답 글자 안 나감', st.question.answer === undefined && st.question.answerText === undefined, JSON.stringify(st.question));
ok('주관식 받는 중: 정답 글자가 응답 어디에도 없음', JSON.stringify(st).indexOf('체주팅바데') === -1, JSON.stringify(st.question));

console.log('\n결과: ' + pass + ' 통과 / ' + fail + ' 실패');
process.exit(fail ? 1 : 0);
