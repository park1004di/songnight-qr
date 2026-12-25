// ============================================================
// 2026 송년회 QR 시스템 백엔드 — 표기 v16-reveal
//   v16-reveal = v15-score + 결과 공개 개편(v15-reveal) + 후원자 영상(엔딩 크레딧, v16-credits)
//     ★ 점수 비노출: result / winner 모드의 getState 응답에 점수 필드가 아예 없다.
//       final 항목에는 순위(rank)·팀명(team)·노래(song)만 남고,
//       투표점수·심사점수·합계(avg·voters·votePts·judge·judgePts·total)와 weights(비율)는 필드째 삭제.
//       view.votes(팀별 평균)도 결과·우승자 모드에서 항상 빈 배열이다.
//       → 프런트에서 가리는 것이 아니라 '서버 응답에 없는 것'이 원칙(받는 중 정답 비공개와 같은 방식).
//     ★ 낮은 순위부터 한 순위씩 공개: 서버 상태에 revealStep(0~팀수)이 생긴다.
//       관리자가 '결과 공개'하면 내부 순위 계산까지만 하고 화면엔 아무것도 안 뜬다(공개 0단계).
//       '다음 순위 공개'를 누를 때마다 낮은 순위부터(팀수−2 단계 = 3위까지) 한 단계씩 공개된다.
//       화면에는 공개된 순위만 누적 표시되고, 미공개 팀·순위는 응답에도 없다.
//       공개가 끝나면 targetReady=true → '대상 발표' 버튼이 살아서 1위(대상) 화면으로 넘어간다.
//     ★ 내부 서류는 그대로: 최종 점수는 서버 내부 계산(getJudge 미리보기·exportFinal 스냅숏)과
//       구글시트 '2026 송년회 노래자랑 점수집계' 의 '최종집계' 탭에 남는다.
//       스크린·참가자 폰 응답에는 절대 내려가지 않는다.
//     ★ 후원자 영상(엔딩 크레딧, v16-credits):
//       setCredits (관리자 PIN, 락) — heading(제목)·title(소제목)·credits(명단 원문, 한 줄 한 분)·end(마지막 인사)·speed(slow|normal|fast) 저장.
//         원문은 그대로 SN_CREDITS 속성에 보관(관리자가 다시 열면 그대로 보임). 번호·'이름 - 내용' 해석은 서버가 한다(parseCredits).
//         옛 이름(subtitle·list·closing)도 받는다. 명단은 seedDemo(초기화)로 지워지지 않는다.
//       getCredits (관리자 PIN) — 저장한 원문(없으면 기본 29곳).
//       setMode mode:'credits' + loop(true=반복, false=마무리 1회 후 마지막 인사에서 정지) → 시작 시각 startedAt(ms) 기록.
//       getState 는 mode 가 credits 일 때만 credits:{heading,title,items:[{name,detail}],end,loop,speed,startedAt} 를 내려 준다.
//         스크린은 startedAt 기준으로 위치를 계산해 여러 스크린이 같은 곳을 보여 주고, 폴링으로 다시 받아도 처음부터 다시 시작하지 않는다.
//   v15-score = v14 + 가왕전 투표를 '테이블당 1팀 1표'에서 '팀마다 1~10점'으로 변경
//     vote 는 scores:[s1..sN] (정수 1~10, 팀 수와 같은 길이, 모든 팀 필수)만 받는다.
//       옛 형식(team 하나)은 거부(error 'old format') — 옛 화면이 남아 있으면 표가 섞이지 않게.
//       테이블당 1회(수정 불가) 규칙은 그대로. 미러 tables[table] = [s1..sN], votes 시트 = timestamp, table, "s1|s2|.."
//     집계: 팀별 평균 = 그 팀 점수 합 ÷ 점수를 낸 테이블 수 (소수 둘째 자리)
//     최종점수 = 투표점수(평균 ÷ 10 × 투표 비율, 10점 만점 대비) + 심사점수(심사 ÷ 100 × 심사 비율)
//     getState 는 voteKind:'score10' 를 내려 새 화면이 서버 버전을 알아본다.
//       결과 공개(result/winner) 전에는 평균·점수 비공개(투표한 테이블 번호만) — 기존 원칙 그대로.
//   v14: 퀴즈 받는 중(quiz_open)에는 정답(answer·answerText)을 내려주지 않는다.
//   v13 = v12(답안 공개) + v11-qedit(문제 편집) + 심사위원 점수 합산·우승자 화면
//   v13 추가: 심사위원 점수 + 투표 합산 최종 결과, 우승자 화면
//     setJudgeScores (관리자 PIN, 락) — 팀 순서대로 심사 점수(0~100, 빈 칸 허용)·투표 비율(0~100, 심사 비율=100-투표)·부상 문구 저장
//     getJudge (관리자 PIN) — 저장된 값 + 투표 마감 뒤에만 미리 계산 순위(관리자 화면 전용)
//     getState 는 mode 가 result / winner 일 때만 final(순위표)·weights·prize 를 내려 준다 (그 전엔 점수 비공개)
//     (v13 당시) 최종점수 = 투표점수(득표 ÷ 최다 득표 × 투표 비율) + 심사점수 — v15 에서 평균 점수 기준으로 바뀜
//     동점이면 심사점수 높은 팀 우선, 그래도 같으면 공동 순위. 소수 첫째 자리.
//   v12: 퀴즈 마감(정답 공개) 뒤에 getState 가 tables별 답안(answers)을 내려준다.
//     [{table: 3, answer: "양곤", ts: 1765...}] — 현재 출제된 문제의 제출분만, ts 오름차순.
//     ★ 받는 중(quiz_open)에는 항상 빈 배열이다. getState 는 누구나 볼 수 있어서
//       답을 받는 중에 내려주면 다른 테이블 답을 보고 베낄 수 있다.
//     객관식 answer 는 보기 번호(0부터) 숫자, 주관식은 글자 그대로.
//   v11-qedit: 관리자 화면에서 퀴즈 문제 추가·수정·삭제·순서 변경
//     saveQuestion / deleteQuestion / moveQuestion (관리자 PIN, 락 안에서 questions 시트 다시 쓰기)
//     GET 주소 길이 한계(실측 약 12KB) 때문에 전체 목록이 아니라 문제 1개씩 보낸다.
//     최대 50문제, 지금 출제 중인 문제를 지우거나 고쳐도 진행 중인 상태(question)는 그대로 둔다.
// ------------------------------------------------------------
// 이전 설명: — 최종안 v9 (캐시 1개 + 속성 1회 일괄 읽기)
// ★ 배포: Apps Script 전체 교체 → 저장 → 배포관리 → 연필 → 새 버전 → 배포
//
// v9 (v8 대비)
//   이벤트 현장에서 40대 폰이 2~6초마다 getState 를 부르므로,
//   스크립트 속성 읽기(하루 50,000회 할당량)를 아껴야 합니다.
//   v8 은 getState 1회당 속성을 3~4회 읽었습니다(SN_INIT·SN_STATE·SN_MIRROR_V·SN_MIRROR_Q).
//
//   1) getState 는 CacheService 의 'SN_VIEW' 한 항목만 읽고 바로 반환합니다.
//      캐시가 없으면 속성에서 만든 뒤 캐시에 넣습니다(만료 5분).
//      → 캐시가 살아 있는 동안 속성 읽기 0회.
//   2) 상태를 바꾸는 모든 쓰기(vote·quizAnswer·setMode·nextQuestion·askQuestion·
//      setTeams·highlight·seedDemo)는 속성 갱신 직후 SN_VIEW 를 다시 만듭니다.
//      → 캐시가 낡은 값을 내보내지 않습니다(투표 직후 바로 보임).
//      vote·quizAnswer 는 이미 잡고 있는 락 안에서 처리합니다.
//   3) 속성이 꼭 필요한 경로는 getProperties() 한 번으로 모읍니다.
//      ensureInit 의 SN_INIT 확인도 캐시를 먼저 봅니다.
// ============================================================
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
/* 배포 확인 문자열 — 붙여넣기 후 ?action=version 으로 확인한다.
   v15-score(팀별 1~10점 채점) 와 구분되도록 'v15-reveal' 로 적는다. */
const VERSION = 'v21-table44';

/* ---------- 응답 ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  const action = p.action || '';
  let body = {};
  /* e.parameter 는 이미 한 번 풀린 값이다. 그대로 먼저 읽고, 안 되면(이중 인코딩) 한 번 더 푼다.
     — 문제 글에 "50%" 같은 % 가 있으면 decodeURIComponent 가 오류를 내기 때문 */
  if (p.d) { try { body = JSON.parse(p.d); } catch (x) { try { body = JSON.parse(decodeURIComponent(p.d)); } catch (y) {} } }
  /* 값이 있는 쿼리 파라미터는 전부 받는다.
     - pw·teams·songs 처럼 d= 에만 들어가는 값이 있어도 그대로 전달되게 한다.
     - 값이 없는(undefined) 파라미터로 본문 값을 지우지 않는다. */
  Object.keys(p || {}).forEach(function (k) {
    if (k === 'd' || k === 'action') return;
    if (p[k] !== undefined && p[k] !== '') body[k] = p[k];
  });
  try {
    switch (action) {
      case 'getState': return json(getState());
      case 'vote': return json(vote(body));
      case 'quizAnswer': return json(quizAnswer(body));
      case 'adminLogin': return json({ ok: String(body.pin) === String(getPinValue()) });
      case 'setMode': return json(withLock(() => setMode(body)));
      case 'nextQuestion': return json(withLock(() => nextQuestion(body)));
      case 'setTeams': return json(withLock(() => setTeams(body)));
      case 'seedDemo': return json(withLock(() => seedDemo(body)));
      case 'tableLogin': return json(tableLogin(body));
      case 'clearJoined': return json(withLock(() => clearJoined(body)));        // v18: QR 입장 기록 지우기(관리자)
      case 'listTablePws': return json(listTablePws(body));
      case 'listQuestions': return json(listQuestions(body));
      case 'askQuestion': return json(withLock(() => askQuestion(body)));
      case 'highlight': return json(withLock(() => highlightTeam(body)));
      case 'saveQuestion': return json(withLock(() => saveQuestion(body)));     // 문제 1개 추가·수정
      case 'deleteQuestion': return json(withLock(() => deleteQuestion(body))); // 문제 1개 삭제
      case 'moveQuestion': return json(withLock(() => moveQuestion(body)));     // 문제 순서 한 칸 이동
      case 'setJudgeScores': return json(withLock(() => setJudgeScores(body))); // 심사 점수·비율·부상 저장
      case 'getJudge': return json(getJudge(body));                              // 관리자 전용 조회·미리 계산
      case 'revealNext': return json(withLock(() => revealNext(body)));          // 다음 순위 공개(낮은 순위부터 한 단계씩)
      case 'revealReset': return json(withLock(() => revealReset(body)));        // 공개 처음부터(관리자 전용)
      case 'exportFinal': return json(withLock(() => exportFinal(body)));        // 결과 스냅숏 저장(관리자 전용·점수 포함 서류)
      case 'setGuests': return json(withLock(() => setGuests(body)));            // 초청 공연(단체·곡) 목록 저장
      case 'setPrizes': return json(withLock(() => setPrizes(body)));
      case 'setTicketRange': return json(withLock(() => setTicketRange(body)));            // 행운권 경품 목록 저장
      case 'setTickets': return json(withLock(() => setTickets(body)));          // 행운권 번호 풀 저장
      case 'drawPrize': return json(withLock(() => drawPrize(body)));            // 경품당첨 번호 추첨(무작위)
      case 'setPrizeWinner': return json(withLock(() => setPrizeWinner(body)));  // 경품당첨 번호 직접 입력
      case 'setTablePw': return json(withLock(() => setTablePw(body)));            // 표 비밀번호 지정·수정(관리자)
      case 'setCredits': return json(withLock(() => setCredits(body)));          // 후원자 영상(엔딩 크레딧) 목록 저장
      case 'getCredits': return json(getCredits(body));                          // 관리자 전용: 저장한 원문
      case 'version': return json(versionInfo());   // 배포 확인용 표기
      case 'selftest': return json(selftest(body)); // 배포 직후 1회 점검(데이터 무변경)
      default: return json({ ok: true, mode: 'ready' });
    }
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}
function doPost(e) { return doGet(e); }

