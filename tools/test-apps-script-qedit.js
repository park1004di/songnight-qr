#!/usr/bin/env node
/* v11-qedit 문제 편집 액션 검증 (Apps Script 런타임 모킹)
   node tools/test-apps-script-qedit.js [docs/apps-script-backend.js] */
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
sheet('tablepw').appendRow(['table', 'pw']); for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n * 7)]);

console.log('파일: ' + SRC);
ok('version v11 이상(문제 편집 포함)', /^v(1[1-9]|[2-9]\d)(-|$)/.test(call('version').version), call('version').version);
ok('seedDemo 7문제', call('seedDemo', { pin: PIN }).quizCount === 7);
let r = call('saveQuestion', { pin: '0000', item: { type: 'dt', text: 'x', answer: 'y' } });
ok('PIN 틀리면 거부', r.ok === false && r.error === 'auth');
ok('빈 문제 거부', call('saveQuestion', { pin: PIN, item: { type: 'mc', text: ' ', options: ['a', 'b'], answer: 0 } }).ok === false);
ok('보기 1개 거부', call('saveQuestion', { pin: PIN, item: { type: 'mc', text: 'Q', options: ['a'], answer: 0 } }).ok === false);
ok('보기 7개 거부', call('saveQuestion', { pin: PIN, item: { type: 'mc', text: 'Q', options: ['1', '2', '3', '4', '5', '6', '7'], answer: 0 } }).ok === false);
ok('정답 번호 범위 밖 거부', call('saveQuestion', { pin: PIN, item: { type: 'mc', text: 'Q', options: ['a', 'b'], answer: 2 } }).ok === false);
ok('정답 미선택 거부', call('saveQuestion', { pin: PIN, item: { type: 'mc', text: 'Q', options: ['a', 'b'], answer: '' } }).ok === false);
ok('주관식 정답 없음 거부', call('saveQuestion', { pin: PIN, item: { type: 'dt', text: 'Q', answer: '' } }).ok === false);
ok('종류 없음 거부', call('saveQuestion', { pin: PIN, item: { type: 'zz', text: 'Q', answer: 'a' } }).ok === false);

r = call('saveQuestion', { pin: PIN, item: { type: 'mc', text: '새 문제 | 줄\n바꿈', options: ['가|나', '다', '라'], answer: 2 } });
ok('객관식 추가', r.ok && r.questions.length === 8 && /^q/.test(r.id), JSON.stringify(r).slice(0, 200));
const nid = r.id, last = r.questions[7];
ok('추가 문제는 맨 뒤 idx 8', last.id === nid && last.idx === 8);
ok('보기의 | 는 / 로 바뀌어 보기 수 유지', last.options.length === 3 && last.options[0] === '가/나', JSON.stringify(last.options));
ok('줄바꿈은 공백', last.text === '새 문제 | 줄 바꿈', last.text);
ok('listQuestions 반영', call('listQuestions', { pin: PIN }).questions.length === 8);
r = call('saveQuestion', { pin: PIN, item: { type: 'dt', text: '주관식', answer: '007', answerText: '' } });
const did = r.id;
ok('주관식 "007" 은 글자 그대로', r.questions.find(q => q.id === did).answer === '007');
ok('문제 칸(3~7열) 글자 서식', sheets.questions.fmt['3:5'] === '@');

r = call('askQuestion', { pin: PIN, qid: nid });
ok('새 문제 출제', r.ok && r.question.text === '새 문제 | 줄 바꿈' && r.question.options.length === 3);
let st = call('getState');
ok('getState 에 새 문제', st.mode === 'quiz' && st.question.id === nid && st.question.options.length === 3);
/* 정답(answer)은 퀴즈가 마감된 뒤에만 내려준다 — 받는 중엔 없다(베끼기 방지). */
ok('받는 중 정답은 안 나감', st.question.answer === undefined && st.question.answerText === undefined, JSON.stringify(st.question));

