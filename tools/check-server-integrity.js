#!/usr/bin/env node
/* ============================================================
   서버 파일 병합 무결성 검사기 (v11-qedit · v12-answers · v13-judge)
   ------------------------------------------------------------
   왜 필요한가 (2026-12-09 실측 실패 2건에서 온 위험):
     ① 앱스스크립트 백엔드의 `default:` 분기는 **모르는 액션을 조용히
        {ok:true, mode:'ready'} 로 돌려준다.** 그래서 v13 을 올리면서
        v11(문제 편집)이나 v12(답안) 액션을 실수로 빠뜨려도
        화면은 "✅ 저장했습니다" 만 띄우고 실제로는 아무것도 안 된다.
     ② 여러 세션이 같은 저장소를 공유해 병합할 때, 옛 파일 위에서
        새 기능을 만들면 v11·v12 가 통째로 밀려날 수 있다.

   그래서 이 검사기는 **정적(소스) 검사 + 런타임(실제 부팅) 검사**를 한다.
   - 정적: app.js 가 부르는 액션이 서버 switch 에 모두 있는가(조용한 성공 구멍)
   - 런타임: 서버를 Apps Script 목에 진짜 돌려 v11·v12·v13 동작을 확인

   사용:
     node tools/check-server-integrity.js [서버파일경로] [app.js경로]
   기본값: docs/apps-script-backend.js , app.js
   종료코드 0 = 전부 통과 / 1 = 실패 있음
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRV = path.resolve(process.argv[2] || path.join(ROOT, 'docs/apps-script-backend.js'));
const APP = path.resolve(process.argv[3] || path.join(ROOT, 'app.js'));

/* ---------- 결과 수집 ---------- */
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? ' — ' + detail : ''}`);
}
function section(t) { console.log('\n▶ ' + t); }

/* ============================================================
   1) 정적 검사 — 소스에서 액션 이름 뽑기
   ============================================================ */
section('1. 정적 검사 (소스)');
let src = '';
try {
  src = fs.readFileSync(SRV, 'utf8');
} catch (e) {
  console.log('  ❌ 서버 파일을 읽을 수 없습니다: ' + SRV);
  process.exit(1);
}
let appSrc = '';
try { appSrc = fs.readFileSync(APP, 'utf8'); } catch (e) { /* 선택 */ }

const srvCases = new Set();
src.replace(/case\s+'([a-zA-Z_][a-zA-Z0-9_]*)'\s*:/g, (m, n) => { srvCases.add(n); return m; });

/* 앱이 참조하는 액션 이름:
   - call('x' , ...) 직접 호출
   - adminDo(btn, 'x', ...) 처럼 문자열로 넘기는 호출
   두 패턴만 본다(느슨한 문자열 검색은 'result' 같은 모드 문자열을 액션으로 오인한다). */
const appCalls = new Set();
appSrc.replace(/\bcall\('([a-zA-Z_][a-zA-Z0-9_]*)'/g, (m, n) => { appCalls.add(n); return m; });
appSrc.replace(/\badminDo\([^,]+,\s*'([a-zA-Z_][a-zA-Z0-9_]*)'/g, (m, n) => { appCalls.add(n); return m; });

check('서버 switch 에서 액션 이름 추출', srvCases.size > 0, srvCases.size + '개');
check('앱에서 참조하는 액션 추출', appCalls.size > 0, appCalls.size + '개');

/* ★ 조용한 성공 구멍: 앱이 부르는 액션이 서버에 없으면
   서버는 {ok:true, mode:'ready'} 를 돌려주고 화면은 성공한 척한다.
   코어 액션(지금부터 반드시 있어야 함)과 judge 액션(v13 대상)을 나눠 본다. */
const isJudgeish = a => /judge|score|weight|publish|reveal|winner|champion/i.test(a);
const missingCore = [...appCalls].filter(a => !srvCases.has(a) && !isJudgeish(a));
const missingJudge = [...appCalls].filter(a => !srvCases.has(a) && isJudgeish(a));
check('코어 액션이 서버에 모두 존재(조용한 성공 구멍 없음)', missingCore.length === 0,
  missingCore.length ? '누락: ' + missingCore.join(', ') : '전부 존재');
if (missingJudge.length) {
  console.log('  ℹ️  judge 계열 액션이 아직 서버에 없음 (v13 대상): ' + missingJudge.join(', '));
}

/* ---------- 기준 파일 대비 diff (병합 안전성) ---------- */
const BASELINE = process.argv[4] ? path.resolve(process.argv[4]) : null;
if (BASELINE && fs.existsSync(BASELINE)) {
  const baseSrc = fs.readFileSync(BASELINE, 'utf8');
  const baseCases = new Set();
  baseSrc.replace(/case\s+'([a-zA-Z_][a-zA-Z0-9_]*)'\s*:/g, (m, n) => { baseCases.add(n); return m; });
  const removed = [...baseCases].filter(a => !srvCases.has(a));
  const added = [...srvCases].filter(a => !baseCases.has(a));
  check('diff 기준 파일 대비 **삭제된 액션 없음**(병합 안전)', removed.length === 0,
    removed.length ? '삭제됨: ' + removed.join(', ') : '없음 (기준 ' + path.basename(BASELINE) + ')');
  console.log('  ℹ️  추가된 액션: ' + (added.length ? added.join(', ') : '(없음)'));
  const baseVer = (baseSrc.match(/version\s*:\s*'([^']+)'/) || [])[1] || '?';
  const newVer = (src.match(/version\s*:\s*'([^']+)'/) || [])[1] || '?';
  check('버전 표기가 기준보다 올라감', String(newVer) !== String(baseVer), `${baseVer} → ${newVer}`);
}

/* v11-qedit 액션이 그대로 있는지 */
const V11 = ['saveQuestion', 'deleteQuestion', 'moveQuestion', 'listQuestions'];
const v11Missing = V11.filter(a => !srvCases.has(a));
check('v11-qedit 액션 보존 (문제 편집)', v11Missing.length === 0,
  v11Missing.length ? '누락: ' + v11Missing.join(', ') : V11.join(', '));

/* v12-answers 관련 코드 */
check('v12-answers: getState 가 answers 를 내린다', /answers\s*:/.test(src) && /answerOrder/.test(src));
check('v12-answers: 퀴즈 마감 조건으로만 공개', /parts\[1\]\s*!==\s*'open'/.test(src));

/* v13-judge 관련 코드 (심사 점수·비중·결과 공개·우승자) */
const judgeHints = {
  '심사/판정 점수 저장': /(judge|score|judgeScore)/i,
  '비중(%) 개념': /(weight|ratio|percent)/i,
  '결과 공개 플래그': /(published|revealResult|resultPublished)/i,
  '우승자 계산': /(winner|champion|1st|firstPlace)/i
};
const judgeFound = {};
for (const [label, re] of Object.entries(judgeHints)) {
  judgeFound[label] = re.test(src);
  check('v13-judge 흔적: ' + label, judgeFound[label]);
}
const v13Static = Object.values(judgeFound).filter(Boolean).length;
check('v13-judge 정적 흔적 개수', v13Static >= 3, v13Static + '/4 (아직 v13 이 아니면 0~2 expected)');

/* 버전 표기 */
const verM = src.match(/version\s*:\s*'([^']+)'/);
const ver = verM ? verM[1] : '(없음)';
console.log(`  ℹ️  서버 버전 표기: ${ver}`);

/* ============================================================
   2) 런타임 검사 — 서버를 Apps Script 목에 진짜 올린다
   ============================================================ */
section('2. 런타임 검사 (서버를 Apps Script 목에 부팅)');

function makeEnv() {
  const store = {};
  const sheets = {};
  const cacheStore = {};
  const stats = { sheetReads: 0, propReads: 0, cacheGets: 0, cachePuts: 0 };
  function sheet(name) {
    if (!sheets[name]) sheets[name] = { data: [] };
    const s = sheets[name];
    return {
      getLastRow() { return s.data.length; },
      appendRow(row) { s.data.push(row.map(v => v)); },
      getDataRange() { return { getValues() { stats.sheetReads++; return s.data.map(r => r.slice()); } }; },
      deleteRows(start, count) { s.data.splice(start - 1, count); },
      clear() { s.data = []; }
    };
  }
  const spreadsheet = {
    getSheetByName(n) { return sheets[n] ? sheet(n) : null; },
    insertSheet(n) { sheets[n] = { data: [] }; return sheet(n); }
  };
  const props = {
    getProperty(k) { stats.propReads++; return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setProperty(k, v) { store[k] = String(v); },
    deleteProperty(k) { delete store[k]; },
    getProperties() { stats.propReads++; return Object.assign({}, store); }
  };
  const cacheApi = {
    get(k) { stats.cacheGets++; const e = cacheStore[k]; if (!e) return null; if (e.exp && e.exp < Date.now()) { delete cacheStore[k]; return null; } return e.val; },
    put(k, v, ttl) { stats.cachePuts++; cacheStore[k] = { val: String(v), exp: ttl ? Date.now() + ttl * 1000 : 0 }; },
    remove(k) { delete cacheStore[k]; },
    flush() { Object.keys(cacheStore).forEach(k => delete cacheStore[k]); }
  };
  const lock = { waitLock() { }, releaseLock() { } };
  const sandbox = {
    SpreadsheetApp: { getActive() { return spreadsheet; }, getActiveSpreadsheet() { return spreadsheet; } },
    PropertiesService: { getScriptProperties() { return props; }, getDocumentProperties() { return props; } },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(content) { return { setMimeType() { return this; }, getContent() { return content; } }; }
    },
    LockService: { getScriptLock() { return lock; } },
    CacheService: { getScriptCache() { return cacheApi; } },
    console
  };
  sandbox.globalThis = sandbox;
  return { sandbox, stats, store, sheets, cacheStore };
}

const env = makeEnv();
try {
  vm.createContext(env.sandbox);
  vm.runInContext(src, env.sandbox, { filename: path.basename(SRV) });
  check('서버 소스 부팅 성공 (구문 오류 없음)', true);
} catch (e) {
  check('서버 소스 부팅 성공 (구문 오류 없음)', false, String(e && e.message ? e.message : e));
  console.log('\n서버가 부팅도 안 되면 이후 검사는 무의미합니다.');
  process.exit(1);
}

/* 앱과 같은 방식으로 호출: 평면 파라미터 + d(JSON) 둘 다 */
function call(params) {
  const d = encodeURIComponent(JSON.stringify(params));
  const out = env.sandbox.doGet({ parameter: Object.assign({}, params, { d }) });
  const raw = typeof out === 'string' ? out : out.getContent();
  try { return JSON.parse(raw); } catch (e) { return { ok: false, error: 'parse: ' + raw }; }
}
const PIN = '1226';
const pwOf = n => 1000 + n * 7;

/* 표 비밀번호 40개 준비 */
env.sheets.tablepw = { data: [['table', 'pw']].concat(Array.from({ length: 40 }, (_, i) => [i + 1, pwOf(i + 1)])) };

/* ---------- v11-qedit 런타임 ---------- */
section('3. v11-qedit 런타임 (문제 편집이 살아 있는가)');
let r = call({ action: 'listQuestions', pin: PIN });
check('listQuestions 응답에 questions 배열', r.ok === true && Array.isArray(r.questions), 'n=' + (r.questions || []).length);

r = call({
  action: 'saveQuestion', pin: PIN,
  item: { type: 'mc', text: '통합 검사용 문제', options: ['가', '나'], answer: 0 }
});
check('saveQuestion 추가 성공', r.ok === true, JSON.stringify(r).slice(0, 120));
const added = r.questions && r.questions[r.questions.length - 1];
const qid = added && added.id;

if (qid) {
  r = call({ action: 'listQuestions', pin: PIN });
  check('추가한 문제가 목록에 있음', (r.questions || []).some(q => String(q.id) === String(qid)));

  r = call({ action: 'moveQuestion', pin: PIN, qid, dir: '-1' });
  check('moveQuestion 이동 성공', r.ok === true);

  r = call({ action: 'saveQuestion', pin: PIN, item: { id: qid, type: 'mc', text: '고친 문제', options: ['가', '나'], answer: 1 } });
  check('saveQuestion 수정 성공', r.ok === true && (r.questions || []).some(q => String(q.id) === String(qid) && q.text === '고친 문제'));
} else {
  check('추가한 문제가 목록에 있음', false, 'qid 없음');
  check('moveQuestion 이동 성공', false, 'qid 없음');
  check('saveQuestion 수정 성공', false, 'qid 없음');
}

r = call({ action: 'deleteQuestion', pin: PIN, qid });
check('deleteQuestion 삭제 성공', r.ok === true);
r = call({ action: 'listQuestions', pin: PIN });
check('삭제한 문제가 목록에서 사라짐', !(r.questions || []).some(q => String(q.id) === String(qid)));

/* ---------- v12-answers 런타임 ---------- */
section('4. v12-answers 런타임 (퀴즈 답안 공개 규칙)');
call({ action: 'seedDemo', pin: PIN });
let st = call({ action: 'getState' });
check('getState 기본 응답에 answers 키 있음', Object.prototype.hasOwnProperty.call(st, 'answers'), JSON.stringify(st.answers));

/* 문제를 하나 출제하고 답을 제출 */
const qs = call({ action: 'listQuestions', pin: PIN }).questions || [];
if (qs.length) {
  call({ action: 'askQuestion', pin: PIN, qid: qs[0].id });
  call({ action: 'quizAnswer', table: 3, pw: pwOf(3), qid: qs[0].id, answer: 0 });
  st = call({ action: 'getState' });
  check('퀴즈 받는 중에는 answers 가 빈 배열', Array.isArray(st.answers) && st.answers.length === 0, JSON.stringify(st.answers));
  call({ action: 'setMode', pin: PIN, mode: 'quiz', open: false });
  st = call({ action: 'getState' });
  check('퀴즈 마감 후 answers 공개', Array.isArray(st.answers) && st.answers.length === 1, JSON.stringify(st.answers));
  check('answers 항목 형식 {table,answer,ts}', st.answers.length === 1 && st.answers[0].table === 3 && st.answers[0].ts > 0);
} else {
  check('퀴즈 받는 중에는 answers 가 빈 배열', false, '출제할 문제 없음');
  check('퀴즈 마감 후 answers 공개', false, '출제할 문제 없음');
  check('answers 항목 형식 {table,answer,ts}', false, '출제할 문제 없음');
}

/* ---------- v13-judge 런타임 (심사 점수 · 비중 · 결과 공개 · 우승자) ----------
   실제 계약(구현 기준):
     setJudgeScores { pin, scores:[80,100,...] (배열), voteWeight:0~100, prize }
       → 심사 비율 = 100 - 투표 비율
     결과 공개 = setMode 'result'  → getState 가 final/weights/prize 를 내려준다
     우승자 화면 = setMode 'winner'
     ★ 공개 전(mode 가 result/winner 가 아니면) final·weights·prize 가 필드 자체가 없다
   -------------------------------------------------------------------- */
section('5. v13-judge 런타임 (심사 점수 · 비중 · 결과 공개 · 우승자)');

const hasJudge = srvCases.has('setJudgeScores') || srvCases.has('getJudge');
check('judge 액션이 서버에 존재', hasJudge,
  hasJudge ? [...srvCases].filter(a => /judge/i.test(a)).join(', ') : 'v13 미구현');

if (hasJudge) {
  const SAVE = srvCases.has('setJudgeScores') ? 'setJudgeScores' : 'getJudge';

  /* --- 1) 심사 점수 저장 --- */
  r = call({ action: SAVE, pin: PIN, scores: JSON.stringify([80, 100, 0, 0, 0]), voteWeight: 50 });
  check('심사 점수 저장 성공', r.ok === true, JSON.stringify(r).slice(0, 160));

  /* --- 2) 저장 직후, 공개 전에는 점수·우승자가 어디에도 없어야 한다 --- */
  st = call({ action: 'getState' });
  const leakKeys = Object.keys(st).filter(k => /final|winner|champion|weights|prize|judge/i.test(k));
  check('결과 공개 전 getState 에 점수·우승자 필드 없음', leakKeys.length === 0,
    leakKeys.length ? '노출 키: ' + leakKeys.join(', ') : '노출 없음');
  check('결과 공개 전 득표도 안 보인다', !Array.isArray(st.votes) || st.votes.length === 0,
    'votes=' + JSON.stringify(st.votes));

  /* --- 3) 비중(%) 저장 --- */
  r = call({ action: SAVE, pin: PIN, scores: JSON.stringify([80, 100, 0, 0, 0]), voteWeight: 30 });
  check('비중(%) 저장 성공(투표 30% / 심사 70%)', r.ok === true, JSON.stringify(r).slice(0, 160));
  const gi = call({ action: 'getJudge', pin: PIN });
  check('비중 저장 반영 확인 (judge 70 / vote 30)',
    gi.ok === true && gi.judge && gi.judge.weights && gi.judge.weights.judge === 70 && gi.judge.weights.vote === 30,
    JSON.stringify(gi.judge && gi.judge.weights));
  /* 원래 50:50 으로 되돌린다 */
  call({ action: SAVE, pin: PIN, scores: JSON.stringify([80, 100, 0, 0, 0]), voteWeight: 50 });

  /* --- 4) 투표 후 결과 공개 --- */
  call({ action: 'setMode', pin: PIN, mode: 'vote', open: 'true' });
  call({ action: 'vote', table: 11, team: 0, pw: pwOf(11) });
  call({ action: 'vote', table: 12, team: 0, pw: pwOf(12) });
  call({ action: 'vote', table: 13, team: 0, pw: pwOf(13) });
  call({ action: 'vote', table: 14, team: 1, pw: pwOf(14) });
  call({ action: 'setMode', pin: PIN, mode: 'vote', open: 'false' });

  /* 투표 마감 상태에서도 아직 공개 전이다 */
  st = call({ action: 'getState' });
  const leak2 = Object.keys(st).filter(k => /final|winner|champion/i.test(k));
  check('투표 마감 후에도 공개 전이면 최종 점수 없음', leak2.length === 0,
    leak2.length ? '노출 키: ' + leak2.join(', ') : '노출 없음');

  r = call({ action: 'setMode', pin: PIN, mode: 'result', open: 'false' });
  check('결과 공개(setMode result) 성공', r.ok === true, JSON.stringify(r).slice(0, 120));
  st = call({ action: 'getState' });
  check('결과 공개 후 최종 순위표(final) 있음', Array.isArray(st.final), 'final=' + JSON.stringify(st.final).slice(0, 120));
  check('결과 공개 후 비중(weights) 있음', !!st.weights, JSON.stringify(st.weights));
  check('결과 공개 후 상품권 문구(prize) 있음', !!st.prize, String(st.prize).slice(0, 60));

  /* ★ 50:50 합산 산술 검증 — 존재만 확인하지 않고 숫자를 본다.
     득표: 팀1=3표 팀2=1표 / 심사(100점 만점): 팀1=80 팀2=100
     → 투표점수 = 50*(득표/최다) → 팀1 50, 팀2 16.7
     → 심사점수 = 50*(점수/100)   → 팀1 40, 팀2 50
     → 합계 팀1 90, 팀2 66.7 → 우승자 팀1 */
  const rows = st.final || [];
  if (rows.length >= 2) {
    const byIdx = i => rows.find(x => Number(x.i) === i) || rows[i];
    const t1 = byIdx(0), t2 = byIdx(1);
    const exp1 = 50 * (3 / 3) + 50 * (80 / 100);
    const exp2 = 50 * (1 / 3) + 50 * (100 / 100);
    const near = (a, b) => a !== null && a !== undefined && Math.abs(a - b) < 0.6;
    check('50:50 합산: 1위 팀 총점 산술 일치', near(t1.total, exp1),
      `계산=${t1.total} 기대=${exp1.toFixed(1)} (투표 ${t1.votePts} + 심사 ${t1.judgePts})`);
    check('50:50 합산: 2위 팀 총점 산술 일치', near(t2.total, exp2),
      `계산=${t2.total} 기대=${exp2.toFixed(1)} (투표 ${t2.votePts} + 심사 ${t2.judgePts})`);
    check('합산 1위가 최종 1위(rank=1)', Number(t1.rank) === 1 && Number(t2.rank) === 2,
      `rank 1위=${t1.rank} 2위=${t2.rank}`);
    check('득표 3표 팀(팀1)이 최종 우승', t1.total > t2.total, `${t1.total} > ${t2.total}`);
  } else {
    check('50:50 합산: 1위 팀 총점 산술 일치', false, 'final 행 부족: ' + rows.length);
    check('50:50 합산: 2위 팀 총점 산술 일치', false, 'final 행 부족');
    check('합산 1위가 최종 1위(rank=1)', false, 'final 행 부족');
    check('득표 3표 팀(팀1)이 최종 우승', false, 'final 행 부족');
  }

  /* --- 5) 동점 규칙: 투표가 같을 때 심사 점수가 높은 팀이 앞선다 --- */
  /* 팀2에 표 2표를 더 주고(3:3), 심사도 90:90 → 완전 동점 → 순위가 나뉘는지 */
  call({ action: 'vote', table: 15, team: 1, pw: pwOf(15) });
  call({ action: 'vote', table: 16, team: 1, pw: pwOf(16) });
  call({ action: SAVE, pin: PIN, scores: JSON.stringify([90, 90, 0, 0, 0]), voteWeight: 50 });
  call({ action: 'setMode', pin: PIN, mode: 'result', open: 'false' });
  st = call({ action: 'getState' });
  const rws = st.final || [];
  const a1 = rws.find(x => Number(x.i) === 0), a2 = rws.find(x => Number(x.i) === 1);
  check('완전 동점에서도 순위가 나뉜다', a1 && a2 && a1.rank !== a2.rank,
    a1 && a2 ? `1위 rank=${a1.rank} 2위 rank=${a2.rank} (동점 ${a1.total}/${a2.total})` : '행 없음');

  /* 투표 동점 + 심사 차: 팀1 심사 70, 팀2 심사 90 → 팀2가 심사점수로 앞선다 */
  call({ action: SAVE, pin: PIN, scores: JSON.stringify([70, 90, 0, 0, 0]), voteWeight: 50 });
  call({ action: 'setMode', pin: PIN, mode: 'result', open: 'false' });
  st = call({ action: 'getState' });
  const rws2 = st.final || [];
  const b1 = rws2.find(x => Number(x.i) === 0), b2 = rws2.find(x => Number(x.i) === 1);
  check('투표 동점일 때 심사 점수 높은 팀이 우승', b1 && b2 && b2.total > b1.total,
    b1 && b2 ? `팀1 ${b1.total} vs 팀2 ${b2.total}` : '행 없음');

  /* --- 6) 우승자 모드 --- */
  r = call({ action: 'setMode', pin: PIN, mode: 'winner', open: 'false' });
  check('우승자 화면 전환(setMode winner) 성공', r.ok === true, JSON.stringify(r).slice(0, 120));
  st = call({ action: 'getState' });
  check('우승자 모드에서도 최종 순위·상품권 제공', Array.isArray(st.final) && !!st.prize,
    'mode=' + st.mode + ' prize=' + String(st.prize).slice(0, 40));

  /* --- 7) 대기 복귀 --- */
  r = call({ action: 'setMode', pin: PIN, mode: 'idle', open: 'false' });
  check('대기 화면 복귀(setMode idle) 성공', r.ok === true);
  st = call({ action: 'getState' });
  check('대기 복귀 후 다시 점수 비공개', !Object.prototype.hasOwnProperty.call(st, 'final'),
    'mode=' + st.mode + ' final=' + JSON.stringify(st.final));
} else {
  ['심사 점수 저장 성공', '결과 공개 전 getState 에 점수·우승자 필드 없음',
    '비중(%) 저장 성공', '결과 공개(setMode result) 성공',
    '결과 공개 후 최종 순위표(final) 있음', '결과 공개 후 상품권 문구(prize) 있음',
    '우승자 화면 전환(setMode winner) 성공', '대기 화면 복귀(setMode idle) 성공'
  ].forEach(n => check(n, false, 'v13 미구현'));
}

/* ---------- 셀프테스트 ---------- */
section('6. 서버 selftest');
const stt = call({ action: 'selftest' });
check('selftest 통과', stt.ok === true, `${stt.passed}/${stt.total} · version=${stt.version}`);
const judgeCheck = (stt.checks || []).some(c => /심사|판정|우승|결과 공개|비중/i.test(String(c.name)));
check('selftest 에 심사/우승자 점검 항목 있음', judgeCheck,
  judgeCheck ? '' : 'v13 미구현이면 항목 없음');

/* ---------- 종합 ---------- */
const failed = results.filter(r => !r.ok);
console.log('\n' + '='.repeat(64));
console.log(`결과: ${results.length - failed.length}/${results.length} 통과 · 서버=${path.basename(SRV)} · 버전표기=${ver}`);
if (failed.length) {
  console.log('실패 항목:');
  failed.forEach(f => console.log('  ❌ ' + f.name));
}
console.log('='.repeat(64));
process.exit(failed.length ? 1 : 0);