/* ---------- 점수 키 찾기(자체 점검용) ----------
   응답 어디에든 점수 필드가 남아 있으면 찾는다. reveal.*(공개 단계 카운트)는 점수가 아니므로 제외. */
const SCORE_KEYS = ['avg', 'voters', 'votePts', 'judge', 'judgePts', 'total', 'weights'];
function scoreKeysDeep(o, path, out) {
  out = out || []; path = path || '';
  if (o === null || typeof o !== 'object') return out;
  if (Array.isArray(o)) { o.forEach(function (x, i) { scoreKeysDeep(x, path + '[' + i + ']', out); }); return out; }
  Object.keys(o).forEach(function (k) {
    const p = path ? path + '.' + k : k;
    if (p.indexOf('reveal.') !== 0 && SCORE_KEYS.indexOf(k) >= 0) out.push(p);
    scoreKeysDeep(o[k], p, out);
  });
  return out;
}

/* ---------- 버전 확인 / 자체 점검 ----------
   대표님이 "붙여넣기 → 새 버전 → 배포" 한 뒤 주소 한 번만 열면
   새 버전이 실제로 떠 있는지, 시트·상태·비밀번호가 다 읽히는지,
   지금 얼마나 느린지가 한 번에 보인다. selftest 는 데이터를 바꾸지 않는다. */
function versionInfo() {
  let deployedAt = null;
  try {
    deployedAt = props().getProperty('SN_DEPLOYED_AT');
    if (!deployedAt) { deployedAt = String(Date.now()); props().setProperty('SN_DEPLOYED_AT', deployedAt); }
  } catch (x) { }
  return { ok: true, version: VERSION, deployedAt: deployedAt };
}
function selftest(b) {
  const checks = [];
  try { ensureInit(); } catch (x) { }   /* 초기화(시트 머리글·빈 상태)만 — 데이터 변경 아님 */
  function chk(name, fn) {
    try {
      const r = fn();
      checks.push({ name: name, ok: r !== false, detail: (r === true || r === undefined) ? '' : String(r) });
    } catch (e) {
      checks.push({ name: name, ok: false, detail: String(e && e.message ? e.message : e) });
    }
  }
  const t0 = Date.now();
  chk('시트 4종 읽기', function () {
    let rows = 0;
    ['votes', 'quiz', 'questions', 'tablepw'].forEach(function (n) {
      try { rows += sh(n).getDataRange().getValues().length; } catch (e) { throw new Error(n + ' 읽기 실패'); }
    });
    return '행 ' + rows;
  });
  chk('상태 읽기(모드)', function () {
    const st = stateMap();
    const mode = String(st.mode || 'idle_closed');
    return mode;
  });
  chk('팀 목록', function () {
    const st = stateMap();
    const t = String(st.teams || '').split('|').filter(function (x) { return x; });
    if (!t.length) return '아직 없음 (관리자가 팀을 저장하면 채워집니다)';
    return t.length + '팀';
  });
  chk('투표 집계 일치(미러 vs 시트)', function () {
    const v = mirrorV();
    let rows = 0;
    try { rows = sh('votes').getDataRange().getValues().slice(1).length; } catch (e) { throw new Error('votes 읽기 실패'); }
    const n = Object.keys(v.tables || {}).length;
    if (n !== rows) return '경고: 미러 ' + n + ' 테이블 vs 시트 ' + rows + '행 (rebuildCounts 로 복구 가능)';
    return n + '개 테이블';
  });
  chk('점수 투표 형식(v15: 팀마다 1~10점)', function () {
    const v = mirrorV();
    const nTeams = String(stateMap().teams || '1팀|2팀|3팀|4팀|5팀|6팀').split('|').length;
    const keys = Object.keys(v.tables || {});
    const bad = keys.filter(function (t) { return !scoreRowOk(v.tables[t], nTeams); });
    if (bad.length) throw new Error('형식이 다른 표 ' + bad.length + '건(테이블 ' + bad.slice(0, 5).join(',') + ') — 옛 1표 기록이면 초기화해 주세요');
    return keys.length ? (keys.length + '개 테이블 모두 ' + nTeams + '팀 점수') : '아직 없음 · 팀마다 1~10점 받음';
  });
  chk('QR 입장 기록(v18)', function () {
    const j = joinedOf();
    const n = Object.keys(j.tables).length;
    return n ? (n + '개 테이블 입장') : '아직 없음 · QR 로 들어오면 기록됩니다';
  });
  chk('테이블 비밀번호', function () {
    const m = mirrorPw();
    const n = Object.keys(m.pws || {}).length;
    if (n < 40) return '미러 ' + n + '개 (시트에서 보강 필요)';
    return n + '개';
  });
  chk('문제 목록', function () {
    const qs = sh('questions');
    const rows = qs.getDataRange().getValues().slice(1).filter(function (r) { return String(r[0]) !== 'id' && r[0]; });
    return rows.length + '문제';
  });
  chk('관리자 PIN', function () {
    const st = stateMap();
    if (!getPinValue()) throw new Error('PIN 없음');
    return '설정됨';
  });
  chk('답안 공개 규칙(v12)', function () {
    const mode = String(stateMap().mode || 'idle_closed');
    const parts = mode.split('_');
    const list = (getState().answers || []);
    const closed = (parts[0] === 'quiz' && parts[1] !== 'open');
    if (!closed && list.length) throw new Error('받는 중에 답안이 내려갔습니다(' + list.length + '건)');
    return closed ? (list.length + '건 공개') : '공개 대기 · 빈 배열';
  });
  chk('후원자 영상(v16-credits)', function () {
    const c = creditsRaw(propsAll());
    const v = creditsView(c);
    if (!v.items.length) throw new Error('후원자 목록이 비어 있습니다');
    const st = getState();
    if (st.mode === 'credits' && !(st.credits && st.credits.items && st.credits.items.length)) throw new Error('영상 모드인데 getState 에 목록이 없습니다');
    if (st.mode !== 'credits' && st.credits) throw new Error('영상 모드가 아닌데 credits 가 내려갔습니다');
    return v.items.length + '곳' + (c.saved ? '(저장본)' : '(기본)') + (st.mode === 'credits' ? (st.credits.loop ? ' · 반복 재생 중' : ' · 마무리 재생 중') : '');
  });
  chk('결과 응답에 점수 없음(v15-reveal)', function () {
    const st = getState();
    const mode = String(st.mode || '');
    const bad = scoreKeysDeep(st);
    const votesEmpty = Array.isArray(st.votes) && st.votes.length === 0;
    const finKeys = (st.final || []).map(function (x) { return Object.keys(x).sort().join(','); });
    const finOk = finKeys.every(function (k) { return k === 'rank,song,team'; });
    if (mode === 'result' || mode === 'winner') {
      if (bad.length) throw new Error('점수 필드가 응답에 남았습니다: ' + bad.join(', '));
      if (!votesEmpty) throw new Error('votes(팀별 평균)가 내려갔습니다');
      if (!finOk) throw new Error('final 항목에 점수 필드가 섞였습니다: ' + finKeys.join(' / '));
      return '점수 없음 · 공개 ' + (st.reveal ? st.reveal.step : 0) + '/' + (st.reveal ? st.reveal.teams : 0);
    }
    return '결과 모드 아님(지금 ' + mode + ') · 점수 필드 ' + (bad.length ? bad.join(',') : '없음');
  });
  chk('공개 단계(revealStep) 정상', function () {
    const st = getState();
    const m = stateMap();
    const n = teamCount(m);
    const step = revealStepOf(m, n);
    if (step < 0 || step > n) throw new Error('공개 단계가 범위를 벗어났습니다: ' + step);
    if (st.reveal) {
      if (st.reveal.step !== step) throw new Error('응답의 공개 단계(' + st.reveal.step + ')가 서버 값(' + step + ')과 다릅니다');
      if ((st.final || []).length !== step) throw new Error('공개된 순위 수(' + (st.final || []).length + ')가 단계(' + step + ')와 다릅니다');
    }
    return step + '/' + n + ' 단계';
  });
  chk('초청 공연 목록 정상', function () {
    const st = getState();
    const g = st.guests || [];
    if (!Array.isArray(g)) throw new Error('guests 가 배열이 아닙니다');
    const bad = g.filter(function (x) { return !x || typeof x.group !== 'string' || typeof x.song !== 'string'; });
    if (bad.length) throw new Error('초청 공연 항목 형식이 잘못됐습니다: ' + JSON.stringify(bad.slice(0, 2)));
    return g.length + '건';
  });
  chk('행운권 경품·당첨번호 정상', function () {
    const st = getState();
    const pz = st.prizes || [], tk = st.tickets || [];
    if (!Array.isArray(pz) || !Array.isArray(tk)) throw new Error('prizes/tickets 가 배열이 아닙니다');
    const bad = pz.filter(function (x) { return !x || typeof x.name !== 'string' || (x.number !== null && typeof x.number !== 'string'); });
    if (bad.length) throw new Error('경품 항목 형식이 잘못됐습니다: ' + JSON.stringify(bad.slice(0, 2)));
    const tbad = tk.filter(function (x) { return typeof x !== 'string' || !x; });
    if (tbad.length) throw new Error('행운권 번호 형식이 잘못됐습니다');
    return '경품 ' + pz.length + '개 · 번호 ' + tk.length + '개';
  });
  chk('방금 뽑은 당첨(lastDraw) 형식 정상', function () {
    const st = getState();
    const d = st.lastDraw;
    if (d === null || d === undefined) return '없음(null)';
    if (typeof d !== 'object' || !isFinite(Number(d.index)) || typeof d.number !== 'string' || !d.number) {
      throw new Error('lastDraw 형식이 잘못됐습니다: ' + JSON.stringify(d));
    }
    return d.index + '번 경품 · ' + d.number;
  });
  chk('캐시 왕복', function () {
    cache().put('SN_SELFTEST', '1', 60);
    const v = cache().get('SN_SELFTEST');
    cache().remove('SN_SELFTEST');
    if (v !== '1') throw new Error('캐시 읽기 실패');
    return 'ok';
  });
  chk('락 왕복 (동시 제출 직렬화)', function () {
    withLock(function () { return 1; });
    return 'ok';
  });
  const samples = [];
  for (let i = 0; i < 3; i++) { const a = Date.now(); getState(); samples.push(Date.now() - a); }
  const avg = Math.round(samples.reduce(function (x, y) { return x + y; }, 0) / samples.length);
  const bad = checks.filter(function (c) { return !c.ok; });
  return {
    ok: bad.length === 0, version: VERSION, ts: Date.now(),
    passed: checks.length - bad.length, total: checks.length,
    readMsAvg: avg, totalMs: Date.now() - t0,
    mode: String(stateMap().mode || 'idle_closed'),
    checks: checks
  };
}
/* 관리자 쓰기도 투표·정답과 같은 스크립트 락 안에서 한다.
   락이 없으면 "투표의 화면 재생성(옛 상태)"이 "관리자 모드 전환의 화면 재생성(새 상태)"보다
   늦게 캐시에 들어가, 마감했는데 화면이 열린 상태로 남는 일이 생길 수 있다. */
