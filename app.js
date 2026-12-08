/* ============================================================
   2026 미얀마 한인회 송년회 — QR 참여 시스템 (정적 SPA)
   참석자(?table=N) / 관리자(?admin=1) / 스크린(?screen=...)
   백엔드: Google Apps Script (config.js의 API_URL)
   ============================================================ */
const qs = new URLSearchParams(location.search);
const API_URL = window.CONFIG.API_URL;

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
async function call(action, data){
  const params = Object.assign({}, data||{});
  const u = new URL(API_URL);
  u.searchParams.set('action', action);
  for(const [k,v] of Object.entries(params)){
    if(v!==undefined && v!==null) u.searchParams.set(k, String(v));
  }
  if(Object.keys(params).length) u.searchParams.set('d', JSON.stringify(params));
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 20000);
  try{
    const r = await fetch(u.toString(), {method:'GET', signal:ctrl.signal, cache:'no-store'});
    clearTimeout(timer);
    return await r.json();
  }catch(e){
    clearTimeout(timer);
    return {ok:false, error: e && e.name==='AbortError' ? 'timeout' : 'network'};
  }
}

/* ---------- 참석자 ---------- */
function tableGate(tableNo){
  card(`
    <h1 class="title">2026 송년의 밤</h1>
    <p class="sub">미얀마 한인회 노래자랑 · 퀴즈 참여</p>
    <div class="tbl-badge">${tableNo}번 테이블</div>
    <p style="font-size:15px;margin:6px 0">테이블 비밀번호 4자리를 입력해 주세요<br><span style="font-size:13px;color:var(--cream)">(테이블 QR 스탠드 옆에 적혀 있습니다)</span></p>
    <input class="pin" id="tpw" maxlength="4" inputmode="numeric" placeholder="****">
    <button class="btn" id="tgo">참여하기</button>
    <div class="err" id="terr"></div>
    <p class="note">한 테이블당 한 분만 참여할 수 있습니다</p>
  `);
  const go = async()=>{
    const pw = document.getElementById('tpw').value.trim();
    if(pw.length!==4){ document.getElementById('terr').textContent='4자리 비밀번호를 입력해 주세요'; return; }
    const btn=document.getElementById('tgo'); btn.disabled=true;
    const r = await call('tableLogin',{table:tableNo, pw});
    btn.disabled=false;
    if(!r.ok){
      document.getElementById('terr').textContent =
        (r.error==='network'||r.error==='timeout') ? '연결이 지연되고 있습니다. 다시 눌러 주세요' : '비밀번호가 맞지 않습니다';
      return;
    }
    sessionStorage.setItem('sn_tpw_'+tableNo, pw);
    attendee(tableNo);
  };
  document.getElementById('tgo').onclick = go;
  document.getElementById('tpw').onkeydown = e=>{ if(e.key==='Enter') go(); };
}

async function attendee(tableNo){
  const urlPw = qs.get('pw');
  if(urlPw && /^\d{4}$/.test(urlPw)){ sessionStorage.setItem('sn_tpw_'+tableNo, urlPw); }
  const saved = sessionStorage.getItem('sn_tpw_'+tableNo);
  if(saved){ await attendeeBody(tableNo); return; }
  tableGate(tableNo);
}
async function attendeeBody(tableNo){
  const state = await call('getState');
  if(!state.ok){ card('⚠️ 시스템에 연결할 수 없습니다.<p class=err>잠시 후 다시 시도해 주세요</p>'); return; }
  card(`
    <h1 class="title">2026 송년의 밤</h1>
    <p class="sub">미얀마 한인회 노래자랑 · 퀴즈 참여</p>
    <div class="tbl-badge">${tableNo}번 테이블</div>
    <div id="body">불러오는 중…</div>
    <p class="note">한 테이블당 한 분만 참여할 수 있습니다</p>
  `);
  const body = document.getElementById('body');
  await renderGuestBody(body, tableNo);
}

