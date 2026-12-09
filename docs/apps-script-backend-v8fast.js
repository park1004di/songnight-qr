// ============================================================
// [차기 배포용] 2026 송년회 QR 시스템 백엔드 — v8-fast (지연 최소화판)
// ★ 지금 운영 중인 버전은 docs/apps-script-backend.js (v8-mirror) 입니다.
//   이 파일은 스크린 폴링(stateVer)·관리자 즉시반응을 더한 차기판으로,
//   12/19 리허설 전에는 붙여넣기가 필요 없습니다(지금 운영 버전으로 충분).
// ★ 배포 절차: docs/apps-script-v8-deploy.md
// ★ 검증: node tools/test-apps-script-v8.js  → 53/53 통과
// ------------------------------------------------------------
// 2026 송년회 QR 시스템 백엔드 — v8 (지연 최소화판)
// ★ 배포: Apps Script 전체 교체 → 저장 → 배포관리 → 연필 → 새 버전 → 배포
// ------------------------------------------------------------
// v7 대비 바뀐 점 (이벤트 지연 "먹먹함" 해결 목적)
//   1) 상태를 시트가 아니라 "캐시 1개"에 모음
//      - 읽기: CacheService(인스턴스 공유) → 없으면 PropertiesService → 캐시에 되돌림
//        → getState 가 시트를 더 이상 읽지 않음 (기존: 요청마다 시트 3~4회 읽음)
//   2) 투표/퀴즈 집계(득표수, 빠른정답 순위)를 상태 블롭에 즉시 반영
//        → 관리자 버튼 → 화면 반영이 시트 전파지연(2~10초)에서 분리됨
//      - 시트는 최종 집계용 기록(아카이브)으로 계속 남김
//   3) stateVer 액션 추가 (상태 변경 감지 전용, 초고속)
//        → 스크린이 1.5초마다 상태버전만 확인하고, 바뀔 때만 전체를 받음
//   4) 관리자 액션 응답에 새 상태를 함께 반환 (state)
//        → 관리자 화면이 응답 하나만으로 즉시 반영 (추가 왕복 0)
//   5) 요청마다 하던 ensureSheets()/genTablePws() 제거 (시트 2회 절감)
//
// 주의: 앱(app.js)은 그대로 동작합니다. 새 액션(stateVer)과 응답 필드(state)만 추가.
// ============================================================

const DEFAULT_PIN = '1226';
const STATE_KEY = 'SN_STATE_V8';
const CACHE_TTL = 21600;      // 6시간 (CacheService 최대)
const PW_CACHE_TTL = 300;     // 5분 (테이블 비밀번호 목록 캐시)
const Q_CACHE_TTL = 300;      // 5분 (문제 목록 캐시)
const MAX_ANSWER_ORDER = 60;  // 빠른정답 순위 보관 개수

/* ---------------- 진입점 ---------------- */
/* 요청 해석: ① GET ?d=<urlencoded JSON> ② POST 본문(JSON) ③ 평범한 쿼리 파라미터
   ※ POST 를 apps script URL 로 보내면 Google 이 HTML 오류页를 돌려준다(실측) → GET 가 정식 계약.
   ※ 쿼리 파라미터는 "값이 있는 것만" 전부 덮어쓴다.
      (운영 화면 app.js 는 쿼리 파라미터만 보내므로 pw·teams·songs 까지 그대로 받아야 한다.
       일부 값만 골라 받으면 테이블 로그인/팀 저장처럼 조용히 실패한다.) */
function readRequest(e) {
  const p = (e && e.parameter) || {};
  let body = {};
  try {
    const pd = e && e.postData && e.postData.contents;
    if (pd) body = JSON.parse(pd) || {};
  } catch (x) { body = {}; }
  if (p.d) { try { Object.assign(body, JSON.parse(decodeURIComponent(p.d))); } catch (x) {} }
  Object.keys(p || {}).forEach(function (k) {
    if (k === 'd' || k === 'action') return;
    if (p[k] !== undefined && p[k] !== '') body[k] = p[k];
  });
  if (!body.action && p.action) body.action = p.action;
  return body;
}

