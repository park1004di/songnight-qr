#!/usr/bin/env node
/* v17 초청 공연 + 행운권 추첨 서버 검증 (Apps Script 런타임 모킹)
   node tools/test-apps-script-guests-raffle.js [docs/apps-script-backend.js] */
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
        v.forEach((row, i) => { const t = sh.rows[r0 + i] || (sh.rows[r0 + i] = []); row.forEach((x, j) => { t[c0 + j] = x; }); }); } }; } };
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
ok('version v17-guests-raffle', call('version').version === 'v17-guests-raffle', call('version').version);

/* ---------- 1. 초청 공연(단체 - 곡) ---------- */
let st = call('getState');
ok('처음에는ندية empty 배열', Array.isArray(st.guests) && st.guests.length === 0, JSON.stringify(st.guests));
ok('setGuests PIN 틀리면 거부', call('setGuests', { pin: '0000', guests: [] }).error === 'auth');
const GUESTS = [
  { group: '한글학교', song: '곡A' },
  { group: '한글학교', song: '곡B' },
  { group: '미얀마관악서', song: '노래 하나' }
];
let r = call('setGuests', { pin: PIN, guests: GUESTS });
ok('setGuests 저장 → 3건', r.ok === true && r.count === 3, JSON.stringify(r).slice(0, 160));
st = call('getState');
ok('getState 에 초대공연 3건', st.guests.length === 3 && st.guests[0].group === '한글학교' && st.guests[0].song === '곡A' && st.guests[1].song === '곡B', JSON.stringify(st.guests));
ok('같은 단체 다른 곡 2건이 각각 남음', st.guests.filter(x => x.group === '한글학교').length === 2);
/* 빈 칸·빈 값 정리: 단체만 있거나 곡만 있어도 1건으로 본다 */
r = call('setGuests', { pin: PIN, guests: [{ group: '  한글학교  ', song: '' }, { group: '', song: '' }, { group: 'B', song: 'Y' }] });
st = call('getState');
ok('빈 항목 버림 · 앞뒤 공백 정리', st.guests.length === 2 && st.guests[0].group === '한글학교' && st.guests[0].song === '' && st.guests[1].group === 'B', JSON.stringify(st.guests));
/* 3칸 기본은 화면 쪽 배열 관리 — 서버는 개수 제한 없이 받는다 */
const many = []; for (let i = 0; i < 12; i++) many.push({ group: '단체' + i, song: '곡' + i });
r = call('setGuests', { pin: PIN, guests: many });
st = call('getState');
ok('12건도 그대로 보관(추가 가능)', r.ok === true && st.guests.length === 12, String(st.guests.length));

/* ---------- 2. 행운권 추첨: 경품 저장 ---------- */
st = call('getState');
ok('처음에는 경품·번호 없음', Array.isArray(st.prizes) && st.prizes.length === 0 && Array.isArray(st.tickets) && st.tickets.length === 0);
ok('setPrizes PIN 틀리면 거부', call('setPrizes', { pin: '0000', prizes: [] }).error === 'auth');
ok('setTickets PIN 틀리면 거부', call('setTickets', { pin: '0000', tickets: [] }).error === 'auth');
const PRIZES = [{ name: '1등 — 항-air 항공권', number: null }, { name: '2등 — 전자레인지', number: null }, { name: '3등 — 커피 쿠폰', number: null }];
r = call('setPrizes', { pin: PIN, prizes: PRIZES });
ok('setPrizes 저장 → 3건', r.ok === true && r.count === 3, JSON.stringify(r).slice(0, 160));
st = call('getState');
ok('경품 3건 · 아직 당첨번호 없음(null)', st.prizes.length === 3 && st.prizes.every(p => p.number === null && p.name), JSON.stringify(st.prizes));

/* ---------- 3. 행운권 번호 풀 ---------- */
const TICKETS = [];
for (let i = 1; i <= 40; i++) TICKETS.push(String(i));
r = call('setTickets', { pin: PIN, tickets: TICKETS });
ok('setTickets 저장 → 40개', r.ok === true && r.count === 40, JSON.stringify(r));
st = call('getState');
ok('번호 40개 그대로', st.tickets.length === 40 && st.tickets[0] === '1' && st.tickets[39] === '40', JSON.stringify(st.tickets.slice(0, 3)));

/* ---------- 4. 추첨(무작위) ---------- */
r = call('drawPrize', { pin: PIN, index: 0 });
ok('drawPrize → 번호 하나 뽑힘', r.ok === true && !!r.number && r.prizes[0].number === r.number, JSON.stringify(r).slice(0, 160));
const first = r.number;
ok('뽑은 번호는 풀 안에 있음', TICKETS.indexOf(first) >= 0, first);
r = call('drawPrize', { pin: PIN, index: 1 });
const second = r.number;
ok('다른 경품은 다른 번호(중복 안 됨)', second !== first, first + ' vs ' + second);
r = call('drawPrize', { pin: PIN, index: 0 });
ok('이미 뽑은 경품 다시 뽑으면 새 번호', r.ok === true && r.number !== first, r.number);
st = call('getState');
ok('당첨번호가 응답에 반영', st.prizes[0].number !== null && st.prizes[1].number !== null, JSON.stringify(st.prizes.map(p => p.number)));
ok('drawPrize PIN 틀리면 거부', call('drawPrize', { pin: '0000', index: 0 }).error === 'auth');
ok('잘못된 index 거부', call('drawPrize', { pin: PIN, index: 99 }).error === 'bad index');
/* 번호 풀이 비면 추첨 불가 */
call('setPrizes', { pin: PIN, prizes: [{ name: '경품 하나', number: null }] });
call('setTickets', { pin: PIN, tickets: ['A-1'] });
r = call('drawPrize', { pin: PIN, index: 0 });
ok('풀 1개면 그 번호만 뽑힘', r.ok === true && r.number === 'A-1', JSON.stringify(r));
call('setTickets', { pin: PIN, tickets: [] });
r = call('drawPrize', { pin: PIN, index: 0 });
ok('번호 풀 비면 추첨 불가', r.ok === false && r.error === 'no tickets', JSON.stringify(r));

