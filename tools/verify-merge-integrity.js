#!/usr/bin/env node
/* ============================================================
   v13 병합 무결성 검사 (diff 기반) — "옛 기능이 안 죽었나" 확인
   ------------------------------------------------------------
   왜 필요한가:
     서버 파일 하나에 v11(문제 편집) · v12(답안) · v13(심사점수) 가
     한꺼번에 들어간다. 병합을 잘못하면 옛 기능이 통째로 밀려나가는데,
     Apps Script 의 default 분기는 모르는 액션을 {ok:true, mode:'ready'}
     로 돌려주기 때문에 **화면은 "✅ 저장했습니다" 만 띄우고 실제로는
     아무것도 안 된다.** 조용히 실패한다.

     특히 병합은 "두 파일을 이어붙이는" 형태로 실패하기 쉽다:
       · 같은 case 라벨이 두 번 (switch 에서 뒤쪽이 앞쪽을 덮어씀)
       · v12 답안 블록이 v13 쪽에서 통째로 빠짐
       · 심사 점수 저장이 withLock 밖에서 돌아 동시 쓰기 시 유실

   이 검사기는 **git diff** 로 새 서버 파일과 직전 릴리스(v12) 를 직접 비교한다.

   사용:
     node tools/verify-merge-integrity.js [--server <경로>] [--baseline <git-ref>]
   기본값: --server docs/apps-script-backend.js
           --baseline = 서버 파일 이력 중 마지막으로 v12 를 보고한 커밋(자동 탐색)
   종료코드 0 = 전부 통과 / 1 = 실패 있음
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = argv[i + 1];
  return (!v || v.startsWith('--')) ? true : v;
}
const SERVER = path.resolve(ROOT, String(arg('server', 'docs/apps-script-backend.js')));
const BASE_OVERRIDE = arg('baseline', null);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? ' — ' + detail : ''}`);
}
function section(t) { console.log('\n▶ ' + t); }

/* ---------- git 조작 ---------- */
function git(args, opts) {
  return execFileSync('git', args, Object.assign({ cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }, opts || {}));
}
function gitFail(args) {
  try { return git(args); } catch (e) { return null; }
}
/* 서버 파일 이력에서 마지막으로 v12 를 보고한 커밋을 찾는다.
   (v13 로 올라가면 이 탐색이 자동으로 v13 이전 릴리스로 물러난다) */
function findBaselineRef() {
  if (BASE_OVERRIDE) return String(BASE_OVERRIDE);
  const log = gitFail(['log', '--format=%H', '--', 'docs/apps-script-backend.js']);
  if (!log) return null;
  const commits = log.trim().split('\n').filter(Boolean);
  for (const c of commits) {
    const blob = gitFail(['show', c + ':docs/apps-script-backend.js']);
    if (blob && /version\s*:\s*'v12'/.test(blob)) return c;
  }
  return commits[0] || null;
}

const baseRef = findBaselineRef();
if (!baseRef) {
  console.log('  ❌ 기준 커밋을 찾을 수 없습니다 (git 이력 없음).');
  process.exit(1);
}
const baseSrc = git(['show', baseRef + ':docs/apps-script-backend.js']);
const newSrc = fs.readFileSync(SERVER, 'utf8');

console.log('='.repeat(64));
console.log('병합 무결성 검사');
console.log('  기준(직전 릴리스): ' + baseRef + ' · ' + (gitFail(['log', '-1', '--format=%s', baseRef]) || '').trim());
console.log('  검사 대상        : ' + path.relative(ROOT, SERVER));
console.log('='.repeat(64));

/* ============================================================
   1) v11-qedit 액션 보존
   ============================================================ */
section('1. v11-qedit (문제 편집) 액션 보존');
const V11 = ['saveQuestion', 'deleteQuestion', 'moveQuestion', 'listQuestions'];
for (const a of V11) {
  const inNew = new RegExp("case\\s+'" + a + "'\\s*:").test(newSrc);
  const inBase = new RegExp("case\\s+'" + a + "'\\s*:").test(baseSrc);
  check('v11 액션 ' + a + ' 존재', inNew, inBase ? '(기준에 있던 액션)' : '(기준에 없던 액션 — 신규여도 무방)');
}

/* ============================================================
   2) v12-answers 계약 보존 (답안 블록이 그대로인가)
   ============================================================ */
section('2. v12-answers (퀴즈 답안) 계약 보존');
/* 답안 블록 = "답안 공개(v12)" 주석 ~ 다음 주석 직전까지.
   공백·주석만 다른 편집은 통과시키고, 로직 변경은 잡아낸다. */
