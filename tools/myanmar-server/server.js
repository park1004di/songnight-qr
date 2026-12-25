#!/usr/bin/env node
/* ============================================================
   고투미얀마(미얀마 국내) 서버용 — 송년회 QR 앱 + 백엔드 (Node)
   ------------------------------------------------------------
   · 화면(참석자 폰·스크린·관리자)과 API 를 **이 서버 한 곳**에서 처리한다.
   · 백엔드 로직은 Apps Script 원본(docs/apps-script-backend.js)을 **그대로** 쓰고,
     Apps Script 서비스(PropertiesService·SpreadsheetApp·LockService·CacheService)만
     로컬 저장소(JSON 파일)로 바꿔 붙인다 → 동작이 배 phenotypes 안 달라진다.
   · 저장 위치: tools/myanmar-server/data/  (state.json 하나면 끝)

   실행:
     node tools/myanmar-server/server.js            # 기본 8787 포트
     PORT=3000 node tools/myanmar-server/server.js

   주소:
     /                 → 화면(앱)  ?table=1&pw=#### / ?screen=auto / ?admin=1
     /api?action=...  → 백엔드(투표·퀴즈·결과 등, Apps Script 와 동일 계약)
     /exec?action=... → 같은 것(기존 주소 형태도 그대로 받음)
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..');
/* 배포 폴더(server.js 와 같은 자리)에 backend.js·app.html 을 두면 그것을 쓰고,
   없으면 저장소 경로를 쓴다. */
const HERE = __dirname;
function pickFile(envName, localName, repoPath) {
  if (process.env[envName]) return process.env[envName];
  const local = path.join(HERE, localName);
  if (fs.existsSync(local)) return local;
  return path.join(ROOT, repoPath);
}
const BACKEND_FILE = pickFile('SN_BACKEND', 'backend.js', 'docs/apps-script-backend.js');
const APP_FILE = pickFile('SN_APP', 'app.html', 'dist/songnight-single-php.html');
const DATA_DIR = process.env.SN_DATA || path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = +(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';

/* ---------- 저장소(영구) ---------- */
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return { props: s.props || {}, sheets: s.sheets || {}, cache: s.cache || {} };
  } catch (e) {
    return { props: {}, sheets: {}, cache: {} };
  }
}
const STATE = loadState();
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = STATE_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(STATE));
      fs.renameSync(tmp, STATE_FILE);
    } catch (e) { console.error('저장 실패:', e.message); }
  }, 50);
}
function saveNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(STATE));
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) { console.error('저장 실패:', e.message); }
}

/* ---------- Apps Script 서비스 목 ---------- */
function makeEnv() {
  const props = {
    getProperty(k) { return Object.prototype.hasOwnProperty.call(STATE.props, k) ? STATE.props[k] : null; },
    setProperty(k, v) { STATE.props[k] = String(v); save(); },
    deleteProperty(k) { delete STATE.props[k]; save(); },
    getProperties() { return Object.assign({}, STATE.props); },
  };
  const cacheStore = STATE.cache;
  const cacheApi = {
    get(k) { const e = cacheStore[k]; if (!e) return null; if (e.exp && e.exp < Date.now()) { delete cacheStore[k]; return null; } return e.val; },
    put(k, v, ttl) { cacheStore[k] = { val: String(v), exp: ttl ? Date.now() + ttl * 1000 : 0 }; save(); },
    remove(k) { delete cacheStore[k]; save(); },
    flush() { Object.keys(cacheStore).forEach(k => delete cacheStore[k]); },
  };
  function sheet(name) {
    if (!STATE.sheets[name]) STATE.sheets[name] = [];
    const rows = STATE.sheets[name];
    return {
      getLastRow() { return rows.length; },
      appendRow(row) { rows.push((row || []).map(v => (v instanceof Date ? v.toISOString() : v))); save(); },
      getDataRange() { return { getValues() { return rows.map(r => r.slice()); } }; },
      getRange(r, c, nr, nc) {
        return {
          setValues(vals) {
            for (let i = 0; i < nr; i++) {
              const row = vals[i] || [];
              while (rows.length < r - 1 + i) rows.push([]);
              const target = rows[r - 1 + i] || (rows[r - 1 + i] = []);
              for (let j = 0; j < nc; j++) target[c - 1 + j] = row[j] === undefined ? '' : row[j];
            }
            save();
          },
          setNumberFormat() { /* 노드에서는 형식 개념 없음 */ },
        };
      },
      deleteRows(start, count) { rows.splice(start - 1, count); save(); },
      clear() { rows.length = 0; save(); },
    };
  }
  const spreadsheet = {
    getSheetByName(n) { return STATE.sheets[n] ? sheet(n) : null; },
    insertSheet(n) { STATE.sheets[n] = []; save(); return sheet(n); },
  };
  const lock = { waitLock() { }, releaseLock() { } };

  const sandbox = {
    SpreadsheetApp: { getActive() { return spreadsheet; }, getActiveSpreadsheet() { return spreadsheet; } },
    PropertiesService: { getScriptProperties() { return props; }, getDocumentProperties() { return props; } },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(content) { return { setMimeType() { return this; }, getContent() { return content; } }; },
    },
    LockService: { getScriptLock() { return lock; } },
    CacheService: { getScriptCache() { return cacheApi; } },
    Utilities: { sleep() { }, formatDate(d, tz) { return new Date(d).toISOString(); }, base64Encode(v) { return Buffer.from(String(v)).toString('base64'); } },
    console,
  };
  sandbox.globalThis = sandbox;
  return sandbox;
}

