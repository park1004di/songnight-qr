#!/usr/bin/env node
/* v12-judge 심사 점수·최종 결과 검증 (Apps Script 런타임 모킹)
   node tools/test-apps-script-judge.js [docs/apps-script-backend.js] */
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
        v.forEach((row, i) => { const t = sh.rows[r0 - 1 + i] || (sh.rows[r0 - 1 + i] = []); row.forEach((x, j) => { t[c0 - 1 + j] = x; }); }); } }; } };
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

const PW = {}; for (let n = 1; n <= 40; n++) PW[n] = String(1000 + n * 7);
const near = (a, b) => Math.abs(a - b) < 1e-9;
console.log('파일: ' + SRC);
ok('version v13', call('version').version === 'v13', call('version').version);
call('seedDemo', { pin: PIN });
ok('PIN 틀리면 거부', call('setJudgeScores', { pin: '0000', scores: [1, 2, 3, 4, 5] }).error === 'auth');
ok('getJudge PIN 틀리면 거부', call('getJudge', { pin: '0000' }).error === 'auth');
ok('101점 거부', call('setJudgeScores', { pin: PIN, scores: [101, 0, 0, 0, 0] }).ok === false);
ok('음수 거부', call('setJudgeScores', { pin: PIN, scores: [-1] }).ok === false);
ok('비율 소수 거부', call('setJudgeScores', { pin: PIN, voteWeight: 50.5 }).ok === false);
ok('비율 120 거부', call('setJudgeScores', { pin: PIN, voteWeight: 120 }).ok === false);
let g0 = call('getJudge', { pin: PIN });
ok('기본 비율 50:50 · 부상 기본 문구', g0.judge.weights.vote === 50 && g0.judge.weights.judge === 50 && g0.judge.prize === '대한항공 왕복 항공권', JSON.stringify(g0.judge));
// 투표: 팀0=4표, 팀1=2표, 팀2=2표, 팀3=0, 팀4=0
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
[[1, 0], [2, 0], [3, 0], [4, 0], [5, 1], [6, 1], [7, 2], [8, 2]].forEach(([t, tm]) => call('vote', { table: t, team: tm, pw: PW[t] }));
ok('투표 중 getJudge 미리 계산 없음', call('getJudge', { pin: PIN }).preview === null);
call('setMode', { pin: PIN, mode: 'vote', open: 'false' });
let r = call('setJudgeScores', { pin: PIN, scores: [60, 80, '', 90, 70] });
ok('저장 성공 · 빈 칸은 null', r.ok && r.judge.scores[2] === null && r.judge.scores[1] === 80, JSON.stringify(r.judge && r.judge.scores));
let st = call('getState');
ok('결과 공개 전 getState 에 final/weights/prize 없음', !('final' in st) && !('weights' in st) && !('prize' in st) && st.votes.length === 0, Object.keys(st).join(','));
ok('결과 공개 전 캐시 응답에도 심사 점수 없음', !JSON.stringify(st).includes('judgePts'));
ok('관리자 미리 계산은 마감 뒤 있음', Array.isArray(r.preview) && r.preview.length === 5);
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
const F = st.final || [];
const by = i => F.find(x => x.i === i) || {};
// 팀0: 4/4*50=50 + 60/100*50=30 → 80 ; 팀1: 25+40=65 ; 팀2: 25+0=25 ; 팀3: 0+45=45 ; 팀4: 0+35=35
ok('팀0 80점', near(by(0).total, 80) && near(by(0).votePts, 50) && near(by(0).judgePts, 30), JSON.stringify(by(0)));
ok('팀1 65점', near(by(1).total, 65), JSON.stringify(by(1)));
ok('팀2 25점(심사 빈 칸=0)', near(by(2).total, 25) && by(2).judge === null, JSON.stringify(by(2)));
ok('순위 0,1,3,4,2', F.map(x => x.i).join(',') === '0,1,3,4,2' && F.map(x => x.rank).join(',') === '1,2,3,4,5', F.map(x => x.i + ':' + x.rank).join(' '));
ok('result 에 weights 50:50·prize', st.weights.vote === 50 && st.weights.judge === 50 && st.prize === '대한항공 왕복 항공권');
ok('final 항목 필드', Object.keys(F[0]).sort().join(',') === 'i,judge,judgePts,rank,song,team,total,votePts,votes', Object.keys(F[0]).sort().join(','));
// 비율 70:30
call('setJudgeScores', { pin: PIN, voteWeight: 70 });
st = call('getState');
// 팀0: 70+18=88 ; 팀1: 35+24=59 ; 팀2: 35+0=35 ; 팀3: 0+27=27 ; 팀4: 0+21=21
ok('70:30 팀0 88점', near(st.final.find(x => x.i === 0).total, 88), JSON.stringify(st.final[0]));
ok('70:30 팀1 59점', near(st.final.find(x => x.i === 1).total, 59));
ok('70:30 순위 0,1,2,3,4 (팀2 35·팀3 27·팀4 21)', st.final.map(x => x.i).join(',') === '0,1,2,3,4', st.final.map(x => x.i + ':' + x.total).join(' '));
ok('70:30 weights', st.weights.vote === 70 && st.weights.judge === 30);
// 공동 1위: 팀0, 팀1 모두 같은 점수·같은 심사
call('setJudgeScores', { pin: PIN, voteWeight: 50, scores: [80, 80, 0, 0, 0] });
call('seedDemo', { pin: PIN });
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
[[1, 0], [2, 1], [3, 2]].forEach(([t, tm]) => call('vote', { table: t, team: tm, pw: PW[t] }));
call('setJudgeScores', { pin: PIN, scores: [80, 80, 60, 0, 0] });
call('setMode', { pin: PIN, mode: 'winner', open: 'true' });
st = call('getState');
ok('winner 모드에도 final', Array.isArray(st.final) && st.mode === 'winner');
ok('공동 1위(팀0·팀1 90점)', st.final[0].rank === 1 && st.final[1].rank === 1 && st.final[2].rank === 3, st.final.map(x => x.i + ':' + x.total + ':' + x.rank).join(' '));
// 동점 → 심사 높은 팀 우선: 팀3 투표 0+심사 100 → 50 vs 팀2 (50+0?) 
call('setJudgeScores', { pin: PIN, scores: [80, 80, 0, 100, 0] });
st = call('getState');
const t2 = st.final.find(x => x.i === 2), t3 = st.final.find(x => x.i === 3);
ok('동점 50점이면 심사 높은 팀 앞', near(t2.total, 50) && near(t3.total, 50) && t3.rank < t2.rank, JSON.stringify([t2, t3]));
// 표 0개
call('seedDemo', { pin: PIN });
call('setJudgeScores', { pin: PIN, scores: [100, 50, 0, 0, 0] });
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
ok('표 0개면 투표점수 모두 0', st.final.every(x => x.votePts === 0) && near(st.final[0].total, 50));
// 초기화·팀 수 변경
call('seedDemo', { pin: PIN });
g0 = call('getJudge', { pin: PIN });
ok('초기화 시 심사 점수 비움·비율 50', g0.judge.scores.every(x => x === null) && g0.judge.weights.vote === 50);
call('setJudgeScores', { pin: PIN, scores: [1, 2, 3, 4, 5], prize: '대한항공 왕복 항공권 2매' });
call('setTeams', { pin: PIN, teams: 'A|B|C', songs: 'a|b|c' });
g0 = call('getJudge', { pin: PIN });
ok('팀 3개로 줄이면 길이 3', g0.judge.scores.length === 3 && g0.judge.scores[2] === 3, JSON.stringify(g0.judge.scores));
call('setTeams', { pin: PIN, teams: 'A|B|C|D', songs: 'a|b|c|d' });
g0 = call('getJudge', { pin: PIN });
ok('팀 4개로 늘리면 빈 칸 추가', g0.judge.scores.length === 4 && g0.judge.scores[3] === null);
ok('부상 문구 변경 저장', g0.judge.prize === '대한항공 왕복 항공권 2매');
ok('락 안에서 실행(중첩 없음)', maxDepth <= 1, 'maxDepth=' + maxDepth);
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