function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 스크립트 속성 ---------- */
function props() { return PropertiesService.getScriptProperties(); }
function propGet(k, def) { const v = props().getProperty(k); return v === null || v === undefined ? def : v; }
function propSet(k, v) { props().setProperty(k, v); }
function propJson(k, def) {
  try { const v = props().getProperty(k); return v ? JSON.parse(v) : def; }
  catch (x) { return def; }
}
function propSetJson(k, v) { props().setProperty(k, JSON.stringify(v)); }
/* 한 번에 전부 읽기 — getState 1회당 속성 읽기 1회로 줄이기 위함 */
function propsAll() { return props().getProperties() || {}; }
function propFrom(all, k, def) { const v = all[k]; return v === undefined ? def : v; }
function propJsonFrom(all, k, def) {
  try { const v = all[k]; return v ? JSON.parse(v) : def; }
  catch (x) { return def; }
}

/* ---------- 캐시(읽기 경로) ---------- */
/* CacheService 는 인스턴스 공유 + 문서상 읽기 할당량이 없어,
   40대 폴링을 받아도 속성 할당량을 쓰지 않습니다. */
function cache() { return CacheService.getScriptCache(); }
const VIEW_KEY = 'SN_VIEW';     // 완성된 getState 응답(JSON)
const READY_KEY = 'SN_READY';   // 초기화 완료 표시
const VIEW_TTL = 5;             // 5초 — 다른 인스턴스가 만든 상태(투표 열기/마감)가 최대 5초 뒤에 반영됨
                               // (60초였으면 관리자가 "투표 열었는데 폰에 1분 뒤에 뜬다" 가 됩니다)
                               // 할당량: 재구축(속성 1회 읽기)은 인스턴스당 시간당 720회 → 40대 기준 하루 약 1~2만 회 < 5만 한도
const READY_TTL = 3600;         // 1시간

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
teams: '1팀|2팀|3팀|4팀|5팀|6팀', songs: '|||||', highlightTeam: '', revealStep: 0,
    creditsLoop: 'false', guests: '[]', prizes: '[]', tickets: '[]', lastDraw: 'null'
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
     SN_MIRROR_V = { v:'v8', tables:{ '<table>': [s1..sN] }, count:<n> }   // v15: 팀마다 1~10점 (이전엔 팀 번호 하나)
     SN_MIRROR_Q = { v:'v8', qid:'<qid>', items:[ {table, answer, ts} ] }  // 제출순
     SN_MIRROR_PW = { v:'v8', pws:{ '<table>': '<pw>' } }                     // 표 비밀번호 */
function mirrorV() { return propJson('SN_MIRROR_V', { v: MIRROR_VERSION, tables: {}, count: 0 }); }
function mirrorQ() { return propJson('SN_MIRROR_Q', { v: MIRROR_VERSION, qid: '', items: [] }); }
function mirrorPw() { return propJson('SN_MIRROR_PW', { v: MIRROR_VERSION, pws: {} }); }
/* 일괄 읽기 버전 (캐시 미스 시 한 번에 읽는다) */
function mirrorVFrom(all) { return propJsonFrom(all, 'SN_MIRROR_V', { v: MIRROR_VERSION, tables: {}, count: 0 }); }
function mirrorQFrom(all) { return propJsonFrom(all, 'SN_MIRROR_Q', { v: MIRROR_VERSION, qid: '', items: [] }); }
function stateMapFrom(all) { return propJsonFrom(all, 'SN_STATE', {}); }

