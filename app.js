/* ============================================================
   2026 미얀마 한인회 송년회 — QR 참여 시스템 (정적 SPA)
   참석자 C화면(?table=N) / 관리자 A화면(?admin=1) / 스크린 B화면(?screen=auto|vote|quiz|result|transit|songmain|quizmain)
   백엔드: Google Apps Script (config.js의 API_URL)
   ============================================================ */
const qs = new URLSearchParams(location.search);
const API_URL = window.CONFIG.API_URL;
/* 백엔드 스위치: config.js 의 CONFIG.BACKEND 가 'firebase' 면 Firebase RTDB REST 로 바꾸고,
   아니면 아래 Apps Script GET 경로를 그대로 쓴다. (call(action, params) 계약은 동일) */
const FB_API = (window.SongNightAPI && window.SongNightAPI.enabled) ? window.SongNightAPI : null;

const $app = document.getElementById('app');
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

function card(inner){
  $app.innerHTML = `<div class="card"><div class="inner">${inner}</div></div>`;
}
/* 서버 호출은 전부 GET 한 가지로 보낸다.
   Apps Script 웹앱은 POST 본문을 읽지 않으므로(인수인계서 "POST 금지") POST를 쓰면
   요청 내용이 버려지고 기본 응답 {ok:true}만 돌아온다.
   - 값은 평평한 쿼리 파라미터로 보낸다: 서버가 table/team/qid/answer/pin/mode/open/q를
     쿼리에서 읽어 d를 덮어쓰기 때문(빠뜨리면 undefined로 덮인다).
   - 같은 값을 d(JSON)에도 넣는다: pw처럼 쿼리 목록에 없는 값은 d에서만 읽힌다.
   형태: call(action, params) -> Promise<JSON>. 실패 시 {ok:false, error:'network'|'timeout'}. */
/* 투표·정답은 40테이블이 한꺼번에 보내면 서버 잠금 앞에서 줄을 서서 응답이 20~40초 걸릴 수 있다
   (2026-12-18 실서버 40대 동시 측정: 전부 접수됐지만 15초 제한에 걸려 다시 보내기가 반복됨).
   그래서 쓰기 두 가지만 기다리는 시간을 35초로 늘린다. 화면 조회(getState)는 그대로 15초. */
const SLOW_WRITE = {vote:35000, quizAnswer:35000};
async function callOnce(action, params){
  const u = new URL(API_URL);
  u.searchParams.set('action', action);
  for(const [k,v] of Object.entries(params)){
    // 객체 값(문제 편집의 item 등)은 d 에만 싣는다 — 두 번 실으면 GET 주소 한계(약 12KB)를 넘을 수 있다
    // 긴 글(후원자 목록 원문 등)도 d 에만 싣는다 — 서버는 d 를 먼저 읽으므로 값은 같다
    if(v!==undefined && v!==null && typeof v!=='object' && String(v).length<=300) u.searchParams.set(k, String(v));
  }
  if(Object.keys(params).length) u.searchParams.set('d', JSON.stringify(params));
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), SLOW_WRITE[action] || 15000);
  try{
    const r = await fetch(u.toString(), {method:'GET', signal:ctrl.signal, cache:'no-store'});
    clearTimeout(timer);
    return await r.json();
  }catch(e){
    clearTimeout(timer);
    return {ok:false, error: e && e.name==='AbortError' ? 'timeout' : 'network'};
  }
}
/* 다시 보내도 되는 실패인가: 연결 끊김·시간 초과·HTML 오류 화면(=network)과
   Apps Script 쪽 일시 오류(동시 실행 한도, 락 대기 초과 등 "Exception: ..." 문구).
   투표·정답은 서버가 테이블별 중복을 막으므로 다시 보내도 표가 두 번 들어가지 않는다
   (첫 시도가 실제로는 들어갔다면 재시도는 'already voted'로 돌아오고, 화면은 완료로 처리). */
function retryable(r){
  const e = String(r && r.error || '');
  return e==='network' || e==='timeout' || /exception|lock|too many|service|unavailable|timed out/i.test(e);
}
/* 형태: call(action, params, opts) -> Promise<JSON>.
   getState 는 폴링이 곧 재시도이므로 한 번만 보낸다. 나머지는 최대 3회(0.6초·1.5초 + 흔들기).
   opts.onRetry(n) 로 "다시 보내는 중 (2/3)" 같은 표시를 할 수 있다. */
async function call(action, data, opts){
  if (FB_API) return FB_API.call(action, data||{});
  const params = Object.assign({}, data||{});
  // nextQuestion 은 다시 보내면 문제를 하나 건너뛸 수 있고, seedDemo 는 초기화라 한 번만 보낸다.
  // 새 문제 추가(saveQuestion, id 없음)도 다시 보내면 같은 문제가 두 번 생길 수 있어 한 번만 보낸다.
  const addQ = action==='saveQuestion' && !(params.item && params.item.id);
  const tries = (action==='getState' || action==='nextQuestion' || action==='seedDemo' || addQ) ? 1 : 3;
  let r;
  for(let i=1; i<=tries; i++){
    if(i>1){
      if(opts && opts.onRetry) try{ opts.onRetry(i, tries); }catch(e){}
      await new Promise(res=>setTimeout(res, (i===2?600:1500) + Math.random()*700));
    }
    r = await callOnce(action, params);
    if(r && r.ok) return r;
    if(!retryable(r)) return r;
  }
  return r;
}

/* ---------- 공통 도우미 ---------- */
const MODE_LABEL = {
  'idle': '⏸ 대기 화면', 'vote:open': '🎤 가왕전 투표 진행 중', 'vote:closed': '🗳 투표 마감 · 집계 중',
  'quiz:open': '❓ 퀴즈 진행 중', 'quiz:closed': '✔ 퀴즈 정답 공개', 'transit': '🎬 준비영상 상영 중',
  'result': '🏆 최종 결과 공개', 'winner': '👑 우승자 화면', 'songmain': '🎤 가왕전 메인화면', 'quizmain': '❓ 퀴즈 메인화면',
  'credits': '🎬 후원자 영상', 'credits_loop': '🔁 후원자 영상(반복)',
  'guests': '🎤 초청공연', 'prizes': '🎁 행운권 추첨'
};
function modeKey(st){
  const m = st && st.mode || 'idle';
  if(m==='vote' || m==='quiz') return m + (st.closed ? ':closed' : ':open');
  if(m==='transit' || m==='result' || m==='winner' || m==='songmain' || m==='quizmain' || m==='credits' || m==='credits_loop' || m==='guests' || m==='prizes') return m;
  return 'idle';
}
function modeLabel(st){
  const k = modeKey(st);
  let s = MODE_LABEL[k] || MODE_LABEL.idle;
  if(k.startsWith('quiz') && st.question) s += ` (${st.question.idx}번)`;
  /* 크레딧은 mode 하나('credits') + loop 플래그로 구분한다(반복이면 '반복 재생') */
  if(k==='credits') s += creditsLoopOf(st) ? ' (반복 재생)' : ' (마무리 · 마지막 인사에서 멈춤)';
  if(k==='credits_loop') s = '🔁 후원자 영상(반복)';
  if(k==='guests' || k==='prizes') s += evModeDetail(st, k);
  return s;
}
const ERR_TEXT = {auth:'PIN이 맞지 않습니다', network:'서버에 연결하지 못했습니다', timeout:'서버 응답이 늦습니다',
  'no question':'그 문제를 찾지 못했습니다', 'old server':'서버가 아직 옛 버전입니다 — Apps Script에 최신 서버 파일을 붙여넣고 새 버전으로 배포해 주세요', 'no questions':'등록된 문제가 없습니다'};
function errText(r){ return ERR_TEXT[r && r.error] || (r && r.error) || '알 수 없는 오류'; }
function h(tag, attrs, html){
  const el = document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){
    if(k==='class') el.className = v; else if(k==='text') el.textContent = v; else el.setAttribute(k, v);
  }
  if(html!=null) el.innerHTML = html;
  return el;
}
function hhmmss(d){ return d.toTimeString().slice(0,8); }

/* ---------- 참석자 (C화면: 테이블당 폰/태블릿 1대) ----------
   - 비밀번호는 localStorage에 둔다: 태블릿을 새로고침하거나 탭을 다시 열어도 그대로 이어진다.
   - 6초 폴링은 유지하되, 화면 종류(viewKey)가 바뀔 때만 다시 그린다.
     같은 화면이면 아무것도 건드리지 않으므로 고르던 보기·입력 중인 답이 지워지지 않는다. */
const PW_KEY = t => 'sn_tpw_' + t;
const DONE_KEY = (t, what) => 'sn_done_' + t + '_' + what;
function tablePw(t){ return localStorage.getItem(PW_KEY(t)) || sessionStorage.getItem(PW_KEY(t)) || ''; }

/* ---------- 한 테이블 = 폰 한 대 (서버 v19) ----------
   DEV: 이 폰의 고유값(서버에만 보냄). SEAT: 서버가 준 '지금 쓰는 폰' 표시. getState.seats 의 값과 다르면 다른 폰으로 바뀐 것이다. */
let DEV_ID = '';
function devId(){
  if(DEV_ID) return DEV_ID;
  try{ DEV_ID = localStorage.getItem('sn_dev') || ''; }catch(e){}
  if(!DEV_ID){
    DEV_ID = Array.from(crypto.getRandomValues(new Uint8Array(16)), x=>x.toString(16).padStart(2,'0')).join('');
    try{ localStorage.setItem('sn_dev', DEV_ID); }catch(e){}
  }
  return DEV_ID;
}
let mySeat = '';
async function seatLogin(tableNo, pw, force){
  const p = {table:tableNo, pw, dev:devId()}; if(force) p.force = 1;
  const r = await call('tableLogin', p);
  if(r.ok) mySeat = r.seat || '';
  return r;
}
const NETERR = r => r.error==='network' || r.error==='timeout' || r.error==='unavailable';
function stopGuest(){ clearTimeout(guestTimer); guestTimer = null; guestRun++; }
/* kind: 'ask' 두 번째 폰 · 'kicked' 로그아웃된 폰 · 'no' 아니요를 누른 폰 */
function seatScreen(tableNo, pw, kind){
  stopGuest(); mySeat = '';
  localStorage.removeItem(PW_KEY(tableNo)); sessionStorage.removeItem(PW_KEY(tableNo));
  const T = {
    ask: ['이미 로그인한 폰이 있습니다', '그래도 이 폰으로 로그인하시겠습니까?<br><span class="hint">"예"를 누르면 먼저 쓰던 폰은 자동으로 로그아웃됩니다.<br>이미 보낸 투표와 답은 그대로 남습니다.</span>'],
    kicked: ['로그아웃되었습니다', '이 테이블은 다른 폰에서 사용하고 있습니다.'],
    no: ['로그인하지 않았습니다', '먼저 로그인한 폰을 계속 사용해 주세요.']}[kind];
  card(`
    <h1 class="title">2026 송년의 밤</h1>
    <div class="tbl-badge">${tableNo}번 테이블</div>
    <div class="done" data-testid="seat-${kind}">${T[0]}</div>
    <p class="lead" style="word-break:keep-all">${T[1]}</p>
    ${kind==='ask' ? `<button class="btn" id="seatYes" data-testid="seat-yes">예, 이 폰으로 바꾸기</button>
      <button class="btn ghost" id="seatNo" data-testid="seat-no" style="margin-top:12px">아니요</button>`
      : `<button class="btn ghost" id="seatBack" data-testid="seat-back">이 폰으로 로그인하기</button>`}
    <div class="err" id="terr"></div>`);
  const on = (id, fn)=>{ const el = document.getElementById(id); if(el) el.addEventListener('click', fn); };
  on('seatNo', ()=>seatScreen(tableNo, pw, 'no'));
  on('seatBack', ()=>seatScreen(tableNo, pw, 'ask'));
  on('seatYes', async()=>{
    const y = document.getElementById('seatYes'), n = document.getElementById('seatNo');
    y.disabled = n.disabled = true; y.textContent = '바꾸는 중…';
    const r = await seatLogin(tableNo, pw, true);
    if(r.ok){ localStorage.setItem(PW_KEY(tableNo), pw); startGuest(tableNo); return; }
    if(!NETERR(r)){ tableGate(tableNo, '비밀번호가 맞지 않습니다'); return; }
    y.disabled = n.disabled = false; y.textContent = '예, 이 폰으로 바꾸기';
    document.getElementById('terr').textContent = '연결이 늦습니다. 다시 눌러 주세요';
  });
}

function guestShell(tableNo){
  card(`
    <h1 class="title">2026 송년의 밤</h1>
    <p class="sub">미얀마 한인회 송년회 가왕전 · 퀴즈 참여</p>
    <div class="tbl-badge">${tableNo}번 테이블</div>
    <div id="body" data-testid="guest-body">불러오는 중…</div>
    <p class="note">한 테이블당 한 번만 참여할 수 있습니다</p>
  `);
}
function tableGate(tableNo, msg){
  card(`
    <h1 class="title">2026 송년의 밤</h1>
    <p class="sub">미얀마 한인회 송년회 가왕전 · 퀴즈 참여</p>
    <div class="tbl-badge">${tableNo}번 테이블</div>
    <p class="lead">테이블 비밀번호 4자리를 입력해 주세요<br><span class="hint">(테이블 QR 스탠드 옆에 적혀 있습니다)</span></p>
    <input class="pin" id="tpw" maxlength="4" inputmode="numeric" autocomplete="off" placeholder="****" data-testid="table-pw">
    <button class="btn" id="tgo" data-testid="table-login">참여하기</button>
    <div class="err" id="terr" data-testid="table-err">${esc(msg||'')}</div>
  `);
  const go = async()=>{
    const pw = document.getElementById('tpw').value.trim();
    const err = document.getElementById('terr');
    if(!/^\d{4}$/.test(pw)){ err.textContent='4자리 숫자를 입력해 주세요'; return; }
    const btn = document.getElementById('tgo'); btn.disabled = true; btn.textContent = '확인 중…';
    const r = await seatLogin(tableNo, pw);
    btn.disabled = false; btn.textContent = '참여하기';
    if(r.error==='in use'){ seatScreen(tableNo, pw, 'ask'); return; }
    if(!r.ok){
      err.textContent = (r.error==='network'||r.error==='timeout'||r.error==='unavailable') ? '연결이 늦습니다. 다시 눌러 주세요' : '비밀번호가 맞지 않습니다';
      return;
    }
    localStorage.setItem(PW_KEY(tableNo), pw);
    startGuest(tableNo);
  };
  document.getElementById('tgo').addEventListener('click', go);
  document.getElementById('tpw').addEventListener('keydown', e=>{ if(e.key==='Enter') go(); });
}

async function attendee(tableNo){
  if(!(tableNo>=1 && tableNo<=TABLE_MAX)){ card('<p class="lead">테이블 번호가 올바르지 않습니다.<br>QR코드를 다시 스캔해 주세요.</p>'); return; }
  const urlPw = qs.get('pw');
  const saved = tablePw(tableNo), pw = saved || (/^\d{4}$/.test(urlPw||'') ? urlPw : '');
  if(pw){
    card(`<h1 class="title">2026 송년의 밤</h1><div class="tbl-badge">${tableNo}번 테이블</div><p class="lead">확인 중…</p>`);
    // 화면을 열 때마다 서버에서 비밀번호와 '지금 쓰는 폰'을 확인한다. 연결이 안 되면 일단 열고, 연결되면 guestTick 이 다시 확인한다.
    const r = await seatLogin(tableNo, pw);
    if(r.error==='in use'){ seatScreen(tableNo, pw, 'ask'); return; }
    if(!r.ok && !NETERR(r)){ localStorage.removeItem(PW_KEY(tableNo)); tableGate(tableNo, 'QR의 비밀번호가 맞지 않습니다. 직접 입력해 주세요'); return; }
    localStorage.setItem(PW_KEY(tableNo), pw);
    startGuest(tableNo); return;
  }
  tableGate(tableNo);
}

/* 참석자 폰 폴링: 5초 + 0~1.5초 흔들기.
   - 대기 화면에서 '투표 열기'·'문제 출제'를 누르면 폰이 최대 약 6.5초 안에 따라와야 한다
     (60초로 늦추면 관리자가 열어도 폰이 1분 동안 안 바뀌고, 퀴즈 '빠른 제출' 순위가 폴링 운에 좌우된다).
   - 읽기 비용: getState 는 캐시 1회·속성 0회. 공식 할당량 표의 '하루 90분/6시간'은
     'Triggers total runtime'(트리거 실행) 항목이며 웹앱 요청 한도로 문서화된 값이 아니다.
     근거: https://developers.google.com/apps-script/guides/services/quotas */
const GUEST_POLL_MS = 5000, GUEST_JITTER_MS = 1500;
let guestRun = 0, guestTimer = null, guestView = '', guestBusy = false;
function startGuest(tableNo){
  guestShell(tableNo); guestView = '';
  const tick = async()=>{
    if(guestBusy) return;
    guestBusy = true;
    try{ await guestTick(tableNo); } finally { guestBusy = false; }
  };
  clearTimeout(guestTimer);
  const run = ++guestRun;   // 로그아웃된 뒤 늦게 끝난 조회가 폴링을 되살리지 않게
  const loop = async()=>{ if(run!==guestRun) return; await tick(); if(run!==guestRun) return; guestTimer = setTimeout(loop, GUEST_POLL_MS + Math.random()*GUEST_JITTER_MS); };
  // 첫 조회도 0~1초 흩어서 시작한다(행사장에서 40대가 동시에 QR을 열 때 대비)
  guestTimer = setTimeout(loop, Math.random()*1000);
}
async function guestTick(tableNo){
  const body = document.getElementById('body'); if(!body) return;
  const run = guestRun, st = await call('getState');
  if(run!==guestRun) return;
  if(!st.ok){
    if(!guestView) body.innerHTML = '<p class="lead">⚠️ 연결을 기다리는 중입니다…<br><span class="hint">자동으로 다시 연결합니다</span></p>';
    return;
  }
  /* 다른 폰으로 바뀌었는지: 표시가 다르면 서버에 한 번 더 물어보고 정한다. 표시가 없으면(기록 지움) 그대로 쓴다. */
  const seat = st.seats && st.seats[tableNo];
  if(st.seats && (mySeat ? (seat && seat!==mySeat) : true)){
    const had = !!mySeat, pw = tablePw(tableNo), r = await seatLogin(tableNo, pw);
    if(run!==guestRun) return;
    if(r.error==='in use') return seatScreen(tableNo, pw, had ? 'kicked' : 'ask');
    if(!r.ok && !NETERR(r)){ stopGuest(); localStorage.removeItem(PW_KEY(tableNo)); return tableGate(tableNo, '비밀번호를 다시 입력해 주세요'); }
  }
  const k = modeKey(st);
  const qid = st.question ? st.question.id : '';
  // 이 폰에 남은 "완료" 표시는 서버 기록과 맞을 때만 믿는다(행사 전 초기화 뒤 남은 표시 제거).
  // 방금 보낸 것(60초 이내)은 서버 반영 전이라도 완료로 본다.
  const fresh = k2 => { const t = +(localStorage.getItem(k2+'_at')||0); return Date.now()-t < 60000; };
  const vKey = DONE_KEY(tableNo,'vote'), qKey = DONE_KEY(tableNo,'q_'+qid);
  const serverVoted = Array.isArray(st.votedTables) ? st.votedTables.map(Number).includes(+tableNo) : (+st.voteCount>0);
  if(localStorage.getItem(vKey) && !serverVoted && !fresh(vKey)){ localStorage.removeItem(vKey); }
  if(qid && localStorage.getItem(qKey) && !(st.answerOrder||[]).map(Number).includes(+tableNo) && !fresh(qKey)){ localStorage.removeItem(qKey); }
  const voted = !!localStorage.getItem(vKey) || (Array.isArray(st.votedTables) && serverVoted);   // 바꾼 폰에서도 '투표 완료'로 보인다
  const answered = qid && (!!localStorage.getItem(qKey) || (st.answerOrder||[]).map(Number).includes(+tableNo));
  const view = [k, qid, voted?'v':'', answered?'a':'', scoreVote(st)?'s':'', k==='credits' && creditsLoopOf(st)?'l':'', evGuestSig(st, k)].join('|');
  if(view === guestView) return;   // 같은 화면이면 손대지 않는다
  guestView = view;
  body.dataset.view = k;
  if(k==='vote:open' && !voted) return scoreVote(st) ? guestScore(body, tableNo, st) : guestVote(body, tableNo, st);
  if(k==='vote:open' && voted) return guestDone(body, '🗳 투표 완료!', scoreVote(st) ? scoreDoneText(localStorage.getItem(DONE_KEY(tableNo,'vote'))) : localStorage.getItem(DONE_KEY(tableNo,'vote')) + ' 에 투표하셨습니다');
  if(k==='vote:closed') return guestDone(body, '⏰ 투표가 마감되었습니다', '결과 발표를 기다려 주세요');
  if(k==='quiz:open' && st.question && !answered) return guestQuiz(body, tableNo, st.question);
  if(k==='quiz:open' && answered) return guestDone(body, '✅ 제출 완료!', '정답 공개를 기다려 주세요');
  if(k==='quiz:closed') return guestDone(body, '⏰ 답 입력이 마감되었습니다', '스크린에서 정답을 확인해 주세요');
  if(k==='result' || k==='winner') return guestDone(body, '🏆 결과 발표 중', '스크린을 봐 주세요');
  if(k==='credits' || k==='credits_loop') return creditsLoopOf(st)
    ? guestDone(body, '❤️ 함께해 주셔서 감사합니다', '스크린에 이번 행사를 후원해 주신 분들이 소개됩니다. 맛있게 드세요!')
    : guestDone(body, '❤️ 올해 한 해 수고 많으셨습니다', '함께해 주셔서 감사합니다. 즐거운 연말 보내세요!');
  if(k==='guests') return evGuestPhone(body, st);
  if(k==='prizes') return evPrizePhone(body, st);
  if(k==='songmain') return guestDone(body, '🎤 가왕전이 곧 시작됩니다', '투표가 열리면 이 화면에 팀 목록이 나옵니다');
  if(k==='quizmain') return guestDone(body, '❓ 퀴즈가 곧 시작됩니다', '문제가 나오면 이 화면에서 바로 답할 수 있습니다');
  if(k==='credits') return creditsLoopOf(st)
    ? guestDone(body, '❤️ 함께해 주셔서 감사합니다', '스크린에 이번 행사를 후원해 주신 분들이 소개됩니다. 맛있게 드세요!')
    : guestDone(body, '❤️ 올해 한 해 수고 많으셨습니다', '함께해 주셔서 감사합니다. 즐거운 연말 보내세요!');
  body.innerHTML = '<p class="lead">⏳ 운영진이 준비 중입니다.<br>조금만 기다려 주세요</p>';
}
function guestDone(body, title, sub){
  body.innerHTML = `<div class="done" data-testid="guest-done">${esc(title)}<br><span>${esc(sub)}</span></div>`;
}
function guestFail(r){
  return ({closed:'⏰ 이미 마감되었습니다', 'already voted':'이 테이블은 이미 투표했습니다', already:'이 테이블은 이미 제출했습니다',
    'bad scores':'모든 팀에 1~10점을 골라 주세요', 'old format':'화면이 새 버전으로 바뀌었습니다. 새로고침한 뒤 다시 보내 주세요',
    'stale question':'문제가 바뀌었습니다. 잠시 후 새 문제가 나옵니다', auth:'테이블 비밀번호가 맞지 않습니다',
    network:'전송하지 못했습니다. 신호를 확인하고 다시 눌러 주세요', timeout:'응답이 늦습니다. 다시 눌러 주세요'})[r.error]
    || '전송하지 못했습니다. 다시 눌러 주세요';
}
/* ---------- 가왕전 점수 투표 (서버 v15: 팀마다 1~10점) ----------
   - 서버가 getState 에 voteKind:'score10' 을 주면 점수 화면, 없으면(옛 서버 v14 이하) 기존 1팀 1표 화면.
     → 이 화면은 서버를 새 버전으로 바꾸기 전에 올려도 투표가 깨지지 않는다.
   - 모든 팀에 점수를 줘야 '점수 보내기'가 켜지고, 보내기 전에 한 번 더 확인한다. 보낸 뒤에는 고칠 수 없다(테이블당 1회).
   - 고르던 점수는 이 탭(sessionStorage)에 잠깐 보관해 화면이 다시 그려져도 남는다. */
