#!/usr/bin/env node
/* v16 후원자 영상(엔딩 크레딧) 서버 검증 (Apps Script 런타임 모킹)
   node tools/test-apps-script-credits.js [docs/apps-script-backend.js] */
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
const PW = {}; for (let n = 1; n <= 40; n++) PW[n] = String(1000 + n * 7);
const ROOT = path.join(__dirname, '..');
const EXP = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/credits-expected.json'), 'utf8'));
const SAMPLE = fs.readFileSync(path.join(ROOT, 'tests/fixtures/credits-sample.txt'), 'utf8');
const CP = require(path.join(ROOT, 'credits-parse.js'));
console.log('파일: ' + SRC);
ok('version v16-reveal', call('version').version === 'v17-guests-raffle', call('version').version);
/* 서버에 넣은 해석기가 credits-parse.js 와 같은 코드인지 (두 곳이 어긋나면 미리보기와 스크린이 달라진다) */
{ const s = fs.readFileSync(SRC, 'utf8'), c = fs.readFileSync(path.join(ROOT, 'credits-parse.js'), 'utf8');
  const cut = t => t.slice(t.indexOf('function parseCredits'), t.indexOf('function creditsView')).trim();
  ok('서버 해석기·기본 29곳 = credits-parse.js 와 동일', cut(s) === cut(c)); }
