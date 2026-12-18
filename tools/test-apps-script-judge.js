#!/usr/bin/env node
/* v15 팀별 1~10점 투표 + 심사 점수·최종 결과 검증 (Apps Script 런타임 모킹)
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
const V = (t, sc) => call('vote', { table: t, scores: Array.isArray(sc) ? sc.join('|') : sc, pw: PW[t] });
/* 기본 시드는 6팀(2026-12-11 결정). 아래 계산 시나리오는 5팀 기준이라 시드 뒤 5팀으로 맞춘다 */
function seed5() { call('seedDemo', { pin: PIN }); call('setTeams', { pin: PIN, teams: '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)', songs: '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지' }); }
const avgOf = (st, i) => (st.final.find(x => x.i === i) || {}).avg;
ok('version v16-reveal', call('version').version === 'v17-guests-raffle', call('version').version);
call('seedDemo', { pin: PIN });
{ const s6 = call('getState', {}); ok('기본 시드 6팀', (s6.teams || []).length === 6, JSON.stringify((s6.teams || []).map(t => t.name)));
  call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
  ok('6팀 점수 투표 통과', call('vote', { table: 1, scores: '10|9|8|7|6|5', pw: PW[1] }).ok === true);
  ok('6팀인데 5개 점수는 거부', call('vote', { table: 2, scores: '10|9|8|7|6', pw: PW[2] }).ok === false);
  ok('부상 기본 문구 = 대상 상금 150만 짯', call('getJudge', { pin: PIN }).judge.prize === '대상 상금 150만 짯'); }
seed5();
ok('PIN 틀리면 거부', call('setJudgeScores', { pin: '0000', scores: [1, 2, 3, 4, 5] }).error === 'auth');
ok('getJudge PIN 틀리면 거부', call('getJudge', { pin: '0000' }).error === 'auth');
ok('101점 거부', call('setJudgeScores', { pin: PIN, scores: [101, 0, 0, 0, 0] }).ok === false);
ok('음수 거부', call('setJudgeScores', { pin: PIN, scores: [-1] }).ok === false);
ok('비율 소수 거부', call('setJudgeScores', { pin: PIN, voteWeight: 50.5 }).ok === false);
ok('비율 120 거부', call('setJudgeScores', { pin: PIN, voteWeight: 120 }).ok === false);
let g0 = call('getJudge', { pin: PIN });
ok('기본 비율 50:50 · 부상 기본 문구', g0.judge.weights.vote === 50 && g0.judge.weights.judge === 50 && g0.judge.prize === '대상 상금 150만 짯', JSON.stringify(g0.judge));