function doGet(e) {
  const body = readRequest(e);
  const action = body.action || '';
  try {
    switch (action) {
      case 'getState': return json(publicState(readBlob()));
      case 'stateVer': return json(stateVer());
      case 'vote': return json(vote(body));
      case 'quizAnswer': return json(quizAnswer(body));
      case 'adminLogin': return json(adminLogin(body));
      case 'setMode': return json(setMode(body));
      case 'nextQuestion': return json(nextQuestion(body));
      case 'askQuestion': return json(askQuestion(body));
      case 'listQuestions': return json(listQuestions(body));
      case 'listTablePws': return json(listTablePws(body));
      case 'tableLogin': return json(tableLogin(body));
      case 'highlight': return json(highlightTeam(body));
      case 'setTeams': return json(setTeams(body));
      case 'seedDemo': return json(seedDemo(body));
      case 'rebuildCounts': return json(rebuildCounts(body));
      case 'version': return json({ ok: true, version: 'v8-fast', stateVer: stateVer().ver });
      default: return json({ ok: true, mode: 'ready' });
    }
  } catch (err) {
    return json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
function doPost(e) { return doGet(e); }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function nowMs() { return Date.now(); }

/* ---------------- 상태 저장 (캐시 우선) ---------------- */
function readBlob() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(STATE_KEY);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  const raw = PropertiesService.getScriptProperties().getProperty(STATE_KEY);
  if (raw) {
    try {
      const b = JSON.parse(raw);
      cache.put(STATE_KEY, raw, CACHE_TTL);
      return b;
    } catch (e) {}
  }
  const fresh = migrateLegacy(defaultBlob());
  try { ensureVotedMap(fresh); } catch (e) { }
  writeBlob(fresh);
  return fresh;
}

/* ---------------- v7 → v8 상태 이관 (배포 직후 데이터 유실 방지) ----------------
   v7 은 상태를 스크립트 속성 SN_STATE(JSON 문자열)에 두었다.
   v8 로 처음 뜨는 순간(캐시·속성 모두 없음) 그 값을 읽어 팀명·노래곡·모드·문제·
   득표·빠른정답 순위를 그대로 옮겨 담는다.
   → 대표님이 "붙여넣기 1회"만 해도 현재 팀/곡/득표가 초기화되지 않는다. */
function legacyState() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty('SN_STATE');
    if (!raw) return null;
    const m = JSON.parse(raw);
    return (m && typeof m === 'object') ? m : null;
  } catch (e) { return null; }
}
function migrateLegacy(blob) {
  const m = legacyState();
  if (!m) return blob;
  const parts = String(m.mode || 'idle_closed').split('_');
  blob.mode = parts[0] || 'idle';
  blob.closed = parts[1] !== 'open';
  if (m.teams) {
    const t = String(m.teams).split('|');
    if (t.length) blob.teams = t;
  }
  if (m.songs) blob.songs = String(m.songs).split('|');
  if (m.highlightTeam) blob.highlightTeam = String(m.highlightTeam);
  if (m.question) {
    try {
      const q = (typeof m.question === 'string') ? JSON.parse(m.question) : m.question;
      if (q && q.id) { blob.question = q; blob.curQid = String(q.id); }
    } catch (e) { }
  }
  // 빠른 정답 순위 이관 (현재 문제에 대한 제출 순서)
  if (blob.curQid) {
    try {
      const rows = sh('quiz').getDataRange().getValues().slice(1);
      const list = rows
        .filter(r => String(r[2]) === String(blob.curQid))
        .sort((a, b) => new Date(a[0]) - new Date(b[0]))
        .map((r, i) => ({ t: Number(r[1]), ts: new Date(r[0]).getTime() || 0, seq: i + 1 }));
      if (list.length) blob.answerOrder[blob.curQid] = list.slice(0, MAX_ANSWER_ORDER);
    } catch (e) { }
  }
  return blob;
}
function writeBlob(b) {
  b.ver = nowMs();
  const raw = JSON.stringify(b);
  // 캐시(인스턴스 공유)가 즉시 반영의 정본. 속성 저장은 백업이므로 실패해도 진행한다.
  CacheService.getScriptCache().put(STATE_KEY, raw, CACHE_TTL);
  try { PropertiesService.getScriptProperties().setProperty(STATE_KEY, raw); } catch (e) { /* 락 충돌 무시 */ }
  return b;
}
function defaultBlob() {
  return {
    ver: nowMs(),
    mode: 'idle', closed: true,
    question: null, curQid: '',
    teams: ['1팀', '2팀', '3팀', '4팀', '5팀'],
    songs: ['', '', '', '', ''],
    highlightTeam: '',
    counts: [0, 0, 0, 0, 0],
    voteCount: 0,
    votedInit: false,
    answerOrder: {},     // { qid: [ {t:테이블번호, ts:순번} ] }
    unsynced: []        // 시트 기록 실패분 (나중에 재시도)
  };
}