/* 시트 → 미러 복원 (최초 1회 / 미러가 비었을 때) */
function rebuildMirrorFromSheets() {
  const v = { v: MIRROR_VERSION, tables: {}, count: 0 };
  try {
    const rows = sh('votes').getDataRange().getValues().slice(1);
    rows.forEach(r => {
      const t = String(r[1]).trim();
      if (!t || v.tables[t] !== undefined) return;
      v.tables[t] = scoreCell(r[2]);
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
  const c = cache();
  /* 초기화 여부는 캐시를 먼저 본다 → 속성 읽기를 쓰지 않는다 */
  if (c.get(READY_KEY)) return;
  if (propGet('SN_INIT') === MIRROR_VERSION) { c.put(READY_KEY, '1', READY_TTL); return; }
  initStateProps();
  ensureSheets();
  rebuildMirrorFromSheets();
  propSet('SN_INIT', MIRROR_VERSION);
  c.put(READY_KEY, '1', READY_TTL);
}
function ensureSheets() {
  genTablePws();
  const v = sh('votes'); if (v.getLastRow() === 0) v.appendRow(VOTE_HEAD);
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
  /* 캐시(SN_VIEW) 한 항목만 읽는다. 있으면 속성 읽기 0회로 바로 반환. */
  const hit = cache().get(VIEW_KEY);
  if (hit) { try { return JSON.parse(hit); } catch (x) { /* 캐시 깨졌으면 아래로 */ } }
  ensureInit();
  return buildView();
}
/* 속성에서 화면 응답을 만들고 캐시에 넣는다 (속성은 getProperties 한 번으로 모읍니다) */
function buildView() {
  const all = propsAll();
  const m = stateMapFrom(all);
  const teams = String(m.teams || '1팀|2팀|3팀|4팀|5팀|6팀').split('|');
  const songs = String(m.songs || '|||||').split('|');
  const v = mirrorVFrom(all);
  const agg = scoreAgg(v, teams.length);
  const raw = String(m.mode || 'idle_closed');
  const parts = raw.split('_');
  let q = m.question ? JSON.parse(m.question) : null;
  /* ★ 정답(answer·answerText)은 퀴즈가 마감(정답 공개)된 뒤에만 내려준다.
     받는 중(quiz_open)에 정답이 나가 있으면 폰·스크린의 네트워크 응답으로
     정답을 먼저 볼 수 있다 — 베끼기 방지 목적과 정반대.
     다른 모드(대기·노래자랑·결과 등)에서도 가린다. */
  if (q && !(parts[0] === 'quiz' && parts[1] !== 'open')) {
    q = Object.assign({}, q);
    delete q.answer; delete q.answerText;
  }
  let ao = [];
  let answers = [];
  if (q) {
    const mq = mirrorQFrom(all);
    if (String(mq.qid) === String(q.id)) {
      const items = (mq.items || []).slice();
      ao = items.map(it => Number(it.table));
      /* ★ 답안 공개(v12): 퀴즈가 마감(정답 공개)된 뒤에만 내려준다.
         받는 중(quiz_open)에는 항상 빈 배열이다 — getState 는 누구나 볼 수 있어서
         답을 받는 중에 내려주면 다른 테이블 답을 보고 베낄 수 있다.
         지금 출제된 문제의 제출분만 · ts 오름차순 · 객관식은 보기 번호(0부터) 숫자. */
      if (parts[0] === 'quiz' && parts[1] !== 'open') {
        answers = items.map(function (it) {
          const rawA = (it.answer === undefined || it.answer === null) ? '' : it.answer;
          let a;
          if (String(q.type) === 'mc') {
            const n = Number(rawA);
            a = (String(rawA) !== '' && isFinite(n)) ? n : String(rawA);
          } else {
            a = String(rawA);
          }
          return { table: Number(it.table), answer: a, ts: Number(it.ts || 0) };
        }).sort(function (x, y) { return x.ts - y.ts; });
      }
    }
  }
  /* ★ v15-reveal: 점수는 스크린·참가자 폰 응답에 아예 없다.
     팀별 평균(avg)도 결과(result)·우승자(winner) 모드에서 내려주지 않는다 → view.votes 는 항상 빈 배열.
     대신 투표를 마친 테이블 번호(votedTables)를 내려 관리자가 미투표 테이블을 확인한다. */
  const showFinal = parts[0] === 'result' || parts[0] === 'winner';
  const votedTables = Object.keys(v.tables || {}).map(Number).filter(n => n > 0).sort((a, b) => a - b);
  const view = {
    ok: true, mode: parts[0] || 'idle', closed: parts[1] !== 'open', question: q,
    teams: teams.map((t, i) => ({ name: t, song: songs[i] || '' })),
    voteKind: 'score10',   /* v15: 팀마다 1~10점. 화면은 이 값이 없으면(옛 서버) 점수 입력을 열지 않는다 */
    votes: [], voteCount: Number(v.count || 0), votedTables: votedTables,
    joinedTables: Object.keys(joinedOf(all).tables).map(Number).filter(n => n > 0).sort((a, b) => a - b),   /* v18: QR 로 입장한 테이블 */
    seats: seatsPublic(all),   /* v19: 테이블별 '지금 쓰는 폰' 표시(폰 고유값은 내보내지 않는다) */
    answerOrder: ao, answers: answers, highlightTeam: String(m.highlightTeam || ''),
    /* ★ 초청 공연(단체·곡)과 행운권(경품·당첨번호) 목록 — 화면·관리자가 같이 쓰는 공개 정보.
       경품이 수십 개여도 전체를 한 번에 내려준다: getState 응답은 캐시 하나를 공유하므로
       서버에서 페이지를 나눌 수 없다(화면·폰·관리자가 같은 캐시를 본다) → 페이지 나눔은 화면 쪽. */
    guests: guestsOf(m), prizes: prizesOf(m), tickets: ticketsOf(m),
    lastDraw: lastDrawOf(m)   /* 방금 뽑힌 당첨(null 이면 없음) — 화면이 축하 화면을 띄울 때 씀 */
  };
  /* 최종 순위(심사 합산)는 결과 공개(result)·우승자(winner) 화면에서만 — 그 전엔 필드 자체가 없다.
     ★ 공개는 5등부터 한 단계씩: revealStep 만큼의 순위만 내려가고, 그 안에 있는 건 순위·팀명·노래뿐이다.
        점수 필드(avg·voters·votePts·judge·judgePts·total)와 weights(비율)는 아예 넣지 않는다. */
  if (showFinal) {
    const vw = judgeWeight(m);
    const all = computeFinal(view.teams, agg, judgeList(m, teams.length), vw);
    const total = all.length;
    const maxStep = revealCount(total);                       /* 3위까지 공개 */
    const step = Math.max(0, Math.min(revealStepOf(m, total), maxStep));
    const order = all.slice(0).reverse();          /* 낮은 순위부터 공개(5등 → 1등) */
    const shown = order.slice(0, step);
    const last = shown.length ? shown[shown.length - 1] : null;
    const pub = function (r) { return { rank: r.rank, team: r.team, song: r.song || '' }; };
    if (parts[0] === 'winner') {
      /* ★ 대상(최종) 화면: 1위만. 2위 이름도 응답에 넣지 않는다(내부 서류·구두 안내). */
      view.final = all.filter(function (r) { return r.rank === 1; }).map(pub);
    } else {
      view.final = shown.slice(0).sort(function (a, b) { return a.rank - b.rank || a.i - b.i; }).map(pub);
    }
    view.reveal = {
      step: step, teams: total, revealCount: maxStep,
      remaining: Math.max(0, maxStep - step),
      targetReady: step >= maxStep,
      last: last ? pub(last) : null
    };
    view.prize = judgePrize(m);
  }
  /* ★ 후원자 영상(엔딩 크레딧): credits 모드일 때만 내용을 싣는다(평소 응답 크기는 그대로)
     형식: credits:{heading, title, items:[{name, detail}], end, loop, speed, startedAt}
       heading = '2026 미얀마 한인회 송년의 밤' , title = '❤️함께해주시는 분들❤️'
       loop = true 면 무한 반복(식사 중), false 면 한 번 올라가고 마지막 인사에서 멈춤.
     점수·상금 표(최우수 70만·우수 30만·참가상 3명 각 10만)는 절대 포함하지 않는다. */
  if (parts[0] === 'credits' || parts[0] === 'credits_loop') {
    const cr = creditsRaw(all), cv = creditsView(cr);
    view.credits = { heading: cv.heading, title: cv.title, items: cv.items, end: cv.end,
      loop: !!m.creditsLoop, speed: cr.speed, startedAt: Number(m.creditsStartedAt || 0) };
    /* 옛 화면 호환: mode 'credits_loop' 면 무조건 반복 */
    if (parts[0] === 'credits_loop') view.credits.loop = true;
    /* ★ 정식 필드는 'heading'. 옛 화면(app.js 의 C.head)이 아직 'head' 를 읽는 동안만 함께 보낸다.
       화면이 heading 으로 바꾸면 이 줄은 지워도 된다. */
    view.credits.head = view.credits.heading;
  }
  try { cache().put(VIEW_KEY, JSON.stringify(view), VIEW_TTL); } catch (x) { /* 캐시 실패는 무시 */ }
  return view;
}
/* 상태를 바꾼 뒤에는 캐시를 즉시 다시 만들어 낡은 값이 나가지 않게 한다 */
function refreshView() {
  try { return buildView(); } catch (x) { return null; }
}

/* ---------- 쓰기 경로(중복 확인은 미러, 기록은 시트 + 미러) ---------- */
function vote(b) {
  ensureInit();
  const m = stateMap();
  if (String(m.mode) !== 'vote_open') return { ok: false, error: 'closed' };
  const table = String(b.table).trim();
  const pwv = verifyTablePw(table, String(b.pw || '').trim());
  if (!pwv.ok) return { ok: false, error: pwv.error };
  /* v15: 팀마다 1~10점. 옛 화면이 보내는 팀 번호 하나(team)는 받지 않는다 */
  const nTeams = String(m.teams || '1팀|2팀|3팀|4팀|5팀|6팀').split('|').length;
  if (b.scores === undefined || b.scores === null || b.scores === '') {
    return { ok: false, error: b.team !== undefined && b.team !== '' ? 'old format' : 'bad scores' };
  }
  const sc = scoreParse(b.scores, nTeams);
  if (sc.error) return { ok: false, error: 'bad scores', detail: sc.error };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!seatTake(table, b.dev, false).ok) return { ok: false, error: 'moved' };   /* v19: 다른 폰으로 바뀐 테이블 */
    const v = mirrorV();
    if (!v.tables) v.tables = {};
    if (v.tables[table] !== undefined) return { ok: false, error: 'already voted' };
    /* 원장(votes 시트)으로도 한 번 더 확인한다.
       인스턴스마다 캐시가 따로라 "다른 기기에서 방금 받은 표" 를 놓칠 수 있고,
       속성 미러는 인스턴스 사이에 바로 보이지 않을 수 있다.
       시트 원장은 누구에게나 같은 값이므로 "1표만" 규칙의 마지막 방어선이다.
       (행사 전체 40표 → 시트 읽기 40회. 할당량에 영향 없음) */
    try {
      const rows = sh('votes').getDataRange().getValues().slice(1);
      const dup = rows.some(r => String(r[1] === undefined || r[1] === null ? '' : r[1]).trim() === table);
      if (dup) return { ok: false, error: 'already voted' };
    } catch (x) { /* 시트를 못 읽으면 미러 판정만으로 진행 */ }
    v.tables[table] = sc.list;
    v.count = Object.keys(v.tables).length;
    v.v = MIRROR_VERSION;
    propSetJson('SN_MIRROR_V', v);
    /* 원본 기록(시트)도 락 안에서 — 다음 요청이 원장을 볼 때 확실히 반영됨 */
    try { sh('votes').appendRow([new Date(), b.table, sc.list.join('|')]); } catch (x) {}
    markJoinedInLock(table);
    /* 락 안에서 화면 응답도 즉시 갱신 → 다음 getState 가 이 표를 바로 보여준다 */
    refreshView();
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function quizAnswer(b) {
  ensureInit();
  const m = stateMap();
  if (String(m.mode) !== 'quiz_open') return { ok: false, error: 'closed' };
  const q = m.question ? JSON.parse(m.question) : null;
  if (!q || String(b.qid) !== String(q.id)) return { ok: false, error: 'stale question' };
  const table = String(b.table).trim();
  const pwv = verifyTablePw(table, String(b.pw || '').trim());
  if (!pwv.ok) return { ok: false, error: pwv.error };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!seatTake(table, b.dev, false).ok) return { ok: false, error: 'moved' };   /* v19: 다른 폰으로 바뀐 테이블 */
    const mq = mirrorQ();
    if (!mq.items) mq.items = [];
    if (String(mq.qid) !== String(q.id)) { mq.qid = String(q.id); mq.items = []; }
    if (mq.items.some(it => String(it.table) === table)) return { ok: false, error: 'already' };
    mq.items.push({ table: table, answer: b.answer, ts: Date.now() });
    mq.v = MIRROR_VERSION;
    propSetJson('SN_MIRROR_Q', mq);
    markJoinedInLock(table);
    /* 락 안에서 화면 응답 갱신 (투표 직후 바로 보임) */
    refreshView();
  } finally { lock.releaseLock(); }
  try { sh('quiz').appendRow([new Date(), b.table, b.qid, b.answer]); } catch (x) {}
  return { ok: true };
}

/* ---------- 관리자 ---------- */
function setMode(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const ov = String(b.open).toLowerCase();
  const base = String(b.mode);
  const key = base + (ov === 'true' || ov === '1' || ov === 'yes' ? '_open' : '_closed');
  const m = stateMap();
  m.mode = key;
  /* 공개 단계(v15-reveal):
     · '결과 공개' 를 누르면 다시 5등부터 → 공개 0단계(화면에는 아무것도 안 뜬다)
     · '대상 발표(우승자 화면)' 로 넘어갈 때도 공개 단계는 그대로 둔다(2위 이름이 새어나가지 않게)
     · 다른 모드로 나가면 공개 단계는 0 으로 되돌린다 */
  if (base !== 'winner') m.revealStep = 0;
  /* ★ 크레딧(마무리) 화면:
     · mode 'credits' + loop=true  → '🎬 후원자 영상(반복)' (식사 중 틀어두는 무한 반복)
     · mode 'credits' + loop=false → '🎬 마무리 화면' (한 번 올라가고 마지막 인사에서 멈춤)
     · '대기 화면으로'(idle)로 나가면 언제든 빠져나온다.
     loop 은 상태에 저장해 두고 getState 의 credits.loop 로 내려준다.
     loop 값이 없으면 open(=반복)을 따른다 — 누를 때마다 처음부터(시작 시각 새로 기록). */
  if (base === 'credits') {
    const lv = (b.loop === undefined || b.loop === null || b.loop === '') ? ov : String(b.loop).toLowerCase();
    m.creditsLoop = (lv === 'true' || lv === '1' || lv === 'yes');   /* 논리값으로 저장 — 문자열 'false' 는 진짜 true 가 된다 */
    m.creditsStartedAt = Date.now();     /* 시작 시각 — 여러 화면이 같은 타이밍으로 흐르도록 */
  }
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, mode: key, revealStep: Number(m.revealStep || 0), loop: !!m.creditsLoop };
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
  refreshView();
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
  refreshView();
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
/* ---------- 문제 편집 (v11-qedit) ----------
   GET 한 번에 실을 수 있는 주소 길이가 약 12KB(실측: 12,000자 통과·13,000자 400 오류)라
   50문제 전체를 한 번에 보내면 넘친다 → 문제 1개씩 저장·삭제·이동한다.
   각 응답은 바뀐 전체 목록(questions)을 함께 돌려줘 화면이 따로 다시 읽지 않아도 된다.
   지금 출제 중인 문제를 고치거나 지워도 상태(SN_STATE.question)는 그대로 둔다 —
   이미 폰·스크린에 나간 문제와 정답 판정이 바뀌지 않게 하기 위함. */
const Q_MAX = 50, Q_TEXT_MAX = 200, Q_OPT_MAX = 50, Q_ANS_MAX = 50, Q_NOTE_MAX = 200;
const Q_HEAD = ['id', 'idx', 'type', 'text', 'options', 'answer', 'answerText'];
function qRows() {
  const qs = sh('questions');
  if (qs.getLastRow() <= 1) return [];
  return qs.getDataRange().getValues().slice(1).filter(r => r[0] !== '' && r[0] !== null && String(r[0]) !== 'id');
}
function qRowToObj(r) {
  return { id: String(r[0]), idx: Number(r[1]), type: String(r[2]), text: String(r[3]),
    options: String(r[4]).split('|'), answer: r[5], answerText: String(r[6] === '' || r[6] === null || r[6] === undefined ? r[5] : r[6]) };
}
/* 시트를 통째로 다시 쓴다(idx 는 배열 순서대로 1부터). 글자 서식으로 넣어 "007"·"2/3" 같은 답이 숫자·날짜로 바뀌지 않게 한다. */
function qWrite(rows) {
  const qs = sh('questions');
  const all = [Q_HEAD].concat(rows.map((r, i) => [String(r[0]), i + 1, r[2], r[3], r[4], r[5], r[6]]));
  if (typeof qs.getRange === 'function' && typeof qs.clearContents === 'function') {
    qs.clearContents();
    const rg = qs.getRange(1, 1, all.length, Q_HEAD.length);
    try { qs.getRange(1, 3, all.length, 5).setNumberFormat('@'); } catch (x) { }
    rg.setValues(all.map(r => r.map((v, j) => (j === 1 ? v : String(v === null || v === undefined ? '' : v)))));
  } else {
    qs.clear(); all.forEach(r => qs.appendRow(r));
  }
  return rows.map((r, i) => qRowToObj([r[0], i + 1, r[2], r[3], r[4], r[5], r[6]]));
}
function qClean(s) { return String(s === null || s === undefined ? '' : s).replace(/[\r\n\t]+/g, ' ').trim(); }
/* 입력 검증 → [row] 또는 {error} */
function qValidate(it) {
  if (!it || typeof it !== 'object') return { error: 'bad item' };
  const type = String(it.type) === 'dt' ? 'dt' : (String(it.type) === 'mc' ? 'mc' : '');
  if (!type) return { error: '문제 종류(객관식/주관식)를 골라 주세요' };
  const text = qClean(it.text);
  if (!text) return { error: '문제 내용을 입력해 주세요' };
  if (text.length > Q_TEXT_MAX) return { error: '문제는 ' + Q_TEXT_MAX + '자까지 쓸 수 있습니다' };
  const note = qClean(it.answerText);
  if (note.length > Q_NOTE_MAX) return { error: '정답 설명은 ' + Q_NOTE_MAX + '자까지 쓸 수 있습니다' };
  if (type === 'mc') {
    const opts = (Array.isArray(it.options) ? it.options : []).map(o => qClean(o).replace(/\|/g, '/'));
    if (opts.length < 2 || opts.length > 6) return { error: '객관식 보기는 2~6개여야 합니다' };
    if (opts.some(o => !o)) return { error: '빈 보기가 있습니다' };
    if (opts.some(o => o.length > Q_OPT_MAX)) return { error: '보기는 ' + Q_OPT_MAX + '자까지 쓸 수 있습니다' };
    const a = Number(it.answer);
    if (String(it.answer) === '' || !Number.isInteger(a) || a < 0 || a >= opts.length) return { error: '정답 보기를 골라 주세요' };
    return { row: [String(it.id || ''), 0, 'mc', text, opts.join('|'), a, note] };
  }
  const ans = qClean(it.answer);
  if (!ans) return { error: '정답을 입력해 주세요' };
  if (ans.length > Q_ANS_MAX) return { error: '정답은 ' + Q_ANS_MAX + '자까지 쓸 수 있습니다' };
  return { row: [String(it.id || ''), 0, 'dt', text, '', ans, note || ans] };
}
function qItemFrom(b) {
  let it = b.item;
  if (typeof it === 'string') { try { it = JSON.parse(it); } catch (x) { it = null; } }
  return it;
}
function saveQuestion(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const v = qValidate(qItemFrom(b));
  if (v.error) return { ok: false, error: v.error };
  const rows = qRows();
  const row = v.row;
  const at = row[0] ? rows.findIndex(r => String(r[0]) === row[0]) : -1;
  if (at >= 0) rows[at] = row;
  else {
    if (row[0]) return { ok: false, error: '그 문제를 찾지 못했습니다(다른 기기에서 지웠을 수 있음)' };
    if (rows.length >= Q_MAX) return { ok: false, error: '문제는 최대 ' + Q_MAX + '개까지입니다' };
    let id; do { id = 'q' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); } while (rows.some(r => String(r[0]) === id));
    row[0] = id; rows.push(row);
  }
  const list = qWrite(rows);
  refreshView();
  return { ok: true, id: row[0], questions: list };
}
function deleteQuestion(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const rows = qRows();
  const at = rows.findIndex(r => String(r[0]) === String(b.qid));
  if (at < 0) return { ok: true, questions: rows.map(qRowToObj) };   /* 이미 지워짐 — 다시 보내도 안전 */
  rows.splice(at, 1);
  const list = qWrite(rows);
  refreshView();
  return { ok: true, questions: list };
}
function moveQuestion(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const rows = qRows();
  const at = rows.findIndex(r => String(r[0]) === String(b.qid));
  if (at < 0) return { ok: false, error: 'no question' };
  /* to(목표 위치, 1부터)가 있으면 그 자리로, 없으면 dir(-1 위 / +1 아래)로 한 칸 — 다시 보내도 결과가 같도록 to 를 권장 */
  let to = b.to !== undefined && b.to !== '' ? Number(b.to) - 1 : at + (Number(b.dir) < 0 ? -1 : 1);
  if (!Number.isInteger(to)) return { ok: false, error: 'bad position' };
  to = Math.max(0, Math.min(rows.length - 1, to));
  if (to === at) return { ok: true, questions: rows.map(qRowToObj) };
  const r = rows.splice(at, 1)[0];
  rows.splice(to, 0, r);
  const list = qWrite(rows);
  refreshView();
  return { ok: true, questions: list };
}
function setTeams(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  setState('teams', b.teams); setState('songs', b.songs || '');
  /* 팀 수가 바뀌면 심사 점수 길이도 맞춘다(뒤쪽을 자르거나 빈 칸으로 채움) */
  const n = String(b.teams || '').split('|').length;
  setState('judge', JSON.stringify(judgeList(stateMap(), n)));
  refreshView();
  return { ok: true };
}
/* ---------- 초청 공연(단체 - 곡) ---------- */
function guestsNorm(arr) {
  if (!Array.isArray(arr)) arr = [];
  const out = [];
  for (let i = 0; i < arr.length && out.length < 60; i++) {
    const g = arr[i] || {};
    const group = String(g.group === undefined || g.group === null ? '' : g.group).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60);
    const song = String(g.song === undefined || g.song === null ? '' : g.song).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60);
    if (group || song) out.push({ group: group, song: song });
  }
  return out;
}
function guestsOf(m) {
  let arr = [];
  try { arr = JSON.parse(String((m && m.guests) || '[]')); } catch (x) { arr = []; }
  return guestsNorm(arr);
}
/* 관리자: 초청 공연 목록 저장(한 번에 통째로) */
function setGuests(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const list = guestsNorm(b.guests || []);
  m.guests = JSON.stringify(list);
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, count: list.length, guests: list };
}

