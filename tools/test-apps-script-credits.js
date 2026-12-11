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
console.log('파일: ' + SRC);

/* ---------- 1. 파싱 규칙 ---------- */
const RAW = [
  '[2026 미얀마 한인회 송년의 밤]',
  '1. 한인회 서원호 회장 - 대한항공 서울 왕복 티켓 1매',
  '2. 수랏간 한식당- 200만짯',
  '3. 봉제협회 300만짯',
  '4. 리얼스타 이수원 대표',
  '    협찬 200만짯',
  '5. 김진란-유진(톱테이 대표): 김치 400인분'
].join('\n');
const r = call('setCredits', { pin: PIN, credits: RAW, title: '❤️함께해주시는 분들❤️', end: '올해 한 해 수고 많으셨습니다. 감사합니다.' });
ok('setCredits 저장 성공', r.ok === true && r.count === 5, JSON.stringify(r).slice(0, 200));
const c = r.credits;
ok('대괄호 줄은 head 로 분리', c.head === '2026 미얀마 한인회 송년의 밤', c.head);
ok('제목은 creditsTitle 값', c.title === '❤️함께해주시는 분들❤️', c.title);
ok('마지막 인사말은 creditsEnd 값', c.end === '올해 한 해 수고 많으셨습니다. 감사합니다.', c.end);
ok('항목 5개', c.items.length === 5, JSON.stringify(c.items.map(x => x.name)));
ok('번호 표시 제거(1. → 이름만)', c.items[0].name === '한인회 서원호 회장', c.items[0].name);
ok("' - ' 기준 왼쪽/오른쪽 분리", c.items[0].detail === '대한항공 서울 왕복 티켓 1매', c.items[0].detail);
ok('띄어없는 하이픈+숫자도 분리', c.items[1].name === '수랏간 한식당' && c.items[1].detail === '200만짯', JSON.stringify(c.items[1]));
ok('구분자 없으면 전체가 왼쪽', c.items[2].name === '봉제협회 300만짯' && c.items[2].detail === '', JSON.stringify(c.items[2]));
ok('숫자 없는 줄은 직전 항목에 이어붙임', c.items[3].name === '리얼스타 이수원 대표 협찬 200만짯', JSON.stringify(c.items[3]));
ok('이름 안의 하이픈은 안 잘린다', c.items[4].name === '김진란-유진(톱테이 대표): 김치 400인분' && c.items[4].detail === '', JSON.stringify(c.items[4]));

/* ---------- 2. getState(mode credits) ---------- */
call('setMode', { pin: PIN, mode: 'credits', open: true });
let st = call('getState');
ok('크레딧 모드에서 credits 가 내려온다', st.credits && Array.isArray(st.credits.items) && st.credits.items.length === 5, JSON.stringify(st.credits && st.credits.items.length));
ok('크레딧 응답에 점수 필드 없음', !('final' in st) && !('weights' in st) && (st.votes || []).length === 0, Object.keys(st).join(','));
const raw = rawState();
ok('크레딧 응답 원문에 점수 문자열 없음', ['votePts', 'judgePts', 'weights', 'total', 'avg', 'voters'].every(w => raw.indexOf(w) < 0), raw.slice(0, 300));
ok('크레딧 응답에 상금 표 없음', raw.indexOf('70만') < 0 && raw.indexOf('30만') < 0 && raw.indexOf('10만') < 0 && raw.indexOf('참가상') < 0);

/* ---------- 3. 다른 모드에서는 크레딧이 없다 ---------- */
call('setMode', { pin: PIN, mode: 'idle', open: false });
st = call('getState');
ok('대기 모드에는 credits 가 없다', !('credits' in st), Object.keys(st).join(','));

/* ---------- 4. 기본값(시드) ---------- */
call('seedDemo', { pin: PIN });
call('setMode', { pin: PIN, mode: 'credits', open: true });
st = call('getState');
ok('시드 기본 목록 29개', st.credits.items.length === 29, '' + st.credits.items.length);
ok('시드 기본 head/title/end', st.credits.head === '2026 미얀마 한인회 송년의 밤' && st.credits.title === '❤️함께해주시는 분들❤️' && st.credits.end === '올해 한 해 수고 많으셨습니다. 감사합니다.', JSON.stringify([st.credits.head, st.credits.title, st.credits.end]));
ok('시드 항목 1번', st.credits.items[0].name === '한인회 서원호 회장' && st.credits.items[0].detail === '대한항공 서울 왕복 티켓 1매', JSON.stringify(st.credits.items[0]));
ok('시드 항목 13번(이름 안 하이픈 유지)', st.credits.items[12].name === '김진란-유진(톱테이 대표): 김치 400인분', JSON.stringify(st.credits.items[12]));
ok('시드 항목 15번(이어붙임)', st.credits.items[14].name === '리얼스타 이수원 대표 협찬 200만쨧', JSON.stringify(st.credits.items[14]));
ok('시드 항목 26번(호텔)', st.credits.items[25].name === '롯데호텔' && /숙박권/.test(st.credits.items[25].detail), JSON.stringify(st.credits.items[25]));

/* ---------- 5. 권한 ---------- */
ok('setCredits 는 PIN 없이 불가', call('setCredits', { credits: 'x' }).error === 'auth');
ok('setCredits 는 틀린 PIN 불가', call('setCredits', { pin: '0000', credits: 'x' }).error === 'auth');
ok('크레딧 모드가 아니어도 저장은 된다', call('setCredits', { pin: PIN, credits: '1. 테스트 - 사은품' }).ok === true);

console.log('\n  → ' + pass + '/' + (pass + fail) + ' 통과' + (fail ? ' · 실패 ' + fail : ''));
process.exit(fail ? 1 : 0);