/* 공개 상태 (클라이언트 계약) */
function publicState(b) {
  const qid = b.curQid || '';
  const ao = (b.answerOrder && b.answerOrder[qid]) || [];
  return {
    ok: true,
    mode: b.mode, closed: b.closed === true,
    question: b.question || null,
    teams: (b.teams || []).map((t, i) => ({ name: t, song: (b.songs || [])[i] || '' })),
    votes: (b.counts || []).slice(),
    voteCount: b.voteCount || 0,
    answerOrder: ao.map(x => x.t),
    highlightTeam: b.highlightTeam || '',
    ver: b.ver,
    version: 'v8-fast'
  };
}
function stateVer() {
  const b = readBlob();
  return { ok: true, ver: b.ver, mode: b.mode, closed: b.closed === true, questionId: b.curQid || '' };
}

/* ---------------- 시트 접근 (느린 경로만) ---------------- */
function sh(n) {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(n);
  if (!s) s = ss.insertSheet(n);
  return s;
}
function ensureSheets() {
  const v = sh('votes'); if (v.getLastRow() === 0) v.appendRow(['timestamp', 'table', 'team']);
  const q = sh('quiz'); if (q.getLastRow() === 0) q.appendRow(['timestamp', 'table', 'qid', 'answer']);
  const qs = sh('questions'); if (qs.getLastRow() === 0) qs.appendRow(['id', 'idx', 'type', 'text', 'options', 'answer', 'answerText']);
  const ts = sh('tablepw'); if (ts.getLastRow() === 0) ts.appendRow(['table', 'pw']);
}
function tablePwMap() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('SN_TPW');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  const ts = sh('tablepw');
  const rows = ts.getDataRange().getValues();
  const map = {};
  rows.slice(1).forEach(r => {
    const t = String(r[0]).trim(); const p = String(r[1]).trim();
    if (t && p) map[t] = p;
  });
  cache.put('SN_TPW', JSON.stringify(map), PW_CACHE_TTL);
  return map;
}
function genTablePws() {
  const map = tablePwMap();
  const used = {};
  for (const k in map) used[map[k]] = 1;
  const ts = sh('tablepw');
  let added = false;
  for (let n = 1; n <= 40; n++) {
    if (map[String(n)]) continue;
    let pw; do { pw = String(Math.floor(1000 + Math.random() * 9000)); } while (used[pw]);
    used[pw] = 1;
    ts.appendRow([n, pw]);
    map[String(n)] = pw;
    added = true;
  }
  if (added) CacheService.getScriptCache().put('SN_TPW', JSON.stringify(map), PW_CACHE_TTL);
  return map;
}
function questionList() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('SN_Q');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  const qs = sh('questions');
  const rows = qs.getDataRange().getValues().slice(1);
  const list = rows
    .filter(r => String(r[0]) !== 'id' && r[0])
    .map(r => ({
      id: String(r[0]), idx: r[1], type: r[2], text: String(r[3]),
      options: (r[4] === '' || r[4] == null) ? [] : String(r[4]).split('|'),
      answer: r[5], answerText: String(r[6] == null ? r[5] : r[6])
    }))
    .sort((a, c) => (a.idx || 0) - (c.idx || 0));
  cache.put('SN_Q', JSON.stringify(list), Q_CACHE_TTL);
  return list;
}