function scoreVote(st){ return !!st && st.voteKind==='score10'; }
const SCORE_DRAFT = t => 'sn_sdraft_' + t;
function scoreDoneText(saved){
  return saved && saved!=='이미 다른 팀' ? saved : '모든 팀에 점수를 보냈습니다';
}
function guestScore(body, tableNo, st){
  const teams = st.teams || [], n = teams.length;
  const sig = teams.map(t=>t.name).join('|');
  let sc = new Array(n).fill(null);
  try{ const d = JSON.parse(sessionStorage.getItem(SCORE_DRAFT(tableNo))||'null'); if(d && d.sig===sig && Array.isArray(d.s) && d.s.length===n) sc = d.s; }catch(e){}
  const keep = ()=>{ try{ sessionStorage.setItem(SCORE_DRAFT(tableNo), JSON.stringify({sig, s:sc})); }catch(e){} };
  const btns = i => Array.from({length:10}, (_,k)=>`<button type="button" class="sc-b" data-i="${i}" data-v="${k+1}" data-testid="guest-score-${i+1}-${k+1}">${k+1}</button>`).join('');
  body.innerHTML = `<p class="sub sc-lead">오늘의 가왕은 누구? <b class="gold">팀마다 1~10점</b>을 매겨 주세요<br><span class="hint">10점이 가장 좋아요 · 모든 팀에 점수를 줘야 보낼 수 있습니다</span></p>
    <div class="sc-list" id="scList">${teams.map((t,i)=>`<div class="sc-team" data-i="${i}" data-testid="guest-score-team-${i+1}">
      <div class="sc-h"><span class="no">${i+1}</span><span class="tx">${(nm=>`<b>${esc(nm.main)}</b>${nm.sub ? `<em>${esc(nm.sub)}</em>` : ''}`)(splitName(t.name))}<small>♪ ${esc(t.song||'')}</small></span><span class="sc-v" data-role="v" data-testid="guest-score-value-${i+1}">—</span></div>
      <div class="sc-row">${btns(i)}</div></div>`).join('')}</div>
    <div class="sc-bar"><span class="sc-prog" id="scProg" data-testid="guest-score-progress"></span>
      <button class="btn" id="send" data-testid="guest-score-send" disabled>점수 보내기</button></div>
    <div class="sc-confirm" id="scConfirm" data-testid="guest-score-confirm" hidden></div>
    <div class="err" id="err" data-testid="guest-err"></div>`;
  const send = document.getElementById('send'), prog = document.getElementById('scProg'), conf = document.getElementById('scConfirm');
  const paint = ()=>{
    body.querySelectorAll('.sc-team').forEach(el=>{
      const i = +el.dataset.i, v = sc[i];
      el.classList.toggle('set', v!==null);
      el.querySelector('[data-role=v]').textContent = v===null ? '—' : v + '점';
      el.querySelectorAll('.sc-b').forEach(b=>b.classList.toggle('on', +b.dataset.v===v));
    });
    const done = sc.filter(v=>v!==null).length;
    send.disabled = done < n;
    prog.textContent = done < n ? `${done} / ${n}팀 점수 완료 · ${n-done}팀 남음` : `${n}팀 모두 점수를 매겼습니다`;
    prog.classList.toggle('ok', done===n);
  };
  body.querySelectorAll('.sc-b').forEach(b=>b.addEventListener('click', ()=>{
    sc[+b.dataset.i] = +b.dataset.v; keep(); paint();
    conf.hidden = true; send.hidden = false;
    document.getElementById('err').textContent = '';
  }));
  send.addEventListener('click', ()=>{
    if(sc.some(v=>v===null)){ document.getElementById('err').textContent = '모든 팀에 점수를 골라 주세요'; return; }
    conf.innerHTML = `<p class="sc-ask">이대로 보낼까요? <b>보낸 뒤에는 고칠 수 없습니다.</b></p>
      <ul class="sc-sum">${teams.map((t,i)=>`<li><span>${i+1}. ${esc(splitName(t.name).main)}</span><b>${sc[i]}점</b></li>`).join('')}</ul>
      <div class="sc-act"><button type="button" class="btn ghost" id="scBack" data-testid="guest-score-back">고치기</button>
      <button type="button" class="btn" id="scGo" data-testid="guest-score-confirm-send">이대로 보내기</button></div>`;
    conf.hidden = false; send.hidden = true;
    conf.scrollIntoView({block:'center', behavior:'smooth'});
    document.getElementById('scBack').addEventListener('click', ()=>{ conf.hidden = true; send.hidden = false; });
    document.getElementById('scGo').addEventListener('click', ()=>scoreSubmit(body, tableNo, teams, sc));
  });
  paint();
}
async function scoreSubmit(body, tableNo, teams, sc){
  const go = document.getElementById('scGo'), back = document.getElementById('scBack'), err = document.getElementById('err');
  go.disabled = true; back.disabled = true; go.textContent = '보내는 중…';
  body.querySelectorAll('.sc-b').forEach(b=>b.disabled = true);
  const r = await call('vote', {table:tableNo, scores:sc.join('|'), pw:tablePw(tableNo), dev:devId()}, {onRetry:(n,m)=>{ go.textContent = `다시 보내는 중… (${n}/${m})`; }});
  if(r.ok || r.error==='already voted'){
    const txt = r.ok ? `${teams.length}팀 모두에 점수를 보냈습니다` : '이미 다른 기기에서 점수를 보낸 테이블입니다';
    localStorage.setItem(DONE_KEY(tableNo,'vote'), txt);
    localStorage.setItem(DONE_KEY(tableNo,'vote')+'_at', Date.now());
    try{ sessionStorage.removeItem(SCORE_DRAFT(tableNo)); }catch(e){}
    guestView = '';
    return r.ok ? guestDone(body, '🗳 투표 완료!', txt) : guestDone(body, '🗳 이미 투표한 테이블입니다', '한 테이블당 한 번만 보낼 수 있습니다');
  }
  if(r.error==='closed'){ guestView=''; return guestDone(body, '⏰ 투표가 마감되었습니다', '결과 발표를 기다려 주세요'); }
  if(r.error==='moved') return seatScreen(tableNo, tablePw(tableNo), 'kicked');
  if(r.error==='auth'){ localStorage.removeItem(PW_KEY(tableNo)); return tableGate(tableNo, '비밀번호를 다시 입력해 주세요'); }
  body.querySelectorAll('.sc-b').forEach(b=>b.disabled = false);
  go.disabled = false; back.disabled = false; go.textContent = '다시 보내기'; err.textContent = guestFail(r);
}
/* 옛 서버(v14 이하)용: 테이블당 1팀 1표 */
function guestVote(body, tableNo, st){
  const teams = st.teams || [];
  let sel = null;
  body.innerHTML = `<p class="sub">오늘의 가왕은 누구? <b class="gold">1팀을 골라 주세요</b></p>` +
    teams.map((t,i)=>`<button type="button" class="team" data-i="${i}" data-testid="guest-team-${i+1}"><span class="no">${i+1}</span><span class="tx"><b>${esc(t.name)}</b><small>${esc(t.song||'')}</small></span></button>`).join('') +
    `<button class="btn" id="send" data-testid="guest-vote-send">투표하기</button><div class="err" id="err" data-testid="guest-err"></div>`;
  body.querySelectorAll('.team').forEach(el=>el.addEventListener('click', ()=>{
    body.querySelectorAll('.team').forEach(x=>x.classList.remove('sel'));
    el.classList.add('sel'); sel = +el.dataset.i;
    document.getElementById('err').textContent = '';
  }));
  document.getElementById('send').addEventListener('click', async()=>{
    const err = document.getElementById('err'), btn = document.getElementById('send');
    if(sel==null){ err.textContent = '팀을 먼저 골라 주세요'; return; }
    btn.disabled = true; btn.textContent = '보내는 중…';
    const r = await call('vote', {table:tableNo, team:sel, pw:tablePw(tableNo), dev:devId()}, {onRetry:(n,m)=>{ btn.textContent = `다시 보내는 중… (${n}/${m})`; }});
    if(r.ok || r.error==='already voted'){
      localStorage.setItem(DONE_KEY(tableNo,'vote'), r.ok ? teams[sel].name : '이미 다른 팀');
      localStorage.setItem(DONE_KEY(tableNo,'vote')+'_at', Date.now());
      guestView = '';  // 다음 폴링이 완료 화면을 그린다
      return r.ok ? guestDone(body, '🗳 투표 완료!', teams[sel].name + ' 에 투표하셨습니다')
                  : guestDone(body, '🗳 이미 투표한 테이블입니다', '한 테이블당 한 표입니다');
    }
    if(r.error==='closed'){ guestView=''; return guestDone(body, '⏰ 투표가 마감되었습니다', '결과 발표를 기다려 주세요'); }
    if(r.error==='moved') return seatScreen(tableNo, tablePw(tableNo), 'kicked');
  if(r.error==='auth'){ localStorage.removeItem(PW_KEY(tableNo)); return tableGate(tableNo, '비밀번호를 다시 입력해 주세요'); }
    btn.disabled = false; btn.textContent = '다시 보내기'; err.textContent = guestFail(r);
  });
}
function guestQuiz(body, tableNo, q){
  let sel = null;
  body.innerHTML = `<p class="sub">퀴즈 ${esc(q.idx)}번</p><div class="q-title" data-testid="guest-q-text">${esc(q.text)}</div>` +
    (q.type==='mc'
      ? (q.options||[]).map((o,i)=>`<button type="button" class="opt" data-i="${i}" data-testid="guest-opt-${i+1}"><b>${i+1}</b> ${esc(o)}</button>`).join('')
      : `<input class="pin text" id="ta" placeholder="답을 입력해 주세요" autocomplete="off" data-testid="guest-q-input">`) +
    `<button class="btn" id="send" data-testid="guest-q-send">제출하기</button><div class="err" id="err" data-testid="guest-err"></div>`;
  body.querySelectorAll('.opt').forEach(el=>el.addEventListener('click', ()=>{
    body.querySelectorAll('.opt').forEach(x=>x.classList.remove('sel'));
    el.classList.add('sel'); sel = +el.dataset.i;
    document.getElementById('err').textContent = '';
  }));
  document.getElementById('send').addEventListener('click', async()=>{
    const err = document.getElementById('err'), btn = document.getElementById('send');
    let answer;
    if(q.type==='mc'){ if(sel==null){ err.textContent='보기를 먼저 골라 주세요'; return; } answer = sel; }
    else { answer = (document.getElementById('ta').value||'').trim(); if(!answer){ err.textContent='답을 입력해 주세요'; return; } }
    btn.disabled = true; btn.textContent = '보내는 중…';
    const r = await call('quizAnswer', {table:tableNo, qid:q.id, answer, pw:tablePw(tableNo), dev:devId()}, {onRetry:(n,m)=>{ btn.textContent = `다시 보내는 중… (${n}/${m})`; }});
    if(r.ok || r.error==='already'){
      localStorage.setItem(DONE_KEY(tableNo,'q_'+q.id), '1');
      localStorage.setItem(DONE_KEY(tableNo,'q_'+q.id)+'_at', Date.now()); guestView = '';
      return guestDone(body, r.ok ? '✅ 제출 완료!' : '✅ 이미 제출한 테이블입니다', '정답 공개를 기다려 주세요');
    }
    if(r.error==='closed' || r.error==='stale question'){ guestView=''; return guestDone(body, guestFail(r), '잠시만 기다려 주세요'); }
    if(r.error==='moved') return seatScreen(tableNo, tablePw(tableNo), 'kicked');
  if(r.error==='auth'){ localStorage.removeItem(PW_KEY(tableNo)); return tableGate(tableNo, '비밀번호를 다시 입력해 주세요'); }
    btn.disabled = false; btn.textContent = '다시 보내기'; err.textContent = guestFail(r);
  });
}

/* ---------- 관리자 (A화면) ----------
   화면 뼈대는 로그인 직후 한 번만 만든다. 이후에는
   - 3초마다 getState로 받아 온 값을 각 칸(상태줄·득표·강조·출제중 표시)에만 써 넣고
   - 버튼을 누르면 그 버튼 자리에서 "처리 중 → ✅ 완료/⚠️ 실패"만 바꾼다.
   adminMain 전체를 다시 그리는 코드는 없다(결함 C).
   "기대 상태(expect)": 방금 누른 조작의 결과를 최대 15초 동안 화면에 우선 보여 준다.
   서버 반영이 늦어 옛 값이 한 번 더 와도 상태줄이 되돌아가지 않게 하기 위함(결함 A 완화). */
const ADMIN_KEY = 'sn_admin_pin';
const ADMIN_POLL_MS = 3000;
const A = { pin:'', st:null, questions:[], asked:new Set(), expect:null, timer:null, busy:false, lastOk:0, tab:'song' };

function adminGate(msg){
  card(`
    <h1 class="title">관리자 전용</h1>
    <p class="sub">2026 송년회 QR 운영 시스템</p>
    <input class="pin" id="pin" type="password" placeholder="PIN" maxlength="6" inputmode="numeric" autocomplete="off" data-testid="admin-pin">
    <button class="btn" id="go" data-testid="admin-login">관리자 화면 열기</button>
    <div class="err" id="err" data-testid="admin-login-err">${esc(msg||'')}</div>
  `);
  const until = +(localStorage.getItem('sn_lock_until')||0);
  const btn = document.getElementById('go'), err = document.getElementById('err');
  const lock = ms => {
    btn.disabled = true;
    const t = setInterval(()=>{
      const left = Math.ceil((+(localStorage.getItem('sn_lock_until')||0) - Date.now())/1000);
      if(left<=0){ clearInterval(t); btn.disabled=false; err.textContent=''; sessionStorage.setItem('sn_fails',0); return; }
      err.textContent = `비밀번호 5회 실패 — ${left}초 후 다시 시도해 주세요`;
    }, 500);
  };
  if(until > Date.now()) lock(until-Date.now());
  const go = async()=>{
    const pin = document.getElementById('pin').value.trim();
    if(!pin){ err.textContent='PIN을 입력해 주세요'; return; }
    btn.disabled = true; btn.textContent = '확인 중…';
    const r = await call('adminLogin', {pin});
    btn.disabled = false; btn.textContent = '관리자 화면 열기';
    if(r.ok){ sessionStorage.setItem(ADMIN_KEY, pin); sessionStorage.setItem('sn_fails',0); adminMain(pin); return; }
    if(r.error==='network' || r.error==='timeout'){ err.textContent='서버 연결이 늦습니다. 다시 눌러 주세요'; return; }
    const fails = +(sessionStorage.getItem('sn_fails')||0) + 1;
    sessionStorage.setItem('sn_fails', fails);
    if(fails>=5){ localStorage.setItem('sn_lock_until', Date.now()+30000); lock(30000); }
    else err.textContent = `비밀번호가 올바르지 않습니다 (${fails}/5)`;
  };
  btn.addEventListener('click', go);
  document.getElementById('pin').addEventListener('keydown', e=>{ if(e.key==='Enter') go(); });
}

async function adminResume(){
  const pin = sessionStorage.getItem(ADMIN_KEY);
  if(!pin) return adminGate();
  const r = await call('adminLogin', {pin});
  if(r.ok) return adminMain(pin);
  sessionStorage.removeItem(ADMIN_KEY);
  adminGate(r.error==='network'||r.error==='timeout' ? '서버 연결이 늦습니다. PIN을 다시 입력해 주세요' : '');
}

function adminMain(pin){
  A.pin = pin;
  try{ A.asked = new Set(JSON.parse(sessionStorage.getItem('sn_asked')||'[]')); }catch(e){ A.asked = new Set(); }
  $app.innerHTML = `
  <div class="admin-wrap" data-testid="admin-root">
    <header class="a-top">
      <div class="a-status" data-testid="admin-status">
        <span class="dot" id="aDot" title="서버 연결 상태"></span>
        <span class="a-now">지금 스크린: <b id="aMode" data-testid="admin-mode">불러오는 중…</b></span>
        <span class="a-hl">강조: <b id="aHl" data-testid="admin-highlight">없음</b></span>
        <span class="a-sync" id="aSync"></span>
      </div>
      <div class="a-quick" data-testid="admin-quick">
        <button class="btn ghost" data-act="credits" data-testid="act-credits-top">🎬 마무리 화면</button>
        <button class="btn ghost" data-act="creditsLoop" data-testid="act-credits-loop">🔁 후원자 영상 반복</button>
        <button class="btn ghost" data-act="idle" data-testid="act-idle-top">⏸ 대기 화면으로</button>
      </div>
      <nav class="tabs" role="tablist">
        <button class="tab on" data-tab="song" role="tab" data-testid="tab-song">🎤 가왕전</button>
        <button class="tab" data-tab="quiz" role="tab" data-testid="tab-quiz">❓ 퀴즈</button>
        <button class="tab" data-tab="transit" role="tab" data-testid="tab-transit">🎬 영상 · 마무리</button>
        <button class="tab" data-tab="event" role="tab" data-testid="tab-event">🎁 초청·행운권</button>
      </nav>
    </header>

    <main class="a-body">
      <section class="pane" id="pane-song" data-pane="song">
        <button class="btn ghost main-btn" data-act="songMain" data-testid="act-song-main">📺 가왕전 메인화면 스크린에 띄우기</button>
        <p class="pane-help">팀 카드를 누르면 스크린에 그 팀이 크게 강조됩니다. 득표와는 관계없습니다.</p>
        <div class="team-grid" id="teamGrid" data-testid="team-grid"></div>
        <div class="a-voted" data-testid="vote-status">
          <p class="a-joined" data-testid="joined-status">📱 QR로 입장한 테이블: <b id="aJoinedN" data-testid="joined-count">0</b>곳 <span id="aJoinedList" class="a-joined-list" data-testid="joined-list"></span></p>
          <p class="a-count">투표한 테이블: <b id="aVoteCount" data-testid="vote-count">0</b> / <span id="aTableCount" data-testid="vote-table-count">40</span></p>
          <p class="a-miss-h">아직 투표하지 않은 테이블 <span id="aMissN" data-testid="vote-missing-count"></span></p>
          <div class="a-miss" id="aMiss" data-testid="vote-missing"></div>
          <p class="pane-help" id="aVoteHelp">득표수는 투표 중에는 보이지 않고, 최종 결과 화면을 띄울 때 스크린에 공개됩니다.</p>
        </div>
        <div class="a-judge" id="aJudge" data-testid="judge-root">
          <div class="j-head"><b>⚖ 심사위원 점수</b><span class="j-step">투표 마감 뒤 ① 점수 저장 → ② 결과 공개 → ③ 다음 순위 공개 → ④ 대상 발표 → ⑤ 마무리 화면 → ⑥ 대기화면</span></div>
          <div class="j-weights">
            <label>투표 비율 <input type="number" min="0" max="100" step="1" id="jVw" value="50" data-testid="judge-vote-weight"> %</label>
            <span>/</span>
            <label>심사 비율 <input type="number" min="0" max="100" step="1" id="jJw" value="50" data-testid="judge-judge-weight"> %</label>
          </div>
          <p class="pane-help j-formula" id="jFormula" data-testid="judge-formula"></p>
          <div class="j-rows" id="jRows" data-testid="judge-rows"></div>
          <label class="j-prize">부상 문구 <input type="text" id="jPrize" maxlength="60" placeholder="대상 상금 150만 짯" data-testid="judge-prize"></label>
          <button type="button" class="btn" data-act="judgeSave" data-testid="judge-save">① ⚖ 심사 점수·비율 저장</button>
          <div class="j-msg" id="jMsg" data-testid="judge-msg"></div>
          <div class="j-preview" id="jPreview" data-testid="judge-preview" hidden></div>
          <p class="j-reveal" id="jReveal" data-testid="reveal-status"></p>
          <div class="j-flow">
            <button type="button" class="btn" data-act="resultReveal" data-testid="act-result-reveal">② 🏆 결과 공개</button>
            <button type="button" class="btn" data-act="revealNext" data-testid="act-reveal-next">③ ▶ 다음 순위 공개</button>
            <button type="button" class="btn" data-act="winner" data-testid="act-winner">④ 👑 대상 발표</button>
            <button type="button" class="btn" data-act="credits" data-testid="act-credits">⑤ 🎬 마무리 화면</button>
            <button type="button" class="btn ghost" data-act="idle" data-testid="act-idle-flow">⑥ ⏸ 대기화면으로</button>
          </div>
        </div>
      </section>

      <section class="pane" id="pane-quiz" data-pane="quiz" hidden>
        <button class="btn ghost main-btn" data-act="quizMain" data-testid="act-quiz-main">📺 퀴즈 메인화면 스크린에 띄우기</button>
        <div class="q-head" id="qHead">
          <p class="pane-help">문제를 누르면 바로 출제됩니다. 순서는 자유입니다.</p>
          <button type="button" class="btn ghost qe-open" data-qe="open" data-testid="qe-open">✏️ 문제 편집</button>
        </div>
        <div class="q-list" id="qList" data-testid="quiz-list"><p class="muted">문제 목록을 불러오는 중…</p></div>
        <div class="qe" id="qEdit" data-testid="qe-root" hidden></div>
        <div class="a-sub" id="qLive" data-testid="quiz-live" hidden>
          <b>제출한 테이블 (먼저 낸 순서 · 마감 뒤엔 각 답)</b>
          <div id="qOrder" class="order" data-testid="quiz-order">아직 없음</div>
        </div>
      </section>

      <section class="pane" id="pane-transit" data-pane="transit" hidden>
        <div class="a-credits" data-testid="credits-root">
          <div class="j-head"><b>🎬 후원자 영상 (엔딩 크레딧)</b><span class="j-step">언제든 누르면 스크린에 나오고, '대기 화면으로'로 돌아옵니다</span></div>
          <div class="cr-acts">
            <button type="button" class="btn" data-act="creditsLoop" data-testid="act-credits-loop-panel">🎬 후원자 영상 (반복)</button>
            <button type="button" class="btn" data-act="creditsOnce" data-testid="act-credits-once">🎬 마무리 화면 (1회 · 마지막 인사에서 멈춤)</button>
            <button type="button" class="btn ghost" data-act="creditsRestart" data-testid="act-credits-restart">⏮ 처음부터 다시</button>
            <button type="button" class="btn ghost" data-act="idle" data-testid="act-idle-credits">⏸ 대기 화면으로</button>
          </div>
          <p class="pane-help">반복: 식사 시간처럼 계속 틀어 둘 때 — 마지막 인사 뒤 잠시 멈췄다가 처음부터 다시 나옵니다. 마무리: 행사 끝 — 한 번 올라간 뒤 마지막 인사가 화면 가운데 남습니다.</p>
          <button type="button" class="btn ghost cr-edit-btn" data-act="creditsEdit" data-testid="credits-edit-open">✏️ 영상 내용 고치기 (제목 · 후원자 목록 · 마지막 인사 · 속도)</button>
          <div class="cr-edit" id="crEdit" data-testid="credits-edit" hidden>
            <label class="cr-f">제목 <input type="text" id="crHeading" maxlength="60" data-testid="credits-heading"></label>
            <label class="cr-f">소제목 <input type="text" id="crTitle" maxlength="60" data-testid="credits-title"></label>
            <label class="cr-f">후원자 목록 <small>한 줄에 한 분 · "이름 - 내용" 형식 · 번호는 있어도 자동으로 지웁니다</small>
              <textarea id="crList" rows="14" spellcheck="false" data-testid="credits-list"></textarea></label>
            <label class="cr-f">마지막 인사 <small>줄을 바꾸면 화면에서도 줄이 바뀝니다</small>
              <textarea id="crEnd" rows="2" maxlength="120" data-testid="credits-end"></textarea></label>
            <label class="cr-f cr-speed">올라가는 속도
              <select id="crSpeed" data-testid="credits-speed"><option value="slow">느리게</option><option value="normal" selected>보통</option><option value="fast">빠르게</option></select></label>
            <p class="cr-count" id="crCount" data-testid="credits-count"></p>
            <div class="cr-prev" id="crPrev" data-testid="credits-preview"></div>
            <button type="button" class="btn" data-act="creditsSave" data-testid="credits-save">💾 영상 내용 저장</button>
          </div>
          <div class="j-msg" id="crMsg" data-testid="credits-msg"></div>
        </div>
        <p class="pane-help">다음 코너로 넘어가기 전에 누르세요. 스크린에 준비영상(없으면 "잠시 후 시작합니다" 화면)이 나가고, 참석자 폰은 대기 화면이 됩니다.</p>
        <button class="big-act" data-act="transit" data-testid="act-transit">🎬 준비영상 스크린에 띄우기</button>
        <div class="a-sub">
          <b>다음에 이어서 누를 버튼</b>
          <div class="row2">
            <button class="btn ghost" data-act="voteOpen" data-testid="act-vote-open-2">🎤 가왕전 투표 열기</button>
            <button class="btn ghost" data-goto="quiz" data-testid="goto-quiz">❓ 퀴즈 탭으로</button>
          </div>
        </div>
      </section>

      <section class="pane" id="pane-event" data-pane="event" hidden>${evPaneHtml()}</section>

      <details class="a-tools" data-testid="admin-tools">
        <summary>⚙ 설정 · 준비 도구 (행사 전에만 사용)</summary>
        <div class="tool">
          <b>팀 이름 · 노래 바꾸기</b>
          <div id="teamEdit"></div>
          <div class="te-count"><button class="btn ghost" data-act="teamDel" data-testid="act-team-del">− 팀 빼기</button>
            <b id="teamCount" data-testid="team-count"></b>
            <button class="btn ghost" data-act="teamAdd" data-testid="act-team-add">+ 팀 추가</button></div>
          <p class="muted">팀 수를 바꾼 뒤에는 꼭 '팀 정보 저장'을 눌러 주세요. 투표를 받은 뒤에 팀 수를 바꾸면 그 표는 쓸 수 없으니, 행사 전에 정해 두세요.</p>
          <button class="btn ghost" data-act="saveTeams" data-testid="act-save-teams">팀 정보 저장</button>
        </div>
        <div class="tool">
          <b>화면 바로가기</b>
          <button class="btn ghost" data-act="result" data-testid="act-result">🏆 결과 공개 (확인 없이 바로)</button>
          <button class="btn ghost" data-act="idle" data-testid="act-idle">⏸ 대기 화면으로 (전체 마감)</button>
          <button class="btn ghost" data-act="creditsLoop" data-testid="act-credits-loop-2">🎬 후원자 영상 (반복)</button>
          <button class="btn ghost" data-act="creditsOnce" data-testid="act-credits-once-2">🎬 마무리 화면</button>
          <button class="btn ghost" data-act="hlClear" data-testid="act-hl-clear">강조 해제</button>
        </div>
        <div class="tool">
          <b>오늘 쓰는 테이블 (투표 현황 기준)</b>
          <div class="tc-row">
            <label><input type="radio" name="tbasis" value="joined" data-testid="table-basis-joined"> QR로 입장한 테이블만</label>
            <label><input type="radio" name="tbasis" value="count" data-testid="table-basis-count"> 1번부터</label>
            <input type="number" id="tableCountIn" min="1" max="44" inputmode="numeric" data-testid="table-count-input">번까지
            <button class="btn ghost" data-act="saveTableCount" data-testid="act-save-table-count">저장</button></div>
          <p class="muted" id="tableBasisInfo" data-testid="table-basis-info"></p>
          <p class="muted">'QR로 입장한 테이블만'(기본)은 폰으로 QR을 연 테이블만 세어서 "투표한 테이블 n / 입장한 수"와 '아직 투표하지 않은 테이블'을 보여 줍니다. 비어 있는 테이블은 목록에 나오지 않습니다. 직접 정하려면 '1번부터 ○번까지'를 고르고 저장하세요. QR은 44개 그대로 씁니다. 이 설정은 이 기기에 저장됩니다.</p>
          <button class="btn ghost" data-act="clearJoined" data-testid="act-clear-joined">QR 입장 기록 지우기 (행사 시작 전 시험 기록 정리)</button>
        </div>
        <div class="tool">
          <b>테이블 비밀번호 (QR 인쇄용)</b>
          <button class="btn ghost" data-act="showPws" data-testid="act-show-pws">비밀번호 목록 보기</button>
          <div id="pwList" class="pw-list"></div>
        </div>
        <div class="tool" data-testid="reset-tools">
          <b>구간별 초기화 (진행 기록만 지우기)</b>
          <p class="muted">팀 이름, 퀴즈 문제, 초청공연 목록, 경품 목록은 그대로 남습니다.</p>
          <div class="rs-grid">${RESET_REC.map(resetBtn).join('')}</div>
          <button class="btn" data-act="resetPart" data-part="records" data-testid="act-reset-records">🧹 진행 기록 모두 지우기 (행사 시작 전)</button>
        </div>
        <div class="tool danger" data-testid="reset-lists">
          <b>목록 비우기 (처음부터 새로 적을 때만)</b>
          <p class="muted">적어 둔 내용이 사라지고 되돌릴 수 없습니다. "비우기"라고 입력해야 지워집니다.</p>
          <div class="rs-grid">${RESET_LIST.map(resetBtn).join('')}</div>
          <details class="rs-demo"><summary>연습용으로 되돌리기</summary>
            <p class="muted">모든 투표와 답을 지우고, <b>팀 이름과 퀴즈 문제를 연습용 예시로 바꿉니다.</b> 행사 준비가 끝난 뒤에는 누르지 마세요. 초청공연과 경품은 남습니다.</p>
            <button class="btn ghost" data-act="seed" data-testid="act-seed">연습용 예시로 되돌리기</button></details>
        </div>
        <button class="btn ghost" data-act="logout" data-testid="act-logout">로그아웃</button>
      </details>
    </main>

    <footer class="a-dock">
      <div class="dock" data-dock="song">
        <button class="btn dock-main" data-act="voteToggle" id="voteToggle" data-testid="act-vote-toggle">🗳 투표 열기</button>
      </div>
      <div class="dock" data-dock="quiz" hidden>
        <button class="btn" data-act="reveal" data-testid="act-reveal">✔ 정답 공개 · 마감</button>
        <button class="btn ghost" data-act="backToVote" data-testid="act-back-vote">↩ 가왕전 메인으로</button>
      </div>
      <div class="dock" data-dock="event" hidden>
        <button class="btn ghost" data-act="gPrev" data-testid="act-guest-prev-dock">◀ 이전 무대</button>
        <button class="btn" data-act="gNext" data-testid="act-guest-next-dock">다음 무대 ▶</button>
        <button class="btn" data-act="pzNext" data-testid="act-prize-next-dock">다음 경품 ▶</button>
      </div>
      <div class="dock" data-dock="transit" hidden>
        <button class="btn" data-act="transit" data-testid="act-transit-dock">🎬 준비영상 띄우기</button>
      </div>
      <div class="toast" id="aToast" role="status" aria-live="polite" data-testid="admin-toast"></div>
    </footer>
  </div>`;
  document.body.classList.add('admin');
  $app.querySelector('.admin-wrap').addEventListener('click', adminClick);
  judgeBindWeights();
  adminTab(sessionStorage.getItem('sn_tab') || 'song');
  adminLoadQuestions();
  judgeLoad();
  creditsLoad();
  evBind();
  adminPoll();
  clearInterval(A.timer); A.timer = setInterval(adminPoll, ADMIN_POLL_MS);
}

