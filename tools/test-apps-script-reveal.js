#!/usr/bin/env node
/* v15-reveal 검증 — 점수 비노출 + 5등부터 한 순위씩 공개 (Apps Script 런타임 모킹)
   node tools/test-apps-script-reveal.js [docs/apps-script-backend.js] */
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
/* 앱과 같은 방식: 평평한 쿼리 + d(JSON) */
function call(action, params) {
  const q = { action }; Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && typeof v !== 'object') q[k] = String(v); });
  q.d = encodeURIComponent(JSON.stringify(params || {}));
  return JSON.parse(g.doGet({ parameter: q })._text);
}
/* 응답 원문(문자열) — 개발자도구로 보이는 그 문자열 그대로 */
function rawState() {
  const q = { action: 'getState' };
  q.d = encodeURIComponent(JSON.stringify({}));
  return g.doGet({ parameter: q })._text;
}
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x ? ' — ' + x : '')); } }
const PIN = '1226';
sheet('tablepw').appendRow(['table', 'pw']);
for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n * 7)]);
const PW = {}; for (let n = 1; n <= 40; n++) PW[n] = String(1000 + n * 7);
const SCORE_WORDS = ['votePts', 'judgePts', '"avg"', '"voters"', '"judge"', '"total"', 'weights', 'avg', 'voters'];
console.log('파일: ' + SRC);

/* ---------- 0. 버전 ---------- */
ok('배포 문자열 v15-reveal', call('version').version === 'v17-guests-raffle', call('version').version);
ok('selftest 버전 v15-reveal', call('selftest').version === 'v17-guests-raffle', call('selftest').version);

/* ---------- 1. 준비: 5팀 투표 + 심사 점수 ---------- */
call('seedDemo', { pin: PIN });
call('setTeams', { pin: PIN, teams: '1팀|2팀|3팀|4팀|5팀', songs: '가요1|가요2|가요3|가요4|가요5' });
call('setMode', { pin: PIN, mode: 'vote', open: true });
/* 1번 팀은 가장 높은 점수, 5번 팀은 가장 낮은 점수를 받게 한다 */
const base = [5, 4, 3, 2, 1];
for (let t = 0; t < 5; t++) {
  const r = base.map((b, i) => (i === t ? b + 5 : b));
  call('vote', { table: String(t + 1), scores: r.join('|'), pw: PW[t + 1] });
}
call('setMode', { pin: PIN, mode: 'vote', open: false });
call('setJudgeScores', { pin: PIN, scores: [90, 80, 70, 60, 50].join('|'), voteWeight: 50, prize: '대한항공 왕복 항공권' });

/* ---------- 2. 결과 공개 전에는 최종 결과 자체가 없다 ---------- */
let st = call('getState');
ok('투표 마감 전에는 final 없음', !('final' in st));
ok('투표 마감 전에는 reveal 없음', !('reveal' in st));
ok('투표 마감 전에는 votes(평균) 없음', Array.isArray(st.votes) && st.votes.length === 0);

/* ---------- 3. 결과 공개 → 공개 0단계(아무것도 안 뜬다) ---------- */
call('setMode', { pin: PIN, mode: 'result', open: true });
st = call('getState');
ok('결과 공개 직후 mode=result', st.mode === 'result', st.mode);
ok('결과 공개 직후 final 은 빈 배열', Array.isArray(st.final) && st.final.length === 0, JSON.stringify(st.final));
ok('결과 공개 직후 reveal.step=0', st.reveal && st.reveal.step === 0 && st.reveal.teams === 5, JSON.stringify(st.reveal));
ok('결과 공개 직후 weights 없음', !('weights' in st));
ok('결과 공개 직후 votes 없음(빈 배열)', Array.isArray(st.votes) && st.votes.length === 0);
let raw = rawState();
ok('응답 원문에 점수 필드 없음(0단계)', SCORE_WORDS.every(w => raw.indexOf(w) < 0), raw.slice(0, 300));

/* ---------- 4. 한 단계씩 공개: 5등 → 4등 → 3등 (3위까지 공개) ---------- */
const seen = [];
for (let step = 1; step <= 3; step++) {
  const r = call('revealNext', { pin: PIN });
  ok('revealNext ' + step + '단계 성공', r.ok === true && r.step === step, JSON.stringify(r));
  const s = call('getState');
  ok(step + '단계: 공개된 순위는 ' + step + '개', (s.final || []).length === step, JSON.stringify(s.final));
  ok(step + '단계: final 항목은 순위·팀·노래만', (s.final || []).every(x => Object.keys(x).sort().join(',') === 'rank,song,team'),
    JSON.stringify((s.final || []).map(x => Object.keys(x).sort().join(','))));
  const rawS = rawState();
  ok(step + '단계: 응답 원문에 점수 필드 없음', SCORE_WORDS.every(w => rawS.indexOf(w) < 0), rawS.slice(0, 300));
  ok(step + '단계: reveal.remaining = ' + (3 - step), s.reveal.remaining === 3 - step, JSON.stringify(s.reveal));
  ok(step + '단계: targetReady = ' + (step >= 3), s.reveal.targetReady === (step >= 3), JSON.stringify(s.reveal));
  seen.push((s.final || []).map(x => x.rank).join(','));
}
ok('공개 순서 = 낮은 순위부터(5 → 4,5 → 3,4,5)', JSON.stringify(seen) === JSON.stringify(['5', '4,5', '3,4,5']), JSON.stringify(seen));
st = call('getState');
ok('3위까지 공개됨(1·2위는 아직 비공개)', st.final.length === 3 && st.final.every(x => x.rank >= 3), JSON.stringify(st.final.map(x => x.rank)));
ok('3위 공개 후 weights 없음', !('weights' in st));
ok('3위 공개 후 votes 없음', Array.isArray(st.votes) && st.votes.length === 0);
ok('5단계 후에도 weights 없음', !('weights' in st));