/* ---------- 행운권 추첨(경품 + 당첨번호) ---------- */
function prizesNorm(arr) {
  if (!Array.isArray(arr)) arr = [];
  const out = [];
  for (let i = 0; i < arr.length && out.length < 300; i++) {
    const p = arr[i] || {};
    const name = String(p.name === undefined || p.name === null ? '' : p.name).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
    const rawNum = (p.number === undefined || p.number === null || p.number === '') ? '' : String(p.number).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 600);
    if (name || rawNum) out.push({ name: name, number: rawNum === '' ? null : rawNum });
  }
  return out;
}
function prizesOf(m) {
  let arr = [];
  try { arr = JSON.parse(String((m && m.prizes) || '[]')); } catch (x) { arr = []; }
  return prizesNorm(arr);
}
function ticketsNorm(arr) {
  if (!Array.isArray(arr)) arr = [];
  const out = [];
  for (let i = 0; i < arr.length && out.length < 20000; i++) {
    const t = String(arr[i] === undefined || arr[i] === null ? '' : arr[i]).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 20);
    if (t !== '') out.push(t);
  }
  return out;
}
/* 방금 뽑힌 당첨(화면이 '지금 축하할 경품' 을 알고 그 페이지로 넘어가게) */
function lastDrawOf(m) {
  let d = null;
  try { d = JSON.parse(String((m && m.lastDraw) || 'null')); } catch (x) { d = null; }
  if (!d || typeof d !== 'object') return null;
  const idx = Number(d.index);
  const num = (d.number === undefined || d.number === null || d.number === '') ? '' : String(d.number).trim().slice(0, 600);
  if (!isFinite(idx) || num === '') return null;
  return { index: idx, number: num, at: Number(d.at || 0) };
}
function ticketsOf(m) {
  let arr = [];
  try { arr = JSON.parse(String((m && m.tickets) || '[]')); } catch (x) { arr = []; }
  return ticketsNorm(arr);
}
/* 관리자: 경품 목록 저장 */
function setPrizes(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const list = prizesNorm(b.prizes || []);
  m.prizes = JSON.stringify(list);
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, count: list.length, prizes: list };
}
/* 관리자: 당첨권 번호 풀 저장(1,2,3… 또는 직접 나열) */
function setTickets(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const list = ticketsNorm(b.tickets || []);
  m.tickets = JSON.stringify(list);
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, count: list.length };
}
/* 관리자: 아직 안 쓰인 번호 중에서 무작위로 1개 뽑아 경품에 붙인다 */
function drawPrize(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const prizes = prizesOf(m);
  const tickets = ticketsOf(m);
  const idx = Number(b.index);
  if (!isFinite(idx) || idx < 0 || idx >= prizes.length) return { ok: false, error: 'bad index' };
  /* 이미 나온 번호(다른 경품 + 이 경품의 기존 번호)를 모두 '사용됨' 으로 본다.
     당첨 번호가 여러 개일 수 있어 쉼표로 나뉜 문자열도 하나씩 쪼갠다. */
  const used = {};
  const markUsed = (v) => { String(v === null || v === undefined ? '' : v).split(/[\s,，、]+/).forEach(x => { const k = x.trim(); if (k) used[k] = 1; }); };
  for (let i = 0; i < prizes.length; i++) if (i !== idx && prizes[i].number !== null) markUsed(prizes[i].number);
  const mine = {};
  if (prizes[idx].number !== null && prizes[idx].number !== undefined) markUsed(prizes[idx].number);
  const free = [];
  for (let i = 0; i < tickets.length; i++) {
    if (!used[tickets[i]] && !mine[tickets[i]]) free.push(tickets[i]);
  }
  if (!free.length) return { ok: false, error: 'no tickets' };
  /* 몇 개를 뽑을까? (기본 1개, 화면의 'N개 뽑기' 와 같음) */
  let want = Number(b.count);
  if (!isFinite(want) || want < 1) want = 1;
  if (want > free.length) want = free.length;
  const picked = [];
  while (picked.length < want) {
    const t = free[Math.floor(Math.random() * free.length)];
    if (picked.indexOf(t) >= 0) continue;
    picked.push(t);
  }
  const pick = picked.join(',');
  prizes[idx].number = pick;
  m.prizes = JSON.stringify(prizes);
  m.lastDraw = JSON.stringify({ index: idx, number: pick, at: Date.now() });
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, number: pick, prizes: prizes, lastDraw: lastDrawOf(m) };
}
/* 관리자: 번호 범위를 서버에서 만들어 담기(수백~수천 개를 한 번에)
   - 주소(query) 길이 제한에 걸리지 않게 서버가 직접 번호를 만든다. */
function setTicketRange(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const from = Number(b.from), to = Number(b.to);
  if (!isFinite(from) || !isFinite(to) || to < from) return { ok: false, error: 'bad range' };
  let n = to - from + 1;
  if (n > 20000) n = 20000;
  const list = [];
  for (let i = 0; i < n; i++) list.push(String(from + i));
  const m = stateMap();
  m.tickets = JSON.stringify(list);
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, count: list.length, from: from, to: from + n - 1, tickets: list };
}
/* 관리자: 당첨번호 직접 입력(빈 값이면 해제) */
function setPrizeWinner(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const prizes = prizesOf(m);
  const idx = Number(b.index);
  if (!isFinite(idx) || idx < 0 || idx >= prizes.length) return { ok: false, error: 'bad index' };
  const raw = (b.number === undefined || b.number === null) ? '' : String(b.number).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 600);
  /* v21: append=1 → 기존 당첨 번호에 덧붙이기(빠진 사람 추가). 중복·다른 경품 당첨 번호는 걸러 낸다. */
  if (String(b.append) === '1' || String(b.append) === 'true') {
    const used = {};
    for (let i = 0; i < prizes.length; i++) {
      if (i === idx || prizes[i].number === null || prizes[i].number === undefined) continue;
      String(prizes[i].number).split(/[\s,，、]+/).forEach(x => { const k = x.trim(); if (k) used[k] = 1; });
    }
    const have = {};
    const list = [];
    const push = (x) => {
      const k = String(x === null || x === undefined ? '' : x).trim();
      if (!k || have[k] || used[k]) return;
      have[k] = 1; list.push(k);
    };
    String(prizes[idx].number === null || prizes[idx].number === undefined ? '' : prizes[idx].number).split(/[\s,，、]+/).forEach(push);
    String(raw).split(/[\s,，、]+/).forEach(push);
    const merged = list.join(',').slice(0, 600);
    prizes[idx].number = merged === '' ? null : merged;
    m.prizes = JSON.stringify(prizes);
    m.lastDraw = prizes[idx].number === null ? 'null' : JSON.stringify({ index: idx, number: prizes[idx].number, at: Date.now() });
    propSet('SN_STATE', JSON.stringify(m));
    refreshView();
    return { ok: true, number: prizes[idx].number, prizes: prizes, lastDraw: lastDrawOf(m) };
  }
  prizes[idx].number = raw === '' ? null : raw;
  m.prizes = JSON.stringify(prizes);
  m.lastDraw = raw === '' ? 'null' : JSON.stringify({ index: idx, number: raw, at: Date.now() });
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, number: prizes[idx].number, prizes: prizes, lastDraw: lastDrawOf(m) };
}