function adminTab(name){
  A.tab = name; sessionStorage.setItem('sn_tab', name);
  $app.querySelectorAll('.tab').forEach(t=>t.classList.toggle('on', t.dataset.tab===name));
  $app.querySelectorAll('.pane').forEach(p=>{ p.hidden = p.dataset.pane!==name; });
  $app.querySelectorAll('.dock').forEach(d=>{ d.hidden = d.dataset.dock!==name; });
}

let toastTimer = null;
function toast(msg, bad){
  const el = document.getElementById('aToast'); if(!el) return;
  el.textContent = msg; el.className = 'toast show' + (bad?' bad':'');
  clearTimeout(toastTimer); toastTimer = setTimeout(()=>{ el.className='toast'; }, 5000);
}
// 버튼 자리 피드백: 처리 중(⏳) → 성공 ✅ 배지 5초 / 실패 ⚠️
function btnBusy(btn){
  if(!btn) return ()=>{};
  btn.disabled = true; btn.classList.add('busy');
  return ok => {
    btn.disabled = false; btn.classList.remove('busy');
    btn.querySelectorAll('.badge').forEach(b=>b.remove());
    const b = h('span', {class:'badge '+(ok?'ok':'bad'), 'data-testid':'badge'}, ok?'✅':'⚠️');
    btn.appendChild(b); setTimeout(()=>b.remove(), 5000);
  };
}
/* 구간별 초기화(서버 v22 resetPart) */
const RESET = {
  song:['🎤 가왕전 초기화','투표와 심사 점수, 결과 공개 단계를 지웁니다.','팀 이름과 노래, 심사 비율, 부상 문구는 그대로 남습니다.'],
  quiz:['❓ 퀴즈 답 초기화','테이블이 낸 답과 출제 표시를 지웁니다.','퀴즈 문제는 그대로 남습니다.'],
  guests:['🎵 초청공연 초기화','지금 무대 표시를 풀고 처음 순서로 되돌립니다.','단체와 곡 목록은 그대로 남습니다.'],
  prizes:['🎁 행운권 초기화','발표한 당첨 번호를 모두 지웁니다.','경품 목록은 그대로 남습니다.'],
  joined:['📱 QR 입장 초기화','입장 기록과 로그인한 폰 기록을 지웁니다.','비밀번호와 QR은 그대로입니다.'],
  records:['진행 기록 모두 지우기','투표, 심사 점수, 퀴즈 답, 당첨 번호, QR 입장 기록을 모두 지웁니다.','팀, 문제, 초청공연, 경품 목록은 그대로 남습니다.'],
  questions:['퀴즈 문제 모두 비우기','퀴즈 문제와 제출한 답을 모두 지웁니다.',''],
  guestlist:['초청공연 목록 비우기','적어 둔 단체와 곡을 모두 지웁니다.',''],
  prizelist:['경품 목록 비우기','적어 둔 경품과 당첨 번호를 모두 지웁니다.','']
};
const RESET_REC = ['song','quiz','guests','prizes','joined'], RESET_LIST = ['questions','guestlist','prizelist'];
function resetBtn(p){ return `<button class="btn ghost" data-act="resetPart" data-part="${p}" data-testid="act-reset-${p}">${RESET[p][0]}</button>`; }
async function resetPart(t){
  const p = t.dataset.part, R = RESET[p]; if(!R) return;
  if(RESET_LIST.includes(p)){ if((prompt(`${R[1]} 되돌릴 수 없습니다. 계속하려면 "비우기"라고 입력하세요.`)||'').trim() !== '비우기'){ toast('비우기를 취소했습니다'); return; } }
  else if(!confirm(`${R[0]}\n\n${R[1]}\n${R[2]}\n\n지울까요?`)) return;
  const done = btnBusy(t), r = await call('resetPart', {pin:A.pin, part:p}); done(!!(r.ok && r.part));
  if(!r.ok || !r.part){ toast('⚠️ 지우지 못했습니다: ' + (r.ok || r.error==='unknown action' ? '서버 업데이트(v22-reset)가 필요합니다' : errText(r)), true); return; }
  const all = p==='records';
  A.expect = null;
  if(all || p==='quiz' || p==='questions'){ A.asked.clear(); sessionStorage.removeItem('sn_asked'); adminLoadQuestions(); }
  if(all || p==='song') judgeLoad();
  if(p==='guestlist'){ EV.gDirty = false; EV.gSig = ''; }
  if(p==='prizelist') EV.pzDirty = false;
  if(all || p==='prizes' || p==='prizelist'){ EV.listSig = ''; EV.curSig = ''; EV.curFor = ''; EV.pzTyping = false; }
  const miss = document.getElementById('aMiss'); if(miss) miss.dataset.key = '';
  toast(`✅ ${R[0].replace(/^[^가-힣A-Z]+/,'')} 완료`);
  setTimeout(adminPoll, 200);
}
async function adminDo(btn, action, params, expect, okMsg, clearHl){
  const done = btnBusy(btn);
  const r = await call(action, Object.assign({pin:A.pin}, params||{}));
  // 화면 전환(메인화면·투표·결과·대기 등) 때는 '지금 무대' 강조도 함께 푼다.
  // 서버의 highlightTeam이 남아 있으면 다음 화면에도 그 가수가 계속 '지금 무대'로 떠서다.
  if(r.ok && clearHl){
    let h = await call('highlight', {pin:A.pin, team:''});
    if(!h.ok) h = await call('highlight', {pin:A.pin, team:''});
    if(h.ok) expect = Object.assign({}, expect||{}, {highlightTeam:''});
    else toast('⚠️ 화면은 바꿨지만 강조 해제에 실패했습니다 — "강조 해제"를 눌러 주세요', true);
  }
  done(!!r.ok);
  if(r.ok){
    if(expect){ A.expect = Object.assign({until: Date.now()+15000}, expect); }
    if(okMsg) toast(okMsg);
    adminRender();          // 기대 상태를 바로 화면에 반영
    setTimeout(adminPoll, 300);
  } else {
    toast('⚠️ 처리 실패: ' + errText(r) + ' — 다시 눌러 주세요', true);
    if(r.error==='auth'){ sessionStorage.removeItem(ADMIN_KEY); }
  }
  return r;
}

async function adminClick(e){
  const qe = e.target.closest('[data-qe]');
  if(qe){ if(!qe.disabled) qeClick(qe); return; }
  const t = e.target.closest('[data-tab],[data-act],[data-team],[data-qid],[data-goto]');
  if(!t || t.disabled) return;
  if(t.dataset.tab) return adminTab(t.dataset.tab);
  if(t.dataset.goto) return adminTab(t.dataset.goto);
  if(t.dataset.team!=null){
    const i = +t.dataset.team, team = ((A.st&&A.st.teams)||[])[i];
    if(!team) return;
    return adminDo(t, 'highlight', {team: team.name}, {highlightTeam: team.name}, `✅ 스크린에 ${i+1}번 팀을 강조했습니다`);
  }
  if(t.dataset.qid){
    const q = A.questions.find(x=>String(x.id)===t.dataset.qid); if(!q) return;
    const r = await adminDo(t, 'askQuestion', {qid:q.id}, {mode:'quiz', closed:false, qid:String(q.id), question:q},
      `✅ ${q.idx}번 문제를 출제했습니다 — 스크린·참석자 폰에 표시됩니다`, true);
    if(r.ok){ A.asked.add(String(q.id)); sessionStorage.setItem('sn_asked', JSON.stringify([...A.asked])); adminRender(); }
    return;
  }
  const act = t.dataset.act;
  const st = A.st || {};
  /* ★ 폴링(3초) 스냅샷은 그 사이에 낡아 있을 수 있다 — '결과 공개' 를 누른 직후 바로
     '다음 순위 공개' 를 누르면 아직 갱신 전 상태로 판단해 "먼저 결과 공개를 눌러 주세요" 로 막힌다.
     서버 상태를 판단에 쓰는 액션은 지금 서버에 직접 물어본다(판단 직전에 1회). */
  const freshState = async()=>{ try{ const s = await call('getState'); if(s && s.ok) A.st = s; }catch(e){} return A.st || {}; };
  if(act==='voteToggle'){
    const open = !(st.mode==='vote' && !st.closed);
    return adminDo(t, 'setMode', {mode:'vote', open}, {mode:'vote', closed:!open}, open ? '✅ 투표를 열었습니다' : '✅ 투표를 마감했습니다', true);
  }
  if(act==='voteOpen')
    return adminDo(t, 'setMode', {mode:'vote', open:true}, {mode:'vote', closed:false}, '✅ 가왕전 투표를 열었습니다', true);
  // 퀴즈 뒤 복귀는 투표를 열지 않고 가왕전 메인화면으로만 돌린다(투표는 "투표 열기"를 눌렀을 때만)
  if(act==='backToVote'){
    const r = await adminDo(t, 'setMode', {mode:'songmain', open:false}, {mode:'songmain', closed:true}, '✅ 스크린을 가왕전 메인화면으로 돌렸습니다 (투표는 닫힌 상태)', true);
    if(r.ok) adminTab('song');
    return r;
  }
  if(act==='reveal'){
    if(st.mode!=='quiz' && adminView().mode!=='quiz'){ toast('지금은 출제된 퀴즈가 없습니다', true); return; }   // 출제 직후(반영 중)에도 누를 수 있게
    return adminDo(t, 'setMode', {mode:'quiz', open:false}, {mode:'quiz', closed:true}, '✅ 정답을 공개하고 답 입력을 마감했습니다');
  }
  if(act==='transit') return adminDo(t, 'setMode', {mode:'transit', open:true}, {mode:'transit', closed:false}, '✅ 스크린에 준비영상을 띄웠습니다');
  if(act==='result')  return adminDo(t, 'setMode', {mode:'result', open:true}, {mode:'result', closed:false}, '✅ 결과 화면을 띄웠습니다 (5등부터 한 순위씩 공개)', true);
  if(act==='judgeSave') return judgeSave(t);
  if(act==='creditsLoop' || act==='creditsOnce' || act==='creditsRestart') return creditsPlay(t, act);
  if(act==='creditsSave') return creditsSave(t);
  if(EV_ACTS.has(act)) return evClick(t, act);
  if(act==='creditsEdit'){ const ed = document.getElementById('crEdit'); ed.hidden = !ed.hidden; return; }
  if(act==='resultReveal'){
    const fs = await freshState();
    if(fs.mode==='vote' && !fs.closed){ toast('먼저 투표를 마감해 주세요 (🗳 투표 마감하기)', true); return; }
    if(JG.dirty && !confirm('저장하지 않은 심사 점수가 있습니다. 저장하지 않고 결과를 공개할까요?')) return;
    const sc = (JG.data && JG.data.scores) || [];
    const n = (fs.teams||[]).length;
    const blank = []; for(let i=0;i<n;i++) if(sc[i]===null || sc[i]===undefined) blank.push(i+1);
    if(blank.length && !confirm(`심사 점수가 비어 있는 팀이 있습니다 (${blank.join(', ')}번). 빈 팀은 심사점수 0점으로 계산됩니다. 그래도 결과를 공개할까요?`)) return;
    return adminDo(t, 'setMode', {mode:'result', open:true}, {mode:'result', closed:false}, '✅ 결과 화면을 띄웠습니다 — "③ 다음 순위 공개"로 5등부터 한 순위씩 공개합니다', true);
  }
  if(act==='revealNext'){
    const fs = await freshState();
    if(fs.mode!=='result'){ toast('먼저 "② 결과 공개" 를 눌러 주세요', true); return; }
    const rv = fs.reveal || {step:0, teams:(fs.teams||[]).length, remaining:(fs.teams||[]).length};
    if(rv.remaining<=0){ toast('이미 3위까지 공개했습니다 — "④ 대상 발표" 를 누르세요', true); return; }
    return adminDo(t, 'revealNext', {}, null, '✅ 다음 순위를 공개했습니다');
  }
  if(act==='winner'){
    const fs = await freshState();
    const rv = fs.reveal || null;
    if(fs.mode==='result' && rv && !rv.targetReady){ toast(`아직 ${rv.remaining}개 순위가 공개되지 않았습니다 — "③ 다음 순위 공개"를 먼저 눌러 주세요`, true); return; }
    return adminDo(t, 'setMode', {mode:'winner', open:true}, {mode:'winner', closed:false}, '✅ 스크린에 대상(우승자) 화면을 띄웠습니다', true);
  }
  if(act==='credits') return adminDo(t, 'setMode', {mode:'credits', open:true, loop:false}, {mode:'credits', closed:false}, '✅ 스크린에 마무리(크레딧) 화면을 띄웠습니다 (한 번 올라가고 마지막 인사에서 멈춥니다)', true);
  /* 크레딧 재생(반복/1회/처음부터)은 위의 creditsPlay 로 처리한다. */
  if(act==='songMain') return adminDo(t, 'setMode', {mode:'songmain', open:false}, {mode:'songmain', closed:true}, '✅ 스크린에 가왕전 메인화면을 띄웠습니다', true);
  if(act==='quizMain') return adminDo(t, 'setMode', {mode:'quizmain', open:false}, {mode:'quizmain', closed:true}, '✅ 스크린에 퀴즈 메인화면을 띄웠습니다', true);
  if(act==='idle')    return adminDo(t, 'setMode', {mode:'idle', open:false}, {mode:'idle', closed:true}, '✅ 대기 화면으로 바꿨습니다', true);
  if(act==='hlClear') return adminDo(t, 'highlight', {team:''}, {highlightTeam:''}, '✅ 강조를 해제했습니다');
  if(act==='teamAdd'){ teamEditResize(1); return; }
  if(act==='teamDel'){ teamEditResize(-1); return; }
  if(act==='saveTeams'){
    const rows = [...document.querySelectorAll('#teamEdit .te-row')];
    const names = rows.map(r=>r.querySelector('[name=n]').value.trim().replace(/\|/g,'/'));
    const songs = rows.map(r=>r.querySelector('[name=s]').value.trim().replace(/\|/g,'/'));
    if(names.some(n=>!n)){ toast('팀 이름을 모두 채워 주세요', true); return; }
    return adminDo(t, 'setTeams', {teams:names.join('|'), songs:songs.join('|')}, null, '✅ 팀 정보를 저장했습니다');
  }
  if(act==='saveTableCount'){
    const basis = (document.querySelector('input[name=tbasis]:checked')||{}).value || 'joined';
    const n = parseInt(document.getElementById('tableCountIn').value, 10);
    if(basis==='count' && !(n>=1 && n<=TABLE_MAX)){ toast(`테이블 번호는 1~${TABLE_MAX} 사이로 적어 주세요`, true); return; }
    localStorage.setItem('sn_table_basis', basis);
    if(n>=1 && n<=TABLE_MAX) localStorage.setItem('sn_table_count', String(n));
    const box = document.getElementById('aMiss'); if(box) box.dataset.key = '';
    if(A.st) adminMissing(A.st);
    toast(basis==='joined' ? '✅ 투표 현황을 QR로 입장한 테이블 기준으로 봅니다' : `✅ 투표 현황을 1~${n}번 테이블 기준으로 봅니다`); return;
  }
  if(act==='resetPart') return resetPart(t);
  if(act==='clearJoined'){
    if(!confirm('QR 입장 기록을 모두 지울까요? 폰이 다시 화면을 열거나 투표·답을 내면 다시 기록됩니다.')) return;
    const done = btnBusy(t); const r = await call('clearJoined', {pin:A.pin}); done(!!r.ok);
    if(!r.ok){ toast('⚠️ 지우지 못했습니다: ' + (r.error==='auth' ? 'PIN 확인' : '서버 업데이트(v18-tables)가 필요합니다'), true); return; }
    if(A.st) A.st.joinedTables = []; const box = document.getElementById('aMiss'); if(box) box.dataset.key = ''; if(A.st) adminMissing(A.st);
    toast('✅ QR 입장 기록을 지웠습니다'); return;
  }
  if(act==='showPws'){
    const done = btnBusy(t);
    const r = await call('listTablePws', {pin:A.pin}); done(!!r.ok);
    const box = document.getElementById('pwList');
    if(!r.ok){ toast('⚠️ 목록을 불러오지 못했습니다: '+errText(r), true); return; }
    box.innerHTML = (r.pws||[]).map(([n,p])=>`<span><b>${esc(n)}</b>${esc(p)}</span>`).join('');
    return;
  }
  if(act==='seed'){
    const ans = prompt('투표와 답이 모두 지워지고, 팀 이름과 퀴즈 문제가 연습용 예시로 바뀝니다. 계속하려면 "초기화"라고 입력하세요.');
    if(ans!=='초기화'){ toast('초기화를 취소했습니다'); return; }
    const r = await adminDo(t, 'seedDemo', {}, {mode:'idle', closed:true, highlightTeam:''}, '✅ 초기화했습니다');
    if(r.ok){
      A.asked.clear(); sessionStorage.removeItem('sn_asked');
      Object.keys(localStorage).filter(k=>k.startsWith('sn_done_')).forEach(k=>localStorage.removeItem(k));
      adminLoadQuestions();
    }
    return;
  }
  if(act==='logout'){
    clearInterval(A.timer); sessionStorage.removeItem(ADMIN_KEY); location.href='?admin=1';
  }
}

async function adminLoadQuestions(){
  const box = document.getElementById('qList'); if(!box) return;
  const r = await call('listQuestions', {pin:A.pin});
  if(!r.ok || !Array.isArray(r.questions)){
    box.innerHTML = `<p class="err">문제 목록을 불러오지 못했습니다 (${esc(errText(r))}) <button class="btn ghost inline" data-act="reloadQ" data-testid="quiz-reload">다시 불러오기</button></p>`;
    box.querySelector('[data-act=reloadQ]').addEventListener('click', ev=>{ ev.stopPropagation(); box.innerHTML='<p class="muted">다시 불러오는 중…</p>'; adminLoadQuestions(); });
    return;
  }
  adminSetQuestions(r.questions);
}
function adminSetQuestions(list){
  const box = document.getElementById('qList'); if(!box) return;
  A.questions = (list||[]).slice().sort((a,b)=>(+a.idx)-(+b.idx));
  box.innerHTML = A.questions.map(q=>`
    <button type="button" class="q-item" data-qid="${esc(q.id)}" data-testid="quiz-item-${esc(q.idx)}">
      <span class="no">${esc(q.idx)}</span>
      <span class="tx"><b>${esc(q.text)}</b><small>${q.type==='mc'?'객관식':'단답형'} · 정답: ${esc(q.type==='mc' ? ((q.options||[])[+q.answer]??q.answer) : (q.answer||q.answerText||''))}</small></span>
      <span class="tag" data-role="tag"></span>
    </button>`).join('') || '<p class="muted">등록된 문제가 없습니다 — "✏️ 문제 편집"에서 추가하세요</p>';
  adminRender();
  if(QE.on) qeRender();
}

async function adminPoll(){
  if(A.busy) return;
  A.busy = true;
  try{
    const st = await call('getState');
    if(st.ok){ A.st = st; A.lastOk = Date.now(); }
    adminRender(!st.ok);
  } finally { A.busy = false; }
}

// 서버 값 + 기대 상태를 합친 "지금 보여 줄 상태"
function adminView(){
  const st = Object.assign({}, A.st || {});
  const ex = A.expect;
  if(ex){
    const qid = st.question ? String(st.question.id) : '';
    const caught = (ex.mode===undefined || (st.mode===ex.mode && (ex.closed===undefined || !!st.closed===ex.closed)))
      && (ex.qid===undefined || qid===ex.qid) && (ex.highlightTeam===undefined || (st.highlightTeam||'')===ex.highlightTeam);
    if(caught || Date.now()>ex.until){ A.expect = null; }
    else {
      if(ex.mode!==undefined){ st.mode = ex.mode; st.closed = ex.closed; }
      if(ex.question) st.question = ex.question;
      if(ex.highlightTeam!==undefined) st.highlightTeam = ex.highlightTeam;
      st._pending = true;
    }
  }
  return st;
}

