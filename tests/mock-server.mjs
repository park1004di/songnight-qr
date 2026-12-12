// Apps Script v7 동작을 흉내 내는 로컬 모의 서버 (GET 전용, 정적 파일도 제공)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const ROOT = process.argv[2]; const PORT = +process.argv[3]||8787; const LAG = +(process.argv[4]||0);
/* 투표 방식: 기본은 서버 v15(팀마다 1~10점, scores). 다섯 번째 인자 'v14' 면 옛 1팀 1표(team) 흉내.
   실행 중에도 ?action=__voteMode&q=v14|v15 로 바꿀 수 있다(화면이 옛 서버에서도 깨지지 않는지 확인용). */
let VOTE_MODE = process.argv[5]==='v14' ? 'v14' : 'v15';
let S, votes, quiz, questions, pws, J;
const CR_HEADING='2026 미얀마 한인회 송년의 밤', CR_TITLE='❤️함께해주시는 분들❤️', CR_END='올해 한 해 수고 많으셨습니다. 감사합니다.';
const CR_DEFAULT=['[2026 미얀마 한인회 송년의 밤]','❤️함께해주시는 분들❤️','1. 한인회 서원호 회장 - 대한항공 서울 왕복 티켓 1매','2. 서호그룹 서원호 회장 - 1,000만 짯','3. 수랏간 한식당 - 200만짯','4. 지니투어 박찬수 대표 - 200만짯','5. 봉제협회 - 300만 짯','6. 한인회 김원석 부회장 - 200만짯','7. 파도골프 & Gym 강철승 대표 - 마스크 1000장','8. KHM 강인식 회장 - 500만 짯','9. 한인회 조영철 부회장 - 100만 짯','10. 미얀스타 정동진 회장 - 500만 짯','11. JBJ GLOBAL 정분자 회장 - 고급이불 10개(400만짯 상당)','12. 로얄 KTV 최장훈 대표 - 로얄 노래방 사용권 10만짯 쿠폰 10장','13. 김진란-유진(톱테이 대표) - 김치 400인분','14. 다문화 가족 협회 - 300만 짯','15. 리얼스타 이수원 대표 - 협찬 200만짯','16. 그린가멘 이한철 이사 - 협찬 100 만짯','17. 파리지엥 박구영 대표 - 200만 짯','18. 요진미얀마 황성택 법인장 - 100만 짯','19. 양곤시니어클럽 - 200만 짯','20. GENIWAVE 법무회계 김천환 - 100만 짯','21. 민주평통 (지회장 전종민) - 100만 짯','22. 골든메모리 (서동재 대표) - 100만 짯','23. 코코야자 (서동재 대표) - 100만 짯','24. 나디아퍼시픽 신길원 대표 - 500만 짯','25. 더테이블 김민석 대표 - 200만 짯','26. 롯데호텔 - 숙박권1매(레이크뷰,2인조식포함)/주말 시푸드뷔페 1매(2인용)/주중 뷔페1매(2인용)','27. 제이랜드 홍석철 대표 - 200만 짯','28. 채움 한은희 대표 - 100만 짯','29. 라온 미얀마 강연희 대표 - 100만 짯'].join('\n');
function seed(){
S={mode:'idle_closed',question:'',pin:'1226',revealStep:0,credits:CR_DEFAULT,creditsHeading:CR_HEADING,creditsTitle:CR_TITLE,creditsEnd:CR_END,creditsLoop:'false',creditsHeadingSet:false,creditsTitleSet:false,teams:'김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)|한지우(양곤 직장인 밴드)',songs:'내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지|붉은 노을',highlightTeam:''};
  votes=[]; quiz=[]; J={scores:[],vw:50,prize:''};
  questions=[['q1',1,'mc','미얀마의 옛 수도는 양곤 — 현재 수도는 어디인가요?','양곤|만달레이|바간|네피도',3,'네피도 — 현재 미얀마의 수도예요. 한때 수도였던 곳은 양곤입니다.'],['q2',2,'mc','한국의 설날에 먹는 대표 음식은?','떡국|김치찌개|삼계탕|팥죽',0,'떡국'],['q3',3,'dt','미얀마어로 "감사합니다"는?','','체주팅바데','체주팅바데'],['q4',4,'mc','"밍갈라바"의 뜻은?','안녕하세요|감사합니다|죄송합니다|잘자요',0,'안녕하세요'],['q5',5,'dt','대상 상품은?','','항공권','대한항공 왕복 항공권'],['q6',6,'dt','한국과 미얀마의 시차는?','','2시간 30분','2시간 30분'],['q7',7,'mc','송년회 호텔 이름은?','세던나|롯데호텔|챠트리움|인야호텔',1,'롯데호텔']];
}
seed(); pws={}; for(let n=1;n<=40;n++) pws[n]=String(1000+n*7);
const Q=r=>({id:r[0],idx:r[1],type:r[2],text:r[3],options:String(r[4]).split('|'),answer:r[5],answerText:String(r[6]||r[5])});
const auth=b=>String(b.pin)===S.pin;
let qSeq=1, failNext='', failLeft=0, oldServer=false;
const reidx=()=>questions.forEach((r,i)=>{r[1]=i+1});
const qc=x=>String(x??'').replace(/[\r\n\t]+/g,' ').trim();
function qValidate(it){ if(!it||typeof it!=='object')return{error:'bad item'}; const type=it.type==='dt'?'dt':it.type==='mc'?'mc':''; if(!type)return{error:'문제 종류(객관식/주관식)를 골라 주세요'};
  const text=qc(it.text); if(!text)return{error:'문제 내용을 입력해 주세요'}; if(text.length>200)return{error:'문제는 200자까지 쓸 수 있습니다'}; const note=qc(it.answerText);
  if(type==='mc'){ const o=(Array.isArray(it.options)?it.options:[]).map(x=>qc(x).replace(/\|/g,'/')); if(o.length<2||o.length>6)return{error:'객관식 보기는 2~6개여야 합니다'}; if(o.some(x=>!x))return{error:'빈 보기가 있습니다'};
    const a=Number(it.answer); if(String(it.answer)===''||!Number.isInteger(a)||a<0||a>=o.length)return{error:'정답 보기를 골라 주세요'}; return{row:[String(it.id||''),0,'mc',text,o.join('|'),a,note]}; }
  const ans=qc(it.answer); if(!ans)return{error:'정답을 입력해 주세요'}; return{row:[String(it.id||''),0,'dt',text,'',ans,note||ans]}; }