function seedDemo(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  setState('teams', '김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)|한지우(양곤 직장인 밴드)');
  setState('songs', '내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지|붉은 노을');
  const qs = sh('questions');
  if (qs.getLastRow() > 1) qs.clear();
  qs.appendRow(['id', 'idx', 'type', 'text', 'options', 'answer', 'answerText']);
  const demo = [
    ['q1', 1, 'mc', '미얀마의 옛 수도는 양곤 — 현재 수도는 어디인가요?', '양곤|만달레이|바간|네피도', 3, '네피도 — 현재 미얀마의 수도예요. 한때 수도였던 곳은 양곤입니다.'],
    ['q2', 2, 'mc', '한국의 설날에 먹는 대표 음식은?', '떡국|김치찌개|삼계탕|팥죽', 0, '떡국 — 한 그릇 먹으면 나이 한 살 더 먹는다고 하죠!'],
    ['q3', 3, 'dt', '미얀마의 공용어로 "감사합니다"를 무엇이라고 하나요?', '', '체주팅바데', '체주팅바데 — 다 같이 한번 불러봅시다!'],
    ['q4', 4, 'mc', '미얀마 전통 인사 "밍갈라바"의 뜻은?', '안녕하세요|감사합니다|죄송합니다|잘자요', 0, '안녕하세요 — 아침·점심·저녁 모두 같은 말로 인사합니다.'],
    ['q5', 5, 'dt', '이번 송년회 노래자랑 대상 상품은 무엇인가요? (힌트: 새하얀 날개)', '', '대한항공 왕복 항공권', '대한항공 왕복 항공권 — 여러분의 표가 이 상품을 바꿉니다!'],
    ['q6', 6, 'dt', '한국과 미얀마의 시차는 몇 시간인가요? (미얀마가 늦음)', '', '2시간 30분', '2시간 30분 — 한국이 미얀마보다 2시간 30분 빠릅니다.'],
    ['q7', 7, 'mc', '한인회 송년회가 열리는 호텔 이름은?', '세던나|롯데호텔|챠트리움|인야호텔', 1, '롯데호텔 양곤 크리스탈볼룸입니다!']
  ];
  demo.forEach(r => qs.appendRow(r));
  /* votes 시트는 머리글까지 새로 쓴다(v14 이전의 'team' 머리글 → 'scores') */
  const vs = sh('votes'); vs.clear(); vs.appendRow(VOTE_HEAD);
  const qa = sh('quiz'); if (qa.getLastRow() > 1) qa.deleteRows(2, qa.getLastRow() - 1);
  setState('mode', 'idle_closed'); setState('question', ''); setState('highlightTeam', '');
  setState('judge', '[]'); setState('voteWeight', 50); setState('prize', '');
  setState('revealStep', 0);
  setState('creditsLoop', 'false');   /* ★ 후원자 명단(SN_CREDITS)은 초기화로 지우지 않는다 — 대표님이 고친 걸 보존 */
  /* 미러도 같이 초기화 */
  propSetJson('SN_MIRROR_V', { v: MIRROR_VERSION, tables: {}, count: 0 });
  propSetJson('SN_MIRROR_Q', { v: MIRROR_VERSION, qid: '', items: [] });
  seatClear();
  props().setProperty('SN_JOINED', JSON.stringify({ tables: {} }));   /* v18: 초기화하면 QR 입장 기록도 새로(행사 전 시험 기록 정리) */
  refreshView();
  return { ok: true, quizCount: demo.length };
}

/* ---------- 테이블 비밀번호 ---------- */
/* 보강 1) 미등록 테이블에 '아무 4자리나' 통과시키지 않는다.
   이전 코드는 시트 조회가 실패하면 어떤 4자리든 받아들이고 미러·시트에 등록했다.
   → 그 순간 진짜 QR 스탠드의 비밀번호가 덮여써져 그 테이블이 투표하지 못하게 된다.
   이제는 "시트에서 못 읽었으면" 실패(닫힘), "등록된 표가 아니면" 실패로 처리한다.
   보강 2) 미러 쓰기(전체맵 저장)는 락 안에서 다시 읽고 합쳐 쓴다.
   40대가 동시에 들어오면 읽고 쓰는 사이에 다른 팀의 항목이 사라질 수 있다. */

/* 표 비밀번호 검증 (투표·정답 쓰기 경로)
   - 앱은 표 비밀번호를 함께 보내므로 서버가 다시 확인한다(게이트 우회 방지).
   - 등록된 표인데 비밀번호가 다르면 거부(auth).
   - 등록되지 않은 표는 거부(invalid).
   - 시트를 못 읽어 판정할 수 없는 경우만 통과(unavailable → fail-open).
     (게이트 tableLogin 이 먼저 닫히므로 여기서 실투표를 막지 않는다) */
function verifyTablePw(t, pw) {
  const m = mirrorPw();
  if (!m.pws) m.pws = {};
  if (m.pws[t] !== undefined) {
    return m.pws[t] === pw ? { ok: true } : { ok: false, error: 'auth' };
  }
  let readOk = false;
  try {
    const rows = sh('tablepw').getDataRange().getValues().slice(1);
    readOk = true;
    rows.forEach(r => { const k = String(r[0]).trim(); if (k && m.pws[k] === undefined) m.pws[k] = String(r[1]).trim(); });
  } catch (x) { readOk = false; }
  if (m.pws[t] !== undefined) {
    withLock(() => {
      const cur = mirrorPw();
      if (!cur.pws) cur.pws = {};
      if (cur.pws[t] === undefined) cur.pws[t] = m.pws[t];
      propSetJson('SN_MIRROR_PW', cur);
    });
    return m.pws[t] === pw ? { ok: true } : { ok: false, error: 'auth' };
  }
  if (!readOk) return { ok: true, soft: true, error: 'unavailable' };
  return { ok: false, error: 'invalid' };
}
/* ★ v18: QR 로 들어온(로그인에 성공한) 테이블 번호를 기록 → 관리자가 '살아 있는 테이블'을 본다.
   이미 기록된 번호면 아무것도 쓰지 않는다(40대가 같은 순간 들어와도 잠금은 처음 한 번씩만). */
function joinedOf(all) {
  let j = null;
  try { j = JSON.parse(String((all ? all.SN_JOINED : props().getProperty('SN_JOINED')) || 'null')); } catch (x) { j = null; }
  return (j && typeof j === 'object' && j.tables && typeof j.tables === 'object') ? j : { tables: {} };
}
/* 이미 잠금 안에서 부르는 곳(투표·답 제출)용 — 예전에 입장해 둔 폰도 투표·답을 내면 기록된다 */
function markJoinedInLock(t) {
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > 999) return;
  const j = joinedOf();
  if (j.tables[String(n)]) return;
  j.tables[String(n)] = Date.now();
  try { props().setProperty('SN_JOINED', JSON.stringify(j)); } catch (x) {}
}
function markJoined(t) {
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > 999) return;
  if (joinedOf().tables[String(n)]) return;
  try {
    withLock(() => {
      const j = joinedOf();
      if (j.tables[String(n)]) return;
      j.tables[String(n)] = Date.now();
      props().setProperty('SN_JOINED', JSON.stringify(j));
      refreshView();
    });
  } catch (x) { /* 기록 실패는 입장을 막지 않는다 */ }
}
/* ★ v19: 한 테이블 = 폰 한 대.
   SN_SEAT = { tables: { '<table>': { d: 폰 고유값, s: 공개 표시 } } }
   · 다른 폰이 로그인하면 'in use' 를 돌려주고, force 로 다시 오면 새 폰으로 바꾼다(먼저 폰은 s 가 달라져 로그아웃).
   · 투표·답도 지금 쓰는 폰에서만 받는다. 주인이 없으면(기록을 지운 직후) 먼저 보낸 폰이 주인이 된다. */
function seatOf(all) {
  let j = null;
  try { j = JSON.parse(String((all ? all.SN_SEAT : props().getProperty('SN_SEAT')) || 'null')); } catch (x) { j = null; }
  return j && j.tables ? j : { tables: {} };
}
function seatsPublic(all) {
  const t = seatOf(all).tables, out = {};
  Object.keys(t).forEach(k => { out[k] = t[k].s; });
  return out;
}
/* 잠금 안에서 부른다. */
function seatTake(table, dev, force) {
  const k = String(Number(table)), d = String(dev || '').slice(0, 64), j = seatOf(), cur = j.tables[k];
  if (cur && d && cur.d === d) return { ok: true, seat: cur.s };
  if (cur && !(force && d)) return { ok: false };
  if (!d) return { ok: true, seat: '' };
  j.tables[k] = { d: d, s: Math.random().toString(36).slice(2, 10) };
  props().setProperty('SN_SEAT', JSON.stringify(j));
  return { ok: true, seat: j.tables[k].s, changed: true };
}
function seatClear() { props().setProperty('SN_SEAT', JSON.stringify({ tables: {} })); }
/* 관리자: 표 비밀번호 지정·수정(41번 이상 테이블 추가 등)
   - 시트에 직접 쓰지 않고 상태(SN_STATE.tablePw override)에 저장 → 서버 구현(shim)에 의존하지 않는다. */
function tablePwOverride(m) {
  if (!m) return {};
  try { const o = JSON.parse(String(m.tablePw || '{}')); return (o && typeof o === 'object') ? o : {}; } catch (x) { return {}; }
}
function setTablePw(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const n = String(b.table === undefined || b.table === null ? '' : b.table).trim();
  const pw = String(b.pw === undefined || b.pw === null ? '' : b.pw).trim();
  if (!/^\d{1,2}$/.test(n) || Number(n) < 1) return { ok: false, error: 'bad table' };
  if (!/^\d{3,6}$/.test(pw)) return { ok: false, error: 'bad pw' };
  const m = stateMap();
  const ov = tablePwOverride(m);
  ov[n] = pw;
  m.tablePw = JSON.stringify(ov);
  propSet('SN_STATE', JSON.stringify(m));
  /* 캐시된 미러도 고쳐서 다음 로그인에서 새 번호가 바로 먹히게 한다 */
  const mp = mirrorPw();
  if (mp.pws) { mp.pws[n] = pw; propSetJson('SN_MIRROR_PW', mp); }
  refreshView();
  return { ok: true, table: n, pw: pw };
}
function clearJoined(b) {
  if (String(b.pin) === String(getPinValue())) seatClear();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  props().setProperty('SN_JOINED', JSON.stringify({ tables: {} }));
  refreshView();
  return { ok: true };
}
function tableLogin(b) {
  const r = tableLoginCheck(b);
  if (!r || !r.ok) return r;
  const force = String(b.force) === '1' || String(b.force) === 'true';
  const seat = withLock(() => { const x = seatTake(b.table, b.dev, force); if (x.changed) refreshView(); return x; });
  if (!seat.ok) return { ok: false, error: 'in use' };
  markJoined(String(b.table).trim());
  return { ok: true, seat: seat.seat };
}
function tableLoginCheck(b) {
  ensureInit();
  const t = String(b.table).trim();
  const pw = String(b.pw).trim();
  /* 관리자가 지정한 표 비밀번호(41번 이상 등)를 가장 먼저 본다 */
  try {
    const ov = tablePwOverride(stateMap());
    if (ov[t] !== undefined) return { ok: ov[t] === pw };
  } catch (x) {}
  const m = mirrorPw();
  if (!m.pws) m.pws = {};
  if (m.pws[t] !== undefined) return { ok: m.pws[t] === pw };
  /* 미러에 없으면 시트에서 1회 확인 후 미러에 올린다 */
  let readOk = false;
  try {
    const rows = sh('tablepw').getDataRange().getValues().slice(1);
    readOk = true;
    rows.forEach(r => { const k = String(r[0]).trim(); if (k && m.pws[k] === undefined) m.pws[k] = String(r[1]).trim(); });
  } catch (x) { readOk = false; }
  if (m.pws[t] !== undefined) {
    withLock(() => {
      const cur = mirrorPw();
      if (!cur.pws) cur.pws = {};
      if (cur.pws[t] === undefined) cur.pws[t] = m.pws[t];
      propSetJson('SN_MIRROR_PW', cur);
    });
    return { ok: m.pws[t] === pw };
  }
  /* 등록된 표가 아니다. 아무 코드로나 통과시키지 않는다. */
  return { ok: false, error: readOk ? 'invalid' : 'unavailable' };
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
  /* 관리자가 지정한 번호까지 합쳐서 보여준다(41번 이상 표의 비밀번호 확인용) */
  let ov = {};
  try { ov = tablePwOverride(stateMap()); } catch (x) {}
  const all = {};
  Object.keys(m.pws || {}).forEach(k => { all[k] = String(m.pws[k]); });
  Object.keys(ov || {}).forEach(k => { all[k] = String(ov[k]); });
  return {
    ok: true,
    pws: Object.keys(all).map(k => [Number(k), all[k]]).sort((a, b) => a[0] - b[0])
  };
}
function highlightTeam(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  setState('highlightTeam', String(b.team || ''));
  refreshView();
  return { ok: true, team: String(b.team || '') };
}