function adminRender(failed){
  const st = adminView();
  const $ = id => document.getElementById(id);
  if(!$('aMode')) return;
  // 상태줄
  if(A.st){ $('aMode').textContent = modeLabel(st) + (st._pending ? ' · 반영 중' : ''); }
  $('aMode').dataset.mode = modeKey(st);
  $('aHl').textContent = evHlText(st.highlightTeam) || '없음';
  const stale = !A.lastOk || Date.now()-A.lastOk > 10000;
  $('aDot').className = 'dot ' + (stale ? 'bad' : (failed ? 'warn' : 'ok'));
  $('aSync').textContent = A.lastOk ? (stale ? '⚠️ 서버 연결 끊김 — 마지막 확인 '+hhmmss(new Date(A.lastOk)) : '확인 '+hhmmss(new Date(A.lastOk))) : '';
  if(!A.st) return;
  evRender(st);

  // 팀 카드: 처음 한 번 만들고, 이후에는 글자·득표·강조 클래스만 바꾼다
  const teams = st.teams || [], votes = st.votes || [];
  const showVotes = (st.mode==='result' || st.mode==='winner') && votes.length===teams.length;   // 득표수는 최종 결과 때만
  const grid = $('teamGrid');
  if(grid.children.length !== teams.length){
    grid.innerHTML = teams.map((t,i)=>`
      <button type="button" class="t-card" data-team="${i}" data-testid="team-card-${i+1}">
        <span class="no">${i+1}</span><span class="nm"></span><span class="sg"></span>
        <span class="vt" hidden><span data-role="pre"></span><b data-role="v">0</b><span data-role="u">표</span></span><span class="on-air">스크린 강조 중</span>
      </button>`).join('');
    adminTeamEditor(teams);
  }
  teams.forEach((t,i)=>{
    const c = grid.children[i];
    c.querySelector('.nm').textContent = t.name;
    c.querySelector('.sg').textContent = t.song || '';
    const sv = scoreVote(st);
    c.querySelector('[data-role=v]').textContent = sv ? fmt2(votes[i]) : (votes[i] ?? 0);
    c.querySelector('[data-role=pre]').textContent = sv ? '평균 ★ ' : '';
    c.querySelector('[data-role=u]').textContent = sv ? '점' : '표';
    c.querySelector('.vt').hidden = !showVotes;
    c.classList.toggle('hl', !!st.highlightTeam && st.highlightTeam===t.name);
  });
  $('aVoteCount').textContent = st.voteCount ?? votes.reduce((a,b)=>a+(+b||0),0);
  /* 공개 진행 표시(5등부터 한 순위씩) */
  const rv = st.reveal || null;
  const rEl = $('jReveal');
  if(rEl){
    if(st.mode==='result' && rv){
      rEl.textContent = rv.remaining>0
        ? `공개 ${rv.step}/${rv.revealCount||rv.teams} · 남은 공개 ${rv.remaining}개 — "③ 다음 순위 공개"를 누를 때마다 낮은 순위부터 한 순위씩 나갑니다`
        : `공개 ${rv.step}/${rv.revealCount||rv.teams} · 3위까지 모두 공개했습니다 — "④ 대상 발표"를 누르세요`;
      rEl.classList.toggle('done', rv.remaining<=0);
    } else if(st.mode==='winner'){
      rEl.textContent = '대상(우승자) 화면입니다';
    } else if(st.mode==='credits'){
      rEl.textContent = '마무리(크레딧) 화면입니다';
    } else {
      rEl.textContent = '결과 공개(②) 후 "③ 다음 순위 공개"로 5등부터 한 순위씩 공개합니다';
      rEl.classList.remove('done');
    }
  }
  if(scoreVote(st) !== JG.score){ JG.score = scoreVote(st); judgeSetWeights(+document.getElementById('jVw').value||50); judgePreview(); scoreHelp(); }
  judgeRows(teams);
  adminMissing(st);
  const vt = $('voteToggle');
  const voteOpen = st.mode==='vote' && !st.closed;
  if(!vt.classList.contains('busy')){
    vt.firstChild && vt.firstChild.nodeType===3 ? (vt.firstChild.nodeValue = voteOpen ? '🗳 투표 마감하기' : '🗳 투표 열기') : (vt.textContent = voteOpen ? '🗳 투표 마감하기' : '🗳 투표 열기');
    vt.classList.toggle('closing', voteOpen);
  }

  // 퀴즈 목록 표시
  const curQ = st.mode==='quiz' && st.question ? String(st.question.id) : '';
  document.querySelectorAll('.q-item').forEach(el=>{
    const id = el.dataset.qid, tag = el.querySelector('[data-role=tag]');
    const live = id===curQ;
    el.classList.toggle('live', live);
    el.classList.toggle('done', !live && A.asked.has(id));
    tag.textContent = live ? (st.closed ? '정답 공개됨' : '출제 중') : (A.asked.has(id) ? '출제했음' : '');
  });
  const qLive = $('qLive');
  qLive.hidden = !curQ;
  if(curQ){
    const ao = st._pending ? [] : (st.answerOrder || []);
    const al = st._pending || !st.closed ? [] : quizSorted(st.answers);
    const qq = st.question;
    if(al.length && qq){
      // 마감 뒤 서버가 답안을 주면 테이블별 답을 함께 보인다(정답은 ✓, 주관식은 단순 비교라 참고용)
      const right = al.filter(x=>quizIsRight(qq, x.answer)).length;
      $('qOrder').innerHTML = `<div class="ao-sum">총 ${al.length}개 테이블 · 정답 ${right}개</div>` + al.map((x,i)=>{
        const ok = quizIsRight(qq, x.answer);
        return `<div class="ao-row${ok ? ' ok' : ''}" data-testid="quiz-answer-${esc(x.table)}"><span>${i+1}위 ${esc(x.table)}번</span><b>${esc(quizAnswerLabel(qq, x.answer))}</b>${ok ? '<em>✓</em>' : ''}</div>`;
      }).join('');
    } else {
      $('qOrder').textContent = ao.length ? ao.map((t,i)=>`${i+1}위 ${t}번`).join('  ·  ') + `  (총 ${ao.length}개 테이블)` : '아직 없음';
    }
  }
}

/* 팀 수는 관리자에서 늘리고 줄인다(2~12팀). 저장 전까지는 화면 안에서만 바뀐다. */
const TEAM_MIN = 2, TEAM_MAX = 12;
function teamRowHtml(t, i){
  return `<div class="te-row"><span>${i+1}</span>
    <input name="n" value="${esc(t.name||'')}" placeholder="팀 이름" data-testid="team-edit-name-${i+1}">
    <input name="s" value="${esc(t.song||'')}" placeholder="노래" data-testid="team-edit-song-${i+1}"></div>`;
}
function teamCountLabel(){
  const box = document.getElementById('teamEdit'), el = document.getElementById('teamCount');
  if(box && el) el.textContent = box.querySelectorAll('.te-row').length + '팀';
}
function adminTeamEditor(teams){
  const box = document.getElementById('teamEdit'); if(!box) return;
  box.innerHTML = teams.map((t,i)=>teamRowHtml(t,i)).join('');
  teamCountLabel();
}
function teamEditResize(delta){
  const box = document.getElementById('teamEdit'); if(!box) return;
  const rows = box.querySelectorAll('.te-row'), n = rows.length;
  if(delta > 0){
    if(n >= TEAM_MAX){ toast(`팀은 최대 ${TEAM_MAX}팀까지입니다`, true); return; }
    box.insertAdjacentHTML('beforeend', teamRowHtml({name:'', song:''}, n));
    box.lastElementChild.querySelector('[name=n]').focus();
  } else {
    if(n <= TEAM_MIN){ toast(`팀은 최소 ${TEAM_MIN}팀이 필요합니다`, true); return; }
    rows[n-1].remove();
  }
  teamCountLabel();
}

/* ---------- 심사위원 점수 (관리자 가왕전 탭) ----------
   서버(v13): setJudgeScores 로 팀별 심사 점수(0~100, 빈 칸 허용)·투표 비율·부상 문구를 저장하고,
   getJudge 로 저장된 값과 "미리 계산 순위"(투표 마감 뒤에만, 관리자 화면 전용)를 받는다.
   스크린·폰에는 결과 공개(result)·우승자(winner) 전에는 점수가 절대 나가지 않는다(getState 에 없음). */
const JG = { data:null, preview:null, dirty:false, sig:'', old:false, score:false };
function judgeFormulaText(vw){
  const jw = 100 - vw;
  if(JG.score) return `최종점수(100점) = 투표점수(그 팀 평균 점수 ÷ 10 × ${vw}) + 심사점수(심사 점수 ÷ 100 × ${jw}). 평균 = 테이블들이 매긴 1~10점의 합 ÷ 점수를 낸 테이블 수. 동점이면 심사점수 높은 팀 우선, 그래도 같으면 공동 순위.`;
  return `최종점수(100점) = 투표점수(그 팀 득표 ÷ 최다 득표 × ${vw}) + 심사점수(심사 점수 ÷ 100 × ${jw}). 동점이면 심사점수 높은 팀 우선, 그래도 같으면 공동 순위.`;
}
const fmt2 = x => (Math.round((+x||0)*100)/100).toFixed(2);
/* 관리자 안내 문구도 투표 방식에 맞춘다 */
function scoreHelp(){
  const el = document.getElementById('aVoteHelp'); if(!el) return;
  el.textContent = '점수(평균·투표점수·심사점수·합계)는 스크린에도 참가자 폰에도 나오지 않습니다. 관리자 미리보기와 결과 서류에만 남습니다.';
}
function judgeSetWeights(vw, from){
  vw = Math.max(0, Math.min(100, Math.round(+vw||0)));
  const a = document.getElementById('jVw'), b = document.getElementById('jJw'); if(!a) return;
  if(from!=='vw') a.value = vw;
  if(from!=='jw') b.value = 100 - vw;
  document.getElementById('jFormula').textContent = judgeFormulaText(vw);
}
function judgeBindWeights(){
  const a = document.getElementById('jVw'), b = document.getElementById('jJw'); if(!a) return;
  const on = (el, other, from) => el.addEventListener('input', ()=>{
    if(el.value==='') return;
    let v = Math.max(0, Math.min(100, Math.round(+el.value||0)));
    JG.dirty = true;
    judgeSetWeights(from==='vw' ? v : 100 - v, from);
  });
  on(a, b, 'vw'); on(b, a, 'jw');
  a.addEventListener('change', ()=>judgeSetWeights(+a.value)); b.addEventListener('change', ()=>judgeSetWeights(100 - (+b.value)));
  const box = document.getElementById('jRows');
  box.addEventListener('input', ()=>{ JG.dirty = true; });
  document.getElementById('jPrize').addEventListener('input', ()=>{ JG.dirty = true; });
  judgeSetWeights(50);
}
function judgeRows(teams){
  const box = document.getElementById('jRows'); if(!box) return;
  const sig = teams.map(t=>t.name).join('|');
  if(JG.sig === sig) return;
  const keep = [...box.querySelectorAll('input')].map(x=>x.value);
  const sameCount = keep.length === teams.length;
  JG.sig = sig;
  const sc = (JG.data && JG.data.scores) || [];
  box.innerHTML = teams.map((t,i)=>{
    const v = sameCount && JG.dirty ? keep[i] : (sc[i]===null || sc[i]===undefined ? '' : sc[i]);
    return `<label class="j-row"><span class="no">${i+1}</span><span class="nm">${esc(t.name)}<small>${esc(t.song||'')}</small></span>
      <input type="number" min="0" max="100" step="0.1" inputmode="decimal" placeholder="0~100" value="${esc(v)}" data-testid="judge-score-${i+1}"><em>점</em></label>`;
  }).join('');
}
function judgeFill(r){
  if(!r || !r.judge) return;
  JG.data = r.judge; JG.preview = Array.isArray(r.preview) ? r.preview : null; JG.dirty = false;
  const box = document.getElementById('jRows');
  if(box){ box.querySelectorAll('input').forEach((el,i)=>{ const v = r.judge.scores[i]; el.value = v===null || v===undefined ? '' : v; }); }
  judgeSetWeights(r.judge.weights ? r.judge.weights.vote : 50);
  const pz = document.getElementById('jPrize'); if(pz) pz.value = r.judge.prize || '';
  judgePreview();
}
function judgePreview(){
  const el = document.getElementById('jPreview'); if(!el) return;
  const P = JG.preview, w = (JG.data && JG.data.weights) || {vote:50, judge:50};
  if(!P || !P.length){ el.hidden = true; el.innerHTML = ''; return; }
  const sc = P[0].avg !== undefined;   // v15 서버는 avg(평균)·voters, 옛 서버는 votes(득표)
  el.hidden = false;
  el.innerHTML = `<div class="jp-h">미리 보기 (관리자만 보임 · 스크린·참가자 폰에는 점수가 나오지 않습니다)</div>
    <table><thead><tr><th>순위</th><th>팀</th><th>${sc ? '평균(10점)' : '득표'}</th><th>투표(${w.vote}%)</th><th>심사</th><th>심사(${w.judge}%)</th><th>합계</th></tr></thead><tbody>
    ${P.map(x=>`<tr class="${x.rank===1?'top':''}" data-testid="judge-preview-row"><td>${x.rank}</td><td>${esc(x.team)}</td><td>${sc ? (x.voters ? `★ ${fmt2(x.avg)}` : '—') : x.votes}</td><td>${x.votePts.toFixed(1)}</td><td>${x.judge===null?'—':x.judge}</td><td>${x.judgePts.toFixed(1)}</td><td><b>${x.total.toFixed(1)}</b></td></tr>`).join('')}
    </tbody></table>`;
}
function judgeOld(r){
  // 옛 서버(v11 이하)는 모르는 요청에 {ok:true, mode:'ready'}만 돌려준다 → 저장된 척하지 않는다
  return r && r.ok && !r.judge;
}
/* 관리자: 후원자 목록(원문) 불러오기 */
async function creditsLoad(){
  const r = await call('getCredits', {pin:A.pin});
  if(!r || !r.ok) return;
  const t=document.getElementById('crText'), ttl=document.getElementById('crTitle'),
        hdg=document.getElementById('crHeading'), e=document.getElementById('crEnd');
  if(t && !t.value) t.value = r.credits || '';
  if(ttl && !ttl.value) ttl.value = r.title || '';
  if(hdg && !hdg.value) hdg.value = r.heading || '';
  if(e && !e.value) e.value = r.end || '';
}
async function judgeLoad(){
  const r = await call('getJudge', {pin:A.pin});
  const msg = document.getElementById('jMsg');
  if(judgeOld(r)){ JG.old = true; if(msg){ msg.className='j-msg bad'; msg.textContent='서버가 아직 옛 버전입니다 — Apps Script에 최신 서버 파일을 붙여넣고 새 버전으로 배포해야 심사 점수를 저장할 수 있습니다'; } return; }
  if(r.ok) judgeFill(r);
}
async function judgeSave(btn){
  const msg = document.getElementById('jMsg');
  const inputs = [...document.querySelectorAll('#jRows input')];
  const scores = [];
  for(let i=0;i<inputs.length;i++){
    const raw = inputs[i].value.trim();
    if(raw===''){ scores.push(''); continue; }
    const x = +raw;
    if(!isFinite(x) || x<0 || x>100){ msg.className='j-msg bad'; msg.textContent=`${i+1}번 팀 점수는 0~100 사이 숫자로 적어 주세요`; inputs[i].focus(); return; }
    scores.push(x);
  }
  const vw = +document.getElementById('jVw').value;
  if(!Number.isInteger(vw) || vw<0 || vw>100){ msg.className='j-msg bad'; msg.textContent='비율은 0~100 사이 정수로 적어 주세요'; return; }
  const prize = document.getElementById('jPrize').value.trim();
  const done = btnBusy(btn);
  const r = await call('setJudgeScores', {pin:A.pin, scores:JSON.stringify(scores), voteWeight:vw, prize});
  if(judgeOld(r)){ done(false); msg.className='j-msg bad'; msg.textContent='서버가 아직 옛 버전입니다 — Apps Script에 최신 서버 파일을 붙여넣고 새 버전으로 배포해 주세요 (입력한 점수는 그대로 있습니다)'; return; }
  done(!!r.ok);
  if(!r.ok){ msg.className='j-msg bad'; msg.textContent='⚠️ 저장 실패: ' + errText(r) + ' — 입력한 점수는 그대로 있습니다'; return; }
  judgeFill(r);
  /* ★ 심사 점수를 바꾸면 서버가 공개 단계(revealStep)를 0으로 되돌린다.
     지금 상태를 바로 당겨와야 '③ 다음 순위 공개'가 '이미 공개했습니다' 로 막히지 않는다
     (폴링 3초 지연 동안 버튼이 죽은 것처럼 보인다). */
  try{ const s2 = await call('getState'); if(s2 && s2.ok){ A.st = s2; adminRender(); } }catch(e){}
  const blank = r.judge.scores.filter(v=>v===null).length;
  msg.className = 'j-msg ok';
  msg.textContent = `✅ 저장했습니다 (투표 ${r.judge.weights.vote}% · 심사 ${r.judge.weights.judge}%)` + (blank ? ` · 점수 빈 팀 ${blank}곳` : '');
  toast('✅ 심사 점수를 저장했습니다 · 공개 단계는 처음부터 (3위까지 다시 공개)');
}

/* ---------- 퀴즈 문제 편집 (관리자 퀴즈 탭) ----------
   서버에는 문제 1개씩 저장·삭제·이동한다(GET 주소 길이 한계 때문). 응답에 바뀐 전체 목록이 오므로
   출제 목록도 그 자리에서 다시 그린다. 저장에 실패하면 입력한 내용은 그대로 두고 오류만 보인다. */
const QE = { on:false, form:null, busy:false, err:'' };
const QE_MAX = 50;
function qeAnsLabel(q){ return q.type==='mc' ? `${(+q.answer)+1}번 ${(q.options||[])[+q.answer]??''}` : String(q.answer??''); }
function qeOpen(on){
  QE.on = on; QE.form = null; QE.err = '';
  document.getElementById('qList').hidden = on;
  document.getElementById('qEdit').hidden = !on;
  const hd = document.getElementById('qHead');
  hd.querySelector('.pane-help').textContent = on ? '문제를 추가·수정·삭제하고 순서를 바꿀 수 있습니다. 바꾼 내용은 바로 저장됩니다.' : '문제를 누르면 바로 출제됩니다. 순서는 자유입니다.';
  const b = hd.querySelector('[data-qe]');
  b.dataset.qe = on ? 'close' : 'open'; b.textContent = on ? '✔ 편집 마치기' : '✏️ 문제 편집';
  b.dataset.testid = on ? 'qe-close' : 'qe-open'; b.setAttribute('data-testid', b.dataset.testid);
  if(on) qeRender();
}
function qeBlank(type){ return {id:'', type:type||'mc', text:'', options:['','','',''], answer:'', answerText:''}; }
function qeFormHtml(f){
  const isMc = f.type==='mc';
  const opts = f.options.map((o,i)=>`
    <div class="qe-opt">
      <label class="qe-right" title="정답으로 고르기"><input type="radio" name="qeAns" value="${i}" ${String(f.answer)===String(i)?'checked':''} data-testid="qe-ans-${i+1}"><span>${i+1}</span></label>
      <input type="text" class="qe-in" data-opt="${i}" value="${esc(o)}" maxlength="50" placeholder="보기 ${i+1}" data-testid="qe-opt-${i+1}">
      <button type="button" class="qe-x" data-qe="optDel" data-i="${i}" ${f.options.length<=2?'disabled':''} aria-label="보기 ${i+1} 지우기" data-testid="qe-opt-del-${i+1}">✕</button>
    </div>`).join('');
  return `<div class="qe-form" data-testid="qe-form">
    <b class="qe-ttl">${f.id ? '문제 수정' : '새 문제'}</b>
    <div class="qe-type">
      <button type="button" class="${isMc?'on':''}" data-qe="type" data-type="mc" data-testid="qe-type-mc">객관식</button>
      <button type="button" class="${!isMc?'on':''}" data-qe="type" data-type="dt" data-testid="qe-type-dt">주관식</button>
    </div>
    <textarea class="qe-in" id="qeText" rows="2" maxlength="200" placeholder="문제를 입력하세요" data-testid="qe-text">${esc(f.text)}</textarea>
    ${isMc ? `<p class="qe-h">보기 (정답인 보기의 동그라미를 누르세요)</p>${opts}
      <button type="button" class="btn ghost qe-small" data-qe="optAdd" ${f.options.length>=6?'disabled':''} data-testid="qe-opt-add">＋ 보기 추가 (최대 6개)</button>`
      : `<p class="qe-h">정답</p><input type="text" class="qe-in" id="qeAnswer" maxlength="50" value="${esc(f.answer)}" placeholder="정답 (띄어쓰기 무시하고 비교)" data-testid="qe-answer">`}
    <p class="qe-h">정답 공개 때 덧붙일 설명 (선택)</p>
    <input type="text" class="qe-in" id="qeNote" maxlength="200" value="${esc(f.answerText)}" placeholder="예: 떡국 — 한 그릇 먹으면 한 살!" data-testid="qe-note">
    <div class="err" data-testid="qe-err">${esc(QE.err)}</div>
    <div class="qe-btns">
      <button type="button" class="btn" data-qe="save" data-testid="qe-save">💾 저장</button>
      <button type="button" class="btn ghost" data-qe="cancel" data-testid="qe-cancel">취소</button>
    </div>
  </div>`;
}
/* 화면 입력값을 QE.form 으로 거둬들인다(다시 그리기 전에 꼭 호출) */
function qeCollect(){
  const f = QE.form; if(!f) return;
  const box = document.getElementById('qEdit');
  const t = box.querySelector('#qeText'); if(t) f.text = t.value;
  const n = box.querySelector('#qeNote'); if(n) f.answerText = n.value;
  if(f.type==='mc'){
    box.querySelectorAll('[data-opt]').forEach(el=>{ f.options[+el.dataset.opt] = el.value; });
    const c = box.querySelector('input[name=qeAns]:checked'); f.answer = c ? c.value : '';
  } else {
    const a = box.querySelector('#qeAnswer'); if(a) f.answer = a.value;
  }
}
function qeRender(){
  const box = document.getElementById('qEdit'); if(!box) return;
  const qs = A.questions || [];
  if(QE.form && QE.form.id && !qs.some(q=>String(q.id)===String(QE.form.id))){ QE.form = null; toast('⚠️ 고치던 문제가 목록에서 사라졌습니다', true); }
  const f = QE.form;
  const live = A.st && A.st.mode==='quiz' && A.st.question ? String(A.st.question.id) : '';
  const rows = qs.map((q,i)=>{
    if(f && f.id && String(f.id)===String(q.id)) return qeFormHtml(f);
    return `<div class="qe-row${String(q.id)===live?' live':''}" data-testid="qe-row-${i+1}" data-eid="${esc(q.id)}">
      <span class="no">${i+1}</span>
      <span class="tx"><b>${esc(q.text)}</b><small>${q.type==='mc'?'객관식 '+(q.options||[]).length+'지':'주관식'} · 정답: ${esc(qeAnsLabel(q))}${String(q.id)===live?' · 지금 출제 중':''}</small></span>
      <span class="qe-acts">
        <button type="button" data-qe="up" data-id="${esc(q.id)}" ${i===0?'disabled':''} aria-label="위로" data-testid="qe-up-${i+1}">▲</button>
        <button type="button" data-qe="down" data-id="${esc(q.id)}" ${i===qs.length-1?'disabled':''} aria-label="아래로" data-testid="qe-down-${i+1}">▼</button>
        <button type="button" data-qe="edit" data-id="${esc(q.id)}" data-testid="qe-edit-${i+1}">수정</button>
        <button type="button" class="del" data-qe="del" data-id="${esc(q.id)}" data-testid="qe-del-${i+1}">삭제</button>
      </span>
    </div>`;
  }).join('');
  const adding = f && !f.id;
  box.innerHTML = `<div class="qe-list${QE.busy?' busy':''}">${rows || '<p class="muted">등록된 문제가 없습니다</p>'}</div>
    ${adding ? qeFormHtml(f) : `<div class="qe-add">
      <button type="button" class="btn" data-qe="add" data-type="mc" ${qs.length>=QE_MAX?'disabled':''} data-testid="qe-add-mc">＋ 객관식 문제 추가</button>
      <button type="button" class="btn ghost" data-qe="add" data-type="dt" ${qs.length>=QE_MAX?'disabled':''} data-testid="qe-add-dt">＋ 주관식 문제 추가</button>
    </div>`}
    <p class="muted qe-count" data-testid="qe-count">${qs.length} / ${QE_MAX}문제</p>`;
  if(QE.busy) box.querySelectorAll('[data-qe]').forEach(b=>{ if(b.dataset.qe!=='cancel') b.disabled = true; });
  const ff = box.querySelector('.qe-form'); if(ff && QE.scroll){ QE.scroll = false; ff.scrollIntoView({block:'center'}); const t = ff.querySelector('#qeText'); if(t && !t.value) t.focus(); }
}
async function qeSend(action, params, okMsg){
  QE.busy = true; qeRender();
  let r = await call(action, Object.assign({pin:A.pin}, params));
  QE.busy = false;
  // 문제 편집을 모르는 옛 서버(v10 이하)는 모르는 요청에도 ok 만 돌려준다 → 저장된 척하지 않게 막는다
  if(r.ok && !Array.isArray(r.questions)) r = {ok:false, error:'old server'};
  if(r.ok){
    adminSetQuestions(r.questions);
    if(okMsg) toast(okMsg);
  } else {
    if(r.error==='auth') sessionStorage.removeItem(ADMIN_KEY);
    toast('⚠️ 저장하지 못했습니다: ' + errText(r), true);
  }
  qeRender();
  return r;
}
async function qeClick(b){
  const a = b.dataset.qe;
  if(a==='open') return qeOpen(true);
  if(a==='close'){
    if(QE.form){ qeCollect(); if(!confirm('저장하지 않은 문제가 있습니다. 편집을 마칠까요?')) return; }
    return qeOpen(false);
  }
  if(QE.busy) return;
  const qs = A.questions || [];
  const q = b.dataset.id ? qs.find(x=>String(x.id)===b.dataset.id) : null;
  if(a==='add'){ if(QE.form){ qeCollect(); } QE.form = qeBlank(b.dataset.type); QE.err=''; QE.scroll = true; return qeRender(); }
  if(a==='edit' && q){
    QE.form = {id:String(q.id), type:q.type==='dt'?'dt':'mc', text:String(q.text||''),
      options: q.type==='mc' ? (q.options||[]).map(String) : ['','','',''],
      answer: q.type==='mc' ? String(q.answer) : String(q.answer??''),
      answerText: (q.answerText && q.answerText!==String(q.answer)) ? String(q.answerText) : ''};
    if(q.type==='mc' && QE.form.options.length<2) QE.form.options = ['',''];
    QE.err=''; QE.scroll = true; return qeRender();
  }
  if(a==='cancel'){ QE.form = null; QE.err=''; return qeRender(); }
  if(a==='type'){ qeCollect(); const f = QE.form; if(f.type!==b.dataset.type){ f.type = b.dataset.type; f.answer = ''; if(f.options.length<2) f.options=['','','','']; } return qeRender(); }
  if(a==='optAdd'){ qeCollect(); if(QE.form.options.length<6) QE.form.options.push(''); qeRender();
    const ins = document.querySelectorAll('#qEdit [data-opt]'); if(ins.length) ins[ins.length-1].focus(); return; }
  if(a==='optDel'){ qeCollect(); const f = QE.form, i = +b.dataset.i; if(f.options.length<=2) return;
    f.options.splice(i,1);
    if(f.answer!==''){ const an = +f.answer; f.answer = an===i ? '' : String(an>i ? an-1 : an); }
    return qeRender(); }
  if(a==='save'){
    qeCollect(); const f = QE.form;
    const text = f.text.trim();
    let err = '';
    if(!text) err = '문제를 입력해 주세요';
    else if(f.type==='mc'){
      const opts = f.options.map(o=>o.trim());
      if(opts.some(o=>!o)) err = '빈 보기를 채우거나 ✕로 지워 주세요';
      else if(f.answer==='') err = '정답 보기의 동그라미를 눌러 주세요';
    } else if(!String(f.answer).trim()) err = '정답을 입력해 주세요';
    if(err){ QE.err = err; return qeRender(); }
    QE.err = '';
    const item = {type:f.type, text, answerText:f.answerText.trim(),
      options: f.type==='mc' ? f.options.map(o=>o.trim()) : [], answer: f.type==='mc' ? +f.answer : String(f.answer).trim()};
    if(f.id) item.id = f.id;
    const r = await qeSend('saveQuestion', {item}, f.id ? '✅ 문제를 고쳤습니다' : '✅ 문제를 추가했습니다');
    if(r.ok){ QE.form = null; QE.err = ''; }
    else QE.err = '저장하지 못했습니다: ' + errText(r) + ' — 입력한 내용은 그대로 있으니 다시 눌러 주세요';
    return qeRender();
  }
  if(a==='del' && q){
    const i = qs.indexOf(q) + 1;
    const live = A.st && A.st.mode==='quiz' && A.st.question && String(A.st.question.id)===String(q.id);
    if(!confirm(`${i}번 문제를 지울까요?\n"${q.text}"` + (live ? '\n(지금 출제 중인 문제입니다. 지워도 진행 중인 퀴즈는 그대로 이어집니다.)' : ''))) return;
    if(QE.form){ qeCollect(); }
    return qeSend('deleteQuestion', {qid:q.id}, `✅ ${i}번 문제를 지웠습니다`);
  }
  if((a==='up' || a==='down') && q){
    const i = qs.indexOf(q), to = a==='up' ? i : i+2;   // to 는 1부터 — 다시 보내도 결과가 같다
    if(to<1 || to>qs.length) return;
    if(QE.form){ qeCollect(); }
    return qeSend('moveQuestion', {qid:q.id, to}, '');
  }
}