function extractAnswersBlock(src) {
  const a = src.indexOf('답안 공개(v12)');
  if (a < 0) return null;
  const b = src.indexOf('팀별 득표수는', a);
  return src.slice(a, b < 0 ? undefined : b);
}
function normalize(s) {
  if (s === null) return null;
  /* 주석·공백을 지워 "로직만" 비교한다 */
  return s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\s+/g, '')
    .trim();
}
const baseBlock = extractAnswersBlock(baseSrc);
const newBlock = extractAnswersBlock(newSrc);
check('답안 블록이 서버 파일에 존재', !!newBlock, newBlock ? '' : 'v12 답안 블록이 사라졌습니다');
if (baseBlock && newBlock) {
  const same = normalize(baseBlock) === normalize(newBlock);
  check('답안 블록 로직이 기준과 동일 (공백·주석 제외)', same,
    same ? '' : '로직이 바뀌었습니다 — diff를 확인하세요');
}
/* 공개 규칙 3요소: 마감 조건 · 현재 문제만 · ts 오름차순 */
check('공개 규칙: 퀴즈 마감 뒤에만 공개', /parts\[1\]\s*!==\s*'open'/.test(newSrc));
check('공개 규칙: 현재 출제 문제의 제출분만 (qid 일치)', /String\(mq\.qid\)\s*===\s*String\(q\.id\)/.test(newSrc));
check('공개 규칙: ts 오름차순 정렬', /\.sort\(function \(x, y\) \{ return x\.ts - y\.ts; \}\)/.test(newSrc));
check('공개 규칙: 항목 형식 {table, answer, ts}', /\{\s*table:\s*Number\(it\.table\),\s*answer:\s*a,\s*ts:\s*Number\(it\.ts\s*\|\|\s*0\)\s*\}/.test(newSrc));
check('getState 가 answers 를 내린다', /answers\s*:\s*answers/.test(newSrc));
check('받는 중(quiz_open)에는 빈 배열', /let\s+answers\s*=\s*\[\]/.test(newSrc));

/* ============================================================
   3) switch 중복 case 검사 (병합의 대표적 실패 모드)
   ============================================================ */
section('3. switch 중복 case (두 파일을 이어붙이면 생기는 함정)');
const caseNames = [];
const caseRe = /case\s+'([A-Za-z_][A-Za-z0-9_]*)'\s*:/g;
let cm;
while ((cm = caseRe.exec(newSrc)) !== null) caseNames.push(cm[1]);
const seen = new Map();
const dupes = [];
caseNames.forEach(n => {
  if (seen.has(n)) dupes.push(n); else seen.set(n, 1);
});
check('중복 case 없음', dupes.length === 0,
  dupes.length ? '중복: ' + [...new Set(dupes)].join(', ') + ' (뒤쪽이 앞쪽을 덮어씀)' : caseNames.length + '개 액션');

/* ============================================================
   4) v13 심사 점수 — 존재 + 잠금 안에서 저장되는가
   ============================================================ */
section('4. v13-judge (심사 점수 · 비중 · 결과 공개 · 우승자)');
const JUDGE_ACT = /(save|set)(Judge|judge)(Scores?|scores?)|saveScores|setScores|judgeScores|saveJudge|setJudge/i;
const judgeCases = caseNames.filter(n => JUDGE_ACT.test(n));
check('판정 점수 저장 액션 존재', judgeCases.length > 0,
  judgeCases.length ? judgeCases.join(', ') : '없음');