/* ---------- 심사위원 점수 · 최종 결과 (v12-judge) ---------- */
const DEFAULT_PRIZE = '대상 상금 150만 짯';
function r1(x) { return Math.round(x * 10) / 10; }
function judgeList(m, n) {
  let a = [];
  try { a = typeof m.judge === 'string' ? JSON.parse(m.judge || '[]') : (Array.isArray(m.judge) ? m.judge : []); } catch (x) { a = []; }
  const out = [];
  for (let i = 0; i < n; i++) { const v = a[i]; out.push(v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v)); }
  return out;
}
function judgeWeight(m) {
  const w = Number(m.voteWeight);
  return (m.voteWeight === undefined || m.voteWeight === null || m.voteWeight === '' || !Number.isInteger(w) || w < 0 || w > 100) ? 50 : w;
}
function judgePrize(m) { const p = String(m.prize || '').trim(); return p || DEFAULT_PRIZE; }
/* ---------- 팀별 점수 투표 (v15) ---------- */
const VOTE_HEAD = ['timestamp', 'table', 'scores'];
const SCORE_MIN = 1, SCORE_MAX = 10;
function r2(x) { return Math.round(x * 100) / 100; }
/* 테이블이 보낸 점수 → {list} 또는 {error}. 배열·JSON 글자·"8|7|9"·"8,7,9" 모두 받는다. */
function scoreParse(raw, n) {
  let a = raw;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch (x) { a = a.split(/[|,]/); } }
  if (typeof a === 'number') a = [a];   /* 팀이 1개일 때 "8" */
  if (!Array.isArray(a)) return { error: '점수 형식이 올바르지 않습니다' };
  if (a.length !== n) return { error: '팀 수(' + n + ')만큼 점수가 있어야 합니다 (받은 개수 ' + a.length + ')' };
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = String(a[i] === null || a[i] === undefined ? '' : a[i]).trim();
    const x = Number(s);
    if (s === '' || !Number.isInteger(x) || x < SCORE_MIN || x > SCORE_MAX) return { error: (i + 1) + '번 팀 점수는 1~10 사이 정수여야 합니다' };
    out.push(x);
  }
  return { list: out };
}
/* 시트 칸("8|7|9") → 배열. 옛 1표 기록(숫자 하나)은 그대로 숫자로 둔다(집계에서 빠지고 selftest 가 알려 준다). */
function scoreCell(c) {
  const s = String(c === null || c === undefined ? '' : c).trim();
  if (s.indexOf('|') < 0) return Number(s);
  return s.split('|').map(Number);
}
function scoreRowOk(row, n) {
  return Array.isArray(row) && row.length === n && row.every(x => Number.isInteger(x) && x >= SCORE_MIN && x <= SCORE_MAX);
}
/* 팀별 평균 = 점수 합 ÷ 점수를 낸 테이블 수. 팀 수가 바뀌었으면 있는 칸까지만 센다. 형식이 다른 기록은 뺀다. */
function scoreAgg(v, n) {
  const sum = [], cnt = [];
  for (let i = 0; i < n; i++) { sum.push(0); cnt.push(0); }
  Object.keys((v && v.tables) || {}).forEach(t => {
    const row = v.tables[t];
    if (!Array.isArray(row)) return;
    for (let i = 0; i < n && i < row.length; i++) {
      const x = Number(row[i]);
      if (Number.isInteger(x) && x >= SCORE_MIN && x <= SCORE_MAX) { sum[i] += x; cnt[i]++; }
    }
  });
  return { sum: sum, cnt: cnt, avg: sum.map((s, i) => cnt[i] ? r2(s / cnt[i]) : 0) };
}
/* 순위 계산 — 화면에 보이는 소수 첫째 자리 값으로 비교해 "같은 점수인데 순위가 다른" 일이 없게 한다
   투표점수 = 평균(10점 만점) ÷ 10 × 투표 비율. 1위가 자동으로 만점이 되지 않는다(심사 점수와 같은 '만점 대비' 기준).
   평균은 소수 둘째 자리로 보여 주고, 투표점수도 그 값으로 계산해 화면 숫자끼리 맞게 한다. */
function computeFinal(teams, agg, judge, vw) {
  const jw = 100 - vw;
  const rows = teams.map((t, i) => {
    const voters = Number((agg.cnt || [])[i] || 0);
    const avg = voters ? Number(agg.avg[i]) : 0;
    const votePts = voters ? r1(avg * 10 / 100 * vw + 1e-9) : 0;
    const j = judge[i] === null || judge[i] === undefined ? null : Number(judge[i]);
    const judgePts = j === null ? 0 : r1(j / 100 * jw);
    return { i: i, team: t.name, song: t.song || '', avg: avg, voters: voters, votePts: votePts, judge: j, judgePts: judgePts, total: r1(votePts + judgePts), rank: 0 };
  });
  rows.forEach(a => { a.rank = 1 + rows.filter(b => b.total > a.total || (b.total === a.total && b.judgePts > a.judgePts)).length; });
  return rows.sort((a, b) => a.rank - b.rank || a.i - b.i);
}
/* ---------- 공개 단계(v15-reveal): 5등부터 한 순위씩 ---------- */
/* 팀 수 */
function teamCount(m) {
  const t = String((m && m.teams) || '1팀|2팀|3팀|4팀|5팀').split('|').filter(function (x) { return String(x).trim() !== ''; });
  return t.length ? t.length : 5;
}
/* 공개는 '3위까지' 한다 → 공개 단계 수 = 팀수 − 2 (6팀이면 4번 클릭: 6등→5등→4등→3등).
   그 다음 '대상 발표(최종 화면)' 버튼이 살아서 1·2등 두 팀만 남은 최종으로 넘어간다. */
function revealCount(n) { return Math.max(1, (Number(n) || 0) - 2); }
/* 공개 단계(0~팀수). 값이 잘못됐으면 0 */
function revealStepOf(m, n) {
  const v = Number(m && m.revealStep);
  if (!isFinite(v)) return 0;
  return Math.max(0, Math.min(Number(n) || 0, Math.floor(v)));
}
/* 현재 순위표(점수 포함) — 서버 내부 계산용. 화면 응답에는 절대 쓰지 않는다. */
function finalTable(m) {
  const teams = String((m && m.teams) || '').split('|');
  const songs = String((m && m.songs) || '').split('|');
  const n = teams.length;
  return computeFinal(teams.map(function (t, i) { return { name: t, song: songs[i] || '' }; }),
    scoreAgg(mirrorV(), n), judgeList(m, n), judgeWeight(m));
}
/* 관리자: '다음 순위 공개' — 낮은 순위부터(5등→4등→3등→2등→1등) 한 단계씩 */
function revealNext(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  if (String(m.mode || '').split('_')[0] !== 'result') return { ok: false, error: 'not result mode' };
  const n = teamCount(m);
  const maxStep = revealCount(n);                 /* 3위까지만 공개 */
  const cur = revealStepOf(m, n);
  if (cur >= maxStep) {                          /* 더 공개할 순위가 없으면 그대로 */
    return { ok: true, step: cur, total: n, remaining: 0, done: true, targetReady: true, last: null };
  }
  const step = cur + 1;
  m.revealStep = step;
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  const order = finalTable(m).slice(0).reverse();   /* 낮은 순위부터 */
  const last = order[step - 1];
  return {
    ok: true, step: step, total: n, remaining: Math.max(0, n - step),
    last: last ? { rank: last.rank, team: last.team, song: last.song || '' } : null
  };
}
/* 관리자: 공개를 처음부터(다시 5등부터) */
function revealReset(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  m.revealStep = 0;
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return { ok: true, step: 0, total: teamCount(m), remaining: teamCount(m) };
}
/* 관리자 전용: 그날 결과 스냅숏(점수 포함) — 'finalresult' 시트에 남긴다.
   ★ 스크린·참가자 폰 응답에는 절대 나가지 않는다(관리자 PIN 필수). */
function exportFinal(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const all = finalTable(m);
  const head = ['exportedAt', 'rank', 'team', 'song', 'avg', 'voters', 'votePts', 'judge', 'judgePts', 'total'];
  const rows = all.map(function (r) {
    return [new Date(), r.rank, r.team, r.song || '', r.avg, r.voters, r.votePts,
      r.judge === null || r.judge === undefined ? '' : r.judge, r.judgePts, r.total];
  });
  try {
    const s = sh('finalresult');
    if (s.getLastRow() === 0) s.appendRow(head);
    rows.forEach(function (r) { s.appendRow(r); });
  } catch (e) {
    return { ok: false, error: '결과 서류 저장 실패: ' + String(e && e.message ? e.message : e) };
  }
  refreshView();
  return { ok: true, rows: rows.length, sheet: 'finalresult', at: new Date().toISOString() };
}
/* ---------- 마무리(엔딩 크레딧) ---------- */
/* 대표님이 보낸 29개 목록(원문 그대로) — 시드 기본값('초기화하기' 를 눌러도 그대로 나온다).
   원문 첫 줄 '[2026 미얀마 한인회 송년의 밤]' = heading, 둘째 줄 '❤️함께해주시는 분들❤️' = title.
   아래 parseCredits() 가 이 원문을 항목으로 쪼갠다(파싱 규칙은 docs/parse-credits.js 참고). */