/* ---------- 스크린 (B화면) ----------
   ?screen=auto  : 관리자가 누르는 대로 투표·퀴즈·준비영상·결과 화면이 저절로 바뀐다 (권장).
   ?screen=vote|quiz|result|transit|songmain|quizmain : 그 화면만 고정해서 보여 준다 (기존 주소 유지).
   2초마다 상태를 받아, 화면 종류가 바뀔 때만 뼈대를 새로 만들고 나머지는 숫자·글자만 바꾼다. */
const SCREEN_POLL_MS = 2000;
const S = { kind:'', key:'', busy:false, lastOk:0, pzPage:1, pzTimer:0, pzPrev:null, pzPrevNames:[], pzPrevHl:'', pzHlSeen:'', pzSt:null, pzKeys:false };
/* 오늘 쓰는 테이블 수: 관리자 '⚙ 준비 도구'에서 정한다(1~44, 기본 40). 이 관리자 기기에 저장.
   투표 현황(n / 테이블 수)과 '아직 투표하지 않은 테이블' 목록만 이 값을 따른다.
   QR·비밀번호 44개는 그대로라, 줄인 뒤 남는 번호로 들어와도 투표·답 제출은 정상 처리된다. */
const TABLE_MAX = 44, TABLE_DEFAULT = 40;
/* 기준: 'joined' = QR로 입장한 테이블(서버 v18, 기본), 'count' = 1~N번 직접 지정 */
function tableBasis(){ return localStorage.getItem('sn_table_basis')==='count' ? 'count' : 'joined'; }
function tableCountManual(){ const n = parseInt(localStorage.getItem('sn_table_count')||'', 10); return n>=1 && n<=TABLE_MAX ? n : TABLE_DEFAULT; }
function joinedList(st){ return Array.isArray(st && st.joinedTables) ? st.joinedTables.map(Number).filter(n=>n>=1) : null; }
/* 투표 현황에 쓸 '오늘 테이블' 번호 목록 */
function activeTables(st){
  const j = joinedList(st);
  if(tableBasis()==='joined' && j && j.length){
    const set = new Set(j); (st.votedTables||[]).forEach(n=>set.add(+n));   // 입장 기록 전 투표한 곳도 포함
    return [...set].sort((a,b)=>a-b);
  }
  return Array.from({length:tableCountManual()}, (_,i)=>i+1);
}
function tableCount(){ return tableCountManual(); }
function adminMissing(st){
  const act = activeTables(st);
  const tc = document.getElementById('aTableCount'); if(tc) tc.textContent = act.length;
  const j = joinedList(st);
  const jn = document.getElementById('aJoinedN'), jl = document.getElementById('aJoinedList');
  if(jn){ jn.textContent = j ? j.length : '—'; jl.textContent = j ? (j.length ? '(' + j.join(', ') + ')' : '') : '(서버 v18 배포 후 표시)'; }
  const bs = document.getElementById('tableBasisInfo');
  if(bs) bs.textContent = (tableBasis()==='joined' && j && j.length) ? `지금 기준: QR로 입장한 ${act.length}곳` : (tableBasis()==='joined' ? `지금 기준: 아직 입장 기록이 없어 1~${tableCountManual()}번` : `지금 기준: 1~${tableCountManual()}번 (직접 지정)`);
  const ti = document.getElementById('tableCountIn'); if(ti && !ti.value && document.activeElement!==ti) ti.value = tableCountManual();
  const rb = document.querySelector(`input[name=tbasis][value=${tableBasis()}]`); if(rb && !document.querySelector('input[name=tbasis]:checked')) rb.checked = true;
  const box = document.getElementById('aMiss'); if(!box) return;
  const known = Array.isArray(st.votedTables);
  const done = new Set((st.votedTables||[]).map(Number));
  const miss = [];
  act.forEach(n=>{ if(!done.has(n)) miss.push(n); });
  const key = known ? act.join(',') + ':' + miss.join(',') : '?';
  if(box.dataset.key === key) return;
  box.dataset.key = key;
  const nEl = document.getElementById('aMissN');
  if(!known){ nEl.textContent = ''; box.innerHTML = '<p class="muted">서버 파일을 새로 붙여넣으면 여기에 테이블 번호가 표시됩니다</p>'; return; }
  nEl.textContent = miss.length ? `(${miss.length}곳)` : '';
  box.innerHTML = miss.length ? miss.map(n=>`<span class="miss-t">${n}</span>`).join('') : '<p class="all-done">✅ 모든 테이블이 투표했습니다</p>';
}
function screenKindFor(st, fixed){
  if(fixed && fixed!=='auto') return fixed;
  const m = st.mode;
  if(m==='vote') return 'vote';
  if(m==='quiz') return 'quiz';
  if(m==='transit') return 'transit';
  if(m==='result') return 'result';
  if(m==='winner') return 'winner';
  if(m==='credits' || m==='credits_loop') return 'credits';
  if(m==='songmain') return 'songmain';
  if(m==='quizmain') return 'quizmain';
  if(m==='guests') return 'guests';
  if(m==='prizes') return 'prizes';
  return 'idle';
}
async function screenTick(fixed){
  if(S.busy) return;
  S.busy = true;
  try{
    const st = await call('getState');
    if(!st.ok){ screenOffline(); return; }
    S.lastOk = Date.now(); screenOffline();
    const kind = screenKindFor(st, fixed);
    const qid = st.question ? String(st.question.id) : '';
    const key = kind + '|' + (kind==='quiz' ? qid : '') + '|' + (st.teams||[]).map(t=>t.name).join('/') + finalSig(kind, st) + (kind==='credits' ? creditsSig(st) : '') + evScreenSig(kind, st);
    if(key !== S.key){ S.key = key; S.kind = kind; screenBuild(kind, st); }
    screenUpdate(kind, st);
    pzRemember(st);
  } finally { S.busy = false; }
}
function screenOffline(){
  let el = document.getElementById('sOff');
  const off = S.lastOk && Date.now()-S.lastOk > 12000;
  if(!el){ el = h('div', {id:'sOff', class:'s-off'}); document.body.appendChild(el); }
  el.textContent = off ? '연결 재시도 중…' : '';
  el.style.display = off ? 'block' : 'none';
}
/* 대기화면 배경: 파일 이름이 고정돼 있어 "같은 이름으로 덮어쓰기"만 하면 교체된다.
   순서: waiting.gif(대체할 수 있는 움직이는 포스터 슬롯) → wait-poster.jpg(현재 남색·금빛 포스터)
        → waiting.mp4
   스크린은 1분마다 파일의 ETag(서버가 주는 파일 지문)를 확인해, 바뀌면 새 주소로 다시 불러온다.
   · 이미지(jpg/png) 를 쓰는 동안에는 화면 가운데 문구를 직접 그린다(글자가 또렷하고 세련되게).
   · gif 를 넣으면 gif 안에 문구가 들어 있으므로 겹치지 않게 문구를 숨긴다. */
const WAIT_FILES = ['assets/waiting.gif', 'assets/wait-poster.jpg', 'assets/waiting.mp4'];
const W = { file:'', tag:'' };
async function waitProbe(){
  for(const f of WAIT_FILES){
    try{
      const r = await fetch(f + '?_=' + Date.now(), {method:'HEAD', cache:'no-store'});
      if(r.ok){ return { file:f, tag:(r.headers.get('etag')||r.headers.get('last-modified')||r.headers.get('content-length')||'1').replace(/[^\w-]/g,'') }; }
    }catch(e){}
  }
  return null;
}
/* 대기화면 가운데 문구 — 남색·금빛 포스터 톤.
   일시·시간·장소는 넣지 않는다(대표님 지시). */
const WAIT_TITLE = '<p class="s-wtag">함께한 한 해, 더 빛나는 내일을 위해</p>'
  + '<h1 class="s-wtitle">한인회 송년의 밤</h1>'
  + '<div class="s-orn"><i></i><b>✦</b><i></i></div>';
function waitMediaHtml(withTitle){
  if(!W.file) return '<div class="s-wmedia" id="sWMedia"></div>';
  const src = W.file + '?w=' + W.tag;
  if(W.file.endsWith('.mp4'))
    return `<div class="s-wmedia" id="sWMedia" data-art="video"><video class="wait-media" src="${src}" autoplay muted loop playsinline></video></div>`;
  if(W.file.endsWith('.gif'))
    return `<div class="s-wmedia" id="sWMedia" data-art="gif"><img class="wait-bg" src="${src}" alt=""><img class="wait-media" src="${src}" alt=""></div>`;
  /* 포스터(png) — 가운데 문구는 화면이 직접 그린다(선명하게, 글꼴도 같이) */
  const center = (withTitle === false) ? '' : `<div class="s-wcenter">${WAIT_TITLE}</div>`;
  return `<div class="s-wmedia" id="sWMedia" data-art="poster"><img class="wait-poster" src="${src}" alt="">`
    + center
    + `<div class="s-motes"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>`;
}
async function waitRefresh(){
  const r = await waitProbe();
  if(!r) return;
  if(r.file===W.file && r.tag===W.tag) return;
  W.file = r.file; W.tag = r.tag;
  const box = document.getElementById('sWMedia');
  if(box) box.outerHTML = waitMediaHtml();
}
function screenFonts(){
  if(document.getElementById('sFonts')) return;
  // 스크린 전용 제목 글꼴(참석자 폰에는 싣지 않는다). 못 받으면 PC의 명조 글꼴로 대신 보인다.
  const l = h('link', {id:'sFonts', rel:'stylesheet', href:'https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@800&display=swap'});
  document.head.appendChild(l);
}
const EVENT_KICKER = '2026년 미얀마 한인회 송년회';
const ORN = '<div class="s-orn"><i></i><b>✦</b><i></i></div>';
const STAGE_HTML = '<div class="s-stage" id="sStage" hidden><small>지금 무대</small><b id="sStageName"></b><span id="sStageSong"></span></div>';
function screenBuild(kind, st){
  creditsStop(); pzStop();
  if(kind!=='credits') sessionStorage.removeItem('sn_cr_key');   // 다른 화면을 거쳐 다시 틀면 처음부터
  document.body.classList.add('screen');
  screenFonts();
  if(kind!=='result') S.revealStep = 0;   /* 결과 화면을 벗어나면 공개 진행 기록을 초기화 */
  const teams = st.teams || [];
  const dense = teams.length > 6 ? (teams.length > 9 ? ' dense2' : ' dense') : '';
  let inner = '', media = false;
  if(kind==='vote'){
    // 스크린 투표 화면은 안내만: 투표 시작·투표중 표시와 팀·곡 목록. 선택·득표 표시는 테이블 폰(C화면)에만 있다.
    inner = `<p class="s-kicker">${EVENT_KICKER} 가왕전</p>
      <h1 class="s-title" id="sVTitle">이제부터 투표를 시작합니다</h1>${ORN}
      <div class="s-vstat" id="sVStat"><i></i><b id="sVStatTxt">투표중</b></div>
      <div class="s-lineup s-vlist${dense}" id="sTeams">${teams.map((t,i)=>`<div class="s-li" data-i="${i}"><span class="no">${i+1}</span><span class="nm">${esc(t.name)}</span><span class="sg">${esc(t.song||'')}</span></div>`).join('')}</div>
      <p class="s-sub s-foot" id="sSub">${scoreVote(st) ? '각 테이블 폰에서 팀마다 1~10점을 매겨 주세요' : '각 테이블 폰에서 투표해 주세요'}</p>`;
  } else if(kind==='result'){
    inner = finalHtml(st);
  } else if(kind==='winner'){
    inner = winnerHtml(st);
  } else if(kind==='quiz'){
    const q = st.question;
    inner = q ? `<p class="s-kicker">${EVENT_KICKER}</p><h1 class="s-title">퀴즈 ${esc(q.idx)}</h1>${ORN}
      <div class="s-q">${esc(q.text)}</div>
      ${q.type==='mc' ? `<div class="s-opts">${(q.options||[]).map((o,i)=>`<div class="s-opt" data-i="${i}"><b>${i+1}</b> ${esc(o)}</div>`).join('')}</div>`
        : `<p class="s-sub">테이블 폰으로 답을 적어 제출해 주세요</p>`}
      <div class="s-fast" id="sFast" hidden><small>⚡ 빠른 제출 테이블 TOP 5</small><b id="sFastList"></b></div>
      <div class="s-answer" id="sAnswer" hidden></div>
      <div class="s-ans" id="sAns" data-testid="screen-answers" hidden></div>`
      : `<p class="s-kicker">${EVENT_KICKER}</p><h1 class="s-title big">퀴즈</h1>${ORN}<p class="s-sub">곧 문제가 나갑니다</p>`;
  } else if(kind==='songmain'){
    inner = `<p class="s-kicker">${EVENT_KICKER}</p>
      <h1 class="s-title big">가왕전</h1>${ORN}
      ${STAGE_HTML}
      <div class="s-lineup${dense}">${teams.map((t,i)=>`<div class="s-li" data-i="${i}"><span class="no">${i+1}</span><span class="nm">${esc(t.name)}</span><span class="sg">${esc(t.song||'')}</span></div>`).join('')}</div>
      <p class="s-sub s-foot">공연이 끝나면 테이블 폰으로 투표해 주세요</p>`;
  } else if(kind==='quizmain'){
    inner = `<p class="s-kicker">${EVENT_KICKER}</p>
      <h1 class="s-title huge">도전! 퀴즈</h1>${ORN}
      <p class="s-sub">문제가 나오면 테이블 폰으로 답을 제출해 주세요</p>
      <p class="s-sub">정답 공개 때 모든 테이블의 답이 스크린에 공개됩니다</p>`;
  } else if(kind==='guests'){
    inner = guestScreenHtml(st);
  } else if(kind==='prizes'){
    inner = prizeScreenHtml(st);
  } else if(kind==='credits' || kind==='credits_loop'){
    inner = creditsHtml(creditsData(st));
  } else if(kind==='transit'){
    media = true;
    inner = `<div class="s-transit">
      <video id="sVideo" src="assets/transit-video.mp4" autoplay muted loop playsinline></video>
      <div class="s-tkick">한인회 송년의 밤</div>
      <div class="s-tmsg" id="sTmsg" data-testid="screen-transit-msg"><b>준비중입니다</b><span>잠시만 기다려주십시오</span></div>
      <div class="s-wait" id="sWait">${waitMediaHtml(false)}</div></div>`;
  } else {
    media = true;
    inner = `<div class="s-idle">${waitMediaHtml()}<h1 class="s-sr">2026 미얀마 한인회 송년의 밤</h1>
      <div class="s-stage s-stage-ov" id="sStage" hidden><small>지금 무대</small><b id="sStageName"></b><span id="sStageSong"></span></div></div>`;
  }
  const fx = kind==='winner' ? ' winner' : kind==='guests' ? ' ev guests' : kind==='prizes' ? ' ev prizes' : (kind==='credits' ? ' credits' : (kind==='result' && Array.isArray(st.final) && st.final.length ? ' final' : ''));
  $app.innerHTML = `<div class="s-frame${media ? ' media' : ''}${fx}" data-testid="screen-root" data-kind="${kind}"><div class="s-inner">${inner}</div></div>`;
  const v = document.getElementById('sVideo');
  if(v){
    const showWait = ()=>{ const w = document.getElementById('sWait'); if(!w || !v.isConnected) return; v.style.display='none'; w.style.display='flex'; };
    v.addEventListener('error', showWait);
    v.addEventListener('playing', ()=>{ const w = document.getElementById('sWait'); if(w) w.style.display='none'; });
    setTimeout(()=>{ if(v.readyState<2) showWait(); }, 2500);
  }
  if(kind==='credits') creditsStart(creditsData(st));
  if(kind==='prizes') pzStart(st);
}
function screenUpdate(kind, st){
  const teams = st.teams || [];
  const stage = document.getElementById('sStage');
  if(stage){
    const i = teams.findIndex(t=>st.highlightTeam && t.name===st.highlightTeam);
    stage.hidden = i<0;
    const inner = stage.closest('.s-inner'); if(inner) inner.classList.toggle('staged', i>=0);   // 지금 무대가 뜨면 목록을 촘촘하게
    if(i>=0){ document.getElementById('sStageName').textContent = `${i+1}. ${teams[i].name}`; document.getElementById('sStageSong').textContent = teams[i].song || ''; }
  }
  // 투표 화면에서는 특정 팀을 강조하지 않는다(유도로 보일 수 있음)
  document.querySelectorAll('.s-li').forEach((row,i)=>row.classList.toggle('hl', kind!=='vote' && !!st.highlightTeam && teams[i] && teams[i].name===st.highlightTeam));
  if(kind==='prizes') pzUpdate(st);
  if(kind==='vote'){
    const open = st.mode==='vote' && !st.closed;
    document.getElementById('sVStat').classList.toggle('closed', !open);
    document.getElementById('sVTitle').textContent = open ? '이제부터 투표를 시작합니다' : '투표가 마감되었습니다';
    document.getElementById('sVStatTxt').textContent = open ? '투표중' : '투표 마감 · 집계 중';
    document.getElementById('sSub').textContent = open ? (scoreVote(st) ? '각 테이블 폰에서 팀마다 1~10점을 매겨 주세요' : '각 테이블 폰에서 투표해 주세요') : '잠시 후 결과를 발표합니다';
  } else if(kind==='result'){
    /* 공개 단계가 늘면 방금 공개된 줄만 살짝 커지는 애니메이션 */
    const rv = st.reveal || {step:0};
    if(rv.step > (S.revealStep||0) && rv.last){
      document.querySelectorAll('.f-row[data-rank]').forEach(el=>{
        if(+el.dataset.rank === +rv.last.rank) el.classList.add('pop');
      });
    }
    S.revealStep = rv.step || 0;
  } else if(kind==='quiz' && st.question){
    const q = st.question, ao = st.answerOrder || [];
    const fast = document.getElementById('sFast');
    fast.hidden = !ao.length;
    document.getElementById('sFastList').textContent = ao.slice(0,5).map(t=>t+'번').join('  →  ');
    const ans = document.getElementById('sAnswer');
    const reveal = st.mode==='quiz' && !!st.closed;
    ans.hidden = !reveal;
    if(reveal){
      // 백엔드에 따라 정답 번호(answer)가 없고 해설(answerText)만 올 수 있다. 그때는 해설만 보인다.
      const hasAns = q.answer!==undefined && q.answer!==null && q.answer!=='';
      const label = !hasAns ? (q.answerText||'') : q.type==='mc' ? `${(+q.answer)+1}번 ${(q.options||[])[+q.answer]??''}` : String(q.answer);
      const extra = hasAns && q.answerText && q.answerText!==String(q.answer) ? `<small>${esc(q.answerText)}</small>` : '';
      ans.innerHTML = label ? `<b>정답: ${esc(label)}</b>${extra}` : '<b>정답 공개</b>';
    }
    const hasA = q.answer!==undefined && q.answer!==null && q.answer!=='';
    document.querySelectorAll('.s-opt').forEach(o=>o.classList.toggle('right', reveal && hasA && +o.dataset.i===+q.answer));
    screenAnswers(q, reveal ? (st.answers||[]) : [], fast);
  }
}
/* 퀴즈 정답 공개 때 테이블별 답안 카드.
   서버는 마감(closed) 뒤에만 answers:[{table,answer,ts}]를 채운다(받는 중엔 빈 배열 — 베끼기 방지).
   answers가 없으면(이전 서버 포함) 카드 없이 기존 화면 그대로다.
   카드는 제출 순서대로 놓고, 순번 배지와 "빠른 정답 TOP5" 번개 배지를 카드에 달아 기존 TOP5 줄을 대신한다. */
