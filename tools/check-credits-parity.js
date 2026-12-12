#!/usr/bin/env node
/* 서버 계약 정합성 검사 — 모의 서버(mock-server.mjs)와 실제 Apps Script 서버(docs/apps-script-backend.js)의
   크레딧 응답이 '한 글자도 다르게' 같은지 확인한다.
   서로 다른 파일에 같은 규칙이 두 벌 있으면 언젠가 어긋나서 미리보기와 스크린이 달라진다.
   node tools/check-credits-parity.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x ? ' — ' + x : '')); } }

/* ---------- 실제 Apps Script 서버를 모킹해 돌린다 ---------- */
function loadBackend() {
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
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'docs/apps-script-backend.js'), 'utf8'), g, { filename: 'apps-script-backend.js' });
  return {
    call(action, params) {
      const q = { action }; Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && typeof v !== 'object') q[k] = String(v); });
      q.d = encodeURIComponent(JSON.stringify(params || {}));
      return JSON.parse(g.doGet({ parameter: q })._text);
    }
  };
}

/* ---------- 모의 서버의 크레딧 함수를 그대로 꺼내 쓴다 ---------- */
function loadMock() {
  const src = fs.readFileSync(path.join(ROOT, 'tests/mock-server.mjs'), 'utf8');
  const ctx = { console, JSON, String, Number, Array, Object, RegExp, Date, Math, isNaN, parseInt, parseFloat };
  ctx.globalThis = ctx; vm.createContext(ctx);
  /* 모의 서버는 모듈 최상위에서 곧바로 서버를 띄우므로, 필요한 부분만 잘라 쓰고 나머지는 건너뛴다 */
  const start = src.indexOf('const CR_HEADING=');
  const end = src.indexOf('function getStateBase');
  vm.runInContext(src.slice(start, end), ctx);
  return ctx;
}

const SAMPLE = fs.readFileSync(path.join(ROOT, 'docs/parse-credits-sample.txt'), 'utf8');
const EXPECTED = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/parse-credits-expected.json'), 'utf8'));

console.log('모의 서버 ↔ 실제 서버 크레딧 계약 정합성');
const mock = loadMock();
const be = loadBackend();

/* 모의 서버 상태에 대표님 원문을 넣고 같은 값을 실제 서버에도 넣는다 */
mock.S.credits = SAMPLE;
mock.S.creditsHeading = mock.CR_HEADING;
mock.S.creditsTitle = mock.CR_TITLE;
mock.S.creditsEnd = mock.CR_END;
mock.S.creditsHeadingSet = false;
mock.S.creditsTitleSet = false;
mock.S.creditsLoop = 'false';

const saved = be.call('setCredits', { pin: '1226', credits: SAMPLE });
ok('실제 서버 setCredits 저장됨', saved.ok === true && saved.count === 29, JSON.stringify(saved).slice(0, 160));

const m = mock.creditsOf();
const b = saved.credits;
const strip = o => JSON.stringify({ heading: o.heading, title: o.title, items: o.items, end: o.end, loop: o.loop });
ok('모의 서버 ↔ 실제 서버 응답이 동일', strip(m) === strip(b), '모의 ' + strip(m).slice(0, 120) + ' / 실제 ' + strip(b).slice(0, 120));
ok('29명 이름/내용이 기대값 파일과 1:1', JSON.stringify(b.items) === JSON.stringify(EXPECTED.items),
  JSON.stringify(b.items.slice(11, 13)));
ok('heading/title 기본값', b.heading === EXPECTED.title && b.title === EXPECTED.subtitle, b.heading + ' / ' + b.title);

/* loop 플래그 */
be.call('setMode', { pin: '1226', mode: 'credits', open: true, loop: true });
mock.S.creditsLoop = 'true';
const stLoop = be.call('getState');
ok('loop=true 양쪽 일치', stLoop.credits.loop === true && mock.creditsOf().loop === true, '' + stLoop.credits.loop);
be.call('setMode', { pin: '1226', mode: 'credits', open: true, loop: false });
mock.S.creditsLoop = 'false';
const stNoLoop = be.call('getState');
ok('loop=false 양쪽 일치', stNoLoop.credits.loop === false && mock.creditsOf().loop === false, '' + stNoLoop.credits.loop);

/* 번호 지운 원문도 동일 */
const NO_NUM = SAMPLE.replace(/\\/g, '').split('\n').map(l => l.replace(/^\s*\d+\s*[.)]\s*/, '')).join('\n');
mock.S.credits = NO_NUM;
const saved2 = be.call('setCredits', { pin: '1226', credits: NO_NUM });
ok('번호 지운 원문도 양쪽 동일', strip(mock.creditsOf()) === strip(saved2.credits) && saved2.count === 29, '' + saved2.count);

/* 저장한 칸이 우선 */
const saved3 = be.call('setCredits', { pin: '1226', heading: 'H', title: 'T', credits: SAMPLE });
mock.S.creditsHeading = 'H'; mock.S.creditsHeadingSet = true;
mock.S.creditsTitle = 'T'; mock.S.creditsTitleSet = true;
ok('저장한 heading/title 우선 — 양쪽 동일', saved3.credits.heading === 'H' && saved3.credits.title === 'T' && strip(mock.creditsOf()) === strip(saved3.credits),
  saved3.credits.heading + ' / ' + mock.creditsOf().heading);

console.log('\n  → ' + pass + '/' + (pass + fail) + ' 통과' + (fail ? ' · 실패 ' + fail : ''));
process.exit(fail ? 1 : 0);