function guestFail(r){
  const m = {closed:'⏰ 이미 마감되었습니다', 'already voted':'이미 투표하셨습니다', already:'이미 제출하셨습니다',
             'stale question':'문제가 바뀌었습니다. 잠시 후 새 문제가 표시됩니다'}[r.error];
  return m || '⚠️ 전송 실패 — 잠시 후 다시 시도하거나 운영진에게 문의해 주세요';
}
async function renderGuestBody(body, tableNo){
  const st = await call('getState');
  if(st.mode==='vote'){
    if(st.closed){ body.innerHTML='⏰ 투표가 마감되었습니다'; return; }
    const teams = st.teams||[];
    let sel=null;
    body.innerHTML = `<p class="sub" style="margin-bottom:6px">오늘의 가왕은 누구? <b style="color:var(--gold2)">1팀을 선택하세요</b></p>` +
      teams.map((t,i)=>`<div class="team" data-i="${i}"><div class="no">${i+1}</div><div><b>${esc(t.name)}</b><span>${esc(t.song||'')}</span></div></div>`).join('') +
      `<button class="btn" id="send">투표하기</button><div class="err" id="err"></div>`;
    body.querySelectorAll('.team').forEach(el=>el.onclick=()=>{
      body.querySelectorAll('.team').forEach(x=>x.classList.remove('sel'));
      el.classList.add('sel'); sel=+el.dataset.i;
    });
    document.getElementById('send').onclick=async()=>{
      if(sel==null){ document.getElementById('err').textContent='팀을 선택해 주세요'; return; }
      document.getElementById('send').disabled=true;
      const r = await call('vote',{table:tableNo,team:sel,pw:sessionStorage.getItem('sn_tpw_'+tableNo)||''});
      body.innerHTML = r.ok
        ? `<div class="done">🗳 투표 완료!<br>${esc(teams[sel].name)} 에 투표하셨습니다</div>`
        : guestFail(r);
    };
  } else if(st.mode==='quiz'){
    const q = st.question;
    if(!q){ body.innerHTML='⏳ 잠시 후 문제가 출제됩니다'; return; }
    if(q.closed){ body.innerHTML='⏰ 답 입력이 마감되었습니다'; return; }
    let sel=null, text='';
    body.innerHTML = `<p class="sub">퀴즈 문제 ${q.idx}</p><div class="q-title">${esc(q.text)}</div>` +
      (q.type==='mc'
        ? q.options.map((o,i)=>`<button class="opt" data-i="${i}">${esc(o)}</button>`).join('')
        : `<input class="pin" id="ta" placeholder="답 입력" style="letter-spacing:2px;font-size:18px">`) +
      `<button class="btn" id="send">제출하기</button><div class="err" id="err"></div>`;
    body.querySelectorAll('.opt').forEach(el=>el.onclick=()=>{
      body.querySelectorAll('.opt').forEach(x=>x.classList.remove('sel'));
      el.classList.add('sel'); sel=+el.dataset.i;
    });
    document.getElementById('send').onclick=async()=>{
      if(q.type==='mc' && sel==null){ document.getElementById('err').textContent='보기를 선택해 주세요'; return; }
      if(q.type!=='mc') text = (document.getElementById('ta').value||'').trim();
      document.getElementById('send').disabled=true;
      const r = await call('quizAnswer',{table:tableNo,qid:q.id,answer:q.type==='mc'?sel:text,pw:sessionStorage.getItem('sn_tpw_'+tableNo)||''});
      body.innerHTML = r.ok
        ? `<div class="done">✅ 제출 완료!<br>정답 공개를 기다려 주세요</div>`
        : guestFail(r);
    };
  } else {
    body.innerHTML = '⏳ 운영진이 준비 중입니다.<br>조금만 기다려 주세요';
  }
}