function quizNorm(v){ return String(v??'').replace(/\s+/g,'').toLowerCase(); }
function quizAnswerLabel(q, a){
  if(q.type==='mc'){ const i = +a; const o = (q.options||[])[i]; return Number.isInteger(i) && o!==undefined ? `${i+1}번 ${o}` : String(a??''); }
  return String(a??'');
}
function quizIsRight(q, a){
  if(q.answer===undefined || q.answer===null || q.answer==='') return false;
  if(q.type==='mc') return String(a)!=='' && +a === +q.answer;
  // 주관식: 공백·대소문자만 무시한 단순 비교. 정확한 채점이 아니라 화면 강조용이다(오타·다른 표기는 사회자가 판단).
  return quizNorm(a)!=='' && quizNorm(a)===quizNorm(q.answer);
}
function quizSorted(list){ return (list||[]).filter(x=>x && x.table!==undefined && x.table!==null && x.table!=='').slice().sort((a,b)=>(+a.ts||0)-(+b.ts||0)); }
function screenAnswers(q, answers, fast){
  const box = document.getElementById('sAns'); if(!box) return;
  const list = quizSorted(answers);
  const inner = box.closest('.s-inner');
  const on = list.length > 0;
  if(inner) inner.classList.toggle('ans-on', on);
  if(on && fast) fast.hidden = true;   // TOP5 줄은 카드 배지로 흡수
  const sig = on ? q.id + '|' + list.map(x=>x.table+':'+x.answer).join('|') : '';
  if(box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.hidden = !on;
  if(!on){ box.innerHTML = ''; return; }
  const n = list.length;
  const cols = n<=5 ? n : n<=18 ? 6 : n<=40 ? 8 : 9;   // 1~5개 한 줄, 18개까지 6열(3줄), 40개까지 8열(5줄)
  const rows = Math.ceil(n/cols);
  let fastRank = 0, right = 0;
  const cards = list.map((x,i)=>{
    const ok = quizIsRight(q, x.answer);
    if(ok) right++;
    const fr = ok && fastRank<5 ? ++fastRank : 0;
    return `<div class="a-card${ok ? ' ok' : ''}" data-table="${esc(x.table)}" data-testid="answer-card-${esc(x.table)}">
      <span class="ord">${i+1}</span>${fr ? `<span class="fast" title="빠른 정답 ${fr}위">⚡${fr}</span>` : ''}
      <span class="tb">${esc(x.table)}<small>번 테이블</small></span>
      <span class="av">${esc(quizAnswerLabel(q, x.answer)) || '<i>(빈 답)</i>'}</span></div>`;
  }).join('');
  const hasA = q.answer!==undefined && q.answer!==null && q.answer!=='';
  box.style.setProperty('--cols', cols);
  box.style.setProperty('--rows', rows);
  box.className = 's-ans r' + rows;
  box.innerHTML = `<div class="a-head">테이블별 답안 <b>${n}</b>개${hasA ? ` · 정답 <b class="g">${right}</b>개` : ''}<span>숫자는 제출 순서 · ⚡ 빠른 정답</span></div>
    <div class="a-grid">${cards}</div>`;
}
/* ---------- 최종 결과(심사 합산) · 우승자 화면 ----------
   서버(v15-reveal)가 result / winner 모드에서만 final:[{rank,team,song}] 과 reveal:{step,teams,remaining,last} 를 준다.
   ★ 점수(평균·득표·투표점수·심사점수·합계)와 비율은 서버 응답에 아예 없다 — 화면에는 순위·팀명·노래만 나온다.
   ★ 공개는 5등부터 한 순위씩: final 에는 '지금까지 공개된' 순위만 들어온다(미공개 팀·순위는 응답에도 없다). */
const fmt1 = x => (Math.round((+x||0)*10)/10).toFixed(1);
function finalSig(kind, st){
  if(kind!=='result' && kind!=='winner') return '';
  return '|' + JSON.stringify([st.final||null, st.reveal||null, st.prize||'']);
}
function finalHtml(st){
  const F = st.final || [], rv = st.reveal || {step:0, teams:0, remaining:0};
  const n = F.length, dense = n > 6 ? (n > 9 ? ' dense2' : ' dense') : '';
  const head = `<div class="f-row f-head"><span>순위</span><span class="nm">팀</span><span class="sg">노래</span></div>`;
  const rows = F.map(x=>`<div class="f-row${x.rank===1 ? ' first' : ''}" data-testid="final-row" data-rank="${x.rank}">
        <span class="rk">${x.rank===1 ? '👑' : ''}${x.rank}<small>위</small></span><span class="nm">${(n=>`${esc(n.main)}${n.sub ? `<small>${esc(n.sub)}</small>` : ''}`)(splitName(x.team))}</span><span class="sg">${esc(x.song||'')}</span></div>`).join('');
  const body = n ? rows
    : `<div class="f-wait" data-testid="result-waiting"><b>🏆 결과가 집계되었습니다</b><small>잠시 뒤 5등부터 한 순위씩 공개됩니다</small></div>`;
  const sub = n
    ? `공개된 순위 ${n}개` + (rv.remaining ? ` · 남은 공개 ${rv.remaining}개` : ' · 모두 공개되었습니다')
    : '곧 순위를 공개합니다';
  return `<p class="s-kicker">${EVENT_KICKER} 가왕전</p>
    <h1 class="s-title">최종 결과</h1>${ORN}
    <div class="s-final f-rank${dense}" data-testid="screen-final">
      ${head}${body}
    </div>
    <p class="s-sub f-note" id="sSub">${sub}</p>`;
}
function splitName(name){
  const m = String(name||'').match(/^(.*?)\s*[(（]([^)）]*)[)）]\s*$/);
  return m && m[1] ? {main:m[1], sub:m[2]} : {main:String(name||''), sub:''};
}
/* ---------- 마무리(엔딩 크레딧) 화면 ----------
   서버가 mode 'credits' 에서만 credits:{head,title,items:[{name,detail}],end} 를 준다.
   가운데를 기준으로 2열 대칭(왼쪽=이름 오른쪽 정렬 / 오른쪽=후원 내용 왼쪽 정렬) 위로 올라간다.
   점수·상금 표는 이 응답에 절대 들어오지 않는다. */
/* 여러 화면이 같은 타이밍으로 흐르도록 서버가 준 시작 시각(startedAt)으로 이동량을 맞춘다 */
/* 스크롤 속도·시작 시각. startedAt 로 위치를 맞춰 여러 화면이 같은 타이밍으로 흐른다. */
const CR_SPEED_MS = {slow:1.45, normal:1, fast:0.72};
function crDelay(C){
  const n = (C.items || []).length || 1;
  const mul = CR_SPEED_MS[C.speed] || 1;
  const dur = Math.min(240, Math.max(28, Math.round(62 * (n / 29) * mul)));
  const t0 = Number(C.startedAt||0);
  const el = t0 ? Math.max(0, (Date.now()-t0)/1000) : 0;
  return `animation-duration:${dur}s;animation-delay:-${el.toFixed(1)}s`;
}
/* 마무리(후원 크레딧) 화면 — 중앙축 기준 2열 대칭. 왼쪽 열은 오른쪽 정렬, 오른쪽 열은 왼쪽 정렬. */
function creditsHtml(d){
  const rows = d.items.map(x => x.detail
    ? `<div class="cr-row" data-testid="credit-row"><span class="cr-nm">${esc(x.name)}</span><span class="cr-dt">${esc(x.detail)}</span></div>`
    : `<div class="cr-row one" data-testid="credit-row"><span class="cr-nm">${esc(x.name)}</span></div>`).join('');
  const flakes = Array.from({length:22}, ()=>'<i></i>').join('');
  /* 줄바꿈을 직접 넣었으면 그대로, 아니면 문장 끝(. ! ?) 뒤에서 줄을 바꾼다 — '다.' 만 다음 줄로 넘어가는 일을 막는다 */
  const endTxt = /\n/.test(d.end) ? d.end : d.end.replace(/([.!?。])\s+(?=\S)/g, '$1\n');
  const endHtml = esc(endTxt).replace(/\s*\n\s*/g, '<br>');
  return `<div class="cr-sky"><div class="cr-snow">${flakes}</div><div class="cr-glow"></div></div>
    <div class="cr-view" id="crView" data-testid="credits-view">
      <div class="cr-track" id="crTrack">
        <section class="cr-card" id="crHead"><p class="cr-heading" data-testid="credits-heading-text">${esc(d.heading)}</p>${ORN}<h1 class="cr-title" data-testid="credits-title-text">${esc(d.title)}</h1></section>
        <section class="cr-list" id="crList2">${rows}</section>
        <section class="cr-card cr-endc" id="crEndC"><div class="cr-end" data-testid="credits-end-text">${endHtml}</div>${ORN}<p class="cr-sign">${esc(d.heading)}</p></section>
      </div>
    </div>`;
}
function winnerHtml(st){
  let W = (st.final||[]).filter(x=>x.rank===1);
  if(!W.length){
    // 옛 서버: 득표 1위로 대신 보인다
    const v = (st.votes||[]).map(x=>+x||0), max = Math.max(0, ...v), teams = st.teams||[];
    if(max>0) W = teams.map((t,i)=>({team:t.name, song:t.song, total:null, i})).filter((t,i)=>v[i]===max);
  }
  const prize = st.prize || '대상 상금 150만 짯';
  const multi = W.length > 1;
  const people = W.map(x=>{ const nm = splitName(x.team);
    return `<div class="w-one" data-testid="winner-name"><div class="w-name">${esc(nm.main)}</div>${nm.sub ? `<div class="w-team">${esc(nm.sub)}</div>` : ''}
      ${x.song ? `<div class="w-song">♪ ${esc(x.song)}</div>` : ''}</div>`; }).join('');
  const dust = Array.from({length:18}, ()=>'<i></i>').join('');
  return `<div class="w-rays"></div><div class="w-dust">${dust}</div>
    <p class="s-kicker w-kick">${EVENT_KICKER} 가왕전</p>
    <div class="w-crown">👑</div>
    <h1 class="w-title">${multi ? '공동 가왕' : '가왕'}</h1>${ORN}
    <div class="w-people${multi ? ' multi' : ''}">${people || '<div class="w-one"><div class="w-name">결과 집계 중</div></div>'}</div>
    <div class="w-prize" data-testid="winner-prize"><small>부상</small><b>${esc(prize)}</b></div>`;
}
function screen(kind){
  const valid = ['auto','idle','vote','quiz','result','winner','transit','songmain','quizmain','credits','credits_loop','guests','prizes'];
  const fixed = valid.includes(kind) ? kind : 'auto';
  // 대기 이미지 주소를 먼저 확인한 뒤 화면을 그린다(1.5초 안에 답이 없으면 그냥 시작)
  Promise.race([waitRefresh(), new Promise(r=>setTimeout(r,1500))]).finally(()=>{
    screenTick(fixed);
    setInterval(()=>screenTick(fixed), SCREEN_POLL_MS);
  });
  setInterval(waitRefresh, 60000);
}

/* ---------- 후원자 영상 (엔딩 크레딧) ----------
   서버 계약: getState 가 mode 'credits' 일 때 credits:{heading, title, items:[{name,detail}], end, loop, speed?, startedAt?}.
   - 옛 서버(credits 필드 없음)여도 화면은 깨지지 않는다: 기본 29곳(credits-parse.js)으로 나오고, 반복 여부는 open(=closed 아님)으로 판단.
   - 스크린은 내용 서명(creditsSig)이 바뀔 때만 처음부터 다시 그린다. 2초 폴링마다 같은 내용이 오면 스크롤은 그대로 이어진다.
   - 진행 위치는 "이 스크린이 이 내용을 처음 본 시각" 기준으로 계산한다(서버 시계와 무관). 새로고침해도 이어지게 sessionStorage 에 둔다.
   흐름: 제목 카드(페이드 인, 6초) → 위로 일정 속도 스크롤 → 마지막 인사가 가운데 오면 멈춤.
         반복이면 마지막 인사에서 10초 머문 뒤 어둡게 사라졌다가 처음부터 다시. */
const CR_SPEED = {slow:55, normal:72, fast:95};   // 1080p 기준 초당 px (화면 높이에 비례)
const CR_HOLD = 6, CR_END_HOLD = 10, CR_FADE = 1.6;
function creditsLoopOf(st){
  if(st && st.credits && typeof st.credits.loop==='boolean') return st.credits.loop;
  if(st && st.credits && st.credits.loop!==undefined) return String(st.credits.loop)==='true' || String(st.credits.loop)==='1';
  return !!st && st.closed===false;
}
function creditsData(st){
  const c = st && st.credits;
  const base = (c && Array.isArray(c.items)) ? {
    heading: String(c.heading||'').trim() || CREDITS_DEFAULT.heading,
    title: String(c.title||'').trim() || CREDITS_DEFAULT.title,
    items: c.items.map(x=>({name:String(x && x.name || ''), detail:String(x && x.detail || '')})).filter(x=>x.name||x.detail),
    end: String(c.end||'').trim() || CREDITS_DEFAULT.end
  } : creditsView({});
  base.loop = creditsLoopOf(st);
  base.speed = (c && CR_SPEED[c.speed]) ? c.speed : 'normal';
  base.startedAt = c && c.startedAt ? String(c.startedAt) : '';
  return base;
}
function creditsSig(st){
  const d = creditsData(st);
  return '|' + JSON.stringify([d.heading, d.title, d.items, d.end, d.loop, d.speed, d.startedAt]);
}
/* 화면 쪽 크레딧은 CSS 애니메이션(2열 대칭)으로 간다 — JS raf 는 필요 없다. */
function creditsStop(){ if(CR.raf) cancelAnimationFrame(CR.raf); CR.raf = 0; window.__credits = null; }
/* 관리자: 내용 편집·미리보기·저장 */
const CR = { raf:0, t0:0, key:'' };function creditsStart(d){
  creditsStop();
  const view = document.getElementById('crView'), track = document.getElementById('crTrack');
  const root = document.querySelector('[data-testid=screen-root]');
  if(!view || !track) return;
  /* 이 내용을 처음 본 시각 — 같은 내용이면 새로고침해도 이어서 */
  const key = creditsSig({credits:d});
  let t0 = +(sessionStorage.getItem('sn_cr_t0')||0);
  if(sessionStorage.getItem('sn_cr_key')!==key || !t0 || Date.now()-t0 > 6*3600e3){
    t0 = Date.now();
    /* 서버가 시작 시각(startedAt, ms)을 주면 그 시각 기준으로 계산해 여러 스크린이 같은 위치에서 돈다
       (나중에 켠 스크린도 지금 위치부터). PC 시계가 서버보다 늦어 미래 시각이 되면 지금부터, 6시간 넘게 지난 값은 무시. */
    const sa = +d.startedAt;
    if(sa > 1e12){ const lag = Date.now() - sa; if(lag > 0 && lag < 6*3600e3) t0 = sa; }
    sessionStorage.setItem('sn_cr_key', key); sessionStorage.setItem('sn_cr_t0', String(t0));
  }
  CR.t0 = t0;
  const geo = ()=>{
    const vh = view.clientHeight;
    const endC = document.getElementById('crEndC');
    const y1 = Math.max(0, endC.offsetTop + endC.offsetHeight/2 - vh/2);
    const v = CR_SPEED[d.speed] * vh / 1080;
    return {vh, y1, v, scrollT: y1 / v};
  };
  let G = geo();
  window.addEventListener('resize', ()=>{ G = geo(); }, {once:true});
  if(document.fonts && document.fonts.ready) document.fonts.ready.then(()=>{ G = geo(); });
  const head = document.getElementById('crHead');
  const frame = ()=>{
    if(!track.isConnected){ CR.raf = 0; return; }
    let t = (Date.now() - CR.t0)/1000;
    const cycle = CR_HOLD + G.scrollT + CR_END_HOLD + CR_FADE;
    let loopN = 0;
    if(d.loop && t >= cycle){ loopN = Math.floor(t / cycle); t = t % cycle; }
    let y, phase, op = 1;
    if(t < CR_HOLD){ y = 0; phase = 'title'; }
    else if(t < CR_HOLD + G.scrollT){ y = (t - CR_HOLD) * G.v; phase = 'scroll'; }
    else { y = G.y1; phase = 'end';
      if(d.loop && t > CR_HOLD + G.scrollT + CR_END_HOLD){ phase = 'fade'; op = Math.max(0, 1 - (t - CR_HOLD - G.scrollT - CR_END_HOLD)/CR_FADE); } }
    track.style.transform = `translate3d(0,${-Math.round(y*10)/10}px,0)`;
    track.style.opacity = op;
    head.classList.toggle('in', t > 0.05);
    if(root && root.dataset.phase !== phase) root.dataset.phase = phase;
    window.__credits = {phase, y, y1:G.y1, t, loopN, startedAt:CR.t0, loop:d.loop, items:d.items.length};
    CR.raf = requestAnimationFrame(frame);
  };
  CR.raf = requestAnimationFrame(frame);
}

/* 관리자: 내용 편집·미리보기·저장 */
const CRE = { loaded:false, old:false, dirty:false, saved:null, timer:0 };
function creditsForm(){
  const $ = id => document.getElementById(id);
  return { heading:$('crHeading').value.trim(), title:$('crTitle').value.trim(), credits:$('crList').value.replace(/\r\n?/g,'\n'),
    end:$('crEnd').value.replace(/\r\n?/g,'\n').trim(), speed:$('crSpeed').value };
}
function creditsFill(c){
  const $ = id => document.getElementById(id); if(!$('crList')) return;
  $('crHeading').value = c.heading || CREDITS_DEFAULT.heading;
  $('crTitle').value = c.title || CREDITS_DEFAULT.title;
  $('crList').value = c.credits!==undefined && c.credits!==null && String(c.credits).trim()!=='' ? String(c.credits) : CREDITS_DEFAULT.credits;
  $('crEnd').value = c.end || CREDITS_DEFAULT.end;
  $('crSpeed').value = CR_SPEED[c.speed] ? c.speed : 'normal';
  CRE.dirty = false; creditsPreview();
}
function creditsPreview(){
  const box = document.getElementById('crPrev'), cnt = document.getElementById('crCount'); if(!box) return;
  const v = creditsView(creditsForm());
  const two = v.items.filter(x=>x.detail).length, one = v.items.length - two;
  const secs = Math.round(CR_HOLD + (v.items.length*96 + 1400) / CR_SPEED[document.getElementById('crSpeed').value||'normal']);
  cnt.innerHTML = `미리보기: <b>${v.items.length}곳</b> (이름·내용 두 칸 ${two}${one ? ` · 한 칸 ${one}` : ''}) · 한 번 재생 약 ${Math.floor(secs/60)}분 ${secs%60}초`;
  box.innerHTML = `<div class="cp-h">${esc(v.heading)}</div><div class="cp-t">${esc(v.title)}</div>`
    + v.items.map((x,i)=> x.detail ? `<div class="cp-r" data-testid="credits-prev-row"><span>${esc(x.name)}</span><i></i><b>${esc(x.detail)}</b></div>`
      : `<div class="cp-r one" data-testid="credits-prev-row"><span>${esc(x.name)}</span></div>`).join('')
    + `<div class="cp-e">${esc(v.end).replace(/\n/g,'<br>')}</div>`;
}
function creditsMsg(text, bad){ const el = document.getElementById('crMsg'); if(el){ el.textContent = text; el.className = 'j-msg' + (bad ? ' bad' : ''); } }
function creditsFromResp(r){
  if(!r || !r.ok) return null;
  const c = (r.credits && typeof r.credits==='object') ? r.credits : r;
  if(typeof c.credits!=='string') return null;     // 옛 서버는 모르는 요청에 {ok:true} 만 돌려준다
  return {heading:c.heading||'', title:c.title||'', credits:c.credits, end:c.end||'', speed:c.speed||''};
}
async function creditsLoad(){
  const box = document.getElementById('crList'); if(!box) return;
  ['crHeading','crTitle','crList','crEnd','crSpeed'].forEach(id=>{
    const el = document.getElementById(id);
    el.addEventListener('input', ()=>{ CRE.dirty = true; clearTimeout(CRE.timer); CRE.timer = setTimeout(creditsPreview, 200); });
    el.addEventListener('change', ()=>{ CRE.dirty = true; creditsPreview(); });
  });
  creditsFill({});
  const r = await call('getCredits', {pin:A.pin});
  const c = creditsFromResp(r);
  CRE.loaded = true;
  if(c){ CRE.old = false; CRE.saved = c; creditsFill(c); creditsMsg(''); }
  else if(r && r.ok){ CRE.old = true; creditsMsg('ℹ️ 서버 업데이트가 필요합니다 — 지금은 기본 목록(29곳)으로 나옵니다. 고친 내용 저장은 서버 파일을 새로 붙여넣은 뒤에 됩니다.', true); }
  else creditsMsg('⚠️ 저장된 내용을 불러오지 못했습니다(' + errText(r) + ') — 기본 목록을 보여 드립니다', true);
}
async function creditsSave(btn){
  const f = creditsForm();
  const v = creditsView(f);
  if(!v.items.length){ toast('후원자 목록이 비어 있습니다', true); return; }
  const done = btnBusy(btn);
  const r = await call('setCredits', Object.assign({pin:A.pin}, f));
  let ok = false;
  if(r.ok){
    const back = creditsFromResp(await call('getCredits', {pin:A.pin}));   // 저장이 실제로 됐는지 다시 읽어 확인
    ok = !!back && back.credits.replace(/\s+$/,'') === f.credits.replace(/\s+$/,'');
    if(!back){ CRE.old = true; done(false); creditsMsg('⚠️ 서버 업데이트가 필요합니다 — 이 서버는 영상 내용을 저장하지 못합니다(기본 목록으로는 지금도 틀 수 있습니다)', true); return; }
  }
  done(ok);
  if(ok){ CRE.dirty = false; CRE.saved = f; creditsMsg(`✅ 저장했습니다 (${v.items.length}곳) — 영상이 나오는 중이면 스크린에 바로 반영됩니다`); toast('✅ 영상 내용을 저장했습니다'); }
  else creditsMsg('⚠️ 저장하지 못했습니다: ' + (r.ok ? '다시 읽은 내용이 다릅니다' : errText(r)) + ' — 입력한 내용은 그대로 있으니 다시 눌러 주세요', true);
}
async function creditsPlay(btn, act){
  const st = A.st || {};
  if(st.mode==='vote' && !st.closed && !confirm('지금 가왕전 투표가 열려 있습니다. 영상을 틀면 투표가 닫힙니다(이미 받은 표는 그대로). 그래도 틀까요?')) return;
  if(st.mode==='quiz' && !st.closed && !confirm('지금 퀴즈 답을 받는 중입니다. 영상을 틀면 답 받기가 끝납니다. 그래도 틀까요?')) return;
  if(CRE.dirty && !CRE.old && !confirm('저장하지 않은 영상 내용이 있습니다. 저장하지 않고 지금 저장된 내용으로 틀까요?')) return;
  const loop = act==='creditsLoop' ? true : act==='creditsOnce' ? false : (st.mode==='credits' ? creditsLoopOf(st) : true);
  const label = loop ? '후원자 영상(반복)' : '마무리 화면';
  if(act==='creditsRestart' && st.mode==='credits' && !(st.credits && st.credits.startedAt)){
    /* 서버가 시작 시각을 주지 않으면 화면 내용이 같아 다시 시작되지 않는다 → 잠깐 대기화면을 거쳐 다시 튼다 */
    const done = btnBusy(btn);
    const a = await call('setMode', {pin:A.pin, mode:'idle', open:false});
    if(!a.ok){ done(false); toast('⚠️ 처리 실패: ' + errText(a), true); return; }
    await new Promise(r=>setTimeout(r, 4500));
    done(true);
  }
  return adminDo(btn, 'setMode', {mode:'credits', open:loop, loop}, {mode:'credits', closed:!loop},
    act==='creditsRestart' ? `✅ ${label}을 처음부터 다시 틉니다` : `✅ 스크린에 ${label}을 틀었습니다 — '대기 화면으로'를 누르면 돌아옵니다`, true);
}

/* ---------- 초청공연 · 행운권 추첨 (서버 v17-guests-raffle) ----------
   서버 계약(MiniMax d996fe8):
     getState 에 항상 guests:[{group,song}] · prizes:[{name, number|null}] · tickets:[...] (옛 서버면 필드 자체가 없다 → 빈 배열로 보고 '서버 업데이트 필요' 안내)
     setGuests {guests} / setPrizes {prizes} / setTickets {tickets} / drawPrize {index} → {number, prizes} (번호가 없으면 error 'no tickets')
     setPrizeWinner {index, number} (빈 값 = 해제). 화면 모드는 setMode 'guests' · 'prizes' (서버는 임의 모드 문자열을 받는다).
   '지금 스크린에 나오는 줄'은 서버의 강조(highlightTeam) 칸에 표시한다 — 서버를 바꾸지 않기 위한 약속:
     'guest:3'  초청공연 4번째 줄  /  'prize:5'  경품 6번째(추첨 전이면 긴장 화면, 번호가 붙으면 축하 화면)
     'board:2'  행운권 당첨자 모아보기 2쪽  /  ''  (초청공연 전체 목록 · 당첨자 모아보기 1쪽)
   가왕전 팀 이름과는 겹치지 않으므로 다른 화면의 '지금 무대' 표시에 영향이 없다(다른 화면으로 넘어가면 강조는 풀린다). */
