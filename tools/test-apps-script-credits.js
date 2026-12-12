#!/usr/bin/env node
/* v15-reveal: 마무리(엔딩 크레딧) 저장·파싱 검증 (Apps Script 런타임 모킹)
   node tools/test-apps-script-credits.js [docs/apps-script-backend.js] */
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
function rawState() {
  const q = { action: 'getState' }; q.d = encodeURIComponent(JSON.stringify({}));
  return g.doGet({ parameter: q })._text;
}
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x ? ' — ' + x : '')); } }
const PIN = '1226';
/* ---------- 1. 대표님 원문 29명 → 기대값 파일과 1:1 일치 ----------
   원본: docs/parse-credits-sample.txt (채팅 복사본 — '1\.' 역슬래시가 붙어 있음)
   기대: docs/parse-credits-expected.json (클과장 제공) */
const path2 = require('path');
const DOCS = path2.join(__dirname, '../docs');
const SAMPLE = fs.readFileSync(path2.join(DOCS, 'parse-credits-sample.txt'), 'utf8');
const EXPECTED = JSON.parse(fs.readFileSync(path2.join(DOCS, 'parse-credits-expected.json'), 'utf8'));

let r = call('setCredits', { pin: PIN, credits: SAMPLE });
ok('setCredits 저장 성공', r.ok === true && r.count === 29, JSON.stringify(r).slice(0, 200));
let c = r.credits;
ok('heading = 대괄호 줄 내용', c.heading === EXPECTED.title, c.heading);
ok('title = 하트 줄', c.title === EXPECTED.subtitle, c.title);
ok('항목 29개', c.items.length === EXPECTED.items.length, '' + c.items.length);
let mism = [];
for (let i = 0; i < Math.max(c.items.length, EXPECTED.items.length); i++) {
  const a = c.items[i] || {}, b = EXPECTED.items[i] || {};
  if (a.name !== b.name || a.detail !== b.detail) mism.push(i + 1 + ':' + JSON.stringify(a) + '≠' + JSON.stringify(b));
}
ok('29명 전부 이름/내용이 기대값과 일치', mism.length === 0, mism.slice(0, 4).join(' | '));

/* 번호를 지운 원문(번호 없이 붙여넣기)도 결과가 같아야 한다 */
const NO_NUM = SAMPLE.replace(/\\/g, '').split('\n').map(l => l.replace(/^\s*\d+\s*[.)]\s*/, '')).join('\n');
r = call('setCredits', { pin: PIN, credits: NO_NUM });
ok('번호 지운 원문도 29개', r.count === 29, '' + r.count);
ok('번호 지운 원문도 기대값과 1:1', JSON.stringify(r.credits.items) === JSON.stringify(EXPECTED.items),
  JSON.stringify(r.credits.items.slice(11, 14)));

/* ---------- 2. 따로 저장한 칸이 우선 ---------- */
r = call('setCredits', { pin: PIN, heading: '내가 바꾼 제목', title: '내가 바꾼 부제', credits: SAMPLE });
ok('저장한 heading 이 원문보다 우선', r.credits.heading === '내가 바꾼 제목', r.credits.heading);
ok('저장한 title 이 원문보다 우선', r.credits.title === '내가 바꾼 부제', r.credits.title);

/* ---------- 3. getState(mode credits) 형식 ---------- */
call('setMode', { pin: PIN, mode: 'credits', open: true });
let st = call('getState');
ok('크레딧 모드에서 credits 가 내려온다', st.credits && Array.isArray(st.credits.items) && st.credits.items.length === 29, JSON.stringify(st.credits && st.credits.items.length));
ok('형식 = heading/title/items/end/loop', ['heading', 'title', 'items', 'end', 'loop'].every(k => k in st.credits), Object.keys(st.credits).join(','));
ok('items 는 name/detail 두 칸', st.credits.items.every(x => 'name' in x && 'detail' in x), JSON.stringify(st.credits.items[0]));
ok('크레딧 응답에 점수 필드 없음', !('final' in st) && !('weights' in st) && (st.votes || []).length === 0, Object.keys(st).join(','));
const raw = rawState();
ok('크레딧 응답 원문에 점수 문자열 없음', ['votePts', 'judgePts', 'weights', 'total', 'avg', 'voters'].every(w => raw.indexOf(w) < 0), raw.slice(0, 300));
ok('크레딧 응답에 상금 표 없음', raw.indexOf('70만') < 0 && raw.indexOf('30만') < 0 && raw.indexOf('참가상') < 0);