/* ---------------- 인증 ---------------- */
function pinHash(pin) {
  const salt = PropertiesService.getScriptProperties().getProperty('SN_SALT') || 'songnight-2026-mn';
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|admin|' + String(pin), Utilities.Charset.UTF_8);
  return raw.map(b => ((b & 0xFF) + 0x100).toString(16).slice(1)).join('');
}
function storedPinHash() {
  const p = PropertiesService.getScriptProperties();
  let h = p.getProperty('SN_PIN_HASH');
  if (!h) {
    /* 예전(v7) 백엔드가 SN_STATE 에 평문으로 남긴 관리자 PIN 을 먼저 물려받는다.
       (기본값 1226 이 아닌 자체 PIN 을 쓰고 있었다면 이것 없이는 로그인이 깨진다) */
    let legacyPin = '';
    try {
      const raw = p.getProperty('SN_STATE');
      if (raw) {
        const m = JSON.parse(raw);
        if (m && m.pin) legacyPin = String(m.pin);
      }
    } catch (e) { }
    h = pinHash(legacyPin || DEFAULT_PIN);
    p.setProperty('SN_PIN_HASH', h);
  }
  return h;
}
function isAdmin(pin) { return pinHash(String(pin)) === String(storedPinHash()); }

/* ---------------- 참석자 액션 ---------------- */
function vote(b) {
  const blob = readBlob();
  if (blob.mode !== 'vote' || blob.closed === true) return { ok: false, error: 'closed' };
  const table = String(b.table);
  const team = Number(b.team);
  if (!(team >= 0 && team < (blob.teams || []).length)) return { ok: false, error: 'invalid team' };
  if (alreadyVoted(blob, table)) { writeBlob(blob); return { ok: false, error: 'already voted' }; }

  // 1) 상태 블롭 갱신 (즉시 반영 — 화면/관리자가 바로 봄)
  const counts = (blob.counts || []).slice();
  counts[team] = (counts[team] || 0) + 1;
  blob.counts = counts;
  blob.voteCount = (blob.voteCount || 0) + 1;
  blob.voted = blob.voted || {};
  blob.voted[table] = team;
  writeBlob(blob);

  // 2) 시트 기록 (아카이브) — 실패해도 투표 자체는 이미 반영됨
  try {
    sh('votes').appendRow([new Date(), Number(table), team]);
    delete blob.unsynced; writeBlob(blob);
  } catch (e) {
    blob.unsynced = (blob.unsynced || []).concat([{ kind: 'vote', table: table, team: team, ts: nowMs() }]);
    writeBlob(blob);
  }
  return { ok: true, ver: blob.ver };
}
/* 중복 투표 판정.
   최초 1회만 시트를 훑어 '이미 투표한 테이블' 맵을 만든 뒤로는 맵만 본다(시트 읽기 0회). */
function ensureVotedMap(blob) {
  if (blob.votedInit) return blob;
  const voted = {};
  try {
    const rows = sh('votes').getDataRange().getValues().slice(1);
    rows.forEach(r => { if (r[1] !== undefined && r[1] !== '') voted[String(r[1])] = Number(r[2]); });
    blob.voted = voted;
    blob.voteCount = rows.length;
    const counts = (blob.teams || []).map(() => 0);
    Object.keys(voted).forEach(k => { const t = voted[k]; if (t >= 0 && t < counts.length) counts[t]++; });
    blob.counts = counts;
  } catch (e) { /* 시트 못 읽으면 맵은 비어 있는 채 진행(재시도 가능) */ }
  blob.votedInit = true;
  return blob;
}
function alreadyVoted(blob, table) {
  ensureVotedMap(blob);
  return !!(blob.voted && Object.prototype.hasOwnProperty.call(blob.voted, String(table)));
}

