#!/usr/bin/env node
/* ============================================================
   송년의 밤 QR 시스템 — 고투미얀마 서버용 행사 전용 서버 (구글·깃허브 없이 단독 운영)
   ------------------------------------------------------------
   - 화면(참석자 폰·스크린·관리자)과 서버 기능(투표·퀴즈·추첨 저장)을 이 프로그램 하나가 모두 처리한다.
   - 서버 기능은 구글 Apps Script 에서 쓰던 backend.js 를 그대로 돌린다(같은 코드 → 같은 동작).
     구글 시트·스크립트 속성 대신 data/data.json 한 파일에 저장한다.
   - Node 기본 기능만 쓴다(npm 설치 없음).

     node server.js [PORT]          (기본 8095, 127.0.0.1 에서만 받음 → Caddy 가 앞에서 https 처리)
   주소: /  (?table=N&pw=XXXX · ?screen=auto · ?admin=1),  API: /api?action=...,  상태: /healthz
   ============================================================ */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.argv[2] || process.env.PORT || 8095);
const HOST = process.env.HOST || '127.0.0.1';
const PUB = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA = path.join(DATA_DIR, 'data.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backup');
const SERVER_TAG = 'gtm-1';
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/* ---------- 저장소(스크립트 속성 + 시트) ---------- */
let store = { props: {}, sheets: {} };
const fresh = !fs.existsSync(DATA);
if (!fresh) store = JSON.parse(fs.readFileSync(DATA, 'utf8'));
if (!store.props) store.props = {};
if (!store.sheets) store.sheets = {};

let dirty = false;
function save() {
  if (!dirty) return;
  const tmp = DATA + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, DATA);
  dirty = false;
}
let lastBackupHour = '';
function hourlyBackup() {
  const d = new Date(Date.now() + 6.5 * 3600e3);   // 양곤 시각
  const tag = d.toISOString().slice(0, 13).replace(/[-T]/g, '');
  if (tag === lastBackupHour || !fs.existsSync(DATA)) return;
  lastBackupHour = tag;
  try { fs.copyFileSync(DATA, path.join(BACKUP_DIR, 'data-' + tag + '.json')); } catch (e) { }
}

function sheet(name) {
  if (!store.sheets[name]) { store.sheets[name] = []; dirty = true; }
  return {
    getLastRow() { return (store.sheets[name] || []).length; },
    appendRow(r) { store.sheets[name].push(r.map(v => (v instanceof Date ? v.toISOString() : v))); dirty = true; },
    clear() { store.sheets[name] = []; dirty = true; },
    deleteRows(s, c) { store.sheets[name].splice(s - 1, c); dirty = true; },
    getDataRange() { const rows = store.sheets[name] || []; return { getValues: () => rows.map(r => r.slice()) }; }
  };
}
const cacheStore = new Map();
const G = {
  CacheService: { getScriptCache: () => ({
    put: (k, v, ttl) => cacheStore.set(k, { v: String(v), exp: Date.now() + (Number(ttl) || 600) * 1000 }),
    get: (k) => { const e = cacheStore.get(k); if (!e) return null; if (e.exp < Date.now()) { cacheStore.delete(k); return null; } return e.v; },
    remove: (k) => cacheStore.delete(k)
  }) },
  PropertiesService: { getScriptProperties: () => ({
    getProperty: (k) => (Object.prototype.hasOwnProperty.call(store.props, k) ? store.props[k] : null),
    setProperty: (k, v) => { store.props[k] = String(v); dirty = true; },
    deleteProperty: (k) => { delete store.props[k]; dirty = true; },
    getProperties: () => Object.assign({}, store.props)
  }) },
  SpreadsheetApp: { getActive: () => ({
    getSheetByName: (n) => (store.sheets[n] ? sheet(n) : null),
    insertSheet: (n) => sheet(n)
  }) },
  /* Node 는 요청을 한 번에 하나씩 끝까지 처리하므로(모든 처리가 동기) 잠금은 필요 없다 */
  LockService: { getScriptLock: () => ({ waitLock() { }, releaseLock() { } }) },
  ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (t) => ({ _text: t, setMimeType() { return this; } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
    computeDigest: (a, t) => Array.from(crypto.createHash('sha256').update(String(t), 'utf8').digest()) },
  Logger: { log() { } },
  console, Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, isFinite, parseInt, parseFloat,
  encodeURIComponent, decodeURIComponent, escape, unescape
};
G.globalThis = G;
vm.createContext(G);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'backend.js'), 'utf8'), G, { filename: 'backend.js' });

function api(params) {
  try { return G.doGet({ parameter: params, postData: null })._text; }
  catch (e) { return JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }); }
  finally { try { save(); } catch (e) { console.error('저장 실패', e); } }
}