/* ---------- 4. 반복 재생(loop) ---------- */
call('setMode', { pin: PIN, mode: 'credits', open: true, loop: true });
st = call('getState');
ok('loop=true 저장·내려온다', st.credits.loop === true, '' + st.credits.loop);
call('setMode', { pin: PIN, mode: 'credits', open: true, loop: false });
st = call('getState');
ok('loop=false 저장·내려온다', st.credits.loop === false, '' + st.credits.loop);
call('setMode', { pin: PIN, mode: 'credits', open: true });
st = call('getState');
ok('loop 미지정 시 false(1회·마지막 인사에 정지)', st.credits.loop === false, '' + st.credits.loop);
/* 대기 화면으로 → 언제든 빠져나온다 */
call('setMode', { pin: PIN, mode: 'idle', open: false });
st = call('getState');
ok('대기 화면으로 나가면 credits 가 없다', !('credits' in st), Object.keys(st).join(','));
ok('다른 모드에서는 credits 가 없다', (function () { call('setMode', { pin: PIN, mode: 'result', open: true }); return !('credits' in call('getState')); })(), '');

/* ---------- 5. getCredits(원문 그대로) ---------- */
const gc = call('getCredits', { pin: PIN });
ok('getCredits 원문 그대로 반환', gc.credits === SAMPLE, String(gc.credits).slice(0, 60));
ok('getCredits 에 heading/title/end 도 있음', 'heading' in gc && 'title' in gc && 'end' in gc, Object.keys(gc).join(','));
ok('getCredits 는 관리자 전용(PIN 필요)', call('getCredits', {}).error === 'auth' && call('getCredits', { pin: '0000' }).error === 'auth');

/* ---------- 6. 기본값(시드) ---------- */
call('seedDemo', { pin: PIN });
call('setMode', { pin: PIN, mode: 'credits', open: true });
st = call('getState');
ok('시드 기본 목록 29개', st.credits.items.length === 29, '' + st.credits.items.length);
ok('시드 기본 heading/title/end', st.credits.heading === '2026 미얀마 한인회 송년의 밤' && st.credits.title === '❤️함께해주시는 분들❤️' && st.credits.end === '올해 한 해 수고 많으셨습니다. 감사합니다.', JSON.stringify([st.credits.heading, st.credits.title, st.credits.end]));
ok('시드 항목 1번', st.credits.items[0].name === '한인회 서원호 회장' && st.credits.items[0].detail === '대한항공 서울 왕복 티켓 1매', JSON.stringify(st.credits.items[0]));
ok('시드 항목 13번(이름 안 하이픈 유지, 뒤는 후원 내용)', st.credits.items[12].name === '김진란-유진(톱테이 대표)' && st.credits.items[12].detail === '김치 400인분', JSON.stringify(st.credits.items[12]));
ok('시드 항목 15번(들여쓴 줄은 앞 항목에 붙음)', st.credits.items[14].name === '리얼스타 이수원 대표' && st.credits.items[14].detail === '협찬 200만쨧', JSON.stringify(st.credits.items[14]));
ok('시드 항목 26번(호텔)', st.credits.items[25].name === '롯데호텔' && /숙박권/.test(st.credits.items[25].detail), JSON.stringify(st.credits.items[25]));

/* ---------- 7. 권한 ---------- */
ok('setCredits 는 PIN 없이 불가', call('setCredits', { credits: 'x' }).error === 'auth');
ok('setCredits 는 틀린 PIN 불가', call('setCredits', { pin: '0000', credits: 'x' }).error === 'auth');

console.log('\n  → ' + pass + '/' + (pass + fail) + ' 통과' + (fail ? ' · 실패 ' + fail : ''));
process.exit(fail ? 1 : 0);
