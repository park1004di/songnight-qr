// ============================================================
// 2026 송년회 QR 시스템 백엔드 — 최종안 v8 (상태 미러 + 캐시)
// ★ 배포: Apps Script 전체 교체 → 저장 → 배포관리 → 연필 → 새 버전 → 배포
//
// v7 대비 무엇이 바뀌나 (목표: 투표/화면 반응 지연 제거)
//   v7 은 요청마다 시트를 읽었습니다.
//     · ensureSheets() → tablepw 시트 전체 읽기 (매 요청)
//     · getState()     → votes 시트 전체 읽기 + quiz 시트 전체 읽기
//     · vote()         → 중복 확인용 votes 시트 전체 읽기
//   게스트 폰 40대가 2~6초마다 getState 를 부르므로, 읽기 1회당 수 초가 걸렸고
//   (실측: getState 평균 3.0초, 최대 4.0초) 버튼이 눌린 것처럼 안 느껴졌습니다.
//
// v8 은 "쓰기 1회"만 시트에 하고, "읽기"는 스크립트 속성(PropertiesService) 미러에서
//   즉시 답합니다. 미러는 스크립트 속성 한 벌이라 읽기가 10ms 안팎으로 끝나고,
//   시트에는 사람이 확인할 수 있는 원본 기록이 그대로 남습니다.
//   · votes/quiz 집계는 쓰기(투표·정답 제출)할 때만 갱신 → 읽기 경로 시트 접근 0회
//   · tablepw 는 최초 1회만 시트에서 읽고 미러에 보관
//   · 첫 실행(또는 미러 비어 있음)에는 기존 시트 내용으로 미러를 자동 복원
//     → 배포 직후에도 이미 투표한 표가 사라지지 않습니다.
// ============================================================
const DEFAULT_PIN = '1226';
const MIRROR_VERSION = 'v8';

/* ---------- 응답 ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  const action = p.action || '';
  let body = {};
  if (p.d) { try { body = JSON.parse(decodeURIComponent(p.d)); } catch (x) {} }
  Object.assign(body, {
    table: p.table, team: p.team, qid: p.qid, answer: p.answer,
    pin: p.pin, mode: p.mode, open: p.open, q: p.q
  });
  try {
    switch (action) {
      case 'getState': return json(getState());
      case 'vote': return json(vote(body));
      case 'quizAnswer': return json(quizAnswer(body));
      case 'adminLogin': return json({ ok: String(body.pin) === String(getPinValue()) });
      case 'setMode': return json(setMode(body));
      case 'nextQuestion': return json(nextQuestion(body));
      case 'setTeams': return json(setTeams(body));
      case 'seedDemo': return json(seedDemo(body));
      case 'tableLogin': return json(tableLogin(body));
      case 'listTablePws': return json(listTablePws(body));
      case 'listQuestions': return json(listQuestions(body));
      case 'askQuestion': return json(askQuestion(body));
      case 'highlight': return json(highlightTeam(body));
      case 'version': return json({ ok: true, version: MIRROR_VERSION + '-mirror' });
      default: return json({ ok: true, mode: 'ready' });
    }
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}
function doPost(e) { return doGet(e); }
function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 스크립트 속성(캐시) ---------- */
function props() { return PropertiesService.getScriptProperties(); }
function propGet(k, def) { const v = props().getProperty(k); return v === null || v === undefined ? def : v; }
function propSet(k, v) { props().setProperty(k, v); }
function propJson(k, def) {
  try { const v = props().getProperty(k); return v ? JSON.parse(v) : def; }
  catch (x) { return def; }
}
function propSetJson(k, v) { props().setProperty(k, JSON.stringify(v)); }

/* ---------- 시트 ---------- */
function sh(n) {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(n);
  if (!s) s = ss.insertSheet(n);
  return s;
}

/* ---------- 상태(기존과 동일: 스크립트 속성 단일 JSON) ---------- */
function initStateProps() {
  if (propGet('SN_STATE')) return;
  propSet('SN_STATE', JSON.stringify({
    mode: 'idle_closed', question: '', pin: DEFAULT_PIN,
    teams: '1팀|2팀|3팀|4팀|5팀', songs: '||||', highlightTeam: ''
  }));
}
function stateMap() { return propJson('SN_STATE', {}); }
function setState(k, v) {
  const m = stateMap();
  m[String(k)] = v;
  propSet('SN_STATE', JSON.stringify(m));
}
function getPinValue() { return stateMap().pin || DEFAULT_PIN; }