// ---- 점수 투표 형식 검증 ----
ok('투표 닫혀 있으면 거부', V(1, [5, 5, 5, 5, 5]).error === 'closed');
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
let st = call('getState');
ok('getState 에 voteKind=score10', st.voteKind === 'score10', st.voteKind);
ok('옛 형식(team 하나) 거부 = old format', call('vote', { table: 1, team: 0, pw: PW[1] }).error === 'old format');
ok('점수 없음 거부', call('vote', { table: 1, pw: PW[1] }).error === 'bad scores');
ok('팀 수보다 적은 점수 거부', V(1, [5, 5, 5, 5]).error === 'bad scores');
ok('팀 수보다 많은 점수 거부', V(1, [5, 5, 5, 5, 5, 5]).error === 'bad scores');
ok('0점 거부', V(1, [0, 5, 5, 5, 5]).error === 'bad scores');
ok('11점 거부', V(1, [11, 5, 5, 5, 5]).error === 'bad scores');
ok('소수 7.5 거부', V(1, [7.5, 5, 5, 5, 5]).error === 'bad scores');
ok('빈 칸 거부(모든 팀 필수)', V(1, '5||5|5|5').error === 'bad scores');
ok('글자 거부', V(1, 'a|5|5|5|5').error === 'bad scores');
ok('틀린 표 비밀번호 거부', call('vote', { table: 1, scores: '5|5|5|5|5', pw: '0000' }).error === 'auth');
ok('형식 오류 뒤에도 그 테이블은 아직 미투표', call('getState').voteCount === 0);
ok('JSON 배열 형식도 받음', call('vote', { table: 40, scores: JSON.stringify([1, 1, 1, 1, 1]), pw: PW[40] }).ok === true);
seed5();
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
// 8테이블: 팀0 평균 9, 팀1 7, 팀2 7, 팀3 3, 팀4 1.5 (아래 계산)
const ballots = [
  [10, 8, 7, 3, 1], [9, 7, 7, 3, 2], [9, 6, 8, 4, 1], [8, 7, 6, 2, 2],
  [9, 7, 7, 3, 1], [9, 7, 7, 3, 2], [9, 7, 7, 3, 1], [9, 7, 7, 3, 2]
];
const vr = ballots.map((b, k) => V(k + 1, b));
ok('8테이블 점수 투표 모두 성공', vr.every(r => r.ok === true), JSON.stringify(vr.filter(r => !r.ok)));
ok('같은 테이블 두 번째 제출 거부(수정 불가)', V(1, [1, 1, 1, 1, 1]).error === 'already voted');
st = call('getState');
ok('투표 중 평균·점수 비공개(votes 빈 배열·final 없음)', st.votes.length === 0 && !('final' in st), JSON.stringify(st.votes));
ok('투표 중에도 낸 테이블 표시', st.voteCount === 8 && st.votedTables.join(',') === '1,2,3,4,5,6,7,8', st.votedTables.join(','));
ok('투표 중 getJudge 미리 계산 없음', call('getJudge', { pin: PIN }).preview === null);
ok('votes 시트에 "s1|s2|.." 저장', sheet('votes').rows[0].join(',') === 'timestamp,table,scores' && sheet('votes').rows[1][2] === '10|8|7|3|1', JSON.stringify(sheet('votes').rows.slice(0, 2)));
ok('미러 tables[table] = 배열', JSON.stringify(JSON.parse(propStore.get('SN_MIRROR_V')).tables['1']) === '[10,8,7,3,1]');
call('setMode', { pin: PIN, mode: 'vote', open: 'false' });
let r = call('setJudgeScores', { pin: PIN, scores: [60, 80, '', 90, 70] });
ok('심사 저장 성공 · 빈 칸은 null', r.ok && r.judge.scores[2] === null && r.judge.scores[1] === 80, JSON.stringify(r.judge && r.judge.scores));
st = call('getState');
ok('결과 공개 전 getState 에 final/weights/prize 없음', !('final' in st) && !('weights' in st) && !('prize' in st) && st.votes.length === 0, Object.keys(st).join(','));
ok('결과 공개 전 캐시 응답에도 점수 없음', !JSON.stringify(st).includes('judgePts') && !JSON.stringify(st).includes('"avg"'));
ok('관리자 미리 계산은 마감 뒤 있음(평균 포함)', Array.isArray(r.preview) && r.preview.length === 5 && near(r.preview.find(x => x.i === 0).avg, 9));
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
const F = st.final || [];
const by = i => F.find(x => x.i === i) || {};
/* v15-reveal: 화면 응답(getState)에는 점수가 아예 없다. 점수 계산은 관리자 전용 getJudge 미리보기로 확인한다. */
const JP = () => (call('getJudge', { pin: PIN }).preview) || [];
const jby = i => JP().find(x => x.i === i) || {};
ok('결과 모드 응답에 점수 필드 없음(화면·폰에 안 나감)', !('avg' in by(0)) && !('total' in by(0)) && !('judgePts' in by(0)) && !('votePts' in by(0)) && !('voters' in by(0)), Object.keys(by(0)).join(','));
ok('result 에서 votes = 빈 배열(팀별 평균도 비공개)', JSON.stringify(st.votes) === '[]', JSON.stringify(st.votes));
// 평균: 팀0 72/8=9, 팀1 56/8=7, 팀2 56/8=7, 팀3 24/8=3, 팀4 12/8=1.5
ok('팀별 평균 = 점수 합 ÷ 낸 테이블 수(관리자 미리보기)', [9, 7, 7, 3, 1.5].every((a, i) => near(jby(i).avg, a)) && JP().every(x => x.voters === 8), JP().map(x => x.i + ':' + x.avg).join(' '));
// 50:50 → 투표점수 = 평균÷10×50: 45, 35, 35, 15, 7.5 / 심사 = 30, 40, 0, 45, 35
ok('팀0 75점 (45 + 30)', near(jby(0).votePts, 45) && near(jby(0).judgePts, 30) && near(jby(0).total, 75), JSON.stringify(jby(0)));
ok('팀1 75점 (35 + 40)', near(jby(1).total, 75), JSON.stringify(jby(1)));
ok('팀2 35점(심사 빈 칸=0)', near(jby(2).total, 35) && jby(2).judge === null, JSON.stringify(jby(2)));
ok('팀3 60점 (15 + 45)', near(jby(3).total, 60));
ok('팀4 42.5점 (7.5 + 35)', near(jby(4).total, 42.5), JSON.stringify(jby(4)));
ok('동점 75점이면 심사 높은 팀(1) 앞 · 순위 1,0,3,4,2', JP().map(x => x.i).join(',') === '1,0,3,4,2' && JP().map(x => x.rank).join(',') === '1,2,3,4,5', JP().map(x => x.i + ':' + x.rank + ':' + x.total).join(' '));
ok('1위가 자동 만점이 아님(만점 대비)', jby(0).votePts < 50);
ok('result 에 prize 만 있고 weights 없음', st.prize === '대상 상금 150만 짯' && !('weights' in st), Object.keys(st).join(','));
ok('final 항목 필드 = 순위·팀명·노래만', F.length === 0 || Object.keys(F[0]).sort().join(',') === 'rank,song,team', Object.keys(F[0] || {}).join(','));
// 비율 70:30 → 투표 = 평균×7: 63, 49, 49, 21, 10.5 / 심사 = 18, 24, 0, 27, 21
call('setJudgeScores', { pin: PIN, voteWeight: 70 });
const b7 = i => JP().find(x => x.i === i);
ok('70:30 팀0 81점', near(b7(0).total, 81), JSON.stringify(b7(0)));
ok('70:30 팀1 73점', near(b7(1).total, 73));
ok('70:30 팀4 31.5점', near(b7(4).total, 31.5));
ok('70:30 순위 0,1,2,3,4 (49·48·31.5)', JP().map(x => x.i).join(',') === '0,1,2,3,4', JP().map(x => x.i + ':' + x.total).join(' '));
ok('70:30 weights(관리자)', call('getJudge', { pin: PIN }).judge.weights.vote === 70 && call('getJudge', { pin: PIN }).judge.weights.judge === 30);
// 반올림: 평균 7.33.. → 소수 둘째 자리, 투표점수는 그 값 기준
seed5();
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
V(1, [7, 1, 1, 1, 1]); V(2, [7, 1, 1, 1, 1]); V(3, [8, 1, 1, 1, 1]);
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
ok('평균 22÷3 = 7.33 · 투표점수 36.7', near(JP().find(x => x.i === 0).avg, 7.33) && near(JP().find(x => x.i === 0).votePts, 36.7), JSON.stringify(JP().find(x => x.i === 0)));
// 공동 1위: 같은 평균·같은 심사
seed5();
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
V(1, [8, 8, 5, 3, 3]); V(2, [9, 9, 6, 3, 3]);
call('setJudgeScores', { pin: PIN, scores: [80, 80, 60, 0, 0] });
call('setMode', { pin: PIN, mode: 'winner', open: 'true' });
st = call('getState');
ok('winner 모드에도 final', Array.isArray(st.final) && st.mode === 'winner');
ok('winner 응답에는 1위 팀만(점수 없음)', st.final.length >= 1 && st.final.every(x => Object.keys(x).sort().join(',') === 'rank,song,team'), st.final.map(x => Object.keys(x).join(',')).join('|'));
ok('공동 1위(팀0·팀1 82.5점) 다음은 3위(관리자 미리보기)', JP()[0].rank === 1 && JP()[1].rank === 1 && JP()[2].rank === 3 && near(JP()[0].total, 82.5), JP().map(x => x.i + ':' + x.total + ':' + x.rank).join(' '));
// 표 0개
seed5();
call('setJudgeScores', { pin: PIN, scores: [100, 50, 0, 0, 0] });
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
ok('표 0개면 투표점수 모두 0 · 평균 0 · voters 0(관리자)', JP().every(x => x.votePts === 0 && x.avg === 0 && x.voters === 0) && near(JP()[0].total, 50), JP().map(x => x.i + ':' + x.votePts).join(' '));
// 시트에서 미러 복원(배포 직후)
seed5();
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
V(1, [10, 9, 8, 7, 6]); V(2, [6, 7, 8, 9, 10]);
propStore.delete('SN_MIRROR_V'); propStore.delete('SN_INIT'); cacheStore.clear();
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
ok('시트에서 미러 복원해도 평균 같음(8,8,8,8,8)(관리자)', JP().map(x => x.avg).join(',') === '8,8,8,8,8' && st.voteCount === 2, JP().map(x => x.avg).join(','));
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
ok('복원 뒤에도 중복 거부', V(1, [1, 1, 1, 1, 1]).error === 'already voted');
// selftest
let t = call('selftest');
ok('selftest 모두 통과 · v16-reveal', t.ok === true && t.version === 'v17-guests-raffle' && t.passed === t.total, t.passed + '/' + t.total + ' ' + JSON.stringify(t.checks.filter(c => !c.ok)));
ok('selftest 17개 점검(점수 형식·공개 단계·점수 비노출·후원자 영상·초청 공연·행운권·당첨 표시 포함)', t.total === 17 && t.checks.some(c => /점수 투표 형식/.test(c.name) && c.ok) && t.checks.some(c => /공개 단계/.test(c.name) && c.ok) && t.checks.some(c => /점수 없음/.test(c.name) && c.ok) && t.checks.some(c => /후원자 영상/.test(c.name) && c.ok) && t.checks.some(c => /초청 공연/.test(c.name) && c.ok) && t.checks.some(c => /행운권/.test(c.name) && c.ok), t.total);
// 옛 1표 기록이 남아 있으면 selftest 가 알려 준다
sheet('votes').rows.push([new Date(), 9, 2]);
propStore.delete('SN_MIRROR_V'); propStore.delete('SN_INIT'); cacheStore.clear();
t = call('selftest');
const fmt = t.checks.find(c => /점수 투표 형식/.test(c.name));
ok('옛 1표 기록이 섞이면 selftest 경고', fmt && fmt.ok === false && /9/.test(fmt.detail), JSON.stringify(fmt));
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
ok('옛 1표 기록은 평균 계산에서 빠짐', JP().map(x => x.avg).join(',') === '8,8,8,8,8', JP().map(x => x.avg).join(','));
// 초기화: votes 시트 머리글까지 새로
seed5();
ok('초기화하면 votes 시트 = 머리글(scores)만', sheet('votes').rows.length === 1 && sheet('votes').rows[0][2] === 'scores');
t = call('selftest');
ok('초기화 뒤 selftest 통과', t.ok === true, JSON.stringify(t.checks.filter(c => !c.ok)));
// 팀 수 변경
g0 = call('getJudge', { pin: PIN });
ok('초기화 시 심사 점수 비움·비율 50', g0.judge.scores.every(x => x === null) && g0.judge.weights.vote === 50);
call('setJudgeScores', { pin: PIN, scores: [1, 2, 3, 4, 5], prize: '대한항공 왕복 항공권 2매' });
call('setTeams', { pin: PIN, teams: 'A|B|C', songs: 'a|b|c' });
g0 = call('getJudge', { pin: PIN });
ok('팀 3개로 줄이면 심사 길이 3', g0.judge.scores.length === 3 && g0.judge.scores[2] === 3, JSON.stringify(g0.judge.scores));
call('setMode', { pin: PIN, mode: 'vote', open: 'true' });
ok('팀 3개면 점수 3개만 받음', V(1, [5, 5, 5, 5, 5]).error === 'bad scores' && V(1, [5, 6, 7]).ok === true);
call('setTeams', { pin: PIN, teams: 'A|B|C|D', songs: 'a|b|c|d' });
g0 = call('getJudge', { pin: PIN });
ok('팀 4개로 늘리면 빈 칸 추가', g0.judge.scores.length === 4 && g0.judge.scores[3] === null);
ok('부상 문구 변경 저장', g0.judge.prize === '대한항공 왕복 항공권 2매');
call('setMode', { pin: PIN, mode: 'result', open: 'true' });
st = call('getState');
ok('팀 늘린 뒤 새 팀은 voters 0 · 기존 팀 평균 유지(관리자)', JP().find(x => x.i === 3).voters === 0 && near(JP().find(x => x.i === 2).avg, 7), JP().map(x => [x.i, x.avg, x.voters]).join('|'));
// v14 회귀: 퀴즈 받는 중 정답 비공개
seed5();
call('askQuestion', { pin: PIN, qid: 'q1' });
st = call('getState');
ok('v14 유지: 받는 중 question.answer·answerText 없음', st.mode === 'quiz' && !st.closed && !('answer' in st.question) && !('answerText' in st.question), JSON.stringify(st.question));
call('setMode', { pin: PIN, mode: 'quiz', open: 'false' });
st = call('getState');
ok('v14 유지: 마감 뒤 정답 공개', String(st.question.answer) === '3');
ok('v14 유지: 시드 1번 문제 문구', /현재 수도는 어디인가요/.test(st.question.text), st.question.text);
ok('락 안에서 실행(중첩 없음)', maxDepth <= 1, 'maxDepth=' + maxDepth);
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
