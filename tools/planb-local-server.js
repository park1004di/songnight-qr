#!/usr/bin/env node
/* ============================================================
   비상 2안(v19-planb) 로컬 확인용 서버
   ------------------------------------------------------------
   docs/apps-script-backend.js 를 Apps Script 런타임 목에서 그대로 돌리고,
   /exec 주소 하나로 화면(HtmlService)과 API(ContentService)를 함께 낸다 — 실제 구글 배포와 같은 모양.
   구글처럼 화면을 바깥 틀 안의 iframe 에 넣어(iframe 쪽 주소에는 ?table= 등이 없다)
   window.__SN_QS 주입이 제대로 되는지 확인할 수 있다.

     python3 tools/build-planb-html.py
     node tools/planb-local-server.js [PORT]
     → http://127.0.0.1:PORT/exec?screen=auto  /  ?admin=1  /  ?table=1&pw=1007
   ============================================================ */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.argv[2] || 8799);
const EXEC = 'http://127.0.0.1:' + PORT + '/exec';

const propStore = new Map(), cacheStore = new Map(), sheets = {};
function makeSheet(name) {
  return {
    name, rows: [],
    getLastRow() { return this.rows.length; },
    appendRow(r) { this.rows.push(r.slice()); },
    clear() { this.rows = []; },
    deleteRows(s, c) { this.rows.splice(s - 1, c); },
    getDataRange() { const rows = this.rows; return { getValues: () => rows.map(r => r.slice()) }; }
  };
}
function sheet(n) { if (!sheets[n]) sheets[n] = makeSheet(n); return sheets[n]; }
sheet('tablepw').appendRow(['table', 'pw']);
for (let n = 1; n <= 40; n++) sheet('tablepw').appendRow([n, String(1000 + n * 7)]);

const pages = [];           // 만들어진 화면(iframe 에서 꺼내 감)
const usage = { html: 0, api: 0 };
function htmlOut(content) {
  const o = {
    _html: content, _meta: {}, _xfo: null, _title: '',
    getContent() { return this._html; },
    setTitle(t) { this._title = t; return this; },
    addMetaTag(k, v) { this._meta[k] = v; return this; },
    setXFrameOptionsMode(m) { this._xfo = m; return this; }
  };
  return o;
}
const globals = {
  CacheService: { getScriptCache: () => ({ put: (k, v) => cacheStore.set(k, String(v)), get: k => (cacheStore.has(k) ? cacheStore.get(k) : null), remove: k => cacheStore.delete(k) }) },
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => (propStore.has(k) ? propStore.get(k) : null),
    setProperty: (k, v) => propStore.set(k, String(v)),
    deleteProperty: k => propStore.delete(k),
    getProperties: () => { const o = {}; propStore.forEach((v, k) => { o[k] = v; }); return o; }
  }) },
  SpreadsheetApp: { getActive: () => ({ getSheetByName: n => (sheets[n] || null), insertSheet: n => sheet(n) }) },
  LockService: { getScriptLock: () => ({ waitLock() { }, releaseLock() { } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
    computeDigest: (a, t) => Array.from(crypto.createHash('sha256').update(t, 'utf8').digest()) },
  ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: t => ({ _text: t, setMimeType() { return this; } }) },
  HtmlService: {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' },
    createHtmlOutputFromFile(name) {
      const f = path.join(ROOT, 'docs', 'planb', name + '.html');
      if (process.env.NO_POSTER && name === 'poster') throw new Error('no file');
      if (!fs.existsSync(f)) throw new Error('No HTML file named ' + name);
      return htmlOut(fs.readFileSync(f, 'utf8'));
    },
    createHtmlOutput: c => htmlOut(c)
  },
  ScriptApp: { getService: () => ({ getUrl: () => EXEC }) },
  console, Date, Math, JSON, String, Number, Object, Array, Boolean, RegExp, Error, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent
};
globals.globalThis = globals;
vm.createContext(globals);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'docs/apps-script-backend.js'), 'utf8'), globals, { filename: 'apps-script-backend.js' });

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/exec') {
    const p = Object.fromEntries(u.searchParams);
    let r;
    try { r = globals.doGet({ parameter: p }); } catch (e) { r = { _text: JSON.stringify({ ok: false, error: String(e) }) }; }
    if (r._html !== undefined) {
      usage.html++;
      if (r._xfo !== 'ALLOWALL' || !r._meta.viewport) { res.writeHead(500); return res.end('missing xfo/viewport'); }
      const id = pages.push(r) - 1;
      // 구글처럼: 바깥 틀 + 안쪽 iframe(주소에 ?table= 등이 없다)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html><head><meta name="viewport" content="' + r._meta.viewport + '"><title>' + r._title +
        '</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style></head>' +
        '<body><iframe id="sandboxFrame" src="/userhtml/' + id + '"></iframe></body></html>');
    }
    usage.api++;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(r._text);
  }
  const m = u.pathname.match(/^\/userhtml\/(\d+)$/);
  if (m && pages[+m[1]]) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(pages[+m[1]]._html);
  }
  if (u.pathname === '/__usage') { res.writeHead(200); return res.end(JSON.stringify(usage)); }
  res.writeHead(404); res.end();   // 2안에는 assets/ 같은 정적 파일이 없다 — 그런 요청은 404
}).listen(PORT, () => console.log('2안 로컬 서버: ' + EXEC));