/* docs/apps-script-backend.js computeFinal 과 같은 계산 (v15: 평균 ÷ 10 × 투표 비율, v14: 득표 ÷ 최다 × 투표 비율) */
const r1=x=>Math.round(x*10)/10, r2=x=>Math.round(x*100)/100;
const jList=n=>Array.from({length:n},(_,i)=>{const v=J.scores[i];return v===null||v===undefined||v===''||!isFinite(+v)?null:+v;});
function computeFinal(teams,counts,judge,vw){ const jw=100-vw;
  if(VOTE_MODE==='v15'){ const ag=agg(teams.length);
    const rows=teams.map((t,i)=>{const voters=ag.cnt[i], avg=voters?ag.avg[i]:0; const votePts=voters?r1(avg*10/100*vw+1e-9):0; const j=judge[i]; const judgePts=j===null?0:r1(j/100*jw); return {i,team:t.name,song:t.song||'',avg,voters,votePts,judge:j,judgePts,total:r1(votePts+judgePts),rank:0};});
    rows.forEach(a=>{a.rank=1+rows.filter(b=>b.total>a.total||(b.total===a.total&&b.judgePts>a.judgePts)).length;});
    return rows.sort((a,b)=>a.rank-b.rank||a.i-b.i); }
  const max=Math.max(0,...counts);
  const rows=teams.map((t,i)=>{const votes=+counts[i]||0; const votePts=max>0?r1(votes/max*vw):0; const j=judge[i]; const judgePts=j===null?0:r1(j/100*jw); return {i,team:t.name,song:t.song||'',votes,votePts,judge:j,judgePts,total:r1(votePts+judgePts),rank:0};});
  rows.forEach(a=>{a.rank=1+rows.filter(b=>b.total>a.total||(b.total===a.total&&b.judgePts>a.judgePts)).length;});
  return rows.sort((a,b)=>a.rank-b.rank||a.i-b.i); }