/* ---------- 5. 3위 공개 뒤에는 더 공개되지 않는다 ---------- */
const over = call('revealNext', { pin: PIN });
ok('4번째 클릭은 3위 공개 상태를 유지한다', over.ok === true && over.step === 3, JSON.stringify(over));
ok('추가 공개해도 공개된 순위는 3개', (call('getState').final || []).length === 3);

/* ---------- 6. 대상 발표(최종) 화면: 1위만 ---------- */
call('setMode', { pin: PIN, mode: 'winner', open: true });
st = call('getState');
ok('우승자 모드 mode=winner', st.mode === 'winner', st.mode);
ok('대상 화면에는 1위만 있다', (st.final || []).length === 1 && st.final[0].rank === 1, JSON.stringify(st.final));
ok('대상 화면 응답에 2위 이름 없음', !JSON.stringify(st.final).includes('2팀'), JSON.stringify(st.final));
ok('대상 화면에 prize(상금 문구) 있음', !!st.prize, st.prize);
ok('대상 화면에 점수 없음', !('weights' in st) && (st.votes || []).length === 0);
ok('대상 화면 응답 원문에 점수 없음', SCORE_WORDS.every(w => rawState().indexOf(w) < 0));

/* ---------- 9. 내부 서류는 그대로(관리자 전용) ---------- */
const j = call('getJudge', { pin: PIN });
ok('관리자 getJudge 미리보기에 점수가 있다(내부 계산)', Array.isArray(j.preview) && j.preview.length === 5 && typeof j.preview[0].total === 'number', JSON.stringify(j.preview && j.preview[0]));
ok('관리자 getJudge 에 비율·심사 점수 있다', j.judge && j.judge.weights.vote === 50 && Array.isArray(j.judge.scores));
ok('getJudge 공개 단계 정보 있음', j.reveal && typeof j.reveal.step === 'number' && j.reveal.teams === 5, JSON.stringify(j.reveal));
ok('getJudge 는 PIN 없이 불가', call('getJudge', {}).error === 'auth');
const ex = call('exportFinal', { pin: PIN });
ok('관리자 exportFinal 성공', ex.ok === true && ex.rows === 5, JSON.stringify(ex));
const fr = sheet('finalresult').rows;
ok('결과 서류(finalresult 시트)에 점수가 남는다', fr.length === 6 && fr[0].indexOf('total') >= 0 && fr[1][2] === '1팀' && typeof fr[1][9] === 'number', JSON.stringify(fr[1]));
ok('exportFinal 은 PIN 없이 불가', call('exportFinal', {}).error === 'auth');

/* ---------- 10. v14 원칙 유지: 받는 중 정답 비공개 ---------- */
call('askQuestion', { pin: PIN, qid: 'q1' });
let q = call('getState');
ok('퀴즈 받는 중에는 정답 없음', q.question && q.question.answer === undefined && q.question.answerText === undefined, JSON.stringify(q.question));
call('quizAnswer', { table: '1', qid: q.question.id, answer: '네피도', pw: PW['1'] });
q = call('getState');
ok('받는 중에는 답안 목록이 비어 있다', Array.isArray(q.answers) && q.answers.length === 0, JSON.stringify(q.answers));
call('setMode', { pin: PIN, mode: 'quiz', open: false });
q = call('getState');
ok('정답 공개 뒤에는 정답이 나온다', q.question && q.question.answer !== undefined);
ok('마감 뒤에는 테이블별 답안 공개', Array.isArray(q.answers) && q.answers.length === 1, JSON.stringify(q.answers));

/* ---------- 11. 초기화하면 공개 단계도 0 ---------- */
call('seedDemo', { pin: PIN });
st = call('getState');
ok('초기화 후 mode=idle·공개 단계 없음', st.mode === 'idle' && !('reveal' in st) && !('final' in st));

console.log('\n  → ' + pass + '/' + (pass + fail) + ' 통과' + (fail ? ' · 실패 ' + fail : ''));
process.exit(fail ? 1 : 0);