r = call('saveQuestion', { pin: PIN, item: { id: nid, type: 'mc', text: '고친 문제', options: ['A', 'B'], answer: 1 } });
ok('수정: 같은 id·같은 자리', r.ok && r.id === nid && r.questions[7].text === '고친 문제' && r.questions.length === 9);
st = call('getState');
ok('출제 중 문제 수정해도 진행 중 상태는 그대로', st.question.text === '새 문제 | 줄 바꿈' && st.mode === 'quiz');
ok('없는 id 수정 거부', call('saveQuestion', { pin: PIN, item: { id: 'nope', type: 'dt', text: 'a', answer: 'b' } }).ok === false);

r = call('moveQuestion', { pin: PIN, qid: nid, to: 1 });
ok('순서 이동 to=1', r.ok && r.questions[0].id === nid && r.questions[0].idx === 1 && r.questions[1].id === 'q1');
r = call('moveQuestion', { pin: PIN, qid: nid, to: 1 });
ok('같은 이동 다시 보내도 같음', r.ok && r.questions[0].id === nid);
r = call('moveQuestion', { pin: PIN, qid: nid, dir: 1 });
ok('dir=+1 한 칸 아래', r.ok && r.questions[1].id === nid && r.questions[0].id === 'q1');
r = call('moveQuestion', { pin: PIN, qid: 'q1', dir: -1 });
ok('맨 위에서 위로는 그대로', r.ok && r.questions[0].id === 'q1');
ok('idx 연속', r.questions.every((q, i) => q.idx === i + 1));

r = call('deleteQuestion', { pin: PIN, qid: nid });
ok('삭제', r.ok && r.questions.length === 8 && !r.questions.some(q => q.id === nid));
ok('삭제 다시 보내도 ok', call('deleteQuestion', { pin: PIN, qid: nid }).ok === true);
st = call('getState');
ok('출제 중 문제를 지워도 진행 계속', st.mode === 'quiz' && st.question.id === nid);
ok('지운 문제에 답 제출 가능(진행 중)', call('quizAnswer', { table: 3, pw: String(1000 + 21), qid: nid, answer: 2 }).ok === true);
ok('정답 공개 가능', call('setMode', { pin: PIN, mode: 'quiz', open: false }).ok === true);
ok('삭제 PIN 틀리면 거부', call('deleteQuestion', { pin: '1', qid: 'q1' }).error === 'auth');

/* % 가 든 글 (앱처럼 d 를 한 번만 인코딩 = e.parameter 에선 풀린 JSON) */
r = JSON.parse(g.doGet({ parameter: { action: 'saveQuestion', pin: PIN, d: JSON.stringify({ pin: PIN, item: { type: 'dt', text: '할인율 50%는?', answer: '50%' } }) } })._text);
ok('"50%" 같은 글자도 저장', r.ok && r.questions.some(q => q.text === '할인율 50%는?'), JSON.stringify(r).slice(0, 120));
if (r.ok) call('deleteQuestion', { pin: PIN, qid: r.id });
/* 50개 한도 */
let n = call('listQuestions', { pin: PIN }).questions.length;
while (n < 50) { r = call('saveQuestion', { pin: PIN, item: { type: 'dt', text: '문제' + n, answer: 'a' } }); if (!r.ok) break; n = r.questions.length; }
ok('50문제까지 추가', n === 50);
r = call('saveQuestion', { pin: PIN, item: { type: 'dt', text: '51번째', answer: 'a' } });
ok('51번째 거부', r.ok === false && /50/.test(r.error), r.error);
ok('nextQuestion 첫 문제', call('nextQuestion', { pin: PIN }).question.id === 'q1');
ok('락 중첩 없음', maxDepth === 1, 'maxDepth=' + maxDepth);

/* 한 문제 최대 크기 주소 길이 (실측 한계 약 12,000자). 앱은 객체 값(item)을 d 에만 싣는다 */
const big = { pin: PIN, item: { id: 'qxxxxxxxxxx', type: 'mc', text: '가'.repeat(200), options: Array(6).fill('가'.repeat(50)), answer: 5, answerText: '가'.repeat(200) } };
const url = 'https://script.google.com/macros/s/' + 'x'.repeat(72) + '/exec?action=saveQuestion&pin=1226&d=' + encodeURIComponent(JSON.stringify(big));
ok('최대 크기 문제 1개도 주소 12,000자 안 (' + url.length + '자)', url.length < 12000);
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