/* ---------- 5. 번호 직접 입력 ---------- */
r = call('setPrizeWinner', { pin: PIN, index: 0, number: '37' });
ok('setPrizeWinner → 37번', r.ok === true && r.prizes[0].number === '37', JSON.stringify(r));
st = call('getState');
ok('직접 입력 반영', st.prizes[0].number === '37', JSON.stringify(st.prizes));
r = call('setPrizeWinner', { pin: PIN, index: 0, number: '' });
ok('빈 값으로 해제(null)', r.ok === true && r.prizes[0].number === null, JSON.stringify(r));
ok('setPrizeWinner PIN 틀리면 거부', call('setPrizeWinner', { pin: '0000', index: 0, number: '1' }).error === 'auth');

/* ---------- 6. 경품 수십 개 — 전체를 한 번에 ---------- */
const MANY = [];
for (let i = 1; i <= 40; i++) MANY.push({ name: '경품 ' + i, number: null });
call('setPrizes', { pin: PIN, prizes: MANY });
st = call('getState');
ok('경품 40개 전부 한 번에 내려줌(페이지 나눔은 화면 쪽)', st.prizes.length === 40, String(st.prizes.length));
ok('응답이 캐시를 공유하므로 서버 페이지는 없음', st.prizes.length === 40 && !('prizePage' in st));

/* ---------- 7. 초기화해도 목록 유지(크레딧과 같은 원칙) ---------- */
call('setGuests', { pin: PIN, guests: [{ group: '유지확인', song: '곡' }] });
call('setPrizes', { pin: PIN, prizes: [{ name: '유지확인 경품', number: null }] });
call('seedDemo', { pin: PIN });
st = call('getState');
ok('초기화 후에도 초대공연 유지', st.guests.length === 1 && st.guests[0].group === '유지확인', JSON.stringify(st.guests));
ok('초기화 후에도 경품 유지', st.prizes.length === 1 && st.prizes[0].name === '유지확인 경품', JSON.stringify(st.prizes));

/* ---------- 8. 화면 전환 모드(guests · prizes) ---------- */
call('setMode', { pin: PIN, mode: 'guests', open: 'true' });
st = call('getState');
ok('mode guests 그대로 나옴', st.mode === 'guests', st.mode);
call('setMode', { pin: PIN, mode: 'prizes', open: 'true' });
st = call('getState');
ok('mode prizes 그대로 나옴', st.mode === 'prizes', st.mode);
call('setMode', { pin: PIN, mode: 'idle', open: 'false' });
ok('대기 화면으로 돌아감', call('getState').mode === 'idle');

/* ---------- 9. lastDraw(방금 뽑은 당첨) ---------- */
call('setPrizes', { pin: PIN, prizes: [{ name: 'A 경품', number: null }, { name: 'B 경품', number: null }] });
call('setTickets', { pin: PIN, tickets: ['11', '12'] });
st = call('getState');
ok('아직 뽑은 적 없으면 lastDraw=null', st.lastDraw === null, JSON.stringify(st.lastDraw));
r = call('drawPrize', { pin: PIN, index: 1 });
ok('drawPrize 후 lastDraw 채워짐', r.lastDraw && r.lastDraw.index === 1 && r.lastDraw.number === r.number && r.lastDraw.at > 0, JSON.stringify(r.lastDraw));
st = call('getState');
ok('getState 에도 lastDraw', st.lastDraw && st.lastDraw.index === 1 && st.lastDraw.number === r.number, JSON.stringify(st.lastDraw));
r = call('setPrizeWinner', { pin: PIN, index: 0, number: '77' });
ok('setPrizeWinner 후 lastDraw 갱신', r.lastDraw && r.lastDraw.index === 0 && r.lastDraw.number === '77', JSON.stringify(r.lastDraw));
r = call('setPrizeWinner', { pin: PIN, index: 0, number: '' });
ok('번호 해제하면 lastDraw=null', r.lastDraw === null && call('getState').lastDraw === null, JSON.stringify(r.lastDraw));

/* ---------- 10. selftest ---------- */
const t = call('selftest', { pin: PIN });
ok('selftest 모두 통과', t.ok === true && t.passed === t.total, t.passed + '/' + t.total + ' ' + JSON.stringify(t.checks.filter(c => !c.ok)));
ok('selftest 에 초대공연·행운권 점검 포함', t.checks.some(c => /초청 공연/.test(c.name) && c.ok) && t.checks.some(c => /행운권/.test(c.name) && c.ok), JSON.stringify(t.checks.map(c => c.name).slice(-3)));
ok('락 안에서 실행(중첩 없음)', maxDepth <= 1, 'maxDepth=' + maxDepth);

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