/* ---------- 처음 시작할 때: seed.json(지금 쓰는 비밀번호·팀·문제·경품·후원 목록)으로 채운다 ---------- */
if (fresh) {
  const seedFile = path.join(ROOT, 'seed.json');
  const seed = fs.existsSync(seedFile) ? JSON.parse(fs.readFileSync(seedFile, 'utf8')) : null;
  if (seed && seed.pws) {
    const t = sheet('tablepw'); t.appendRow(['table', 'pw']);
    seed.pws.forEach(([n, p]) => t.appendRow([n, String(p)]));
  }
  JSON.parse(api({ action: 'version' }));
  G.ensureInit();
  if (seed) {
    const pin = '1226';
    const call = (action, d) => JSON.parse(api({ action, d: JSON.stringify(Object.assign({ pin }, d)) }));
    if (seed.teams && seed.teams.length) call('setTeams', { teams: seed.teams.map(x => x.name).join('|'), songs: seed.teams.map(x => x.song || '').join('|') });
    (seed.questions || []).forEach(q => call('saveQuestion', { item: { type: q.type, text: q.text, options: q.type === 'mc' ? q.options : [], answer: q.answer, answerText: q.answerText } }));
    if (seed.guests) call('setGuests', { guests: seed.guests });
    if (seed.prizes) call('setPrizes', { prizes: seed.prizes });
    if (seed.tickets && seed.tickets.length) call('setTickets', { tickets: seed.tickets });
    if (seed.credits && seed.credits.saved) call('setCredits', { heading: seed.credits.heading, title: seed.credits.title, credits: seed.credits.credits, end: seed.credits.end, speed: seed.credits.speed });
    if (seed.judge) call('setJudgeScores', { voteWeight: seed.judge.voteWeight, prize: seed.judge.prize });
  }
  dirty = true; save();
  console.log('새 데이터 파일을 만들었습니다:', DATA);
}

/* ---------- 업데이트: seed.json 에 새로 생긴 테이블(41~44번)의 비밀번호만 보탠다. 이미 있는 비밀번호·데이터는 건드리지 않는다 ---------- */
(function addNewTables() {
  let seed = null;
  try { seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed.json'), 'utf8')); } catch (e) { return; }
  G.ensureInit();
  const rows = (store.sheets.tablepw || []).map(r => String(r[0]).trim());
  const m = G.mirrorPw(); if (!m.pws) m.pws = {};
  let added = 0;
  (seed.pws || []).forEach(([n, p]) => {
    const k = String(n);
    if (rows.indexOf(k) < 0) { sheet('tablepw').appendRow([n, String(p)]); if (m.pws[k] === undefined) m.pws[k] = String(p); added++; }
  });
  if (added) { G.propSetJson('SN_MIRROR_PW', m); dirty = true; save(); console.log('테이블 ' + added + '개를 추가했습니다'); }
})();

/* ---------- 정적 파일 ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.json': 'application/json' };
/* 화면 주소가 / 이든 /songnight/ 이든 같은 폴더의 api 를 부르게 한다 */
const CONFIG_JS = 'window.CONFIG={API_URL:new URL("api",location.href.split("?")[0].split("#")[0]).href,BACKEND:"appsscript"};\n';

function sendFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('없는 주소입니다'); }
    const ext = path.extname(file).toLowerCase();
    const etag = '"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
    const h = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'ETag': etag, 'Last-Modified': st.mtime.toUTCString(),
      'Cache-Control': (ext === '.mp4' || ext === '.jpg') ? 'public, max-age=3600' : 'no-cache', 'Accept-Ranges': 'bytes' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && ext === '.mp4') {
      let s = range[1] === '' ? st.size - Number(range[2]) : Number(range[1]);
      let e = range[1] !== '' && range[2] !== '' ? Number(range[2]) : st.size - 1;
      if (s < 0) s = 0; if (e >= st.size) e = st.size - 1;
      if (s > e) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      h['Content-Range'] = 'bytes ' + s + '-' + e + '/' + st.size; h['Content-Length'] = e - s + 1;
      res.writeHead(206, h);
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start: s, end: e }).pipe(res);
    }
    h['Content-Length'] = st.size;
    res.writeHead(200, h);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* 경품·행운권 번호 목록은 주소에 실려 온다 → 기본 16KB 로는 모자라 넉넉히 받는다 */
http.createServer({ maxHeaderSize: 512 * 1024 }, (req, res) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); return res.end(); }
  let p = u.pathname.replace(/^\/songnight(?=\/|$)/, '') || '/';   // 하위 경로(/songnight/)로 붙여도 동작
  if (p === '/api' || p.endsWith('/api')) {
    const params = {};
    u.searchParams.forEach((v, k) => { params[k] = v; });
    const out = api(params);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    return res.end(out);
  }
  if (p === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, server: SERVER_TAG, uptime: Math.round(process.uptime()) }));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (p === '/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(CONFIG_JS);
  }
  if (p === '/') p = '/index.html';
  let rel;
  try { rel = decodeURIComponent(p); } catch (e) { res.writeHead(400); return res.end(); }
  const file = path.resolve(PUB, '.' + rel);
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  sendFile(req, res, file);
}).listen(PORT, HOST, () => console.log('송년의 밤 서버 시작: http://' + HOST + ':' + PORT + ' (데이터 ' + DATA + ')'));

setInterval(() => { try { save(); hourlyBackup(); } catch (e) { console.error(e); } }, 30000);
hourlyBackup();
function bye() { try { dirty = true; save(); } catch (e) { } process.exit(0); }
process.on('SIGINT', bye); process.on('SIGTERM', bye);
