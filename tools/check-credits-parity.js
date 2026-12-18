#!/usr/bin/env node
/* 크레딧 계약 정합성 검사 — 모의 서버(tests/mock-server.mjs)와 실제 Apps Script 서버
   (docs/apps-script-backend.js)의 크레딧 응답이 '한 글자도 다르게' 같은지 확인한다.
   서로 다른 파일에 같은 규칙이 두 벌 있으면 언젠가 어긋나서 미리보기와 스크린이 달라진다.
   node tools/check-credits-parity.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { spawn } = require('child_process');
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
          v.forEach((row, i) => { const t = sh.rows[r0 + i] || (sh.rows[r0 + i] = []); row.forEach((x, j) => { t[c0 + j] = x; }); }); } }; } };
    return S;
  }
  function sheet(name) { if (!sheets[name]) sheets[name] = makeSheet(name); return sheets[name]; }
  const g = {
    SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => sheet(n) }) },
    CacheService: { getScriptCache: () => ({ put: (k, v) => cacheStore.set(k, String(v)), get: k => cacheStore.has(k) ? cacheStore.get(k) : null, remove: k => cacheStore.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => propStore.has(k) ? propStore.get(k) : null, setProperty: (k, v) => propStore.set(k, String(v)), deleteProperty: k => propStore.delete(k), getProperties: () => Object.fromEntries(propStore) }) },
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

/* ---------- 모의 서버를 실제로 띄워 같은 요청을 보낸다 ---------- */
function startMock(port) {
  const p = spawn('node', [path.join(ROOT, 'tests/mock-server.mjs'), ROOT, String(port), '0'], { stdio: 'ignore' });
  const call = (action, params) => {
    const q = new URLSearchParams({ action });
    Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null) q.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v)); });
    return new Promise((resolve, reject) => {
      require('http').get('http://127.0.0.1:' + port + '/api?' + q.toString(), res => {
        let b = ''; res.on('data', d => b += d); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
      }).on('error', reject);
    });
  };
  return { p, call };
}

const SAMPLE = fs.readFileSync(path.join(ROOT, 'tests/fixtures/credits-sample.txt'), 'utf8');
const EXPECTED = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/credits-expected.json'), 'utf8'));
const PORT = 9500 + Math.floor(Math.random() * 200);