/* ---------- 테이블 비밀번호 준비 ----------
   앱스크립트 서버에는 이미 테이블 비밀번호가 들어 있다.
   이 서버는 처음에 비어 있으므로 아래 중 하나로 채운다.
     1) SN_PWS=<파일>            평문 비밀번호 파일(table<TAB>pw 또는 json)
     2) SN_FETCH_PWS=1(기본)     실행 중인 앱스크립트 서버에서 직접 내려받기(관리자 PIN 필요)
     3) SN_SEED_MOCK_PWS=1       테스트용(모의 서버와 같은 공식 비밀번호)
   이미 채워져 있으면 아무것도 하지 않는다(행사 중에는 바꾸지 않는다). */
function tablePwSheet() {
  const ss = { getActive() { return { getSheetByName(n) { if (!STATE.sheets[n]) STATE.sheets[n] = []; return sheetRef(n); }, insertSheet(n) { STATE.sheets[n] = []; return sheetRef(n); } }; } };
  function sheetRef(n) {
    if (!STATE.sheets[n]) STATE.sheets[n] = [];
    const rows = STATE.sheets[n];
    return {
      getLastRow() { return rows.length; },
      appendRow(r) { rows.push((r || []).map(v => (v instanceof Date ? v.toISOString() : v))); },
      getDataRange() { return { getValues() { return rows.map(r => r.slice()); } }; },
    };
  }
  return ss.getActive().getSheetByName('tablepw');
}
function seedPasswords() {
  const sh = tablePwSheet();
  if (!sh) return;
  if (sh.getLastRow() > 0) {
    /* 예전 버전이 앱스크립트 응답 배열을 문자열로 붙여('1,8836') 저장한 경우 → 바로잡는다 */
    const fixed = repairPasswordRows(sh);
    if (fixed) {
      /* 백엔드가 비밀번호 목록을 속성(SN_MIRROR_PW)에 캐시하므로 함께 지운다 */
      if (STATE.props) delete STATE.props['SN_MIRROR_PW'];
      saveNow();
      console.log('기존 테이블 비밀번호 형식 바로잡음(' + fixed + '개)');
    }
    else console.log('테이블 비밀번호는 이미 있음(' + (sh.getLastRow() - 1) + '개) — 그대로 둠');
    return;
  }
  sh.appendRow(['table', 'pw']);   // 머리글(백엔드가 첫 줄을 머리글로 취급한다)
  // 0) 테스트용(모의 서버와 같은 공식) — 명시적으로 켠 경우에만
  if (process.env.SN_SEED_MOCK_PWS === '1') {
    for (let i = 1; i <= 40; i++) sh.appendRow([String(i), String(1000 + i * 7)]);
    saveNow();
    console.log('테스트용 비밀번호 40개 입력');
    return;
  }
  // 1) 파일
  if (process.env.SN_PWS && fs.existsSync(process.env.SN_PWS)) {
    const raw = fs.readFileSync(process.env.SN_PWS, 'utf8');
    let n = 0;
    raw.split(/\r?\n/).forEach(line => {
      const m = line.match(/(\d{1,2})\D{1,3}(\d{4})/);
      if (m) { sh.appendRow([m[1], m[2]]); n++; }
    });
    if (n) { saveNow(); console.log('파일에서 테이블 비밀번호 ' + n + '개 입력'); return; }
  }
  // 2) 앱스크립트 서버에서 내려받기
  const LIVE = process.env.SN_LIVE_BACKEND || 'https://script.google.com/macros/s/AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec';
  const pin = process.env.SN_ADMIN_PIN || '1226';
  try {
    const out = require('child_process').execFileSync('curl', ['-sL', '-m', '40', LIVE + '?action=listTablePws&pin=' + encodeURIComponent(pin)], { encoding: 'utf8' });
    const d = JSON.parse(out);
    if (d && d.ok && d.pws) {
      /* 앱스크립트 응답 형식: pws = [[1,'8836'], [2,'2695'], ...] (테이블번호,비밀번호 쌍 배열).
         예전 버전은 이 배열을 문자열로 붙여('1,8836') 저장 → 비밀번호가 통째로 깨졌다. */
      let n = 0;
      if (Array.isArray(d.pws)) {
        d.pws.forEach(pair => {
          if (Array.isArray(pair) && pair.length >= 2) { sh.appendRow([String(pair[0]), String(pair[1])]); n++; }
          else {
            const m = String(pair).match(/(\d{1,2})\D{1,3}(\d{4})/);
            if (m) { sh.appendRow([m[1], m[2]]); n++; }
          }
        });
      } else {
        Object.keys(d.pws).forEach(k => { sh.appendRow([String(k), String(d.pws[k])]); n++; });
      }
      saveNow();
      console.log('앱스크립트 서버에서 테이블 비밀번호 ' + n + '개 내려받음');
      return;
    }
    console.log('앱스크립트 서버에서 비밀번호를 못 받았습니다(무시)');
  } catch (e) {
    console.log('앱스크립트 서버 접속 실패(무시):', e.message);
  }
}