ok('서버 해석: 원문(번호·\\ 포함) = 기대값 29곳', JSON.stringify(g.parseCredits(SAMPLE)) === JSON.stringify(EXP));
call('seedDemo', { pin: PIN });
let st = call('getState');
ok('평소(대기) getState 에는 credits 없음', st.mode === 'idle' && !('credits' in st));
let gc = call('getCredits', { pin: PIN });
ok('getCredits 기본값: 저장 전 29곳, saved=false', gc.ok && gc.saved === false && gc.count === 29 && gc.credits === CP.CREDITS_DEFAULT.credits, JSON.stringify({ c: gc.count, s: gc.saved }));
ok('getCredits PIN 틀리면 거부', call('getCredits', { pin: '0000' }).error === 'auth');
ok('setCredits PIN 틀리면 거부', call('setCredits', { pin: '0000', credits: 'a - b' }).error === 'auth');
ok('빈 목록 저장 거부', call('setCredits', { pin: PIN, heading: 'x', title: 'y', credits: '  \n ', end: 'z' }).ok === false);
// 마무리(1회)
const t0 = Date.now();
call('setMode', { pin: PIN, mode: 'credits', open: 'false', loop: 'false' });
st = call('getState');
ok('마무리: mode credits, loop=false, items 29 = 기대값', st.mode === 'credits' && st.credits && st.credits.loop === false && JSON.stringify(st.credits.items) === JSON.stringify(EXP.items));
ok('제목·소제목·마지막 인사 기본값', st.credits.heading === '2026 미얀마 한인회 송년의 밤' && st.credits.title === '❤️함께해주시는 분들❤️' && st.credits.end === '올해 한 해 수고 많으셨습니다. 감사합니다.');
ok('startedAt 기록(ms)', st.credits.startedAt >= t0 && st.credits.startedAt <= Date.now(), st.credits.startedAt);
const sa1 = st.credits.startedAt;
ok('캐시 경로(두 번째 읽기)도 credits 포함·같은 시작 시각', (() => { const s2 = call('getState'); return s2.credits && s2.credits.startedAt === sa1 && s2.credits.items.length === 29; })());
// 반복
const w = Date.now(); while (Date.now() === w) {}
call('setMode', { pin: PIN, mode: 'credits', open: 'true', loop: 'true' });
st = call('getState');
ok('반복: loop=true, 다시 누르면 시작 시각 새로', st.credits.loop === true && st.credits.startedAt > sa1);
call('setMode', { pin: PIN, mode: 'credits', open: 'true' });
ok('loop 없이 open=true → 반복(옛 화면 호환)', call('getState').credits.loop === true);
// 저장
const r = call('setCredits', { pin: PIN, heading: '[2026 송년의 밤]', title: '고맙습니다', credits: SAMPLE + '\n30. 테스트상사 홍길동 대표 - 50만짯\n', end: '올해 한 해 수고 많으셨습니다.\n감사합니다.', speed: 'slow' });
ok('setCredits 저장 → 30곳', r.ok && r.count === 30, JSON.stringify(r));
st = call('getState');
ok('저장 즉시 getState(캐시) 반영 30곳·속도·줄바꿈 인사', st.credits.items.length === 30 && st.credits.speed === 'slow' && st.credits.end === '올해 한 해 수고 많으셨습니다.\n감사합니다.' && st.credits.heading === '[2026 송년의 밤]');
gc = call('getCredits', { pin: PIN });
ok('getCredits: 원문 그대로 돌려줌', gc.saved === true && gc.credits === (SAMPLE + '\n30. 테스트상사 홍길동 대표 - 50만짯\n').replace(/\r\n?/g, '\n'));
ok('긴 목록(8KB 초과) 거부, 기존 저장본 유지', call('setCredits', { pin: PIN, heading: 'a', title: 'b', credits: ('가나다라마바사 아자차카 - 100만짯\n').repeat(300), end: 'e' }).ok === false && call('getCredits', { pin: PIN }).count === 30);
// 옛 이름(title/subtitle/list/closing/seconds) 호환
ok('옛 이름(title·subtitle·list·closing)도 저장', (() => { const x = call('setCredits', { pin: PIN, title: 'T', subtitle: 'S', list: '가 - 1\n나 - 2', closing: 'C', seconds: 60 }); const y = call('getCredits', { pin: PIN }); return x.ok && y.heading === 'T' && y.title === 'S' && y.end === 'C' && x.count === 2; })());
call('setCredits', { pin: PIN, heading: CP.CREDITS_DEFAULT.heading, title: CP.CREDITS_DEFAULT.title, credits: CP.CREDITS_DEFAULT.credits, end: CP.CREDITS_DEFAULT.end, speed: 'normal' });
// 다른 상태를 깨지 않음
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
ok('투표 모드로 가면 credits 필드 사라짐', !('credits' in call('getState')));
ok('투표 정상', call('vote', { table: 1, scores: '10|9|8|7|6|5', pw: PW[1] }).ok === true);
call('setMode', { pin: PIN, mode: 'credits', open: 'true', loop: 'true' });
ok('영상 중에도 받은 표 유지', call('getState').voteCount === 1);
call('setMode', { pin: PIN, mode: 'idle', open: 'false' });
ok('대기 화면 복귀 → credits 없음', call('getState').mode === 'idle' && !('credits' in call('getState')));
// 초기화해도 명단 유지
call('setCredits', { pin: PIN, heading: 'H', title: 'T', credits: '가 - 1\n나 - 2\n다 - 3', end: 'E' });
call('seedDemo', { pin: PIN });
gc = call('getCredits', { pin: PIN });
ok('seedDemo(초기화)해도 후원자 명단 유지', gc.saved === true && gc.count === 3 && gc.heading === 'H');
ok('seedDemo 뒤 모드는 대기', call('getState').mode === 'idle');
// selftest
const t = call('selftest', { pin: PIN });
ok('selftest 모두 통과 · 후원자 영상 항목 포함', t.ok === true && t.version === 'v17-guests-raffle' && t.checks.some(c => /후원자 영상/.test(c.name) && c.ok), JSON.stringify(t.checks.filter(c => !c.ok || /후원자/.test(c.name))));
call('setMode', { pin: PIN, mode: 'credits', open: 'false', loop: 'false' });
ok('selftest: 영상 재생 중에도 통과', call('selftest', { pin: PIN }).ok === true);
ok('락 안에서 실행(중첩 없음)', maxDepth <= 1, 'maxDepth=' + maxDepth);
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