const prizeOf=()=>String(J.prize||'').trim()||'대상 상금 150만 짯';
function agg(n){ const sum=Array(n).fill(0), cnt=Array(n).fill(0); votes.forEach(v=>{ if(!Array.isArray(v.scores))return; for(let i=0;i<n&&i<v.scores.length;i++){ sum[i]+=v.scores[i]; cnt[i]++; } }); return {sum,cnt,avg:sum.map((s,i)=>cnt[i]?r2(s/cnt[i]):0)}; }
function counts(){ const teams=S.teams.split('|'); if(VOTE_MODE==='v15') return agg(teams.length).avg; return teams.map((_,i)=>votes.filter(v=>String(v.team)===String(i)).length); }
function scoreParse(raw,n){ let a=raw; if(typeof a==='string'){try{a=JSON.parse(a)}catch(e){a=a.split(/[|,]/)}} if(typeof a==='number')a=[a]; if(!Array.isArray(a)||a.length!==n)return null;
  const out=[]; for(const x of a){ const s=String(x??'').trim(), v=+s; if(s===''||!Number.isInteger(v)||v<1||v>10)return null; out.push(v); } return out; }
function teamObjs(){ const teams=S.teams.split('|'),songs=S.songs.split('|'); return teams.map((t,i)=>({name:t,song:songs[i]||''})); }
function judgeInfo(saved){ const t=teamObjs(); return {ok:true,saved:!!saved,judge:{scores:jList(t.length),weights:{vote:J.vw,judge:100-J.vw},prize:prizeOf()},preview:S.mode==='vote_open'?null:computeFinal(t,counts(),jList(t.length),J.vw),reveal:{step:revealStep(),teams:t.length,remaining:Math.max(0,t.length-revealStep())}}; }
function revealStep(){ const n=teamObjs().length; const v=Number(S.revealStep); return isFinite(v)?Math.max(0,Math.min(n,Math.floor(v))):0; }
/* 공개는 3위까지 → 공개 단계 수 = 팀수 − 2 */
function revealCount(){ return Math.max(1, teamObjs().length-2); }
/* 공개된 순위만(순위·팀·노래). 점수는 화면 응답에 넣지 않는다. */
function revealedFinal(){ const all=computeFinal(teamObjs(),counts(),jList(teamObjs().length),J.vw); const order=all.slice(0).reverse(); const shown=order.slice(0,revealStep());
  return {rows:shown.slice(0).sort((a,b)=>a.rank-b.rank||a.i-b.i).map(r=>({rank:r.rank,team:r.team,song:r.song||''})), last:shown.length?shown[shown.length-1]:null, all}; }
/* 크레딧 파싱 — 서버(docs/apps-script-backend.js)와 '같은 규칙'.
   원본 ES5 함수는 docs/parse-credits.js (클과장 제공). 서버에 넣은 사본과 항목이 1:1로 같아야 한다. */
