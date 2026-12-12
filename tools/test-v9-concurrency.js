#!/usr/bin/env node
/* ============================================================
   동시 쓰기(병렬 투표) 검증 하네스 — v9 대조용
   ------------------------------------------------------------
   왜 필요한가:
     Apps Script 는 요청 1건 = 컨테이너 1개로 실행된다. 40개 표가 동시에 투표하면
     40개 컨테이너가 "같은 상태를 읽고 → 각자 고치고 → 각자 쓴다"(read-modify-write)
     가 된다. 락이 없으면 나중에 쓴 쪽이 앞의 표를 덮어써서 표가 사라진다.
     순차로 1건씩 보내는 기존 하네스는 이 겹침을 만들지 못해 통과해 버린다.

   이 하네스가 만드는 것:
     · 요청들을 "wave"(동시 묶음)로 실행한다.
     · wave 안에서 락을 잡지 않은 읽기는 wave 시작 시점의 스냅샷을 본다
       → "둘 다 옛 값을 보고 각자 쓴다" = 실제 현장의 겹침을 그대로 재현.
     · 락을 잡고 있는 상태의 읽기는 최신값을 본다
       → v9 처럼 쓰기 구간 전체를 락으로 감싸면 서로가 서로의 갱신을 즉시 봄 = 표 유실 없음.

   사용법:
     node tools/test-v9-concurrency.js                      # 저장소 main(v9) 기본
     node tools/test-v9-concurrency.js <백엔드파일경로>     # 다른 버전 대조
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const args = process.argv.slice(2);
const os = require('os');
const REPO = path.join(os.homedir(), 'repos', 'songnight-qr');
const SRC = args[0]
  ? path.resolve(args[0])
  : path.join(REPO, 'docs', 'apps-script-backend.js');

if (!fs.existsSync(SRC)) {
  console.error('백엔드 파일을 찾을 수 없습니다: ' + SRC);
  process.exit(2);
}

/* ---------------- 저장소(공유 상태) ---------------- */
const props = new Map();      // PropertiesService
const cache = new Map();      // CacheService
const sheets = new Map();     // 시트
let waveSnapshot = null;      // wave 시작 시점 스냅샷(락 없는 읽기가 보는 값)
let lockHeld = false;         // 현재 실행이 락을 잡고 있는가
let lockDepth = 0;

function sheetOf(name) {
  if (!sheets.has(name)) {
    const rows = [];
    sheets.set(name, {
      name, rows,
      getLastRow: () => rows.length,
      appendRow: (r) => rows.push(r.slice()),
      clear: () => { rows.length = 0; },
      deleteRows: (start, count) => rows.splice(start - 1, count),
      getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) })
    });
  }
  return sheets.get(name);
}
function snapshotProps() { const m = new Map(); props.forEach((v, k) => m.set(k, v)); return m; }
function snapshotCache() { const m = new Map(); cache.forEach((v, k) => m.set(k, v)); return m; }

