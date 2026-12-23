/* v18-tables: QR 입장(tableLogin 성공) 테이블 기록 → getState.joinedTables, 투표·답 제출도 기록, clearJoined 로 지우기 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'docs', 'apps-script-backend.js');
const sheets = {};
function sheet(n) { if (!sheets[n]) sheets[n] = { rows: [], getLastRow() { return this.rows.length; }, appendRow(r) { this.rows.push(r.slice()); }, clear() { this.rows = []; }, deleteRows(a, c) { this.rows.splice(a - 1, c); }, getDataRange() { const s = this; return { getValues: () => s.rows.map(r => r.slice()) }; } }; return sheets[n]; }
const propStore = new Map(), cacheStore = new Map();
const g = {
  SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheet(n), insertSheet: n => sheet(n) }), getActiveSpreadsheet: () => ({ getSheetByName: n => sheet(n), insertSheet: n => sheet(n) }), openById: () => ({ getSheetByName: n => sheet(n), insertSheet: n => sheet(n) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => propStore.has(k) ? propStore.get(k) : null, setProperty: (k, v) => propStore.set(k, String(v)), getProperties: () => Object.fromEntries(propStore), deleteProperty: k => propStore.delete(k), setProperties: o => Object.entries(o).forEach(([k, v]) => propStore.set(k, String(v))) }) },
  CacheService: { getScriptCache: () => ({ put: (k, v) => cacheStore.set(k, String(v)), get: k => cacheStore.has(k) ? cacheStore.get(k) : null, remove: k => cacheStore.delete(k) }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
  ContentService: { createTextOutput: t => ({ _text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  Utilities: { sleep() {} }, Session: { getScriptTimeZone: () => 'Asia/Yangon' },
  console, Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, parseInt, parseFloat
};
g.globalThis = g; vm.createContext(g);
vm.runInContext(fs.readFileSync(SRC, 'utf8'), g, { filename: 'apps-script-backend.js' });
function call(action, params) {
  const q = { action }; Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && typeof v !== 'object') q[k] = String(v); });
  q.d = encodeURIComponent(JSON.stringify(params || {}));
  return JSON.parse(g.doGet({ parameter: q })._text);
}
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x ? ' — ' + x : '')); } }
const PIN = '1226';
sheet('tablepw').appendRow(['table', 'pw']); for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n * 7)]);
const PW = n => String(1000 + n * 7);
ok('version v18-tables', call('version').version === 'v19-onephone', call('version').version);
call('seedDemo', { pin: PIN });
let st = call('getState');
ok('처음엔 입장 기록 없음', Array.isArray(st.joinedTables) && st.joinedTables.length === 0, JSON.stringify(st.joinedTables));
ok('틀린 비밀번호는 기록 안 함', call('tableLogin', { table: 5, pw: '0000' }).ok === false && call('getState').joinedTables.length === 0);
[7, 3, 12].forEach(n => call('tableLogin', { table: n, pw: PW(n) }));
call('tableLogin', { table: 3, pw: PW(3) });
st = call('getState');
ok('QR 입장 3곳 기록·정렬·중복 없음', JSON.stringify(st.joinedTables) === '[3,7,12]', JSON.stringify(st.joinedTables));
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
const nT = st.teams.length;
ok('투표도 입장으로 기록', call('vote', { table: 20, pw: PW(20), scores: Array(nT).fill(5).join('|') }).ok === true && call('getState').joinedTables.includes(20));
call('setMode', { pin: PIN, mode: 'quiz', open: 'true' });
call('askQuestion', { pin: PIN, qid: 'q3' });
ok('답 제출도 입장으로 기록', call('quizAnswer', { table: 33, pw: PW(33), qid: 'q3', answer: 'x' }).ok === true && call('getState').joinedTables.includes(33));
ok('clearJoined PIN 틀리면 거부', call('clearJoined', { pin: '0000' }).ok === false);
ok('clearJoined 로 지우기', call('clearJoined', { pin: PIN }).ok === true && call('getState').joinedTables.length === 0);
call('tableLogin', { table: 9, pw: PW(9) });
call('seedDemo', { pin: PIN });
ok('초기화하면 입장 기록도 새로', call('getState').joinedTables.length === 0);
const t = call('selftest');
ok('selftest 통과 · QR 입장 항목', t.ok === true && t.checks.some(c => /QR 입장/.test(c.name) && c.ok), t.passed + '/' + t.total);
console.log(`결과: ${pass} 통과 / ${fail} 실패`); process.exit(fail ? 1 : 0);
