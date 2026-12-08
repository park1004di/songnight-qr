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
  const v = sh('votes');   if(v.getLastRow()===0) v.appendRow(['timestamp','table','team']);
  const q = sh('quiz');    if(q.getLastRow()===0) q.appendRow(['timestamp','table','qid','answer']);
  const s = sh('state');
  if(s.getLastRow()===0){
    s.appendRow(['key','value']);
    ['mode:idle','open:false','question:','closed:true','pin:'+DEFAULT_PIN,
     'teams:1팀|2팀|3팀|4팀|5팀','songs:||||'].forEach(x=>{
      const [k,vv]=x.split(':'); s.appendRow([k,vv]);
    });
  }
}
function stateMap(){
  const s = sh('state').getDataRange().getValues();
  const m={}; s.slice(1).forEach(r=>{ m[String(r[0])]=r[1]; });
  return m;
}
function setState(k,v){ const s=sh('state').getDataRange().getValues();
  for(let i=1;i<s.length;i++){ if(String(s[i][0])===String(k)){ sh('state').getRange(i+1,2).setValue(v); return; } }
  sh('state').appendRow([k,v]);
}
function getPinValue(){ return stateMap().pin || DEFAULT_PIN; }
function getState(){
  const m = stateMap();
  const teams = String(m.teams||'1팀|2팀|3팀|4팀|5팀').split('|');
  const songs = String(m.songs||'||||').split('|');
  const vrows = sh('votes').getDataRange().getValues().slice(1);
  const votes = teams.map((_,i)=>vrows.filter(r=>String(r[2])===String(i)).length);
  return {ok:true, mode:m.mode||'idle', closed:String(m.closed)!=='false',
    question: m.question ? JSON.parse(m.question) : null,
    teams: teams.map((t,i)=>({name:t, song:songs[i]||''})), votes,
    voteCount: vrows.length};
}
function vote(b){
  const m = stateMap();
  if(m.mode!=='vote' || String(m.closed)==='true') return {ok:false,error:'closed'};
  const rows = sh('votes').getDataRange().getValues().slice(1);
  if(rows.some(r=>String(r[1])===String(b.table))) return {ok:false,error:'already voted'};
  sh('votes').appendRow([new Date(), b.table, b.team]);
  return {ok:true};
}
function quizAnswer(b){
  const m = stateMap();
  if(m.mode!=='quiz' || !m.question) return {ok:false,error:'closed'};
  const q = JSON.parse(m.question);
  if(String(b.qid)!==String(q.id)) return {ok:false,error:'stale question'};
  const rows = sh('quiz').getDataRange().getValues().slice(1);
  if(rows.some(r=>String(r[1])===String(b.table) && String(r[2])===String(b.qid))) return {ok:false,error:'already'};
  sh('quiz').appendRow([new Date(), b.table, b.qid, b.answer]);
  return {ok:true};
}
function setMode(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  setState('mode', b.mode); setState('closed', b.open? 'false':'true');
  return {ok:true};
}
function nextQuestion(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  const qs = sh('questions');
  if(qs.getLastRow()<=1){ qs.appendRow(['id','idx','type','text','options','answer','answerText']); }
  const rows = qs.getDataRange().getValues().slice(1);
  const q = rows.find(r=>String(r[6])!=='published');
  if(!q) return {ok:false,error:'no more questions'};
  const question = {id:q[0], idx:q[1], type:q[2], text:q[3],
    options:String(q[4]).split('|'), answer:q[5], answerText:String(q[6]||q[5])};
  setState('question', JSON.stringify(question));
  setState('mode','quiz'); setState('closed','false');
  return {ok:true, question};
}
function setTeams(b){
  if(String(b.pin)!==String(getPinValue())) return {ok:false,error:'auth'};
  setState('teams', b.teams); setState('songs', b.songs||'');
  return {ok:true};
}