/* ---------- 관리자 ---------- */
const ADMIN_KEY = 'sn_admin_pin';
function adminGate(){
  card(`
    <h1 class="title">관리자 전용</h1>
    <p class="sub">2026 송년회 QR 운영 시스템</p>
    <input class="pin" id="pin" placeholder="PIN" maxlength="6" inputmode="numeric">
    <button class="btn" id="go">관리자 화면 열기</button>
    <div class="err" id="err"></div>
  `);
  let fails = +(sessionStorage.getItem('sn_fails')||0);
  if(fails>=5){
    sessionStorage.setItem('sn_fails',0); fails=0;  // 페이지 재방문 시 잠금 해제
  }
  document.getElementById('go').onclick = async()=>{
    const btn=document.getElementById('go');
    const pin = document.getElementById('pin').value.trim();
    if(!pin){ document.getElementById('err').textContent='PIN을 입력해 주세요'; return; }
    btn.disabled=true; btn.textContent='확인 중…';
    const r = await call('adminLogin',{pin});
    btn.disabled=false; btn.textContent='관리자 화면 열기';
    if(r.ok){
      sessionStorage.setItem(ADMIN_KEY, pin);
      sessionStorage.setItem('sn_fails',0);
      adminMain(pin);
    }else if(r.error==='network'||r.error==='timeout'){
      document.getElementById('err').textContent='서버 연결이 지연되고 있습니다. 다시 시도해 주세요';
    }else{
      fails++; sessionStorage.setItem('sn_fails',fails);
      document.getElementById('err').textContent = fails>=5
        ? `비밀번호 5회 실패 — 30초 후 다시 시도해 주세요`
        : `비밀번호가 올바르지 않습니다 (${fails}/5)`;
      if(fails>=5){
        btn.disabled=true;
        setTimeout(()=>{sessionStorage.setItem('sn_fails',0);location.reload()},30000);
      }
    }
  };
}