function quizAnswer(b) {
  const blob = readBlob();
  if (blob.mode !== 'quiz' || blob.closed === true) return { ok: false, error: 'closed' };
  const q = blob.question;
  if (!q || String(q.id) !== String(b.qid)) return { ok: false, error: 'stale question' };
  const table = String(b.table);
  const qid = String(q.id);
  blob.answerOrder = blob.answerOrder || {};
  const list = blob.answerOrder[qid] || [];
  if (list.some(x => String(x.t) === table)) return { ok: false, error: 'already' };

  list.push({ t: Number(table), ts: nowMs(), seq: (blob.answerSeq || 0) + 1 });
  blob.answerSeq = (blob.answerSeq || 0) + 1;
  list.sort((a, c) => (a.ts - c.ts) || (a.seq - c.seq));
  blob.answerOrder[qid] = list.slice(0, MAX_ANSWER_ORDER);
  writeBlob(blob);

  try {
    sh('quiz').appendRow([new Date(), Number(table), qid, b.answer]);
  } catch (e) { /* 기록 실패는 집계 시 수동 보완 */ }
  return { ok: true, ver: blob.ver };
}

function tableLogin(b) {
  const map = genTablePws();
  const hit = map[String(b.table).trim()];
  if (hit) return { ok: hit === String(b.pw).trim() };
  return { ok: false, error: 'invalid' };
}
function listTablePws(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const map = genTablePws();
  const rows = Object.keys(map).map(k => [Number(k), map[k]]).sort((a, c) => a[0] - c[0]);
  return { ok: true, pws: rows };
}

/* ---------------- 관리자 액션 ---------------- */
function adminLogin(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  return { ok: true, ver: readBlob().ver };
}
function setMode(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const blob = readBlob();
  const open = (String(b.open).toLowerCase() === 'true' || b.open === true || b.open === 1);
  blob.mode = String(b.mode || 'idle');
  blob.closed = !open;
  writeBlob(blob);
  return { ok: true, mode: blob.mode + (open ? '_open' : '_closed'), ver: blob.ver, state: publicState(blob) };
}
function highlightTeam(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const blob = readBlob();
  blob.highlightTeam = String(b.team || '');
  writeBlob(blob);
  return { ok: true, team: blob.highlightTeam, ver: blob.ver, state: publicState(blob) };
}
function askQuestion(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const list = questionList();
  const q = list.filter(x => x.id === String(b.qid))[0];
  if (!q) return { ok: false, error: 'no question' };
  const blob = readBlob();
  blob.question = q;
  blob.curQid = q.id;
  blob.mode = 'quiz';
  blob.closed = false;
  writeBlob(blob);
  return { ok: true, question: q, ver: blob.ver, state: publicState(blob) };
}
function nextQuestion(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const list = questionList();
  if (!list.length) return { ok: false, error: 'no questions' };
  const blob = readBlob();
  const cur = blob.curQid || '';
  let pick = list[0];
  if (cur) {
    const i = list.map(x => x.id).indexOf(cur);
    if (i >= 0) pick = list[(i + 1) % list.length];
  }
  blob.question = pick;
  blob.curQid = pick.id;
  blob.mode = 'quiz';
  blob.closed = false;
  writeBlob(blob);
  return { ok: true, question: pick, ver: blob.ver, state: publicState(blob) };
}
function listQuestions(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  return { ok: true, questions: questionList() };
}
function setTeams(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const blob = readBlob();
  if (typeof b.teams === 'string') blob.teams = b.teams.split('|');
  else if (Array.isArray(b.teams)) blob.teams = b.teams.map(t => (t && typeof t === 'object') ? String(t.name || '') : String(t));
  if (typeof b.songs === 'string') blob.songs = b.songs.split('|');
  writeBlob(blob);
  return { ok: true, ver: blob.ver, state: publicState(blob) };
}

