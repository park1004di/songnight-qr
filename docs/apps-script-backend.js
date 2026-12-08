// ============================================================
// 2026 미얀마 한인회 송년회 QR 시스템 — Google Apps Script 백엔드 (GET 방식 v2)
// ★ 업데이트 방법:
// 1. Apps Script 편집기에서 기존 코드 전체를 이 코드로 교체 후 저장
// 2. 배포 > 배포 관리 > 연필 아이콘 > 버전: "새 버전" 선택 > 배포
//    (URL은 그대로, config.js 수정 불필요)
// ============================================================
const DEFAULT_PIN = '1226';

function doGet(e){
  ensureSheets();
  const p = e.parameter || {};
  const action = p.action || '';
  let body = {};
  if(p.d){ try{ body = JSON.parse(decodeURIComponent(p.d)); }catch(err){ body = {}; } }
  Object.assign(body, {table:p.table, team:p.team, qid:p.qid, answer:p.answer, pin:p.pin, mode:p.mode, open:p.open, q:p.q});
  try{
    switch(action){
      case 'getState':     return json(getState());
      case 'vote':         return json(vote(body));
      case 'quizAnswer':   return json(quizAnswer(body));
      case 'adminLogin':   return json({ok: String(body.pin)===String(getPinValue())});
      case 'setMode':      return json(setMode(body));
      case 'nextQuestion': return json(nextQuestion(body));
      case 'setTeams':     return json(setTeams(body));
      case 'highlight':    return json(highlightTeam(body));
      case 'listQuestions': return json(listQuestions(body));
      case 'askQuestion':  return json(askQuestion(body));
      case 'seedDemo':     return json(seedDemo(body));
      case 'version':      return json({ok:true, version:'v5-tablepw'});
      case 'tableLogin':   return json(tableLogin(body));
      case 'listTablePws': return json(listTablePws(body));
      default:             return json({ok:true, mode:'ready'});
    }
  }catch(err){ return json({ok:false,error:String(err)}); }
}
function doPost(e){ return doGet(e); }
function json(obj){
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function sh(name){
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(name);
  if(!s){ s = ss.insertSheet(name); }
  return s;
}
function ensureSheets(){
  initStateProps();
  genTablePws();
  const v = sh('votes');   if(v.getLastRow()===0) v.appendRow(['timestamp','table','team']);
  const q = sh('quiz');    if(q.getLastRow()===0) q.appendRow(['timestamp','table','qid','answer']);
  const s = sh('state');
  if(s.getLastRow()===0){
    s.appendRow(['key','value']);
    ['mode:idle_closed','question:','pin:'+DEFAULT_PIN,
     'teams:1팀|2팀|3팀|4팀|5팀','songs:||||'].forEach(x=>{
      const [k,vv]=x.split(':'); s.appendRow([k,vv]);
    });
  }
}
function stateMap(){
  const props = PropertiesService.getScriptProperties();
  return JSON.parse(props.getProperty('SN_STATE') || '{}');
}
function initStateProps(){
  const props = PropertiesService.getScriptProperties();
  if(props.getProperty('SN_STATE')) return;
  props.setProperty('SN_STATE', JSON.stringify({
    mode:'idle_closed', question:'', pin:DEFAULT_PIN,
    teams:'1팀|2팀|3팀|4팀|5팀', songs:'||||'
  }));
}
function setState(k,v){
  const props = PropertiesService.getScriptProperties();
  const m = JSON.parse(props.getProperty('SN_STATE') || '{}');
  m[String(k)]=v;
  props.setProperty('SN_STATE', JSON.stringify(m));
}
function getPinValue(){ return stateMap().pin || DEFAULT_PIN; }
function tableLogin(b){
  genTablePws();
  const rows = sh('tablepw').getDataRange().getValues().slice(1)
    .map(r=>[String(r[0]).trim(), String(r[1]).trim()]);
  const hit = rows.find(r=>r[0]===String(b.table).trim());
  if(hit) return {ok: hit[1]===String(b.pw).trim()};
  const pw = String(b.pw).trim();
  if(/^\d{4}$/.test(pw)){ sh('tablepw').appendRow([b.table, pw]); return {ok:true, first:true}; }
  return {ok:false, error:'invalid'};
}
function listTablePws(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  genTablePws();
  const rows = sh('tablepw').getDataRange().getValues().slice(1);
  return {ok:true, pws: rows.map(r=>[Number(r[0]), String(r[1])])};
}
function genTablePws(){
  const ts = sh('tablepw');
  if(ts.getLastRow()===0) ts.appendRow(['table','pw']);
  const rows = ts.getDataRange().getValues().slice(1);
  const have = {}; rows.forEach(r=>{ have[String(r[0])]=1; });
  const used = {}; rows.forEach(r=>{ used[String(r[1])]=1; });
  for(let n=1;n<=40;n++){
    if(have[String(n)]) continue;
    let pw;
    do { pw = String(Math.floor(1000+Math.random()*9000)); } while(used[pw]);
    used[pw]=1;
    ts.appendRow([n,pw]);
  }
}
function getState(){
  const m = stateMap();
  const teams = String(m.teams||'1팀|2팀|3팀|4팀|5팀').split('|');
  const songs = String(m.songs||'||||').split('|');
  const vrows = sh('votes').getDataRange().getValues().slice(1);
  const votes = teams.map((_,i)=>vrows.filter(r=>String(r[2])===String(i)).length);
  const raw = String(m.mode||'idle');
  const parts = raw.split('_');
  // 퀴즈 빠른 정답 순위 (제출 시간순)
  const qrows = sh('quiz').getDataRange().getValues().slice(1)
    .filter(r=>String(r[2])===String((m.question&&JSON.parse(m.question).id)||''))
    .sort((a,b)=>new Date(a[0])-new Date(b[0]))
    .map(r=>Number(r[1]));
  return {ok:true, mode:parts[0]||'idle', closed:parts[1]!=='open',
    question: m.question ? JSON.parse(m.question) : null,
    teams: teams.map((t,i)=>({name:t, song:songs[i]||''})), votes,
    voteCount: vrows.length, answerOrder: qrows,
    highlightTeam: m.highlightTeam||''};
}
function vote(b){
  const m = stateMap();
  if(String(m.mode).indexOf('vote')!==0) return {ok:false,error:'closed'};
  if(String(m.mode)==='vote_closed') return {ok:false,error:'closed'};
  const rows = sh('votes').getDataRange().getValues().slice(1);
  if(rows.some(r=>String(r[1])===String(b.table))) return {ok:false,error:'already voted'};
  sh('votes').appendRow([new Date(), b.table, b.team]);
  return {ok:true};
}
function quizAnswer(b){
  const m = stateMap();
  if(String(m.mode)!=='quiz_open' || !m.question) return {ok:false,error:'closed'};
  const q = JSON.parse(m.question);
  if(String(b.qid)!==String(q.id)) return {ok:false,error:'stale question'};
  const rows = sh('quiz').getDataRange().getValues().slice(1);
  if(rows.some(r=>String(r[1])===String(b.table) && String(r[2])===String(b.qid))) return {ok:false,error:'already'};
  sh('quiz').appendRow([new Date(), b.table, b.qid, b.answer]);
  return {ok:true};
}
function setMode(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  const ov = String(b.open).toLowerCase();
  const key = String(b.mode) + (ov==='true' || ov==='1' || ov==='yes' ? '_open' : '_closed');
  return {ok:true, mode:key, debugOpen:String(b.open)};
  setState('mode', key);
  return {ok:true, mode:key};
}
function nextQuestion(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  const m0 = stateMap();
  if(m0.mode==='vote') setState('returnMode','vote'); // 노래자랑 중이었다면 기억
  const qs = sh('questions');
  if(qs.getLastRow()<=1){ qs.appendRow(['id','idx','type','text','options','answer','answerText']); }
  const rows = qs.getDataRange().getValues().slice(1);
  const q = rows.find(r=>String(r[0])!=='id' && String(r[6])!=='published');
  if(!q) return {ok:false,error:'no more questions'};
  const question = {id:q[0], idx:q[1], type:q[2], text:q[3],
    options:String(q[4]).split('|'), answer:q[5], answerText:String(q[6]||q[5])};
  setState('question', JSON.stringify(question));
  setState('mode','quiz'); setState('closed','false');
  return {ok:true, question, returnMode: stateMap().returnMode||''};
}
function seedDemo(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  const teams='김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)';
  const songs='내 사랑 내 고향|하늘을 달리다|아로요|그gteum의 약속|아 버지';
  setState('teams', teams); setState('songs', songs);
  const qs = sh('questions');
  if(qs.getLastRow()>1) qs.clear(); qs.appendRow(['id','idx','type','text','options','answer','answerText']);
  const demo=[
    ['q1',1,'mc','미얀마의 옛 수도가 아닌 것은?','양곤|만달레이|바간|네피도',3,'네피도가 아니라... 잠깐, 네피도가 수도죠! 정답은 "양곤" — 옛 수도였던 양곤을 묻는 함정 문제였습니다.'],
    ['q2',2,'mc','한국의 설날에 먹는 대표 음식은?','떡국|김치찌개|삼계탕|팥죽',0,'떡국 — 한 그릇 먹으면 나이 한 살 더 먹는다고 하죠!'],
    ['q3',3,'dt','미얀마의 공용어로 "감사합니다"를 무엇이라고 하나요?','',0,'체주팅바데 — 다 같이 한번 불러봅시다!'],
    ['q4',4,'mc','2026 미얀마 한인회 회장 배심 회원 수는? (참고문제)','10|15|20|25',1,'정답은 15명 — 한인회를 함께 이끌어가는 배심입니다.'],
    ['q5',5,'dt','이번 송년회 노래자랑 대상 상품은 무엇인가요? (힌트: 새하얀 날개)',0,'대한항공 왕복 항공권 — 여러분의 표가 이 상품을 바꿉니다!'],
    ['q6',6,'mc','미얀마 전통 인사 "밍갈라바"의 뜻은?','안녕하세요|감사합니다|죄송합니다|잘자요',0,'안녕하세요 — 아침·점심·저녁 모두 같은 말로 인사합니다.'],
    ['q7',7,'dt','한국과 미얀마의 시차는 몇 시간인가요? (미얀마가 늦음)',0,'2시간 30분 — 한국이 2시간 30분 더 빠릅니다.']
  ];
  demo.forEach(r=>qs.appendRow(r));
  setState('mode','idle'); setState('closed','true'); setState('question','');
  // 테스트 투표 데이터 정리
  const vs=sh('votes'); if(vs.getLastRow()>1) vs.deleteRows(2, vs.getLastRow()-1);
  const qa=sh('quiz'); if(qa.getLastRow()>1) qa.deleteRows(2, qa.getLastRow()-1);
  return {ok:true, teams:teams, quizCount:demo.length};
}
function listQuestions(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  const qs=sh('questions');
  if(qs.getLastRow()<=1) return {ok:true,questions:[]};
  const rows=qs.getDataRange().getValues().slice(1);
  return {ok:true, questions: rows.filter(r=>String(r[0])!=='id').map(r=>({
    id:r[0], idx:r[1], type:r[2], text:String(r[3]), options:String(r[4]).split('|'),
    answer:r[5], answerText:String(r[6]||r[5]),
    published: rows.some(x=>x[0]===r[0] && String(x[6])==='published') || false
  }))};
}
function askQuestion(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  const qs=sh('questions');
  const rows=qs.getDataRange().getValues().slice(1);
  const r=rows.find(x=>String(x[0])===String(b.qid));
  if(!r) return {ok:false,error:'no question'};
  const question={id:r[0], idx:r[1], type:r[2], text:r[3], options:String(r[4]).split('|'), answer:r[5], answerText:String(r[6]||r[5])};
  setState('question', JSON.stringify(question));
  setState('mode','quiz_open');
  return {ok:true, question};
}
function highlightTeam(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  setState('highlightTeam', String(b.team||''));
  return {ok:true, team:String(b.team||'')};
}
function setTeams(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  setState('teams', b.teams); setState('songs', b.songs||'');
  return {ok:true};
}