async function adminAct(action, params){
  const r = await call(action, params);
  if(!r.ok) alert('처리 실패: '+({auth:'PIN이 맞지 않습니다', network:'서버 연결 실패', timeout:'서버 응답 지연', 'no questions':'등록된 문제가 없습니다', 'no more questions':'남은 문제가 없습니다'}[r.error]||r.error||'알 수 없는 오류'));
  return r;
}
async function adminMain(pin){
  const st = await call('getState',{pin});
  if(!st.ok){
    card('⚠️ 연결 실패 또는 PIN 오류<br/><button class="btn" onclick="sessionStorage.removeItem(ADMIN_KEY);location.href=&quot;?admin=1&quot;">PIN 다시 입력</button>');
    return;
  }
  const teams = st.teams||[];
  document.querySelector('.card')?.classList.add('fullscreen');
  card(`
    <h1 class="title">관리자</h1>
    <p class="sub">현재: <b id="mode">${st.mode==='vote'?(st.closed?'노래자랑 집계중':'🎤 노래자랑 투표 진행중'):st.mode==='quiz'?(st.closed?'✔ 퀴즈 정답 공개중':'❓ 퀴즈 진행중 ('+(st.question?st.question.idx+'번':'')+')'):'대기'}</b></p>
    <button class="btn" id="openVote">🎤 노래자랑 투표 열기 (바로 진행)</button>
    <button class="btn ghost" id="openQuiz">❓ 퀴즈 출제 (다음 문제)</button>
    <button class="btn ghost" id="revealAnswer">✔ 정답 공개 · 답 마감</button>
    <button class="btn ghost" id="backToVote">↩ 노래자랑 투표로 복귀</button>
    <button class="btn ghost" id="closeAll">⏸ 전체 마감</button>
    <div style="margin-top:14px;text-align:left">
      <b style="color:var(--gold2)">팀 관리 — 팀 카드를 누르면 스크린에 크게 표시됩니다</b>
      ${teams.map((t,i)=>`<div class="team" style="cursor:pointer" onclick="hl('${i}')">
        <div class="no">${i+1}</div><div style="flex:1"><b>${esc(t.name)}</b><span>${esc(t.song||'')}</span></div>
        <b style="color:var(--gold2)">${(st.votes||[])[i]??0}표</b></div>`).join('')}
      <p class="note">현재 스크린 강조: ${st.highlightTeam||'없음'}</p>
    </div>
    <div style="margin-top:12px;text-align:left">
      <b style="color:var(--gold2)">퀴즈 목록 — 누르면 바로 그 문제가 화면에 나갑니다</b>
      <div id="qlist">불러오는 중…</div>
    </div>
    <p class="note">정답 공개·점수 입력은 스프레드시트(관리자 시트)에서: ${st.sheetNote||''}</p>
    <button class="btn ghost" id="logout">로그아웃</button>
  `);
  document.getElementById('openVote').onclick = async()=>{
    await adminAct('setMode',{pin,mode:'vote',open:true}); adminMain(pin);
  };
  window.hl = async function(i){
    await call('highlight',{pin, team: (st.teams[i]||{}).name||''});
    adminMain(pin);
  };
  const loadQ = () => {
    const el=document.getElementById('qlist');
    if(!el) return;
    el.innerHTML='불러오는 중…';
    const ctrl = new AbortController();
    const timer = setTimeout(()=>ctrl.abort(), 15000);
    fetch(API_URL+'?action=listQuestions&pin='+encodeURIComponent(pin), {signal:ctrl.signal})
      .then(r=>r.json()).then(r=>{
        clearTimeout(timer);
        if(!r.ok || !r.questions){ el.innerHTML='<span style="font-size:13px;color:#ff9a9a">목록 로드 실패 — <a href="#" onclick="location.reload()" style="color:var(--gold2)">새로고침</a></span>'; return; }
        el.innerHTML = r.questions.map(q=>`<div class="team" style="cursor:pointer" onclick="ask('${q.id}')">
          <div class="no">${q.idx}</div><div style="flex:1"><b>${esc(q.text)}</b><span>${q.type==='mc'?'객관식':'단답형'}</span></div></div>`).join('');
      }).catch(e=>{
        clearTimeout(timer);
        el.innerHTML='<span style="font-size:13px;color:#ff9a9a">연결 지연 — <a href="#" onclick="location.reload()" style="color:var(--gold2)">다시 시도</a></span>';
      });
  };
  loadQ();
  window.ask = async function(qid, btnEl){
    const btn = btnEl;
    if(btn){ btn.style.opacity='0.5'; btn.innerHTML='<div class="no">⏳</div><div style="flex:1"><b>출제 중…</b></div>'; }
    const r = await call('askQuestion',{pin, qid});
    if(r.ok){
      const el=document.getElementById('qlist');
      const banner=document.createElement('div');
      banner.className='box'; banner.style.marginBottom='10px';
      banner.innerHTML='<b style="color:var(--gold2)">✅ 출제 완료 — 참석자 폰·스크린에 방금 문제가 표시되었습니다</b>';
      el.parentNode.insertBefore(banner, el);
      if(btn){ btn.style.opacity='1'; btn.innerHTML=btn.dataset.orig||btn.innerHTML; }
      setTimeout(()=>{ const b=document.querySelector('.box'); if(b) b.remove(); }, 5000);
    } else {
      alert('출제 실패: '+(r.error||'알 수 없는 오류'));
      if(btn){ btn.style.opacity='1'; }
    }
  };
  document.getElementById('openQuiz').onclick = async()=>{
    await adminAct('nextQuestion',{pin}); adminMain(pin);
  };
  document.getElementById('revealAnswer').onclick = async()=>{
    await adminAct('setMode',{pin,mode:'quiz',open:false}); adminMain(pin);
  };
  document.getElementById('backToVote').onclick = async()=>{
    await adminAct('setMode',{pin,mode:'vote',open:true}); adminMain(pin);
  };
  document.getElementById('closeAll').onclick = async()=>{
    await adminAct('setMode',{pin,mode:'idle',open:false}); adminMain(pin);
  };
  document.getElementById('logout').onclick = ()=>{
    sessionStorage.removeItem(ADMIN_KEY); location.href='?admin=1';
  };
}

