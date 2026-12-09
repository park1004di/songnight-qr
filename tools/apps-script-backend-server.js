#!/usr/bin/env node
/* ============================================================
   v8 백엔드를 실제로 돌리는 로컬 HTTP 서버 (UI 흐름 테스트용)
   ------------------------------------------------------------
   tests/mock-server.mjs 는 v7 을 흉내 내지만, 이 서버는
   docs/apps-script-backend.js 를 Apps Script 런타임 목에 진짜로 돌린다.
   → 프론트(app.js) ↔ 실백엔드 계약이 실제로 맞는지 확인할 수 있다.

     node tools/apps-script-backend-server.js [ROOT] [PORT]
     python3 tests/ui_flow_test.py     (같은 포트 8787 로 연결)
   ============================================================ */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const PORT = Number(process.argv[3] || 8787);

/* ---------- Apps Script 런타임 목 ---------- */
const propStore = new Map();
const cacheStore = new Map();
const sheets = {};
function makeSheet(name) {
  return {
    name, rows: [],
    getLastRow() { return this.rows.length; },
    appendRow(r) { this.rows.push(r.slice()); },
    clear() { this.rows = []; },
    deleteRows(start, count) { this.rows.splice(start - 1, count); },
    getDataRange() { const rows = this.rows; return { getValues: () => rows.map(r => r.slice()) }; }
  };
}
function sheet(name) { if (!sheets[name]) sheets[name] = makeSheet(name); return sheets[name]; }
sheet('tablepw').appendRow(['table', 'pw']);
for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n * 7)]);

const globals = {
  CacheService: {
    getScriptCache: () => ({
      put: (k, v) => cacheStore.set(k, String(v)),
      get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
      remove: (k) => cacheStore.delete(k)
    })
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => (propStore.has(k) ? propStore.get(k) : null),
      setProperty: (k, v) => propStore.set(k, String(v)),
      deleteProperty: (k) => propStore.delete(k),
      getProperties: () => { const o = {}; propStore.forEach((v, k) => { o[k] = v; }); return o; }
    })
  },
  SpreadsheetApp: {
    getActive: () => ({
      getSheetByName: (n) => (sheets[n] ? sheets[n] : null),
      insertSheet: (n) => sheet(n)
    })
  },
  LockService: {
    getScriptLock: () => ({ waitLock: () => { }, releaseLock: () => { } })
  },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: (algo, text) => Array.from(crypto.createHash('sha256').update(text, 'utf8').digest())
  },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({ _text: text, setMimeType() { return this; } })
  },
  console, Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, parseInt, parseFloat
};
globals.globalThis = globals;
vm.createContext(globals);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'docs/apps-script-backend.js'), 'utf8'), globals, { filename: 'apps-script-backend.js' });

/* ---------- HTTP ---------- */
const log = [];
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api') {
    const p = Object.fromEntries(u.searchParams);
    let b = {};
    if (p.d) { try { b = JSON.parse(decodeURIComponent(p.d)); } catch (e) { } }
    Object.assign(b, {
      table: p.table, team: p.team, qid: p.qid, answer: p.answer, pin: p.pin,
      mode: p.mode, open: p.open, q: p.q
    });
    let out;
    try {
      const r = globals.doGet({ parameter: p, postData: null });
      out = r._text;
    } catch (e) {
      out = JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) });
    }
    log.push(p.action);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(out);
  }
  if (u.pathname === '/__log') { res.end(JSON.stringify(log)); return; }
  if (u.pathname === '/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end('window.CONFIG={API_URL:"http://127.0.0.1:' + PORT + '/api",BACKEND:"appsscript"};');
  }
  const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname);
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end(); }
    const ext = path.extname(f);
    res.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8' }[ext] || 'application/octet-stream' });
    res.end(d);
  });
}).listen(PORT, () => console.log('v8 백엔드 서버: http://127.0.0.1:' + PORT + ' (ROOT=' + ROOT + ')'));