function parseCredits(raw){ const lines=String(raw||'').replace(/\r\n?/g,'\n').split('\n');
  const out={title:'',subtitle:'',items:[]}, NUM=/^\s*\d+\s*[.)]\s*/, rows=[];
  for(let i=0;i<lines.length;i++){ const orig=lines[i].replace(/\\/g,''); const t=orig.trim(); if(!t) continue;
    if(!rows.length&&!out.items.length){ const m=t.match(/^\[(.+)\]$/);
      if(m&&!out.title){ out.title=m[1].trim(); continue; }
      if(/❤|♥|함께해/.test(t)&&!out.subtitle&&!NUM.test(t)){ out.subtitle=t; continue; } }
    rows.push({text:t,num:NUM.test(t),indent:/^\s/.test(orig)}); }
  let numbered=false; for(const r of rows) if(r.num){numbered=true;break;}
  let cur=null;
  for(const r of rows){ const cont=cur&&(r.indent||(numbered&&!r.num));
    if(cont){ cur.detail=cur.detail?cur.detail+' '+r.text:r.text; continue; }
    cur=splitCredit(r.text.replace(NUM,'')); out.items.push(cur); }
  return out; }
function splitCredit(s){ s=String(s||'').trim(); let m;
  m=s.match(/^(.*?)(?:\s+-\s*|\s*-\s+|\s*:\s*|-(?=\s*\d))(.+)$/);
  if(m&&m[1].trim()) return {name:m[1].trim(),detail:m[2].trim()};
  m=s.match(/^(.*?(?:^|\s|\()(?:대표|회장|부회장|이사|법인장|원장|지점장)\)?)\s+(.+)$/);
  if(m) return {name:m[1].trim(),detail:m[2].trim()};
  m=s.match(/^(.+?)\s+(\d[\d,.]*\s*만\s*\S*.*)$/);
  if(m) return {name:m[1].trim(),detail:m[2].trim()};
  return {name:s,detail:''}; }
function creditsOf(){ const p=parseCredits(S.credits);
  const headStored=String(S.creditsHeading||''), titleStored=String(S.creditsTitle||'');
  const headUse=S.creditsHeadingSet?headStored:'', titleUse=S.creditsTitleSet?titleStored:'';
  return {heading:headUse||p.title||headStored||CR_HEADING, title:titleUse||p.subtitle||titleStored||CR_TITLE,
    items:p.items, end:S.creditsEnd||CR_END, loop:String(S.creditsLoop||'')==='true'}; }
function getStateBase(){ const teams=S.teams.split('|'),songs=S.songs.split('|'); const p=S.mode.split('_'); const q=S.question?JSON.parse(S.question):null;
  return {ok:true,mode:p[0],closed:p[1]!=='open',question:q,teams:teams.map((t,i)=>({name:t,song:songs[i]||''})),votes:[],voteCount:votes.length,votedTables:votes.map(v=>+v.table).sort((a,b)=>a-b),answerOrder:q?quiz.filter(x=>x.qid===q.id).sort((a,b)=>a.ts-b.ts).map(x=>+x.table):[],answers:(q&&p[0]==='quiz'&&p[1]!=='open')?quiz.filter(x=>x.qid===q.id).sort((a,b)=>a.ts-b.ts).map(x=>({table:+x.table,answer:q.type==='mc'?+x.answer:String(x.answer),ts:x.ts})):[],highlightTeam:S.highlightTeam}; }
function getState(){ const o=getStateBase(); if(VOTE_MODE==='v15') o.voteKind='score10';
  if(o.mode==='result'||o.mode==='winner'){ const rf=revealedFinal(); const rc=revealCount(), step=Math.min(revealStep(),rc);
    o.final = o.mode==='winner' ? rf.all.filter(r=>r.rank===1).map(r=>({rank:r.rank,team:r.team,song:r.song||''})) : rf.rows;
    o.reveal={step:step,teams:teamObjs().length,revealCount:rc,remaining:Math.max(0,rc-step),targetReady:step>=rc,last:rf.last?{rank:rf.last.rank,team:rf.last.team,song:rf.last.song||''}:null}; o.prize=prizeOf(); }
  if(o.mode==='credits'||o.mode==='credits_loop'){ o.credits=creditsOf(); o.credits.startedAt=Number(S.creditsStartedAt||0); if(o.mode==='credits_loop') o.credits.loop=true; } return o; }