const EV_ACTS = new Set(['pzAbsent','pzReplace','gAdd','gDel','gSave','gShow','gList','gPrev','gNext','pzSave','pzTickets','pzShow','pzDraw','pzSet','pzClear','pzNext','pzBoard','pzPagePrev','pzPageNext','pzCurDraw','pzCurSet','pzEdit']);
const PZ_PER_PAGE = 10, PZ_AUTO_MS = 20000, G_MIN = 3, G_MAX = 30;
function evHl(st){ const m = /^(guest|prize|board):(\d+)$/.exec(String(st && st.highlightTeam || '')); return m ? {k:m[1], i:+m[2]} : null; }
function evGuests(st){ return Array.isArray(st && st.guests) ? st.guests.filter(g=>g && (g.group || g.song)).map(g=>({group:String(g.group||''), song:String(g.song||'')})) : []; }
function evPrizes(st){ return Array.isArray(st && st.prizes) ? st.prizes.filter(p=>p).map(p=>({name:String(p.name||''), number:(p.number===null || p.number===undefined || p.number==='') ? null : String(p.number)})) : []; }
function evTickets(st){ return Array.isArray(st && st.tickets) ? st.tickets.map(String) : []; }
function evNewServer(st){ return !!st && Array.isArray(st.guests) && Array.isArray(st.prizes); }
function guestLine(g){ return g.group && g.song ? `${g.group} - ${g.song}` : (g.group || g.song); }
/* 당첨 번호 칸에 '12, 45' 처럼 여러 장을 적을 수 있다 → 화면에서는 번호마다 따로 크게 */
function pzNums(n){ return String(n||'').split(/[\s,，、/.·]+/).map(x=>x.trim()).filter(Boolean); }
const PZ_NUM_MAX = 60;
/* 안 나온 번호 대신 새로 뽑은 번호(서버 v21 lastDraw.fresh) — 그 경품의 번호가 전부 새것이면 강조하지 않는다 */
function pzFreshNums(st, i){
  const L = st && st.lastDraw, all = pzNums((evPrizes(st)[i]||{}).number);
  if(!L || +L.index!==i || !Array.isArray(L.fresh)) return [];
  const f = all.filter(x=>L.fresh.includes(x)); return f.length < all.length ? f : [];
}
function pzShort(n){ const a = pzNums(n); return a.length > 3 ? `${a.slice(0,3).join(', ')} 외 ${a.length-3}개` : a.join(', '); }
/* 번호를 1~3줄로 나눈다. 글자 크기는 줄 수(높이)와 한 줄에 들어갈 글자 수(너비) 중 작은 쪽에 맞춘다. */
function pzGrid(nums, one, two){
  const n = nums.length, lines = n<=one ? 1 : n<=two ? 2 : 3, cols = Math.ceil(n/lines);
  return {lines, cols, len: Math.max(2, ...nums.map(x=>x.length))};
}
/* 모아보기 쪽 나누기: 번호가 2~3줄인 경품은 자리를 더 차지하므로 한 쪽에 덜 넣는다 → 쪽마다 경품 번호(0부터) 배열 */
function pzPageList(P){
  const out = [[]]; let u = 0;
  P.forEach((x,i)=>{
    const n = pzNums(x.number).length, w = n<=5 ? 1 : pzGrid(pzNums(x.number), 5, 14).lines===2 ? 1.9 : 2.7;
    if(out[out.length-1].length && u + w > PZ_PER_PAGE + .01){ out.push([]); u = 0; }
    out[out.length-1].push(i); u += w;
  });
  return out;
}
function pzPages(P){ return pzPageList(P).length; }
function evHlText(h){
  const m = evHl({highlightTeam:h}); if(!m) return h;
  return m.k==='guest' ? `초청공연 ${m.i+1}번 무대` : m.k==='prize' ? `행운권 경품 ${m.i+1}번` : `당첨자 모아보기 ${m.i}쪽`;
}
function evModeDetail(st, k){
  const h = evHl(st);
  if(k==='guests'){ const g = h && h.k==='guest' ? evGuests(st)[h.i] : null; return g ? ` · ${guestLine(g)}` : ' · 전체 목록'; }
  const p = h && h.k==='prize' ? evPrizes(st)[h.i] : null;
  if(p) return ` · ${p.name} ` + (p.number ? `(당첨 ${pzShort(p.number)})` : '(추첨 전)');
  return ` · 당첨자 모아보기 ${h && h.k==='board' ? h.i : 1}쪽`;
}

/* ===== 참가자 폰 ===== */
function evGuestSig(st, k){
  if(k==='guests') return String(st.highlightTeam||'') + JSON.stringify(evGuests(st));
  if(k==='prizes') return String(st.highlightTeam||'') + JSON.stringify(evPrizes(st));
  return '';
}
function evGuestPhone(body, st){
  const h = evHl(st), g = h && h.k==='guest' ? evGuests(st)[h.i] : null;
  if(!g) return guestDone(body, '🎤 초청공연', '스크린의 무대를 즐겨 주세요');
  body.innerHTML = `<div class="done ev-ph" data-testid="guest-done">🎤 초청공연<span class="ev-ph-g" data-testid="phone-guest-group">${esc(g.group)}</span>${g.song ? `<span class="ev-ph-s">♪ ${esc(g.song)}</span>` : ''}</div>`;
}
function evPrizePhone(body, st){
  const P = evPrizes(st), h = evHl(st), p = h && h.k==='prize' ? P[h.i] : null;
  const won = P.map((x,i)=>Object.assign({i}, x)).filter(x=>x.number);
  const list = won.length ? `<div class="ev-ph-list" data-testid="phone-prize-list"><b>지금까지 당첨 번호 (${won.length})</b>${won.map(x=>`<div><span>${esc(x.name)}</span><em>${esc(x.number)}</em></div>`).join('')}</div>` : '';
  let head;
  if(p && p.number) head = `<div class="done ev-ph win" data-testid="guest-done">🎉 축하합니다!<span class="ev-ph-s">${esc(p.name)}</span><span class="ev-ph-n${pzNums(p.number).length > 3 ? ' many' : ''}" data-testid="phone-prize-number">${pzNums(p.number).length > 3 ? pzNums(p.number).map(x=>`<b${pzFreshNums(st, h.i).includes(x) ? ' class="fr"' : ''}>${esc(x)}</b>`).join('') : esc(p.number)}</span><span class="ev-ph-t">내 행운권 번호를 확인해 주세요</span></div>`;
  else if(p) head = `<div class="done ev-ph" data-testid="guest-done">🎁 행운권 추첨<span class="ev-ph-t">이번 경품</span><span class="ev-ph-g" data-testid="phone-prize-name">${esc(p.name)}</span><span class="ev-ph-t">행운권을 손에 들고 기다려 주세요</span></div>`;
  else head = `<div class="done ev-ph" data-testid="guest-done">🎁 행운권 추첨<span class="ev-ph-t">당첨 번호는 스크린과 아래 목록에서 확인하세요</span></div>`;
  body.innerHTML = head + list;
}

/* ===== 스크린 ===== */
function evScreenSig(kind, st){
  if(kind==='guests') return '|' + String(st.highlightTeam||'') + JSON.stringify(evGuests(st));
  if(kind==='prizes') return '|' + String(st.highlightTeam||'') + JSON.stringify(evPrizes(st));
  return '';
}
function guestScreenHtml(st){
  const G = evGuests(st), h = evHl(st), i = h && h.k==='guest' ? h.i : -1, g = G[i];
  const dust = Array.from({length:18}, ()=>'<i></i>').join('');
  if(g){
    const nx = G[i+1];
    return `<div class="w-rays ev-rays"></div><div class="w-dust">${dust}</div>
      <p class="s-kicker ev-z">${EVENT_KICKER}</p>
      <h1 class="s-title ev-z ev-gt">초청공연</h1>${ORN}
      <div class="ev-z ev-gname${(g.group || g.song).length > 9 ? ' long' : ''}" data-testid="screen-guest-group">${esc(g.group || g.song)}</div>
      ${g.group && g.song ? `<div class="ev-z ev-gsong" data-testid="screen-guest-song">♪ ${esc(g.song)}</div>` : ''}
      ${nx ? `<p class="s-sub ev-z ev-gnext">다음 무대 · ${esc(guestLine(nx))}</p>` : ''}`;
  }
  const dense = G.length > 6 ? (G.length > 9 ? ' dense2' : ' dense') : '';
  return `<div class="w-dust">${dust}</div><p class="s-kicker ev-z">${EVENT_KICKER}</p>
    <h1 class="s-title big ev-z">초청공연</h1>${ORN}
    ${G.length ? `<div class="s-lineup ev-z ev-glist${dense}" data-testid="screen-guest-list">${G.map((x,k)=>`<div class="s-li"><span class="no">${k+1}</span><span class="nm">${esc(x.group || x.song)}</span><span class="sg">${x.group && x.song ? '♪ ' + esc(x.song) : ''}</span></div>`).join('')}</div>`
      : '<p class="s-sub ev-z">곧 무대가 시작됩니다</p>'}`;
}
function evConfetti(n){ return `<div class="ev-confetti" data-testid="screen-confetti">${Array.from({length:n}, ()=>'<i></i>').join('')}</div>`; }
function prizeScreenHtml(st){
  const P = evPrizes(st), h = evHl(st);
  const dust = Array.from({length:18}, ()=>'<i></i>').join('');
  const p = h && h.k==='prize' ? P[h.i] : null;
  if(p && p.number){
    const nums = pzNums(p.number), n = nums.length;
    const g = pzGrid(nums, 5, 12), many = n > 3, fr = pzFreshNums(st, h.i);
    const sz = n<=1 ? ' n1' : n<=3 ? ' n3' : ' many l' + g.lines;
    return `<div class="w-rays ev-rays"></div>${evConfetti(46)}
      <p class="s-kicker ev-z">${EVENT_KICKER} · 행운권 추첨</p>
      <h1 class="ev-z ev-congrats${many ? ' sm' : ''}" data-testid="screen-congrats">축하합니다!</h1>${ORN}
      ${many ? '' : '<div class="ev-z ev-pzlabel">경품</div>'}
      <div class="ev-z ev-pzname win${many ? ' sm' : ''}${p.name.length > 18 ? ' long' : ''}" data-testid="screen-prize-name">${esc(p.name)}</div>
      ${many ? `<div class="ev-z ev-pzlabel" data-testid="screen-prize-count">행운권 당첨 번호 · ${n}명${fr.length ? ` · <b class="fr-t">새 당첨 번호 ${fr.length}개</b>` : ''}</div>` : fr.length ? `<div class="ev-z ev-pzlabel"><b class="fr-t">새 당첨 번호 ${esc(fr.join(', '))}</b></div>` : ''}
      <div class="ev-z ev-nums${sz}" style="--c:${g.cols};--n:${g.len}" data-testid="screen-prize-number">${nums.map(x=>`<span${fr.includes(x) ? ' class="fr"' : ''}><small>행운권</small>${esc(x)}<small>번</small></span>`).join('')}</div>`;
  }
  if(p){
    return `<div class="w-rays ev-rays slow"></div><div class="w-dust">${dust}</div>
      <p class="s-kicker ev-z">${EVENT_KICKER}</p>
      <h1 class="s-title huge ev-z ev-luck" data-testid="screen-lucky-title">행운권 추첨</h1>${ORN}
      <div class="ev-z ev-pzlabel">경품</div>
      <div class="ev-z ev-pzname shimmer${p.name.length > 14 ? ' long' : ''}" data-testid="screen-prize-name">${esc(p.name)}</div>
      <p class="s-sub ev-z ev-wait">행운권 번호를 확인해 주세요<span class="ev-dots"><i></i><i></i><i></i></span></p>`;
  }
  /* 당첨자 모아보기: 한 쪽에 10개씩, 2쪽 이상이면 '2 / 5 페이지' + ◀ ▶ (스크린 PC 마우스·화살표 키) + 20초 자동 넘김 */
  const hs = String(st.highlightTeam||'');
  if(h && h.k==='board' && S.pzHlSeen !== hs) S.pzPage = h.i;   /* 관리자가 쪽을 고르면 그 쪽부터 */
  S.pzHlSeen = hs;
  const list = pzPageList(P), pages = list.length;
  const pg = Math.min(Math.max(1, S.pzPage || 1), pages);
  const rows = list[pg-1].map(i=>{ const x = P[i], nums = pzNums(x.number), many = nums.length > 3, g = pzGrid(nums, 5, 14);
    const num = !x.number ? '<i>추첨 전</i>' : many ? nums.map(y=>`<b>${esc(y)}</b>`).join('') : `🎉 <b>${esc(nums.join(', ') || x.number)}</b>`;
    return `<div class="pz-row${x.number ? ' won' : ''}${many ? ' many l' + g.lines : ''}" data-i="${i}" data-testid="screen-board-row"><span class="no">${i+1}</span><span class="nm">${esc(x.name)}</span>`
      + `<span class="num"${many ? ` style="--c:${g.cols};--n:${g.len}"` : ''}>${num}</span></div>`; }).join('');
  const won = P.filter(x=>x.number).length;
  return `<div class="w-dust">${dust}</div>
    <h1 class="s-title ev-z pz-title">행운권 당첨 번호</h1>${ORN}
    ${P.length ? `<div class="pz-board ev-z" data-testid="screen-board" data-page="${pg}" data-pages="${pages}">${rows}</div>` : '<p class="s-sub ev-z">곧 추첨을 시작합니다</p>'}
    <div class="pz-foot ev-z">
      ${pages > 1 ? `<button type="button" class="pz-nav" data-pz="-1" data-testid="screen-page-prev">◀ 이전</button>` : ''}
      <span class="pz-sum">경품 ${P.length}개 · 발표 ${won}개${pages > 1 ? ` · <b data-testid="screen-page">${pg} / ${pages} 페이지</b>` : ''}</span>
      ${pages > 1 ? `<button type="button" class="pz-nav" data-pz="1" data-testid="screen-page-next">다음 ▶</button>` : ''}
    </div>`;
}
/* 직전 폴링과 비교해 새로 번호가 붙은 경품(null → 값)을 찾는다. 서버에는 '마지막 추첨' 기록이 없다. */
function pzFresh(st){
  /* 새 서버(b3a8f6f~): lastDraw {index, number, at} — at 이 바뀌면 새 추첨. 처음 본 값은 '새것'으로 치지 않는다. */
  if(st && 'lastDraw' in st){
    const L = st.lastDraw, at = L && L.number ? String(L.at || '') + '|' + L.index : '';
    const first = S.pzLastAt === undefined;
    const fresh = !first && at && at !== S.pzLastAt;
    S.pzLastAt = at;
    return fresh && evPrizes(st)[+L.index] ? +L.index : -1;
  }
  if(!S.pzPrev) return -1;
  const P = evPrizes(st);
  for(let i=0;i<P.length;i++) if(P[i].number && !S.pzPrev[i] && S.pzPrevNames[i]===P[i].name) return i;
  return -1;
}
function pzRemember(st){ if(S.kind!=='prizes' && st && 'lastDraw' in st){ const L = st.lastDraw; S.pzLastAt = L && L.number ? String(L.at || '') + '|' + L.index : ''; }
  const P = evPrizes(st); S.pzPrev = P.map(x=>x.number); S.pzPrevNames = P.map(x=>x.name); S.pzPrevHl = String(st.highlightTeam||''); }
function pzStop(){ clearInterval(S.pzTimer); S.pzTimer = 0; }
function pzGo(delta, st){
  const pages = pzPages(evPrizes(st || S.pzSt));
  S.pzPage = ((Math.max(1, S.pzPage||1) - 1 + delta + pages) % pages) + 1;
  screenBuild('prizes', st || S.pzSt);   /* 내용은 그대로, 쪽만 바꿔 다시 그린다(S.key 는 손대지 않음) */
}
function pzStart(st){
  S.pzSt = st;
  pzStop();
  const board = document.querySelector('[data-testid=screen-board]');
  if(board && +board.dataset.pages > 1){
    S.pzTimer = setInterval(()=>pzGo(1), PZ_AUTO_MS);
    document.querySelectorAll('[data-pz]').forEach(b=>b.addEventListener('click', ()=>pzGo(+b.dataset.pz)));
  }
  if(!S.pzKeys){ S.pzKeys = true; document.addEventListener('keydown', e=>{ if(S.kind!=='prizes' || !document.querySelector('[data-testid=screen-board]')) return;
    if(e.key==='ArrowRight' || e.key==='PageDown') pzGo(1); if(e.key==='ArrowLeft' || e.key==='PageUp') pzGo(-1); }); }
}
function pzUpdate(st){
  S.pzSt = st;
  const h = evHl(st);
  const fi = pzFresh(st);
  if(fi >= 0 && (!h || h.k==='board')){
    /* 모아보기 중에 새 당첨이 생기면: 그 경품이 있는 쪽으로 넘어가 그 줄을 크게 */
    const pg = pzPageList(evPrizes(st)).findIndex(a=>a.includes(fi)) + 1;
    if(pg !== (S.pzPage||1)){ S.pzPage = pg; pzGo(0, st); }
    const row = document.querySelector(`.pz-row[data-i="${fi}"]`);
    if(row){ row.classList.add('fresh'); const box = document.querySelector('.s-inner'); if(box && !box.querySelector('.ev-confetti')) box.insertAdjacentHTML('afterbegin', evConfetti(30)); }
  }
}