/* 해당 case 가 withLock 안에서 도는지 — 병합 시 가장 많이 깨지는 부분 */
const judgeCaseLine = newSrc.split('\n').find(l => judgeCases.some(n => l.includes("'" + n + "'")));
const inWithLock = !!(judgeCaseLine && /withLock\s*\(/.test(judgeCaseLine));
check('판정 점수 저장이 withLock 안에서 실행', inWithLock,
  judgeCaseLine ? (inWithLock ? judgeCaseLine.trim() : '락 밖: ' + judgeCaseLine.trim()) : '액션 없음');

/* 저장 함수 자체가 락을 잡는 경우도 허용 (withLock 으로 감싸지 않았지만 내부에서 LockService 사용) */
let internalLock = false;
if (judgeCases.length) {
  const fnName = judgeCases[0].replace(/^(save|set)/, m => m);
  const fnRe = new RegExp('function\\s+' + fnName + '\\s*\\([^)]*\\)\\s*\\{');
  const m = newRegExpSafe(fnRe, newSrc);
  if (m) {
    const body = newSrc.slice(m.index, m.index + 4000);
    internalLock = /LockService\.getScriptLock\(\)/.test(body) && /waitLock\(/.test(body);
  }
}
check('판정 점수 저장이 락 안에서 도는가 (withLock 또는 내부 LockService)', inWithLock || internalLock,
  inWithLock ? 'withLock 경로' : (internalLock ? '내부 LockService 경로' : '둘 다 아님 — 동시 쓰기 시 점수 유실 위험'));

/* 비중(%) · 결과 공개 · 우승자 */
check('비중(%) 개념 존재', /(weight|ratio|percent|비중)/i.test(newSrc));
/* 명칭은 팀이 자유롭게 지을 수 있다 — 공개/결과공개/노출 같은 계열을 폭넓게 잡는다 */
check('결과 공개 플래그 존재',
  /(publishResult|revealResult|showResult|resultPublicat|resultPublished|resultsPublished|published|revealed|isPublished|결과\s*공개)/i.test(newSrc));
check('우승자 계산 존재',
  /(winner|champion|firstPlace|topTeam|bestTeam|우승|1위)/i.test(newSrc));

/* 결과 공개 전에는 점수·우승자가 getState 에 없어야 한다.
   공개 플래그 이름을 먼저 알아낸 뒤, 그 플래그로 점수를 가드하는 코드가 있는지 본다.
   (플래그 이름은 팀이 정하므로 고정 문자열이 아니라 "공개 플래그와 점수가 같은 조건문에 함께 등장"하는지로 본다) */
section('5. 결과 공개 전 점수 비공개 규칙');
/* 공개 플래그 후보를 **전부** 모은다 — 하나만 골라서 보면 다른 이름으로 쓴 경우를 놓친다.
   (예: switch 에는 publishResult, 상태에는 resultsPublished 처럼 서로 다를 수 있다) */
const PUB_FLAG_WORDS = ['publishResult', 'revealResult', 'showResult', 'resultPublished', 'resultsPublished', 'isPublished', 'published', 'revealed'];
const flagTokens = [];
PUB_FLAG_WORDS.forEach(w => {
  const re = new RegExp('[A-Za-z_$][A-Za-z0-9_$]*', 'g');
  let m;
  while ((m = re.exec(newSrc)) !== null) {
    if (m[0].toLowerCase() === w.toLowerCase() && !flagTokens.includes(m[0])) flagTokens.push(m[0]);
  }
});
/* 점수/우승자 키워드 */
const SCORE_WORDS = '(judgeScores?|scores?|winner|champion|firstPlace|finalScores?|totalScores?)';
let guardOk = false, guardDetail = '가드 코드를 못 찾음 — 점수가 미리 노출될 수 있음';
if (flagTokens.length) {
  /* 플래그 토큰과 점수 키워드가 같은 줄 또는 가까운 조건문 안에 함께 등장하는지 */
  const lines = newSrc.split('\n');
  for (const tok of flagTokens) {
    const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    /* 같은 줄에 플래그와 점수가 함께 (예: judgeScores: js.published ? js.scores : null) */
    const sameLine = lines.some(l => new RegExp(esc).test(l) && new RegExp(SCORE_WORDS, 'i').test(l));
    /* 조건문 안에서 함께 (예: if (published) { ...winner... }) */
    const inGuard = new RegExp('if\\s*\\([^)]*' + esc + '[^)]*\\)\\s*\\{[^{}]{0,800}' + SCORE_WORDS, 'i').test(newSrc)
      || new RegExp(esc + '\\s*[?:&|]{1,2}[^;\\n]{0,160}' + SCORE_WORDS, 'i').test(newSrc)
      || new RegExp(SCORE_WORDS + '[^;\\n]{0,160}' + esc, 'i').test(newSrc);
    if (sameLine || inGuard) {
      guardOk = true;
      guardDetail = '공개 플래그(' + tok + ')로 점수/우승자를 가드';
      break;
    }
  }
}
check('결과 공개 플래그로 점수 노출을 가드하는 코드가 있음', guardOk, guardDetail);
console.log('  ℹ️  발견한 공개 플래그 토큰: ' + (flagTokens.length ? flagTokens.join(', ') : '(없음)'));

/* ============================================================
   6) 버전 표기
   ============================================================ */
section('6. 버전 표기');
const verM = newSrc.match(/version\s*:\s*'([^']+)'/);
const ver = verM ? verM[1] : '(없음)';
const baseVerM = baseSrc.match(/version\s*:\s*'([^']+)'/);
const baseVer = baseVerM ? baseVerM[1] : '(없음)';
console.log(`  ℹ️  기준 버전 표기: ${baseVer}  →  현재 버전 표기: ${ver}`);
check('버전 표기가 v12 보다 올라감', /^v1[3-9]/.test(ver), '현재=' + ver);

/* ============================================================
   종합
   ============================================================ */
const failed = results.filter(r => !r.ok);
console.log('\n' + '='.repeat(64));
console.log(`결과: ${results.length - failed.length}/${results.length} 통과`);
if (failed.length) {
  console.log('실패 항목:');
  failed.forEach(f => console.log('  ❌ ' + f.name));
}
console.log('='.repeat(64));
process.exit(failed.length ? 1 : 0);

/* ---------- 보조 ---------- */
function newRegExpSafe(re, s) {
  const m = re.exec(s);
  return m;
}