function act(a,b){
  if(oldServer&&/^(save|delete|move)Question$/.test(a)) return {ok:true,mode:'ready'};
  if(failNext&&a===failNext){ if(--failLeft<=0) failNext=''; return {ok:false,error:'Exception: 테스트용 실패'}; }
  switch(a){
    case 'getState': return getState();
    case '__bulkAnswers': { const q=S.question?JSON.parse(S.question):null; if(!q)return{ok:false}; const arr=JSON.parse(b.list||'[]'); let t=Date.now(); for(const [tb,an] of arr){ if(!quiz.some(x=>String(x.table)===String(tb)&&x.qid===q.id)) quiz.push({table:tb,qid:q.id,answer:an,ts:t++}); } return{ok:true,n:arr.length}; }
    case 'version': return {ok:true,version:'mock-'+VOTE_MODE};
    case 'adminLogin': return {ok:auth(b)};
    case 'tableLogin': return {ok:pws[String(b.table)]===String(b.pw)};
    case 'vote': { if(S.mode!=='vote_open')return{ok:false,error:'closed'}; if(pws[String(b.table)]!==undefined&&b.pw!==undefined&&String(b.pw)!==pws[String(b.table)])return{ok:false,error:'auth'};
      let sc=null;
      if(VOTE_MODE==='v15'){ if(b.scores===undefined||b.scores===''||b.scores===null) return{ok:false,error:b.team!==undefined&&b.team!==''?'old format':'bad scores'}; sc=scoreParse(b.scores,S.teams.split('|').length); if(!sc)return{ok:false,error:'bad scores'}; }
      if(votes.some(v=>String(v.table)===String(b.table)))return{ok:false,error:'already voted'};
      votes.push(VOTE_MODE==='v15'?{table:b.table,scores:sc,ts:Date.now()}:{table:b.table,team:b.team,ts:Date.now()}); return{ok:true}; }
    case '__voteMode': VOTE_MODE=String(b.q)==='v14'?'v14':'v15'; return{ok:true,mode:VOTE_MODE};
    case 'quizAnswer': { if(S.mode!=='quiz_open')return{ok:false,error:'closed'}; const q=S.question?JSON.parse(S.question):null; if(!q||String(b.qid)!==String(q.id))return{ok:false,error:'stale question'}; if(quiz.some(x=>String(x.table)===String(b.table)&&x.qid===b.qid))return{ok:false,error:'already'}; quiz.push({table:b.table,qid:b.qid,answer:b.answer,ts:Date.now()}); return{ok:true}; }
    case 'setMode': if(!auth(b))return{ok:false,error:'auth'}; { const ov=String(b.open).toLowerCase(); S.mode=b.mode+(ov==='true'||ov==='1'?'_open':'_closed');
      if(b.mode!=='winner') S.revealStep=0;
      if(b.mode==='credits'){ S.creditsLoop=(String(b.loop).toLowerCase()==='true'||String(b.loop)==='1'||String(b.loop)==='yes')?'true':'false'; S.creditsStartedAt=Date.now(); }
      else if(b.mode==='credits_loop'){ S.creditsLoop='true'; S.creditsStartedAt=Date.now(); }
      return{ok:true,mode:S.mode,revealStep:S.revealStep,loop:S.creditsLoop==='true'}; }
    case 'revealNext': { if(!auth(b))return{ok:false,error:'auth'}; if(String(S.mode||'').split('_')[0]!=='result')return{ok:false,error:'not result mode'};
      const n=teamObjs().length, rc=revealCount(), cur=revealStep();
      if(cur>=rc) return{ok:true,step:cur,total:n,remaining:0,done:true,targetReady:true,last:null};
      S.revealStep=cur+1; const rf=revealedFinal();
      return{ok:true,step:S.revealStep,total:n,remaining:Math.max(0,rc-S.revealStep),targetReady:S.revealStep>=rc,last:rf.last?{rank:rf.last.rank,team:rf.last.team,song:rf.last.song||''}:null}; }
    case 'revealReset': { if(!auth(b))return{ok:false,error:'auth'}; S.revealStep=0; return{ok:true,step:0,total:teamObjs().length,remaining:teamObjs().length}; }
    case 'setCredits': { if(!auth(b))return{ok:false,error:'auth'}; if(b.credits!==undefined) S.credits=String(b.credits).slice(0,20000);
      if(b.heading!==undefined){ S.creditsHeading=String(b.heading).replace(/[\r\n\t]+/g,' ').trim().slice(0,80); S.creditsHeadingSet=true; }
      if(b.title!==undefined){ S.creditsTitle=String(b.title).replace(/[\r\n\t]+/g,' ').trim().slice(0,80); S.creditsTitleSet=true; }
      if(b.end!==undefined) S.creditsEnd=String(b.end).replace(/[\r\n\t]+/g,' ').trim().slice(0,200);
      const c=creditsOf(); return{ok:true,saved:true,credits:c,count:c.items.length}; }
    case 'getCredits': { if(!auth(b))return{ok:false,error:'auth'}; const c=creditsOf();
      return{ok:true,credits:String(S.credits||''),heading:c.heading,title:c.title,end:c.end,loop:c.loop,parsed:c}; }
    case 'askQuestion': { if(!auth(b))return{ok:false,error:'auth'}; const r=questions.find(x=>x[0]===String(b.qid)); if(!r)return{ok:false,error:'no question'}; S.question=JSON.stringify(Q(r)); S.mode='quiz_open'; return{ok:true,question:Q(r)}; }
    case 'listQuestions': if(!auth(b))return{ok:false,error:'auth'}; return{ok:true,questions:questions.map(Q)};
    case 'listTablePws': if(!auth(b))return{ok:false,error:'auth'}; return{ok:true,pws:Object.entries(pws).map(([n,p])=>[+n,p])};
    case 'highlight': if(!auth(b))return{ok:false,error:'auth'}; S.highlightTeam=String(b.team||''); return{ok:true,team:S.highlightTeam};
    case 'setTeams': if(!auth(b))return{ok:false,error:'auth'}; S.teams=b.teams; S.songs=b.songs||''; J.scores=jList(String(b.teams).split('|').length); return{ok:true};
    case 'setJudgeScores': { if(!auth(b))return{ok:false,error:'auth'}; const n=S.teams.split('|').length;
      if(b.scores!==undefined){ let a=b.scores; if(typeof a==='string'){try{a=JSON.parse(a)}catch(e){a=a.split(',')}} if(!Array.isArray(a))return{ok:false,error:'심사 점수 형식이 올바르지 않습니다'};
        const out=[]; for(let i=0;i<n;i++){ const v=a[i]; if(v===null||v===undefined||String(v).trim()===''){out.push(null);continue;} const x=+v; if(!isFinite(x)||x<0||x>100)return{ok:false,error:(i+1)+'번 팀 심사 점수는 0~100 사이 숫자여야 합니다'}; out.push(r1(x)); } J.scores=out; }
      if(b.voteWeight!==undefined&&b.voteWeight!==''){ const w=+b.voteWeight; if(!Number.isInteger(w)||w<0||w>100)return{ok:false,error:'투표 비율은 0~100 사이 정수여야 합니다'}; J.vw=w; }
      if(b.prize!==undefined) J.prize=String(b.prize).replace(/[\r\n\t]+/g,' ').trim().slice(0,60);
      S.revealStep=0;   /* 점수·비율이 바뀌면 공개 단계 초기화(순위가 바뀔 수 있으므로) */
      return judgeInfo(true); }
    case 'getJudge': if(!auth(b))return{ok:false,error:'auth'}; return judgeInfo(false);
    case '__votes': { const arr=JSON.parse(b.list||'[]'); arr.forEach(([tb,tm])=>{ if(!votes.some(v=>String(v.table)===String(tb))) votes.push(Array.isArray(tm)?{table:tb,scores:tm,ts:Date.now()}:{table:tb,team:tm,ts:Date.now()}); }); return{ok:true,n:votes.length}; }
    case 'saveQuestion': { if(!auth(b))return{ok:false,error:'auth'}; let it=b.item; if(typeof it==='string'){try{it=JSON.parse(it)}catch(e){it=null}}
      const v=qValidate(it); if(v.error)return{ok:false,error:v.error}; const row=v.row;
      const at=row[0]?questions.findIndex(r=>r[0]===row[0]):-1;
      if(at>=0) questions[at]=row; else { if(row[0])return{ok:false,error:'그 문제를 찾지 못했습니다(다른 기기에서 지웠을 수 있음)'}; if(questions.length>=50)return{ok:false,error:'문제는 최대 50개까지입니다'}; row[0]='q'+Date.now().toString(36)+(qSeq++); questions.push(row); }
      reidx(); return{ok:true,id:row[0],questions:questions.map(Q)}; }
    case 'deleteQuestion': { if(!auth(b))return{ok:false,error:'auth'}; const at=questions.findIndex(r=>r[0]===String(b.qid)); if(at>=0)questions.splice(at,1); reidx(); return{ok:true,questions:questions.map(Q)}; }
    case 'moveQuestion': { if(!auth(b))return{ok:false,error:'auth'}; const at=questions.findIndex(r=>r[0]===String(b.qid)); if(at<0)return{ok:false,error:'no question'};
      let to=b.to!==undefined&&b.to!==''?(+b.to)-1:at+((+b.dir)<0?-1:1); to=Math.max(0,Math.min(questions.length-1,to)); const r=questions.splice(at,1)[0]; questions.splice(to,0,r); reidx(); return{ok:true,questions:questions.map(Q)}; }
    case '__oldServer': oldServer=String(b.q)==='1'; return{ok:true};
    case '__failNext': failNext=String(b.q||''); failLeft=+(b.list||3); return{ok:true};
    case 'seedDemo': if(!auth(b))return{ok:false,error:'auth'}; seed(); return{ok:true,quizCount:7};
    default: return {ok:true,mode:'ready'};
  }
}
const log=[];
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');
  if(u.pathname==='/api'){
    if(req.method!=='GET'){ res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'}); return res.end('{"ok":true,"mode":"ready"}'); }
    const p=Object.fromEntries(u.searchParams); let b={}; if(p.d){try{b=JSON.parse(p.d)}catch(e){}}
    Object.assign(b,{to:p.to,dir:p.dir,list:p.list,table:p.table,team:p.team,qid:p.qid,answer:p.answer,pin:p.pin,mode:p.mode,open:p.open,q:p.q});
    /* 평평한 쿼리로도 teams/songs/scores 가 오도록(앱은 객체값을 d 에 실어 보내지만 테스트는 평평하게 보낸다).
       없는 값은 덮어쓰지 않는다 — d 로 온 값을 지우지 않도록. */
    for(const k of ['teams','songs','scores','credits','creditsTitle','creditsEnd','creditsHeading','voteWeight','prize','id','item','loop']){ if(p[k]!==undefined) b[k]=p[k]; }
    if(p.scores!==undefined) b.scores=p.scores; if(p.pw!==undefined) b.pw=p.pw;
    const out=JSON.stringify(act(p.action,b)); log.push(p.action);
    return setTimeout(()=>{ res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'}); res.end(out); }, LAG);
  }
  if(u.pathname==='/__log'){ res.end(JSON.stringify(log)); return; }
  let f=path.join(ROOT, u.pathname==='/'?'index.html':u.pathname);
  if(u.pathname==='/config.js'){ res.writeHead(200,{'Content-Type':'text/javascript'}); return res.end(`window.CONFIG={API_URL:"http://127.0.0.1:${PORT}/api"};`); }
  fs.readFile(f,(e,d)=>{ if(e){res.writeHead(404);return res.end();} const ext=path.extname(f); res.writeHead(200,{'Content-Type':{'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8'}[ext]||'application/octet-stream'}); res.end(d); });
}).listen(PORT,()=>console.log('mock on',PORT));