/* ---------- 미러(votes / quiz / tablepw) ---------- */
/* 미러 구조
     SN_MIRROR_V = { v:'v8', tables:{ '<table>': <team> }, count:<n> }
     SN_MIRROR_Q = { v:'v8', qid:'<qid>', items:[ {table, answer, ts} ] }  // 제출순
     SN_MIRROR_PW = { v:'v8', pws:{ '<table>': '<pw>' } }                     // 표 비밀번호 */
function mirrorV() { return propJson('SN_MIRROR_V', { v: MIRROR_VERSION, tables: {}, count: 0 }); }
function mirrorQ() { return propJson('SN_MIRROR_Q', { v: MIRROR_VERSION, qid: '', items: [] }); }
function mirrorPw() { return propJson('SN_MIRROR_PW', { v: MIRROR_VERSION, pws: {} }); }

/* 시트 → 미러 복원 (최초 1회 / 미러가 비었을 때) */
function rebuildMirrorFromSheets() {
  const v = { v: MIRROR_VERSION, tables: {}, count: 0 };
  try {
    const rows = sh('votes').getDataRange().getValues().slice(1);
    rows.forEach(r => {
      const t = String(r[1]).trim();
      if (!t || v.tables[t] !== undefined) return;
      v.tables[t] = Number(r[2]);
    });
    v.count = Object.keys(v.tables).length;
  } catch (x) { /* 시트 없음 */ }
  propSetJson('SN_MIRROR_V', v);

  const q = { v: MIRROR_VERSION, qid: '', items: [] };
  try {
    const st = stateMap();
    const cur = st.question ? JSON.parse(st.question) : null;
    if (cur) {
      q.qid = String(cur.id);
      const rows = sh('quiz').getDataRange().getValues().slice(1)
        .filter(r => String(r[2]) === q.qid)
        .sort((a, b) => new Date(a[0]) - new Date(b[0]));
      q.items = rows.map(r => ({ table: String(r[1]), answer: r[3], ts: new Date(r[0]).getTime() }));
    }
  } catch (x) { /* 무시 */ }
  propSetJson('SN_MIRROR_Q', q);

  const pw = { v: MIRROR_VERSION, pws: {} };
  try {
    const rows = sh('tablepw').getDataRange().getValues().slice(1);
    rows.forEach(r => { const t = String(r[0]).trim(); if (t) pw.pws[t] = String(r[1]).trim(); });
  } catch (x) { /* 무시 */ }
  propSetJson('SN_MIRROR_PW', pw);
}

/* 최초 1회만 시트 초기화(헤더 생성/표 비밀번호 생성) — 그 뒤 요청마다 하지 않음 */
function ensureInit() {
  if (propGet('SN_INIT') === MIRROR_VERSION) return;
  initStateProps();
  ensureSheets();
  rebuildMirrorFromSheets();
  propSet('SN_INIT', MIRROR_VERSION);
}
function ensureSheets() {
  genTablePws();
  const v = sh('votes'); if (v.getLastRow() === 0) v.appendRow(['timestamp', 'table', 'team']);
  const q = sh('quiz'); if (q.getLastRow() === 0) q.appendRow(['timestamp', 'table', 'qid', 'answer']);
  const qs = sh('questions'); if (qs.getLastRow() === 0) qs.appendRow(['id', 'idx', 'type', 'text', 'options', 'answer', 'answerText']);
}
function genTablePws() {
  const ts = sh('tablepw'); if (ts.getLastRow() === 0) ts.appendRow(['table', 'pw']);
  const rows = ts.getDataRange().getValues().slice(1);
  const have = {}, used = {};
  rows.forEach(r => { have[String(r[0]).trim()] = 1; used[String(r[1]).trim()] = 1; });
  for (let n = 1; n <= 40; n++) {
    if (have[String(n)]) continue;
    let pw; do { pw = String(Math.floor(1000 + Math.random() * 9000)); } while (used[pw]);
    used[pw] = 1; ts.appendRow([n, pw]);
  }
}

/* ---------- 읽기 경로(시트 접근 없음) ---------- */
function getState() {
  ensureInit();
  const m = stateMap();
  const teams = String(m.teams || '1팀|2팀|3팀|4팀|5팀').split('|');
  const songs = String(m.songs || '||||').split('|');
  const v = mirrorV();
  const counts = teams.map(() => 0);
  Object.keys(v.tables || {}).forEach(t => {
    const team = Number(v.tables[t]);
    if (team >= 0 && team < counts.length) counts[team]++;
  });
  const raw = String(m.mode || 'idle_closed');
  const parts = raw.split('_');
  const q = m.question ? JSON.parse(m.question) : null;
  let ao = [];
  if (q) {
    const mq = mirrorQ();
    if (String(mq.qid) === String(q.id)) ao = (mq.items || []).map(it => Number(it.table));
  }
  return {
    ok: true, mode: parts[0] || 'idle', closed: parts[1] !== 'open', question: q,
    teams: teams.map((t, i) => ({ name: t, song: songs[i] || '' })),
    votes: counts, voteCount: Number(v.count || 0),
    answerOrder: ao, highlightTeam: String(m.highlightTeam || '')
  };
}