/* '1,8836' 처럼 붙어 있는 비밀번호 행을 ['1','8836'] 형태로 바로잡는다. */
function repairPasswordRows(sh) {
  const rows = STATE.sheets && STATE.sheets.tablepw;
  if (!rows || !rows.length) return 0;
  let fixed = 0;
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 2) continue;
    const pw = String(row[1]);
    if (!pw.includes(',')) continue;
    const parts = pw.split(',').map(s => String(s).trim());
    const num = parts[0], val = parts[1];
    if (!/^\d{1,2}$/.test(num) || !/^\d{3,6}$/.test(val || '')) continue;
    row[0] = num; row[1] = val;
    fixed++;
  }
  return fixed;
}

const env = makeEnv();
const backendCode = fs.readFileSync(BACKEND_FILE, 'utf8');
vm.createContext(env);
/* 비밀번호 준비(정정 포함)를 백엔드 코드 로드보다 먼저 해야 한다 —
   백엔드가 비밀번호 목록을 로드 시점에 한 번 읽어 캐시하기 때문. */
seedPasswords();
/* 표 비밀번호 보강: docs/table-passwords.txt(또는 SN_EXTRA_PWS)에 있는 번호가 시트에 없으면 채운다.
   → 행사 당일 41~44번 같은 새 테이블을 추가할 때 사용. */
try {
  const extraFile = process.env.SN_EXTRA_PWS || path.join(__dirname, '..', '..', 'docs', 'table-passwords.txt');
  if (fs.existsSync(extraFile)) {
    const sh = tablePwSheet();
    const rows = sh.getDataRange().getValues();
    const have = {};
    rows.forEach(r => { const k = String(r[0]).trim(); if (k) have[k] = 1; });
    let added = 0;
    fs.readFileSync(extraFile, 'utf8').split(/\r?\n/).forEach(line => {
      const m = line.match(/(\d{1,2})\D{1,3}(\d{4})/);
      if (!m) return;
      if (have[m[1]]) return;
      sh.appendRow([m[1], m[2]]); have[m[1]] = 1; added++;
    });
    if (added) { saveNow(); console.log('표 비밀번호 ' + added + '개 보강'); }
  }
} catch (e) { console.log('표 비밀번호 보강 실패(무시):', e.message); }
vm.runInContext(backendCode, env, { filename: BACKEND_FILE });
console.log('백엔드 로드:', path.basename(BACKEND_FILE), '· 데이터 폴더:', DATA_DIR);

/* ---------- 화면(앱) ---------- */
let APP_HTML = null;
function appHtml(origin) {
  if (!APP_HTML) APP_HTML = fs.readFileSync(APP_FILE, 'utf8');
  return APP_HTML
    .split('__SN_API__').join(origin + '/api')
    .split('__SN_QS__').join('');
}

/* ---------- HTTP ---------- */
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = u.pathname;
  const origin = (req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')) + '://' + (req.headers.host || 'localhost');

  if (p === '/api' || p === '/exec' || p === '/api/' || p === '/exec/') {
    const parameter = {};
    for (const [k, v] of u.searchParams.entries()) parameter[k] = v;
    try {
      const out = env.doGet({ parameter: parameter });
      const body = (out && typeof out.getContent === 'function') ? out.getContent() : JSON.stringify(out);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(body);
    } catch (err) {
      console.error('API 오류:', err && err.stack || err);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: String(err && err.message || err) }));
    }
    return;
  }
  if (p === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, backend: path.basename(BACKEND_FILE), sheets: Object.keys(STATE.sheets) }));
    return;
  }
  if (p.startsWith('/assets/')) {
    const f = path.resolve(ROOT, '.' + p);
    if (f.startsWith(path.resolve(ROOT, 'assets')) && fs.existsSync(f)) {
      const ext = path.extname(f).toLowerCase();
      const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.mp4': 'video/mp4', '.js': 'text/javascript', '.css': 'text/css' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
      return;
    }
  }
  // 화면(앱)
  try {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(appHtml(origin));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('앱을 불러오지 못했습니다: ' + String(err && err.message || err));
  }
});

server.listen(PORT, HOST, () => {
  console.log('송년회 QR 서버 실행 중 → http://' + HOST + ':' + PORT + '/');
  console.log('  화면: /?table=1&pw=####   스크린: /?screen=auto   관리자: /?admin=1');
  console.log('  API : /api?action=version');
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { saveNow(); process.exit(0); });
}