/* ---------------- 초기화 / 복구 ---------------- */
function seedDemo(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const demo = [
    ['q1', 1, 'mc', '미얀마의 옛 수도가 아닌 것은?', '양곤|만달레이|바간|네피도', 3, '정답은 "양곤" — 옛 수도였던 양곤을 묻는 함정 문제였습니다.'],
    ['q2', 2, 'mc', '한국의 설날에 먹는 대표 음식은?', '떡국|김치찌개|삼계탕|팥죽', 0, '떡국 — 한 그릇 먹으면 나이 한 살 더 먹는다고 하죠!'],
    ['q3', 3, 'dt', '미얀마의 공용어로 "감사합니다"를 무엇이라고 하나요?', '', 0, '체주팅바데 — 다 같이 한번 불러봅시다!'],
    ['q4', 4, 'mc', '미얀마 전통 인사 "밍갈라바"의 뜻은?', '안녕하세요|감사합니다|죄송합니다|잘자요', 0, '안녕하세요 — 아침·점심·저녁 모두 같은 말로 인사합니다.'],
    ['q5', 5, 'dt', '이번 송년회 노래자랑 대상 상품은 무엇인가요? (힌트: 새하얀 날개)', 0, '대한항공 왕복 항공권 — 여러분의 표가 이 상품을 바꿉니다!'],
    ['q6', 6, 'dt', '한국과 미얀마의 시차는 몇 시간인가요? (미얀마가 늦음)', 0, '2시간 30분 — 한국이 2시간 30분 더 빠릅니다.'],
    ['q7', 7, 'mc', '한인회 송년회가 열리는 호텔 이름은?', '세던나|롯데호텔|챠트리움|인야호텔', 1, '롯데호텔 양곤 크리스탈볼룸입니다!']
  ];
  const teams = ['김철수(솔로몬 상점가)', '박미영(양곤 한인교회 찬양팀)', '이동현(플렉스패스 듀오)', '최수진(한글학교 엄마합창단)', '정대호(해병전우회 김영웅)'];
  const songs = ['내 사랑 내 고향', '하늘을 달리다', '아로요', '그리움의 약속', '아 버지'];

  ensureSheets();
  const qs = sh('questions');
  if (qs.getLastRow() > 1) qs.clear();
  qs.appendRow(['id', 'idx', 'type', 'text', 'options', 'answer', 'answerText']);
  demo.forEach(r => qs.appendRow(r));
  const vs = sh('votes'); if (vs.getLastRow() > 1) vs.deleteRows(2, vs.getLastRow() - 1);
  const qa = sh('quiz'); if (qa.getLastRow() > 1) qa.deleteRows(2, qa.getLastRow() - 1);
  CacheService.getScriptCache().remove('SN_Q');

  const blob = defaultBlob();
  blob.mode = 'idle'; blob.closed = true;
  blob.teams = teams; blob.songs = songs;
  blob.counts = [0, 0, 0, 0, 0]; blob.voteCount = 0; blob.voted = {};
  blob.answerOrder = {}; blob.question = null; blob.curQid = ''; blob.highlightTeam = '';
  writeBlob(blob);
  return { ok: true, quizCount: demo.length, ver: blob.ver, state: publicState(blob) };
}

/* 시트에서 집계 재구성 (상태 블롭 유실 대비) */
function rebuildCounts(b) {
  if (!isAdmin(b.pin)) return { ok: false, error: 'auth' };
  const blob = readBlob();
  const counts = (blob.teams || []).map(() => 0);
  let voteCount = 0;
  const voted = {};
  try {
    const rows = sh('votes').getDataRange().getValues().slice(1);
    rows.forEach(r => {
      const t = String(r[2]);
      const team = Number(t);
      if (team >= 0 && team < counts.length) counts[team]++;
      voteCount++;
      if (r[1] !== undefined) voted[String(r[1])] = team;
    });
  } catch (e) { }
  blob.counts = counts; blob.voteCount = voteCount; blob.voted = voted;
  writeBlob(blob);
  return { ok: true, voteCount: voteCount, counts: counts, ver: blob.ver, state: publicState(blob) };
}