/* ===== 관리자 ===== */
function evPaneHtml(){
  return `
  <div class="ev-old j-msg bad" id="evOld" data-testid="ev-old" hidden>ℹ️ 서버 업데이트가 필요합니다 — Apps Script 에 'v17-guests-raffle' 서버 파일을 붙여넣고 새 버전으로 배포해야 초청공연·행운권 목록을 저장할 수 있습니다. (다른 화면은 지금도 그대로 쓸 수 있습니다)</div>
  <div class="a-judge ev-box" data-testid="guest-root">
    <div class="j-head"><b>🎤 초청공연</b><span class="j-step">단체 이름과 곡을 적고 저장 → 줄마다 '띄우기' → '다음 무대 ▶'</span></div>
    <div class="g-rows" id="gRows" data-testid="guest-rows"></div>
    <div class="te-count"><button type="button" class="btn ghost" data-act="gDel" data-testid="act-guest-del">− 빼기</button>
      <b id="gCount" data-testid="guest-count"></b>
      <button type="button" class="btn ghost" data-act="gAdd" data-testid="act-guest-add">+ 줄 추가</button></div>
    <p class="pane-help">같은 단체가 여러 곡을 하면 줄을 나눠 적으세요 (예: 한글학교 - 곡A, 한글학교 - 곡B). 빈 줄은 저장할 때 빠집니다.</p>
    <button type="button" class="btn" data-act="gSave" data-testid="act-guest-save">💾 초청공연 저장</button>
    <div class="row2">
      <button type="button" class="btn ghost" data-act="gList" data-testid="act-guest-list">📺 전체 목록 띄우기</button>
      <button type="button" class="btn" data-act="gNext" data-testid="act-guest-next">다음 무대 ▶</button>
    </div>
    <div class="j-msg" id="gMsg" data-testid="guest-msg"></div>
  </div>

  <div class="a-judge ev-box" data-testid="prize-root">
    <div class="j-head"><b>🎁 행운권 추첨</b><span class="j-step">경품 목록 저장 → 경품 띄우기 → 번호 입력(또는 🎲 무작위) → 축하 화면 → 다음 경품</span></div>
    <div class="pz-cur" id="pzCur" data-testid="prize-current"></div>
    <div class="row2">
      <button type="button" class="btn ghost" data-act="pzBoard" data-testid="act-prize-board">📋 당첨자 모아보기 띄우기</button>
      <button type="button" class="btn" data-act="pzNext" data-testid="act-prize-next">다음 경품 ▶</button>
    </div>
    <div class="row2 pz-pg">
      <button type="button" class="btn ghost" data-act="pzPagePrev" data-testid="act-page-prev">◀ 이전 페이지</button>
      <button type="button" class="btn ghost" data-act="pzPageNext" data-testid="act-page-next">다음 페이지 ▶</button>
    </div>
    <p class="pane-help">모아보기는 한 쪽에 최대 10개씩(번호가 많은 경품은 더 적게) 나오고 20초마다 다음 쪽으로 넘어갑니다. 위 버튼으로 바로 넘길 수도 있습니다.</p>
    <div class="pz-list" id="pzList" data-testid="prize-list"></div>
    <button type="button" class="btn ghost cr-edit-btn" data-act="pzEdit" data-testid="prize-edit-open">✏️ 경품 목록 고치기 · 행운권 번호 범위</button>
    <div class="pz-edit" id="pzEditBox" data-testid="prize-edit-box" hidden>
      <label class="cr-f">경품 목록 <small>한 줄에 경품 하나 · 같은 경품이 여러 개면 여러 줄로 · 최대 300개</small>
        <textarea id="pzText" rows="10" spellcheck="false" data-testid="prize-text" placeholder="롯데호텔 숙박권&#10;대한항공 왕복 항공권&#10;노래방 쿠폰"></textarea></label>
      <p class="cr-count" id="pzTextCount" data-testid="prize-text-count"></p>
      <button type="button" class="btn" data-act="pzSave" data-testid="act-prize-save">💾 경품 목록 저장</button>
      <div class="pz-tk">행운권 번호 <input type="number" id="tkFrom" min="0" value="1" data-testid="ticket-from"> ~ <input type="number" id="tkTo" min="1" placeholder="300" data-testid="ticket-to"> 번
        <button type="button" class="btn ghost" data-act="pzTickets" data-testid="act-ticket-save">번호 저장</button></div>
      <p class="pane-help" id="tkInfo" data-testid="ticket-info"></p>
    </div>
    <div class="j-msg" id="pzMsg" data-testid="prize-msg"></div>
  </div>`;
}
const EV = { gRows:null, gDirty:false, pzDirty:false, listSig:'', curSig:'' };
function evBind(){
  const g = document.getElementById('gRows'); if(!g) return;
  g.addEventListener('input', ()=>{ EV.gDirty = true; });
  const t = document.getElementById('pzText');
  t.addEventListener('input', ()=>{ EV.pzDirty = true; evTextCount(); });
  document.getElementById('pzList').addEventListener('input', e=>{ if(e.target.matches('input[data-pzn]')) EV.pzTyping = true; });
  document.getElementById('pzList').addEventListener('focusin', e=>{ if(e.target.matches('input[data-pzn]')) EV.pzTyping = true; });   // 칸을 누른 순간부터 다시 그리지 않는다
  document.getElementById('pzList').addEventListener('focusout', ()=>{ setTimeout(()=>{ if(!document.activeElement.matches('#pzList input')){ EV.pzTyping = false; } }, 0); });
  document.getElementById('pzList').addEventListener('keydown', e=>{ if(e.key==='Enter' && e.target.matches('input[data-pzn]')){ e.preventDefault(); const b = e.target.parentElement.querySelector('[data-act=pzSet]'); if(b) b.click(); } });
  document.getElementById('pzCur').addEventListener('keydown', e=>{ if(e.key==='Enter' && e.target.id==='pzCurNum'){ e.preventDefault(); document.querySelector('[data-act=pzCurSet]').click(); } });
  evGuestRows([]);
}
function evTextLines(){ return document.getElementById('pzText').value.split(/\r?\n/).map(x=>x.replace(/\t/g,' ').trim()).filter(Boolean); }
function evTextCount(){ const n = evTextLines().length; document.getElementById('pzTextCount').textContent = `경품 ${n}개` + (n > 300 ? ' — 300개까지만 저장됩니다' : ''); }
function evGuestRows(list){
  const rows = list.slice(0, G_MAX); while(rows.length < G_MIN) rows.push({group:'', song:''});
  EV.gRows = rows; evGuestDraw();
}
function evGuestCollect(){
  return [...document.querySelectorAll('#gRows .g-row')].map(r=>({group:r.querySelector('[name=g]').value.trim(), song:r.querySelector('[name=s]').value.trim()}));
}
function evGuestDraw(){
  const box = document.getElementById('gRows'); if(!box) return;
  const st = adminView(), h = evHl(st), live = st.mode==='guests' && h && h.k==='guest' ? h.i : -1;
  const saved = evGuests(st);
  box.innerHTML = EV.gRows.map((g,i)=>`<div class="g-row${i===live ? ' live' : ''}" data-testid="guest-row-${i+1}"><span class="no">${i+1}</span>
    <input name="g" value="${esc(g.group)}" placeholder="단체 이름 (예: 한글학교)" maxlength="60" data-testid="guest-group-${i+1}">
    <input name="s" value="${esc(g.song)}" placeholder="곡 (예: 곡A)" maxlength="60" data-testid="guest-song-${i+1}">
    <button type="button" class="btn ghost g-show" data-act="gShow" data-i="${i}" data-testid="act-guest-show-${i+1}" ${i < saved.length ? '' : 'disabled'}>${i===live ? '📺 나오는 중' : '📺 띄우기'}</button></div>`).join('');
  document.getElementById('gCount').textContent = `${EV.gRows.length}줄`;
}
function evMsg(id, text, bad){ const el = document.getElementById(id); if(el){ el.textContent = text; el.className = 'j-msg' + (bad ? ' bad' : text ? ' ok' : ''); } }
function evRender(st){
  if(!document.getElementById('gRows')) return;
  const neu = evNewServer(A.st);
  document.getElementById('evOld').hidden = neu;
  /* 초청공연 줄: 고치는 중이 아니면 서버 값으로 맞춘다 */
  const G = evGuests(st);
  const gsig = JSON.stringify(G) + '|' + st.mode + '|' + (st.highlightTeam||'');
  if(gsig !== EV.gSig){ EV.gSig = gsig;
    if(!EV.gDirty && !document.activeElement.matches('#gRows input')) evGuestRows(G); else evGuestDraw(); }
  /* 경품 */
  const P = evPrizes(st), T = evTickets(st);
  if(!EV.pzDirty && document.activeElement.id!=='pzText'){ const txt = P.map(x=>x.name).join('\n'); const ta = document.getElementById('pzText'); if(ta.value !== txt){ ta.value = txt; evTextCount(); } }
  const used = new Set(P.filter(x=>x.number).flatMap(x=>pzNums(x.number)));
  const left = T.filter(t=>!used.has(t)).length;
  document.getElementById('tkInfo').textContent = T.length ? `행운권 번호 ${T.length}개 저장됨 (${T[0]} ~ ${T[T.length-1]}) · 아직 안 뽑힌 번호 ${left}개 — 🎲 무작위 추첨에 씁니다` : '번호 범위를 저장하면 🎲 무작위 추첨을 쓸 수 있습니다. 실물 행운권을 뽑는다면 번호를 직접 입력하면 됩니다.';
  const h = evHl(st), on = st.mode==='prizes';
  const cur = on && h && h.k==='prize' ? h.i : -1;
  const lsig = JSON.stringify(P) + '|' + cur + '|' + T.length;
  if(lsig !== EV.listSig && !(EV.pzTyping && document.activeElement.matches('#pzList input'))){
    EV.listSig = lsig;
    /* 목록을 새로 그려도, 적어 두고 아직 발표하지 않은 번호는 그대로 남긴다 */
    const draft = {}; document.querySelectorAll('#pzList input[data-pzn]').forEach(e=>{ if(e.value !== e.defaultValue) draft[e.dataset.pzn] = [e.defaultValue, e.value]; });
    const won = P.filter(x=>x.number).length;
    document.getElementById('pzList').innerHTML = P.length ? `<div class="pz-lh">경품 ${P.length}개 · 발표 ${won}개 · 남은 경품 ${P.length-won}개</div>` + P.map((x,i)=>`
      <div class="pz-item${x.number ? ' done' : ''}${i===cur ? ' live' : ''}" data-testid="prize-row-${i+1}">
        <span class="no">${i+1}</span><span class="nm">${esc(x.name)}${x.number ? `<small data-testid="prize-row-number-${i+1}">당첨 ${esc(x.number)}</small>` : ''}</span>
        <button type="button" class="btn ghost" data-act="pzShow" data-i="${i}" data-testid="act-prize-show-${i+1}">${i===cur ? '📺 나오는 중' : '📺 띄우기'}</button>
        <span class="pz-in"><input data-pzn="${i}" maxlength="600" placeholder="번호 (여러 개는 쉼표)" value="${esc(x.number||'')}" data-testid="prize-num-${i+1}"><button type="button" class="btn ghost" data-act="pzSet" data-i="${i}" data-testid="act-prize-set-${i+1}">발표</button></span>
        <button type="button" class="btn ghost" data-act="pzDraw" data-i="${i}" data-testid="act-prize-draw-${i+1}" title="안 뽑힌 번호 중 무작위" ${T.length ? '' : 'disabled'}>🎲</button>
        ${x.number ? `<button type="button" class="btn ghost pz-cancel" data-act="pzClear" data-i="${i}" data-testid="act-prize-clear-${i+1}" title="당첨 번호를 지우고 다시 추첨">↩️ 취소</button>` : ''}
      </div>`).join('') : '<p class="muted">경품이 없습니다 — 아래 "✏️ 경품 목록 고치기"에서 적고 저장하세요</p>';
    document.querySelectorAll('#pzList input[data-pzn]').forEach(e=>{ const d = draft[e.dataset.pzn]; if(d && d[0]===e.defaultValue) e.value = d[1]; });
    if(!P.length && !EV.pzEditAuto){ EV.pzEditAuto = true; document.getElementById('pzEditBox').hidden = false; }
  }
  /* 지금 스크린에 나오는 경품(크게) */
  const csig = lsig + '|' + st.mode + '|' + (st.highlightTeam||'');
  const curTyped = ['pzCurNum','pzRepNum'].some(id=>{ const e = document.getElementById(id); return e && e.value !== e.defaultValue; }) || !!document.querySelector('#pzCur .pz-chip.off');
  /* 같은 경품을 그대로 보고 있고 적던 것이 있으면 새로 그리지 않는다 */
  const curHold = curTyped && EV.curFor === cur + '|' + ((P[cur]||{}).number||'');
  if(csig !== EV.curSig && !curHold && !['pzCurNum','pzRepNum'].includes(document.activeElement.id)){
    EV.curSig = csig; EV.curFor = cur + '|' + ((P[cur]||{}).number||'');
    const box = document.getElementById('pzCur'), p = P[cur];
    if(p) box.innerHTML = `<div class="pz-c-h">지금 스크린 · 경품 ${cur+1}번</div><div class="pz-c-n" data-testid="prize-current-name">${esc(p.name)}</div>
      <div class="pz-c-s">${p.number ? `🎉 축하 화면 · 당첨 <b>${esc(p.number)}</b>` : '추첨 전 (긴장 화면)'}</div>
      <div class="pz-c-in"><input id="pzCurNum" maxlength="600" placeholder="당첨 번호 (여러 개면 쉼표로: 10, 20, 30)" value="${esc(p.number||'')}" data-testid="prize-current-num">
        <button type="button" class="btn" data-act="pzCurSet" data-testid="act-prize-announce">🎉 당첨 발표</button>
        <button type="button" class="btn ghost" data-act="pzCurDraw" data-testid="act-prize-current-draw" ${T.length ? '' : 'disabled'}>🎲 무작위</button>
        ${p.number ? `<button type="button" class="btn ghost pz-cancel" data-act="pzClear" data-i="${cur}" data-testid="act-prize-current-clear">↩️ 당첨 취소</button>` : ''}</div>
      ${p.number ? `<div class="pz-rep" data-testid="prize-replace"><b>🙋 안 나온 분이 있을 때</b>
        <p>① 안 나온 번호를 누르고 ② 새로 뽑은 번호를 적은 뒤 ③ 다시 발표를 누르세요. 나머지 당첨 번호는 그대로 남습니다.</p>
        <div class="pz-chips">${pzNums(p.number).map(x=>`<button type="button" class="pz-chip" data-act="pzAbsent" data-n="${esc(x)}" data-testid="absent-${esc(x)}">${esc(x)}</button>`).join('')}</div>
        <div class="pz-rep-in"><input id="pzRepNum" maxlength="300" placeholder="새로 뽑은 번호 (여러 개면 쉼표)" data-testid="replace-num">
          <button type="button" class="btn" data-act="pzReplace" data-testid="act-prize-replace">🔄 다시 발표</button></div></div>` : ''}`;
    else box.innerHTML = `<div class="pz-c-h">${on ? (h && h.k==='board' ? `지금 스크린 · 당첨자 모아보기 ${h.i}쪽` : '지금 스크린 · 당첨자 모아보기') : '행운권 화면이 아직 스크린에 없습니다'}</div><div class="pz-c-s">아래 목록에서 경품의 '📺 띄우기'를 누르면 스크린에 "행운권 추첨 · 경품" 화면이 나옵니다</div>`;
  }
}
function evNeedNew(){ if(evNewServer(A.st)) return false; toast('⚠️ 서버 업데이트가 필요합니다 (v17-guests-raffle) — 지금 서버는 초청공연·행운권을 저장하지 못합니다', true); return true; }
async function evShow(btn, mode, hl, okMsg){
  /* 강조를 먼저 바꾸고 화면을 넘긴다 — 엉뚱한 줄이 잠깐 비치지 않게 */
  const done = btnBusy(btn);
  let r = await call('highlight', {pin:A.pin, team:hl});
  if(r.ok && !(A.st && A.st.mode===mode)) r = await call('setMode', {pin:A.pin, mode, open:false});
  done(!!r.ok);
  if(!r.ok){ toast('⚠️ 처리 실패: ' + errText(r) + ' — 다시 눌러 주세요', true); return r; }
  A.expect = {until:Date.now()+15000, mode, closed:true, highlightTeam:hl};
  if(okMsg) toast(okMsg);
  adminRender(); setTimeout(adminPoll, 300);
  return r;
}
async function evClick(t, act){
  const st = A.st || {};
  const vst = adminView(), h = evHl(vst);
  if(act==='pzEdit'){ const e = document.getElementById('pzEditBox'); e.hidden = !e.hidden; return; }
  if(act==='gAdd' || act==='gDel'){
    const rows = evGuestCollect();
    if(act==='gAdd'){ if(rows.length >= G_MAX){ toast(`초청공연은 ${G_MAX}줄까지입니다`, true); return; } rows.push({group:'', song:''}); }
    else { if(rows.length <= 1){ return; } rows.pop(); }
    EV.gDirty = true; EV.gRows = rows; evGuestDraw(); return;
  }
  if(act==='gSave'){
    if(evNeedNew()) return;
    const list = evGuestCollect().filter(g=>g.group || g.song);
    const done = btnBusy(t);
    const r = await call('setGuests', {pin:A.pin, guests:list});
    const ok = r.ok && typeof r.count==='number';
    done(ok);
    if(!ok){ evMsg('gMsg', '⚠️ 저장하지 못했습니다: ' + (r.ok ? '서버 업데이트가 필요합니다(v17-guests-raffle)' : errText(r)) + ' — 입력한 내용은 그대로 있습니다', true); return; }
    EV.gDirty = false; if(A.st) A.st.guests = r.guests || list; EV.gSig = ''; evGuestRows(evGuests(A.st));
    evMsg('gMsg', `✅ 초청공연 ${r.count}줄을 저장했습니다`); toast('✅ 초청공연을 저장했습니다'); adminRender(); return;
  }
  if(act==='gShow' || act==='gNext' || act==='gPrev' || act==='gList'){
    if(evNeedNew()) return;
    if(EV.gDirty && act!=='gList'){ toast('먼저 "💾 초청공연 저장"을 눌러 주세요', true); return; }
    const G = evGuests(st);
    if(act==='gList') return evShow(t, 'guests', '', '✅ 스크린에 초청공연 전체 목록을 띄웠습니다');
    if(!G.length){ toast('저장된 초청공연이 없습니다', true); return; }
    const curI = vst.mode==='guests' && h && h.k==='guest' ? h.i : -1;
    let i = act==='gShow' ? +t.dataset.i : act==='gNext' ? curI + 1 : curI - 1;
    if(act==='gNext' && i >= G.length){ toast('마지막 무대입니다 — "📺 전체 목록 띄우기"나 다른 화면으로 넘어가세요', true); return; }
    if(act==='gPrev' && i < 0){ toast('첫 무대입니다', true); return; }
    return evShow(t, 'guests', 'guest:' + i, `✅ 스크린: 초청공연 ${i+1}번 — ${guestLine(G[i])}`);
  }
  const P = evPrizes(st);
  if(act==='pzSave'){
    if(evNeedNew()) return;
    const names = evTextLines().slice(0, 300);
    /* 이미 발표한 번호는 같은 줄(없으면 같은 이름)에 그대로 남긴다 */
    const pool = P.map((x,i)=>Object.assign({i, used:false}, x));
    const out = names.map((nm, i)=>{
      let m = pool[i] && !pool[i].used && pool[i].name===nm ? pool[i] : pool.find(x=>!x.used && x.name===nm && x.number);
      if(m) m.used = true;
      return {name:nm, number:m ? m.number : null};
    });
    const lost = pool.filter(x=>!x.used && x.number);
    if(lost.length && !confirm(`이미 발표한 경품 ${lost.length}개가 목록에서 빠집니다 (${lost.slice(0,3).map(x=>x.name+' '+x.number).join(', ')}${lost.length>3?' …':''}). 그래도 저장할까요?`)) return;
    const done = btnBusy(t);
    const r = await call('setPrizes', {pin:A.pin, prizes:out});
    const ok = r.ok && typeof r.count==='number';
    done(ok);
    if(!ok){ evMsg('pzMsg', '⚠️ 저장하지 못했습니다: ' + (r.ok ? '서버 업데이트가 필요합니다(v17-guests-raffle)' : errText(r)), true); return; }
    EV.pzDirty = false; if(A.st) A.st.prizes = r.prizes || out; EV.listSig = '';
    evMsg('pzMsg', `✅ 경품 ${r.count}개를 저장했습니다`); toast('✅ 경품 목록을 저장했습니다'); adminRender(); return;
  }
  if(act==='pzTickets'){
    if(evNeedNew()) return;
    const a = parseInt(document.getElementById('tkFrom').value, 10), b = parseInt(document.getElementById('tkTo').value, 10);
    if(!(a >= 0) || !(b >= a)){ toast('번호 범위를 확인해 주세요 (예: 1 ~ 300)', true); return; }
    if(b - a + 1 > 3000){ toast('번호는 3,000개까지입니다', true); return; }
    const list = []; for(let n=a; n<=b; n++) list.push(String(n));
    const done = btnBusy(t);
    const r = await call('setTickets', {pin:A.pin, tickets:list});
    const ok = r.ok && typeof r.count==='number'; done(ok);
    if(!ok){ evMsg('pzMsg', '⚠️ 번호를 저장하지 못했습니다: ' + (r.ok ? '서버 업데이트가 필요합니다' : errText(r)), true); return; }
    if(A.st) A.st.tickets = list; EV.listSig = ''; evMsg('pzMsg', `✅ 행운권 번호 ${a} ~ ${b} (${r.count}개)를 저장했습니다`); adminRender(); return;
  }
  const curI = vst.mode==='prizes' && h && h.k==='prize' ? h.i : -1;
  if(act==='pzShow'){ if(evNeedNew()) return; const i = +t.dataset.i; return evShow(t, 'prizes', 'prize:' + i, `✅ 스크린: 행운권 추첨 — ${P[i] ? P[i].name : ''}`); }
  if(act==='pzNext'){
    if(evNeedNew()) return;
    if(!P.length){ toast('경품이 없습니다', true); return; }
    let i = -1; for(let k=curI+1; k<P.length; k++) if(!P[k].number){ i = k; break; }
    if(i < 0) for(let k=0; k<P.length; k++) if(!P[k].number){ i = k; break; }
    if(i < 0){ toast('모든 경품을 발표했습니다 — "📋 당첨자 모아보기"를 띄워 보세요', true); return; }
    return evShow(t, 'prizes', 'prize:' + i, `✅ 스크린: 다음 경품 ${i+1}번 — ${P[i].name}`);
  }
  if(act==='pzBoard') return evNeedNew() ? null : evShow(t, 'prizes', 'board:1', '✅ 스크린에 당첨자 모아보기를 띄웠습니다');
  if(act==='pzPagePrev' || act==='pzPageNext'){
    if(evNeedNew()) return;
    const pages = pzPages(P);
    const now = vst.mode==='prizes' && h && h.k==='board' ? h.i : 0;
    let pg = now ? now + (act==='pzPageNext' ? 1 : -1) : 1;
    if(pg > pages) pg = 1; if(pg < 1) pg = pages;
    return evShow(t, 'prizes', 'board:' + pg, `✅ 당첨자 모아보기 ${pg} / ${pages} 페이지`);
  }
  if(act==='pzAbsent'){ t.classList.toggle('off'); return; }
  if(act==='pzReplace'){
    if(evNeedNew()) return;
    const i = curI; if(!(i >= 0) || !P[i] || !P[i].number) return;
    const old = pzNums(P[i].number), gone = [...document.querySelectorAll('#pzCur .pz-chip.off')].map(e=>e.dataset.n).filter(x=>old.includes(x));
    const add = [...new Set(pzNums(document.getElementById('pzRepNum').value))];
    if(!gone.length && !add.length){ toast('안 나온 번호를 먼저 눌러 주세요', true); return; }
    const keep = old.filter(x=>!gone.includes(x));
    const again = add.filter(x=>old.includes(x));
    if(again.length){ toast(`⚠️ ${again.join(', ')}번은 이 경품에서 이미 나온 번호입니다. 새 번호를 적어 주세요`, true); return; }
    const dup = add.filter(n=>P.some((x,k)=>k!==i && pzNums(x.number).includes(n)));
    if(dup.length && !confirm(`${dup.join(', ')}번은 이미 다른 경품에 당첨된 번호입니다. 그래도 발표할까요?`)) return;
    const T = evTickets(st), out = T.length ? add.filter(n=>!T.includes(n)) : [];
    if(out.length && !confirm(`${out.join(', ')}번은 저장한 행운권 번호 범위에 없습니다. 그래도 발표할까요?`)) return;
    if(gone.length!==add.length && !confirm(!add.length ? `${gone.join(', ')}번을 빼기만 할까요? 새 번호는 나중에 같은 칸에 적어 추가할 수 있습니다.`
      : `뺄 번호는 ${gone.length}개, 새 번호는 ${add.length}개입니다. 이대로 발표하면 당첨 번호가 모두 ${keep.length+add.length}개가 됩니다. 계속할까요?`)) return;
    /* 새 번호는 빠진 번호가 있던 자리에 넣는다 */
    const q = add.slice(), next = old.map(x=>gone.includes(x) ? q.shift() : x).filter(Boolean).concat(q);
    if(next.length > PZ_NUM_MAX){ toast(`⚠️ 경품 하나에 번호는 ${PZ_NUM_MAX}개까지입니다`, true); return; }
    const done = btnBusy(t), r = await call('setPrizeWinner', {pin:A.pin, index:i, number:next.join(', '), fresh:add.join(',')});
    const ok = r.ok && Array.isArray(r.prizes); done(ok);
    if(!ok){ toast('⚠️ 바꾸지 못했습니다: ' + errText(r) + ' — 다시 눌러 주세요', true); return; }
    if(A.st){ A.st.prizes = r.prizes; A.st.lastDraw = r.lastDraw; } EV.listSig = ''; EV.curSig = '';
    if(document.activeElement && document.activeElement.id==='pzRepNum') document.activeElement.blur();
    return evShow(null, 'prizes', 'prize:' + i, add.length ? `🔄 다시 발표: ${add.join(', ')}번` : `${gone.join(', ')}번을 뺐습니다`);
  }
  if(act==='pzSet' || act==='pzCurSet' || act==='pzClear'){
    if(evNeedNew()) return;
    const i = act==='pzCurSet' ? curI : +t.dataset.i;
    if(!(i >= 0) || !P[i]) return;
    const inp = act==='pzCurSet' ? document.getElementById('pzCurNum') : document.querySelector(`input[data-pzn="${i}"]`);
    let nlist = act==='pzClear' ? [] : pzNums(inp ? inp.value : '');
    const twice = [...new Set(nlist.filter((x,k)=>nlist.indexOf(x)!==k))];
    if(twice.length){
      if(!confirm(`${twice.join(', ')}번이 두 번 이상 적혀 있습니다. 한 번씩만 넣고 발표할까요?`)) return;
      nlist = [...new Set(nlist)];
    }
    if(nlist.length > PZ_NUM_MAX){ toast(`⚠️ 경품 하나에 번호는 ${PZ_NUM_MAX}개까지입니다 (지금 ${nlist.length}개)`, true); return; }
    const num = nlist.join(', ');
    if(num.length > 600){ toast('⚠️ 번호가 너무 깁니다. 번호를 다시 확인해 주세요', true); return; }
    if(num){
      const T = evTickets(st), mine = pzNums(num);
      const dup = mine.filter(n=>P.some((x,k)=>k!==i && pzNums(x.number).includes(n)));
      if(dup.length && !confirm(`${dup.join(', ')}번은 이미 다른 경품에 당첨된 번호입니다. 그래도 발표할까요?`)) return;
      const out = T.length ? mine.filter(n=>!T.includes(n)) : [];
      if(out.length && !confirm(`${out.join(', ')}번은 저장한 행운권 번호 범위에 없습니다. 그래도 발표할까요?`)) return;
    } else if(!P[i].number){ toast('취소할 당첨 번호가 없습니다'); return; }
    else if(!confirm(`${P[i].name} 의 당첨 번호(${P[i].number}번)를 취소할까요?\n취소하면 이 경품은 다시 추첨 전 화면으로 돌아갑니다.`)) return;
    EV.pzTyping = false;
    const done = btnBusy(t);
    let r = await call('setPrizeWinner', {pin:A.pin, index:i, number:num});
    const ok = r.ok && Array.isArray(r.prizes); done(ok);
    if(!ok){ toast('⚠️ 발표하지 못했습니다: ' + (r.ok ? '서버 업데이트가 필요합니다' : errText(r)), true); return; }
    if(A.st) A.st.prizes = r.prizes; EV.listSig = ''; EV.curSig = '';
    if(!num){
      /* 취소: 스크린을 그 경품의 추첨 전 화면으로 되돌려 바로 다시 뽑을 수 있게 */
      const inp2 = document.querySelector(`input[data-pzn="${i}"]`); if(inp2) inp2.value = '';
      return evShow(null, 'prizes', 'prize:' + i, `↩️ ${P[i].name} 당첨 취소 — 스크린이 다시 추첨 화면으로 돌아갔습니다`);
    }
    /* 번호를 넣으면 스크린이 그 경품의 축하 화면으로 */
    return evShow(null, 'prizes', 'prize:' + i, nlist.length > 1 ? `🎉 발표: ${P[i].name} — ${nlist.length}명` : `🎉 발표: ${P[i].name} — ${num}번`);
  }
  if(act==='pzDraw' || act==='pzCurDraw'){
    if(evNeedNew()) return;
    const i = act==='pzCurDraw' ? curI : +t.dataset.i;
    if(!(i >= 0) || !P[i]) return;
    if(P[i].number && !confirm(`${P[i].name} 은 이미 ${P[i].number}번이 당첨됐습니다. 다시 뽑을까요?`)) return;
    const done = btnBusy(t);
    const r = await call('drawPrize', {pin:A.pin, index:i});
    done(!!r.ok);
    if(!r.ok){ toast(r.error==='no tickets' ? '⚠️ 뽑을 번호가 남아 있지 않습니다 — 번호 범위를 늘리거나 번호를 직접 입력해 주세요' : '⚠️ 추첨 실패: ' + errText(r), true); return; }
    if(A.st && Array.isArray(r.prizes)) A.st.prizes = r.prizes; EV.listSig = ''; EV.curSig = '';
    return evShow(null, 'prizes', 'prize:' + i, `🎲 ${P[i].name} — ${r.number}번 당첨!`);
  }
}

/* ---------- 새 버전 자동 적용 ----------
   index.html 의 스크립트 주소에 붙은 ?v=값이 이 화면이 실행 중인 버전이다.
   스크린·관리자 화면은 1분마다 index.html 을 새로 받아, ?v=값이 바뀌었으면(새 배포) 스스로 새로고침한다.
   배포할 때 index.html 의 ?v=값을 바꾸지 않으면 자동 적용되지 않는다. */
const BUILD = (()=>{ const s = document.querySelector('script[src*="app.js"]'); const m = s && s.src.match(/[?&]v=([^&]+)/); return m ? m[1] : ''; })();
function autoUpdate(){
  if(!BUILD) return;
  setInterval(async()=>{
    try{
      const r = await fetch('index.html?_=' + Date.now(), {cache:'no-store'});
      if(!r.ok) return;
      const m = (await r.text()).match(/app\.js\?v=([^"'&]+)/);
      if(m && m[1] !== BUILD) location.reload();
    }catch(e){}
  }, 60000);
}

/* ---------- 라우팅 ---------- */
(function(){
  const admin = qs.get('admin'), screenMode = qs.get('screen'), table = qs.get('table');
  if(screenMode){ screen(screenMode); autoUpdate(); }
  else if(admin!==null){ document.body.classList.add('admin'); adminResume(); autoUpdate(); }
  else if(table){ attendee(+table); }
  else {
    card(`<h1 class="title">2026 송년의 밤</h1>
      <p class="sub">미얀마 한인회 송년회 QR 참여</p>
      <p class="lead">테이블에 놓인 QR코드를 스캔해 주세요.</p>
      <input class="pin" id="t" inputmode="numeric" placeholder="테이블 번호" data-testid="home-table">
      <button class="btn" id="tgo">이동</button>`);
    const go = ()=>{ const n = +document.getElementById('t').value; if(n>=1 && n<=TABLE_MAX) location.search = '?table='+n; };
    document.getElementById('tgo').addEventListener('click', go);
    document.getElementById('t').addEventListener('keydown', e=>{ if(e.key==='Enter') go(); });
  }
})();