(async function () {
  console.log('모의 서버 ↔ 실제 서버 크레딧 계약 정합성');
  const mock = startMock(PORT);
  const be = loadBackend();
  await new Promise(r => setTimeout(r, 900));

  /* 같은 원문을 양쪽에 넣는다 */
  const mSet = await mock.call('setCredits', { pin: '1226', heading: EXPECTED.title, title: EXPECTED.subtitle, credits: SAMPLE, end: EXPECTED.end || '올해 한 해 수고 많으셨습니다. 감사합니다.', speed: 'normal' });
  const bSet = be.call('setCredits', { pin: '1226', heading: EXPECTED.title, title: EXPECTED.subtitle, credits: SAMPLE, end: EXPECTED.end || '올해 한 해 수고 많으셨습니다. 감사합니다.', speed: 'normal' });
  ok('양쪽 setCredits 저장됨', mSet.ok === true && bSet.ok === true, JSON.stringify({ m: mSet.ok, b: bSet.ok }));
  ok('항목 수 일치', mSet.count === bSet.count, mSet.count + ' vs ' + bSet.count);

  /* 마지막 인사(1회) 모드 */
  await mock.call('setMode', { pin: '1226', mode: 'credits', open: 'false', loop: 'false' });
  be.call('setMode', { pin: '1226', mode: 'credits', open: 'false', loop: 'false' });
  const mSt = await mock.call('getState');
  const bSt = be.call('getState');
  const strip = o => JSON.stringify({ heading: o.heading, title: o.title, items: o.items, end: o.end, loop: o.loop, speed: o.speed });
  ok('크레딧 응답이 동일', strip(mSt.credits) === strip(bSt.credits),
    '모의 ' + strip(mSt.credits).slice(0, 110) + ' / 실제 ' + strip(bSt.credits).slice(0, 110));
  ok('29명 이름/내용이 기대값 파일과 1:1', JSON.stringify(bSt.credits.items) === JSON.stringify(EXPECTED.items),
    JSON.stringify(bSt.credits.items.slice(11, 13)));

  /* 반복 모드 */
  await mock.call('setMode', { pin: '1226', mode: 'credits', open: 'true', loop: 'true' });
  be.call('setMode', { pin: '1226', mode: 'credits', open: 'true', loop: 'true' });
  const mL = await mock.call('getState');
  const bL = be.call('getState');
  ok('loop=true 양쪽 일치', mL.credits.loop === true && bL.credits.loop === true, String(bL.credits.loop));
  await mock.call('setMode', { pin: '1226', mode: 'credits', open: 'true', loop: 'false' });
  be.call('setMode', { pin: '1226', mode: 'credits', open: 'true', loop: 'false' });
  const mN = await mock.call('getState');
  const bN = be.call('getState');
  ok('loop=false 양쪽 일치(문자열 "false" 를 참으로 보지 않음)', mN.credits.loop === false && bN.credits.loop === false, String(bN.credits.loop));

  /* 점수 필드는 크레딧 응답에 없어야 한다 */
  const raw = JSON.stringify(bN);
  ok('크레딧 응답에 점수 필드 없음', !['votePts', 'judgePts', 'avg', 'voters', 'weights'].some(w => raw.indexOf(w) >= 0), raw.slice(0, 160));

  /* ----------增加到总数：招待公演 + 行幸权 ---------- */
  const GUESTS = [{ group: '한글학교', song: '곡A' }, { group: '한글학교', song: '곡B' }, { group: '관악서', song: '노래' }];
  const mG = await mock.call('setGuests', { pin: '1226', guests: GUESTS });
  const bG = be.call('setGuests', { pin: '1226', guests: GUESTS });
  const mGs = (await mock.call('getState')).guests, bGs = be.call('getState').guests;
  ok('초청 공연 저장·응답 동일', mG.ok === true && bG.ok === true && JSON.stringify(mGs) === JSON.stringify(bGs), JSON.stringify(mGs));

  const PRIZES = [{ name: '1등 경품', number: null }, { name: '2등 경품', number: null }];
  await mock.call('setPrizes', { pin: '1226', prizes: PRIZES });
  be.call('setPrizes', { pin: '1226', prizes: PRIZES });
  await mock.call('setTickets', { pin: '1226', tickets: ['1', '2', '3'] });
  be.call('setTickets', { pin: '1226', tickets: ['1', '2', '3'] });
  const mP = (await mock.call('getState')).prizes, bP = be.call('getState').prizes;
  ok('경품·번호 저장·응답 동일', JSON.stringify(mP) === JSON.stringify(bP), JSON.stringify(bP));
  const mD = await mock.call('drawPrize', { pin: '1226', index: 0 });
  const bD = be.call('drawPrize', { pin: '1226', index: 0 });
  ok('추첨 결과 형식 동일(무작위 값은 달라도 됨)', mD.ok === true && bD.ok === true && !!mD.number && !!bD.number && mD.number.length === bD.number.length, JSON.stringify({ m: mD.number, b: bD.number }));
  const mW = await mock.call('setPrizeWinner', { pin: '1226', index: 1, number: '37' });
  const bW = be.call('setPrizeWinner', { pin: '1226', index: 1, number: '37' });
  /* 1등 번호는 앞에서 무작위로 뽑힌 값이라 둘이 다를 수 있다 → 직접 입력한 2등만 비교 */
  ok('번호 직접 입력 반영(2등 37번)', mW.prizes[1].number === '37' && bW.prizes[1].number === '37' && mW.prizes[1].name === bW.prizes[1].name, JSON.stringify({ m: mW.prizes[1], b: bW.prizes[1] }));

  mock.p.kill();
  console.log('\n  → ' + pass + '/' + (pass + fail) + ' 통과' + (fail ? ' · 실패 ' + fail : ''));
  process.exit(fail ? 1 : 0);
})();