/* ---------------- Apps Script 런타임 모킹 ---------------- */
const globals = {
  CacheService: {
    getScriptCache: () => ({
      put: (k, v) => cache.set(k, String(v)),
      get: (k) => {
        if (lockHeld) return cache.has(k) ? cache.get(k) : null;
        if (!waveSnapshot) return cache.has(k) ? cache.get(k) : null;
        return waveSnapshot.cache.has(k) ? waveSnapshot.cache.get(k) : null;
      },
      remove: (k) => cache.delete(k)
    })
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => {
        if (lockHeld) return props.has(k) ? props.get(k) : null;
        if (!waveSnapshot) return props.has(k) ? props.get(k) : null;
        return waveSnapshot.props.has(k) ? waveSnapshot.props.get(k) : null;
      },
      setProperty: (k, v) => props.set(k, String(v)),
      deleteProperty: (k) => props.delete(k),
      getProperties: () => {
        const src = (lockHeld || !waveSnapshot) ? props : waveSnapshot.props;
        const o = {}; src.forEach((v, k) => { o[k] = v; }); return o;
      },
      setProperties: (o) => { Object.keys(o).forEach(k => props.set(k, String(o[k]))); }
    })
  },
  SpreadsheetApp: {
    getActive: () => ({
      getSheetByName: (n) => (sheets.has(n) ? sheets.get(n) : null),
      insertSheet: (n) => sheetOf(n)
    })
  },
  LockService: {
    getScriptLock: () => ({
      waitLock: (ms) => { lockHeld = true; lockDepth++; },
      tryLock: (ms) => { lockHeld = true; lockDepth++; return true; },
      releaseLock: () => { lockHeld = false; lockDepth = Math.max(0, lockDepth - 1); }
    })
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
vm.runInContext(fs.readFileSync(SRC, 'utf8'), globals, { filename: path.basename(SRC) });

/* ---------------- 호출 헬퍼 ---------------- */
function call(action, params) {
  const q = Object.assign({ action }, params || {});
  const d = encodeURIComponent(JSON.stringify(params || {}));
  const out = globals.doGet({ parameter: Object.assign({}, q, { d }), postData: null });
  return JSON.parse(out._text);
}
/* 동시 실행: wave 스냅샷을 고정한 뒤 요청들을 순서대로(동시에 시작한 것처럼) 실행 */
function callWave(list) {
  waveSnapshot = { props: snapshotProps(), cache: snapshotCache() };
  const out = [];
  for (const item of list) {
    lockHeld = false;
    try { out.push(call(item.action, item.params)); }
    catch (e) { out.push({ ok: false, error: 'EXCEPTION ' + (e && e.message) }); }
  }
  waveSnapshot = null;
  lockHeld = false;
  return out;
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t) { console.log('\n▶ ' + t); }

/* ---------------- 준비: 투표 진행 상태 + 빈 집계 ---------------- */
section('준비 — 모드/시드 초기화');
call('seedDemo', { pin: '1226' }); call('setTeams', { pin: '1226', teams: '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)', songs: '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지' });
const open = call('setMode', { pin: '1226', mode: 'vote', open: 'true' });
ok('투표 모드 열림', open.ok === true, JSON.stringify(open));
// 집계 초기화(샘플 잔여 제거)
call('seedDemo', { pin: '1226' }); call('setTeams', { pin: '1226', teams: '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)', songs: '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지' });
call('setMode', { pin: '1226', mode: 'vote', open: 'true' });
/* 투표·정답은 표 비밀번호 서버 검증을 거치므로 실제 비밀번호를 싣는다 */
const PWS = {}; (call('listTablePws', { pin: '1226' }).pws || []).forEach(r => { PWS[String(r[0])] = String(r[1]); });
/* 득표수는 result 모드에서만 내려오므로 집계 확인은 잠깐 result 로 바꿔 읽고 되돌린다 */
function tally(back) {
  call('setMode', { pin: '1226', mode: 'result', open: 'true' });
  const st = call('getState', {});
  /* v15-reveal: 화면 응답에는 점수가 없다 → 집계 확인은 관리자 전용 getJudge 미리보기로 한다 */
  const j = call('getJudge', { pin: '1226' });
  const prev = j.preview || [];
  if (back) call('setMode', { pin: '1226', mode: back.mode, open: back.open });
  return { ok: st.ok === true, votes: prev.map(x => x.avg), final: prev, st: st };
}

/* v15: 팀마다 1~10점. 테이블 n 은 (n%5)번 팀에 10점, 나머지 팀에 1점을 준다
   → 팀마다 10점 8개 + 1점 32개 = 평균 2.8, 점수 낸 테이블 40 */
const SC = (n, top) => [0, 1, 2, 3, 4].map(i => i === top ? 10 : 1).join('|');
const avgOk = st => (st.votes || []).length === 5 && st.votes.every(x => Math.abs(x - 2.8) < 1e-9) && (st.final || []).every(x => x.voters === 40);
/* ---------------- 1) 40표 동시 투표(병렬 wave) ---------------- */
section('1) 40테이블 동시 투표 (wave 스냅샷 재현)');
const votes = [];
for (let n = 1; n <= 40; n++) votes.push({ action: 'vote', params: { table: String(n), scores: SC(n, n % 5), pw: PWS[String(n)] } });
const vres = callWave(votes);
const vok = vres.filter(r => r.ok === true).length;
const st1v = call('getState', {});
ok('투표 중 득표수 비공개 + 투표완료 테이블 40곳', (st1v.votes || []).length === 0 && (st1v.votedTables || []).length === 40, 'votes=' + JSON.stringify(st1v.votes) + ' voted=' + (st1v.votedTables || []).length);
const st1 = tally({ mode: 'vote', open: 'true' });
const sum = (st1.votes || []).reduce((a, b) => a + b, 0);
ok('40표 요청 모두 성공 응답', vok === 40, '성공 ' + vok + '/40 · 오답 ' + JSON.stringify(vres.filter(r => r.ok !== true).slice(0, 3)));
ok('팀별 평균 2.8 · 팀마다 40테이블 (표 유실 없음)', avgOk(st1), '평균 ' + JSON.stringify(st1.votes));
ok('투표 수 40', Number(st1.st.voteCount) === 40, 'voteCount=' + st1.st.voteCount);

/* ---------------- 2) 같은 테이블 40표 동시 중복 투표 ---------------- */
section('2) 이미 투표한 40테이블이 다시 동시 투표');
const dups = [];
for (let n = 1; n <= 40; n++) dups.push({ action: 'vote', params: { table: String(n), scores: SC(n, 0), pw: PWS[String(n)] } });
const dres = callWave(dups);
const rejected = dres.filter(r => r.ok === false).length;
const st2 = tally(null);
const sum2 = (st2.votes || []).reduce((a, b) => a + b, 0);
ok('중복 40건 전부 거부', rejected === 40, '거부 ' + rejected + '/40 · ' + JSON.stringify(dres.filter(r => r.ok !== false).slice(0, 3)));
ok('집계 변하지 않음 (중복 유입 없음)', avgOk(st2), '평균 ' + JSON.stringify(st2.votes));

/* ---------------- 3) 정답 동시 제출 ---------------- */
section('3) 40테이블 동시 정답 제출');
call('askQuestion', { pin: '1226', qid: 'q1' });
const ans = [];
for (let n = 1; n <= 40; n++) ans.push({ action: 'quizAnswer', params: { table: String(n), qid: 'q1', answer: 3, pw: PWS[String(n)] } });
const ares = callWave(ans);
const aok = ares.filter(r => r.ok === true).length;
const st3 = call('getState', {});
ok('정답 40건 모두 기록', aok === 40, '성공 ' + aok + '/40');
ok('빠른정답 순위 40명', (st3.answerOrder || []).length === 40, 'answerOrder=' + (st3.answerOrder || []).length);

/* ---------------- 4) 관리자 동작과 투표가 겹칠 때 ---------------- */
section('4) 관리자 모드 전환 + 투표 동시 발생');
call('seedDemo', { pin: '1226' }); call('setTeams', { pin: '1226', teams: '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)', songs: '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지' });
call('setMode', { pin: '1226', mode: 'vote', open: 'true' });
const mixed = [{ action: 'setMode', params: { pin: '1226', mode: 'vote', open: 'false' } }];
for (let n = 1; n <= 10; n++) mixed.push({ action: 'vote', params: { table: String(n), scores: SC(n, n % 5), pw: PWS[String(n)] } });
callWave(mixed);
const st4 = tally(null);
ok('마감/투표 동시 발생 후에도 상태가 유효', st4.ok === true && (st4.votes || []).length === 5, JSON.stringify(st4.votes));

/* ---------------- 5) 표 비밀번호: 정상 경로 + 미등록 테이블 ---------------- */
section('5) 표 비밀번호 — 정상 경로와 미등록 테이블');
const pws = call('listTablePws', { pin: '1226' });
const p1 = (pws.pws || []).filter(r => Number(r[0]) === 1)[0];
ok('관리자가 40개 표 비밀번호를 볼 수 있음', pws.ok === true && (pws.pws || []).length >= 40, '개수=' + (pws.pws || []).length);
if (p1) {
  const good = call('tableLogin', { table: '1', pw: String(p1[1]) });
  ok('등록된 1번 표 + 실제 비밀번호 → 통과', good.ok === true, JSON.stringify(good));
  const wrong = call('tableLogin', { table: '1', pw: '0000' });
  ok('등록된 1번 표 + 틀린 비밀번호 → 거부', wrong.ok === false, JSON.stringify(wrong));
}
const tl = call('tableLogin', { table: '77', pw: '0000' });
ok('미등록 77번 테이블은 0000 이 통과하면 안 된다', tl.ok !== true, JSON.stringify(tl));

console.log('\n=== 파일: ' + SRC);
console.log('=== 결과: 통과 ' + pass + ' / 실패 ' + fail + ' ===');
process.exit(fail ? 1 : 0);