const DEFAULT_CREDITS_HEADING = '2026 미얀마 한인회 송년의 밤';
const DEFAULT_CREDITS_TITLE = '❤️함께해주시는 분들❤️';
const DEFAULT_CREDITS_END = '올해 한 해 수고 많으셨습니다. 감사합니다.';
const DEFAULT_CREDITS = [
  '[2026 미얀마 한인회 송년의 밤]',
  '❤️함께해주시는 분들❤️',
  '1. 한인회 서원호 회장 - 대한항공 서울 왕복 티켓 1매',
  '2. 서호그룹 서원호 회장 -  1,000만 짯',
  '3.  수랏간 한식당- 200만짯',
  '4. 지니투어 박찬수 대표 -200만짯',
  '5. 봉제협회 - 300만짯',
  '6. 한인회 김원석 부회장 -200만짯',
  '7. 파도골프 & Gym 강철승 대표 - 마스크 1000장',
  '8. KHM 강인식 회장 -500만짯',
  '9. 한인회 조영철 부회장-100만짯',
  '10. 미얀스타 정동진 회장 - 500만짯',
  '11. JBJ GLOBAL 정분자 회장 - 고급이불 10개(400만짯 상당)',
  '12. 로얄 KTV 최장훈 대표 로얄 노래방 사용권 10만짯 쿠폰 10장',
  '13. 김진란-유진(톱테이 대표): 김치 400인분',
  '14.다문화 가족 협회-300만짯',
  '15. 리얼스타 이수원 대표',
  '     협찬 200만쨧',
  '16. 그린가멘 이한철 이사',
  '     협찬 100 만짯',
  '17. 파리지엥 박구영 대표 200만짯',
  '18. 요진미얀마 황성택 법인장 100만짯',
  '19. 양곤시니어클럽 200만짯',
  '20. GENIWAVE 법무회계 김천환 100만짯',
  '21. 민주평통 (지회장 전종민) 100만짯',
  '22. 골든메모리 (서동재 대표) 100만짯',
  '23. 코코야자 (서동재 대표) 100만짯',
  '24. 나디아퍼시픽 신길원 대표 500만짯',
  '25. 더테이블 김민석 대표-200만짯',
  '26. 롯데호텔 - 숙박권1매(레이크뷰,2인조식포함)/주말 시푸드뷔페 1매(2인용)/주중 뷔페1매(2인용)',
  '27. 제이랜드 홍석철 대표 - 200만짯',
  '28. 채움 한은희 대표-100만짯',
  '29. 라온 미얀마 강연희 대표-100만짯'
].join('\n');
function judgeParse(raw, n) {
  let a = raw;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch (x) { a = a.split(','); } }
  if (!Array.isArray(a)) return { error: '심사 점수 형식이 올바르지 않습니다' };
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = a[i];
    if (v === null || v === undefined || String(v).trim() === '') { out.push(null); continue; }
    const x = Number(v);
    if (!isFinite(x) || x < 0 || x > 100) return { error: (i + 1) + '번 팀 심사 점수는 0~100 사이 숫자여야 합니다' };
    out.push(r1(x));
  }
  return { list: out };
}
function setJudgeScores(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const m = stateMap();
  const n = String(m.teams || '1팀|2팀|3팀|4팀|5팀|6팀').split('|').length;
  if (b.scores !== undefined) {
    const p = judgeParse(b.scores, n);
    if (p.error) return { ok: false, error: p.error };
    m.judge = JSON.stringify(p.list);
  }
  if (b.voteWeight !== undefined && b.voteWeight !== '') {
    const w = Number(b.voteWeight);
    if (!Number.isInteger(w) || w < 0 || w > 100) return { ok: false, error: '투표 비율은 0~100 사이 정수여야 합니다' };
    m.voteWeight = w;
  }
  if (b.prize !== undefined) m.prize = String(b.prize).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60);
  /* 점수·비율이 바뀌면 순위가 바뀔 수 있다 → 공개 단계는 0 으로 되돌린다
     (이미 공개한 순위와 새 순위가 어긋나지 않게). */
  m.revealStep = 0;
  propSet('SN_STATE', JSON.stringify(m));
  refreshView();
  return judgeInfo(m, true);
}
function getJudge(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  return judgeInfo(stateMap(), false);
}
/* 관리자 전용 응답. 미리 계산 순위(preview)는 투표가 열려 있는 동안엔 주지 않는다(득표 비공개 원칙). */
function judgeInfo(m, saved) {
  const teams = String(m.teams || '1팀|2팀|3팀|4팀|5팀|6팀').split('|');
  const songs = String(m.songs || '').split('|');
  const vw = judgeWeight(m);
  const scores = judgeList(m, teams.length);
  let preview = null;
  if (String(m.mode || '') !== 'vote_open') {
    preview = computeFinal(teams.map((t, i) => ({ name: t, song: songs[i] || '' })), scoreAgg(mirrorV(), teams.length), scores, vw);
  }
  const n = teams.length;
  const step = revealStepOf(m, n);
  return {
    ok: true, saved: !!saved, judge: { scores: scores, weights: { vote: vw, judge: 100 - vw }, prize: judgePrize(m) },
    preview: preview,
    reveal: { step: step, teams: n, remaining: Math.max(0, n - step) }
  };
}

/* ---------- 후원자 영상(엔딩 크레딧) — v16 ---------- */
const CREDITS_MAX_BYTES = 8000;   // 스크립트 속성 한 칸 한도(9KB) 안
function creditsRaw(all) {
  const c = propJsonFrom(all || propsAll(), 'SN_CREDITS', null);
  const d = CREDITS_DEFAULT;
  if (!c || typeof c !== 'object') return { heading: d.heading, title: d.title, credits: d.credits, end: d.end, speed: 'normal', saved: false };
  return { heading: c.heading || d.heading, title: c.title || d.title, credits: (c.credits === undefined || c.credits === null) ? d.credits : String(c.credits),
    end: c.end || d.end, speed: CREDITS_SPEEDS.indexOf(c.speed) >= 0 ? c.speed : 'normal', saved: true };
}
const CREDITS_SPEEDS = ['slow', 'normal', 'fast'];
function creditsOne(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max); }
function setCredits(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  /* 이름 두 벌을 받는다: 화면(heading·title·credits·end) / 옛 안(title=제목·subtitle=소제목·list·closing) */
  const newNames = b.heading !== undefined;
  const raw = String((b.credits !== undefined && b.credits !== null) ? b.credits : (b.list || '')).replace(/\r\n?/g, '\n');
  if (!parseCredits(raw).items.length) return { ok: false, error: '후원자 목록이 비어 있습니다' };
  const sp = String(b.speed || '');
  const c = {
    heading: creditsOne(newNames ? b.heading : b.title, 60),
    title: creditsOne(newNames ? b.title : b.subtitle, 60),
    credits: raw,
    end: String((b.end !== undefined && b.end !== null) ? b.end : (b.closing || '')).replace(/\r\n?/g, '\n').trim().slice(0, 200),
    speed: CREDITS_SPEEDS.indexOf(sp) >= 0 ? sp : 'normal',
    savedAt: Date.now()
  };
  const txt = JSON.stringify(c);
  if (unescape(encodeURIComponent(txt)).length > CREDITS_MAX_BYTES) return { ok: false, error: '후원자 목록이 너무 깁니다(줄여 주세요)' };
  propSet('SN_CREDITS', txt);
  const m = stateMap();
  if (String(m.mode || '').indexOf('credits') === 0) { m.creditsStartedAt = Date.now(); propSet('SN_STATE', JSON.stringify(m)); }   // 틀어 둔 중이면 새 내용으로 처음부터
  refreshView();
  return { ok: true, saved: true, count: creditsView(c).items.length };
}
function getCredits(b) {
  ensureInit();
  if (String(b.pin) !== String(getPinValue())) return { ok: false, error: 'auth' };
  const c = creditsRaw();
  return { ok: true, heading: c.heading, title: c.title, credits: c.credits, end: c.end, speed: c.speed, saved: c.saved, count: creditsView(c).items.length };
}
/* ▼ 아래 줄 해석기·기본 내용은 저장소의 credits-parse.js 와 같은 코드입니다(화면 미리보기와 결과가 같도록). 고칠 때는 두 곳을 함께. */
function parseCredits(raw) {
  var lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  var out = { title: '', subtitle: '', items: [] };
  var NUM = /^\s*\d+\s*[.)]\s*/;
  var rows = [];
  for (var i = 0; i < lines.length; i++) {
    var orig = lines[i].replace(/\\/g, '');           // 채팅 복사 때 붙는 '1\.' 의 \ 제거
    var t = orig.trim();
    if (!t) continue;
    if (!rows.length && !out.items.length) {
      var m = t.match(/^\[(.+)\]$/);
      if (m && !out.title) { out.title = m[1].trim(); continue; }
      if (/❤|♥|함께해/.test(t) && !out.subtitle && !NUM.test(t)) { out.subtitle = t; continue; }
    }
    rows.push({ text: t, num: NUM.test(t), indent: /^\s/.test(orig) });
  }
  var numbered = false;
  for (var j = 0; j < rows.length; j++) if (rows[j].num) { numbered = true; break; }
  var cur = null;
  for (var k = 0; k < rows.length; k++) {
    var r = rows[k];
    var cont = cur && (r.indent || (numbered && !r.num));
    if (cont) {
      cur.detail = cur.detail ? cur.detail + ' ' + r.text : r.text;
      continue;
    }
    cur = splitCredit(r.text.replace(NUM, ''));
    out.items.push(cur);
  }
  return out;
}
function splitCredit(s) {
  s = s.trim();
  var m;
  // 1) 구분자: 양쪽 중 한쪽이라도 띄운 '-', 또는 ':', 또는 숫자 바로 앞 '-'  (김진란-유진 같은 이름 속 '-'는 그대로)
  m = s.match(/^(.*?)(?:\s+-\s*|\s*-\s+|\s*:\s*|-(?=\s*\d))(.+)$/);
  if (m && m[1].trim()) return { name: m[1].trim(), detail: m[2].trim() };
  // 2) 직함 뒤에서 나누기: '... 대표 200만짯', '(서동재 대표) 100만짯'
  m = s.match(/^(.*?(?:^|\s|\()(?:대표|회장|부회장|이사|법인장|원장|지점장)\)?)\s+(.+)$/);
  if (m) return { name: m[1].trim(), detail: m[2].trim() };
  // 3) 끝의 금액: '양곤시니어클럽 200만짯'
  m = s.match(/^(.+?)\s+(\d[\d,.]*\s*만\s*\S*.*)$/);
  if (m) return { name: m[1].trim(), detail: m[2].trim() };
  return { name: s, detail: '' };
}

/* 기본 내용(대표님이 보내 주신 29곳, 번호 뺀 상태). 서버에 저장한 값이 없거나 옛 서버일 때 쓴다. */
var CREDITS_DEFAULT = {
  heading: '2026 미얀마 한인회 송년의 밤',
  title: '❤️함께해주시는 분들❤️',
  credits: "한인회 서원호 회장 - 대한항공 서울 왕복 티켓 1매\n서호그룹 서원호 회장 -  1,000만 짯\n수랏간 한식당- 200만짯\n지니투어 박찬수 대표 -200만짯\n봉제협회 - 300만짯\n한인회 김원석 부회장 -200만짯\n파도골프 & Gym 강철승 대표 - 마스크 1000장\nKHM 강인식 회장 -500만짯\n한인회 조영철 부회장-100만짯\n미얀스타 정동진 회장 - 500만짯\nJBJ GLOBAL 정분자 회장 - 고급이불 10개(400만짯 상당)\n로얄 KTV 최장훈 대표 로얄 노래방 사용권 10만짯 쿠폰 10장\n김진란-유진(톱테이 대표): 김치 400인분\n다문화 가족 협회-300만짯\n리얼스타 이수원 대표\n     협찬 200만쨧\n그린가멘 이한철 이사\n     협찬 100 만짯\n파리지엥 박구영 대표 200만짯\n요진미얀마 황성택 법인장 100만짯\n양곤시니어클럽 200만짯\nGENIWAVE 법무회계 김천환 100만짯\n민주평통 (지회장 전종민) 100만짯\n골든메모리 (서동재 대표) 100만짯\n코코야자 (서동재 대표) 100만짯\n나디아퍼시픽 신길원 대표 500만짯\n더테이블 김민석 대표-200만짯\n롯데호텔 - 숙박권1매(레이크뷰,2인조식포함)/주말 시푸드뷔페 1매(2인용)/주중 뷔페1매(2인용)\n제이랜드 홍석철 대표 - 200만짯\n채움 한은희 대표-100만짯\n라온 미얀마 강연희 대표-100만짯",
  end: '올해 한 해 수고 많으셨습니다. 감사합니다.',
  seconds: 0
};
/* 화면에 쓸 형태로: {heading, title, items, end} — 저장한 제목 칸이 있으면 그 값, 없으면 원문 첫 줄 */
function creditsView(c) {
  c = c || {};
  var raw = c.credits !== undefined ? c.credits : CREDITS_DEFAULT.credits;
  var p = parseCredits(raw);
  function pick(a, b, d) { a = String(a === undefined || a === null ? '' : a).trim(); if (a) return a; b = String(b || '').trim(); return b || d; }
  return {
    heading: pick(c.heading, p.title, CREDITS_DEFAULT.heading),
    title: pick(c.title, p.subtitle, CREDITS_DEFAULT.title),
    items: p.items,
    end: pick(c.end, '', CREDITS_DEFAULT.end)
  };
}