/* ---------- 쓰기 경로(중복 확인은 미러, 기록은 시트 + 미러) ---------- */
function vote(b) {
  ensureInit();
  const m = stateMap();
  if (String(m.mode) !== 'vote_open') return { ok: false, error: 'closed' };
  const table = String(b.table).trim();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const v = mirrorV();
    if (!v.tables) v.tables = {};
    if (v.tables[table] !== undefined) return { ok: false, error: 'already voted' };
    v.tables[table] = Number(b.team);
    v.count = Object.keys(v.tables).length;
    v.v = MIRROR_VERSION;
    propSetJson('SN_MIRROR_V', v);
  } finally { lock.releaseLock(); }
  /* 원본 기록은 시트에 남긴다(사람이 확인할 수 있는 기록) */
  try { sh('votes').appendRow([new Date(), b.table, b.team]); } catch (x) {}
  return { ok: true };
}
function quizAnswer(b) {
  ensureInit();
  const m = stateMap();
  if (String(m.mode) !== 'quiz_open') return { ok: false, error: 'closed' };
  const q = m.question ? JSON.parse(m.question) : null;
  if (!q || String(b.qid) !== String(q.id)) return { ok: false, error: 'stale question' };
  const table = String(b.table).trim();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const mq = mirrorQ();
    if (!mq.items) mq.items = [];
    if (String(mq.qid) !== String(q.id)) { mq.qid = String(q.id); mq.items = []; }
    if (mq.items.some(it => String(it.table) === table)) return { ok: false, error: 'already' };
    mq.items.push({ table: table, answer: b.answer, ts: Date.now() });
    mq.v = MIRROR_VERSION;
    propSetJson('SN_MIRROR_Q', mq);
  } finally { lock.releaseLock(); }
  try { sh('quiz').appendRow([new Date(), b.table, b.qid, b.answer]); } catch (x) {}
  return { ok: true };
}