/* ---------- 스크린 ---------- */
async function screen(kind){
  const st = await call('getState');
  const teams = st.teams||[];
  let inner='';
  if(kind==='vote'){
    inner = `<h1 class="title" style="font-size:64px">🎤 노래자랑 투표</h1>
      <p class="sub" style="font-size:28px">${st.closed?'투표 마감 — 집계 중':'각 테이블 QR을 스캔하고 투표하세요!'}</p>
      ${teams.map((t,i)=>`<div style="display:flex;justify-content:space-between;font-size:44px;font-weight:800;margin:14px 0;${st.highlightTeam===t.name?'color:var(--gold2);border:2px solid var(--gold);border-radius:10px;padding:6px 14px':''}">
        <span>${i+1}. ${esc(t.name)}</span><b style="color:var(--gold2)">${(st.votes||[])[i]??0}</b></div>`).join('')}`;
  } else if(kind==='quiz'){
    const q = st.question;
    inner = q ? `<h1 class="title" style="font-size:64px">❓ 퀴즈 ${q.idx}</h1>
      <div style="font-size:44px;line-height:1.5;margin:20px 0">${esc(q.text)}</div>
      ${q.type==='mc' ? q.options.map((o,i)=>`<div style="font-size:32px;margin:10px 0">${i+1}. ${esc(o)}</div>`).join('')
        : `<div style="font-size:26px;color:var(--gold2)">답을 적어 제출해 주세요</div>`}
      ${(st.answerOrder&&st.answerOrder.length)?`<div style="margin-top:18px;padding:10px;border:1px solid var(--gold);border-radius:8px">
        <div style="font-size:22px;color:var(--gold2)">⚡ 빠른 정답 테이블 TOP ${Math.min(st.answerOrder.length,5)}</div>
        <div style="font-size:26px;font-weight:800;margin-top:6px">${st.answerOrder.slice(0,5).map(t=>t+'번').join(' → ')}</div></div>`:''}
      ${q.closed?`<div style="font-size:36px;color:var(--gold2);margin-top:20px">정답: ${esc(q.answerText??'')}</div>`:''}`
      : `<h1 class="title" style="font-size:64px">❓ 퀴즈</h1><p class="sub" style="font-size:32px">문제를 기다리는 중…</p>`;
  } else if(kind==='result'){
    const st2 = st;
    const ao = st2.answerOrder||[];
    inner = `<h1 class="title" style="font-size:72px">🏆 최종 결과</h1>
      ${teams.map((t,i)=>`<div style="display:flex;justify-content:space-between;font-size:40px;font-weight:800;margin:10px 0"><span>${i+1}. ${esc(t.name)}</span><b style="color:var(--gold2)">${(st2.votes||[])[i]??0}표</b></div>`).join('')}
      ${ao.length?`<div style="margin-top:20px;font-size:28px;color:var(--gold2)">⚡ 빠른 정답 TOP: ${ao.slice(0,5).map(t=>t+'번').join(' → ')}</div>`:''}`;
  } else {
    inner = `<h1 class="title" style="font-size:72px">🏆 최종 결과</h1>`;
  }
  $app.innerHTML = `<div class="card" style="max-width:none;height:96vh;display:flex;align-items:center;justify-content:center">
    <div class="inner" style="width:100%">${inner}</div></div>`;
}

/* ---------- 라우팅 ---------- */
(async function(){
  const admin = qs.get('admin'), screenMode = qs.get('screen'), table = qs.get('table');
  if(screenMode){ await screen(screenMode); setInterval(()=>screen(screenMode), 6000); }
  else if(admin!==null){ document.body.classList.add('admin'); adminGate(); }
  else if(table){ await attendee(+table); setInterval(()=>{ const b=document.getElementById('body'); if(b && sessionStorage.getItem('sn_tpw_'+table)) renderGuestBody(b,+table); }, 6000); }
  else {
    card(`<h1 class="title">2026 송년의 밤</h1>
      <p class="sub">미얀마 한인회 송년회 QR 참여</p>
      <p style="font-size:16px;line-height:1.8">테이블에 비치된 QR코드를 스캔해 주세요.<br>테이블 번호: <input class="pin" id="t" style="max-width:120px" inputmode="numeric"> <button class="btn" onclick="location.search='?table='+document.getElementById('t').value">이동</button></p>`);
  }
})();