/* ---------- 관리자 ---------- */
function setMode(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const ov = String(b.open).toLowerCase();
  const key = String(b.mode) + (ov === 'true' || ov === '1' || ov === 'yes' ? '_open' : '_closed');
  setState('mode', key);
  return { ok: true, mode: key };
}
function nextQuestion(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap(); if (String(m.mode) === 'vote_open') setState('returnMode', 'vote');
  const qs = sh('questions');
  if (qs.getLastRow() <= 1) return { ok: false, error: 'no questions' };
  const rows = qs.getDataRange().getValues().slice(1);
  const q = rows.find(r => String(r[0]) !== 'id');
  if (!q) return { ok: false, error: 'no more questions' };
  const question = { id: q[0], idx: q[1], type: q[2], text: q[3], options: String(q[4]).split('|'), answer: q[5], answerText: String(q[6] || q[5]) };
  setState('question', JSON.stringify(question));
  setState('mode', 'quiz_open');
  resetQuizMirror(question.id);
  return { ok: true, question };
}
function askQuestion(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const qs = sh('questions');
  const rows = qs.getDataRange().getValues().slice(1);
  const r = rows.find(x => String(x[0]) === String(b.qid));
  if (!r) return { ok: false, error: 'no question' };
  const question = { id: r[0], idx: r[1], type: r[2], text: r[3], options: String(r[4]).split('|'), answer: r[5], answerText: String(r[6] || r[5]) };
  setState('question', JSON.stringify(question));
  setState('mode', 'quiz_open');
  resetQuizMirror(question.id);
  return { ok: true, question };
}
function resetQuizMirror(qid) {
  propSetJson('SN_MIRROR_Q', { v: MIRROR_VERSION, qid: String(qid), items: [] });
}
function listQuestions(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const qs = sh('questions');
  if (qs.getLastRow() <= 1) return { ok: true, questions: [] };
  const rows = qs.getDataRange().getValues().slice(1);
  return {
    ok: true, questions: rows.filter(r => String(r[0]) !== 'id').map(r => ({
      id: r[0], idx: r[1], type: r[2], text: String(r[3]),
      options: String(r[4]).split('|'), answer: r[5], answerText: String(r[6] || r[5])
    }))
  };
}
function setTeams(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  setState('teams', b.teams); setState('songs', b.songs || '');
  return { ok: true };
}
function seedDemo(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  setState('teams', '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)');
  setState('songs', '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지');
  const qs = sh('questions');
  if (qs.getLastRow() > 1) qs.clear();
  qs.appendRow(['id', 'idx', 'type', 'text', 'options', 'answer', 'answerText']);
  const demo = [
    ['q1', 1, 'mc', '미얀마의 옛 수도가 아닌 것은?', '양곤|만달레이|바간|네피도', 3, '정답은 "양곤" — 옛 수도였던 양곤을 묻는 함정 문제였습니다.'],
    ['q2', 2, 'mc', '한국의 설날에 먹는 대표 음식은?', '떡국|김치찌개|삼계탕|팥죽', 0, '떡국 — 한 그릇 먹으면 나이 한 살 더 먹는다고 하죠!'],
    ['q3', 3, 'dt', '미얀마의 공용어로 "감사합니다"를 무엇이라고 하나요?', '', '체주팅바데', '체주팅바데 — 다 같이 한번 불러봅시다!'],
    ['q4', 4, 'mc', '미얀마 전통 인사 "밍갈라바"의 뜻은?', '안녕하세요|감사합니다|죄송합니다|잘자요', 0, '안녕하세요 — 아침·점심·저녁 모두 같은 말로 인사합니다.'],
    ['q5', 5, 'dt', '이번 송년회 노래자랑 대상 상품은 무엇인가요? (힌트: 새하얀 날개)', '', '대한항공 왕복 항공권', '대한항공 왕복 항공권 — 여러분의 표가 이 상품을 바꿉니다!'],
    ['q6', 6, 'dt', '한국과 미얀마의 시차는 몇 시간인가요? (미얀마가 늦음)', '', '2시간 30분', '2시간 30분 — 한국이 미얀마보다 2시간 30분 빠릅니다.'],
    ['q7', 7, 'mc', '한인회 송년회가 열리는 호텔 이름은?', '세던나|롯데호텔|챠트리움|인야호텔', 1, '롯데호텔 양곤 크리스탈볼룸입니다!']
  ];
  demo.forEach(r => qs.appendRow(r));
  const vs = sh('votes'); if (vs.getLastRow() > 1) vs.deleteRows(2, vs.getLastRow() - 1);
  const qa = sh('quiz'); if (qa.getLastRow() > 1) qa.deleteRows(2, qa.getLastRow() - 1);
  setState('mode', 'idle_closed'); setState('question', ''); setState('highlightTeam', '');
  /* 미러도 같이 초기화 */
  propSetJson('SN_MIRROR_V', { v: MIRROR_VERSION, tables: {}, count: 0 });
  propSetJson('SN_MIRROR_Q', { v: MIRROR_VERSION, qid: '', items: [] });
  return { ok: true, quizCount: demo.length };
}

/* ---------- 테이블 비밀번호 ---------- */
function tableLogin(b) {
  ensureInit();
  const t = String(b.table).trim();
  const pw = String(b.pw).trim();
  const m = mirrorPw();
  if (!m.pws) m.pws = {};
  if (m.pws[t] !== undefined) return { ok: m.pws[t] === pw };
  /* 미러에 없으면 시트에서 1회 확인 후 미러에 올린다 */
  try {
    const rows = sh('tablepw').getDataRange().getValues().slice(1);
    rows.forEach(r => { const k = String(r[0]).trim(); if (k && m.pws[k] === undefined) m.pws[k] = String(r[1]).trim(); });
  } catch (x) {}
  if (m.pws[t] !== undefined) {
    propSetJson('SN_MIRROR_PW', m);
    return { ok: m.pws[t] === pw };
  }
  if (/^\d{4}$/.test(pw)) {
    m.pws[t] = pw;
    propSetJson('SN_MIRROR_PW', m);
    try { sh('tablepw').appendRow([b.table, pw]); } catch (x) {}
    return { ok: true, first: true };
  }
  return { ok: false, error: 'invalid' };
}
function listTablePws(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = mirrorPw();
  if (!m.pws || !Object.keys(m.pws).length) {
    try {
      const rows = sh('tablepw').getDataRange().getValues().slice(1);
      m.pws = {}; rows.forEach(r => { const k = String(r[0]).trim(); if (k) m.pws[k] = String(r[1]).trim(); });
      propSetJson('SN_MIRROR_PW', m);
    } catch (x) {}
  }
  return {
    ok: true,
    pws: Object.keys(m.pws || {}).map(k => [Number(k), String(m.pws[k])]).sort((a, b) => a[0] - b[0])
  };
}
function highlightTeam(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  setState('highlightTeam', String(b.team || ''));
  return { ok: true, team: String(b.team || '') };
}
