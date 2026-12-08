// ============================================================
// 2026 미얀마 한인회 송년회 QR 시스템 — Google Apps Script 백엔드
// 배포 방법 (한 번만):
// 1. 새 Google 스프레드시트 생성 → 확장 프로그램 > Apps Script
// 2. 이 파일 전체를 붙여넣고 저장
// 3. 배포 > 새 배포 > 유형: 웹앱 / 액세스 권한: "모든 사용자" 선택 후 배포
// 4. 웹앱 URL을 songnight/config.js 의 API_URL에 붙여넣기
// ============================================================
const PIN = '1226'; // 관리자 PIN (관리자 화면에서 변경 가능)
const MAX_FOOLS = {}; // 테이블당 1표 강제용

function doGet(e){
  // 시트 초기화 보장
  ensureSheets();
  return json({ok:true, mode:'ready'});
}
function doPost(e){
  ensureSheets();
  const body = JSON.parse(e.postData.contents||'{}');
  const act = body.action;
  try{
    switch(act){
      case 'getState':   return json(getState(body));
      case 'vote':       return json(vote(body));
      case 'quizAnswer': return json(quizAnswer(body));
      case 'adminLogin': return json({ok: body.pin===getPin()});
      case 'setMode':    return json(setMode(body));
      case 'nextQuestion': return json(nextQuestion(body));
      default: return json({ok:false,error:'unknown action'});
    }
  }catch(err){ return json({ok:false,error:String(err)}); }
}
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
    ['mode:idle','open:false','question:','closed:true','pin:'+PIN,'teams:1팀|2팀|3팀|4팀|5팀','songs:||||'].forEach(x=>{
      const [k,vv]=x.split(':'); s.appendRow([k,vv]);
    });
  }
}
function getPin(){ return sh('state').createTextFinder('pin').findNext().getOffsetRow(); /* simplified */ }
function stateMap(){
  const s = sh('state').getDataRange().getValues();
  const m={}; s.slice(1).forEach(r=>{ m[r[0]]=r[1]; });
  return m;
}
function setState(k,v){ const s=sh('state').getDataRange().getValues();
  for(let i=1;i<s.length;i++){ if(s[i][0]===k){ sh('state').getRange(i+1,2).setValue(v); return; } }
  sh('state').appendRow([k,v]);
}
function getState(){
  const m = stateMap();
  const teams = String(m.teams||'1팀|2팀|3팀|4팀|5팀').split('|');
  const songs = String(m.songs||'||||').split('|');
  const vrows = sh('votes').getDataRange().getValues().slice(1);
  const votes = teams.map((_,i)=>vrows.filter(r=>Number(r[2])===i).length);
  return {ok:true, mode:m.mode, closed:m.closed==='true',
    question: m.question ? JSON.parse(m.question) : null,
    teams: teams.map((t,i)=>({name:t, song:songs[i]||''})), votes,
    voteCount: vrows.length};
}
function vote(b){
  const m = stateMap();
  if(m.mode!=='vote' || m.closed!=='false') return {ok:false,error:'closed'};
  // 테이블당 1표 강제
  const rows = sh('votes').getDataRange().getValues().slice(1);
  if(rows.some(r=>String(r[1])===String(b.table))) return {ok:false,error:'already voted'};
  sh('votes').appendRow([new Date(), b.table, b.team]);
  return {ok:true};
}
function quizAnswer(b){
  const m = stateMap();
  if(m.mode!=='quiz') return {ok:false,error:'closed'};
  if(!m.question) return {ok:false,error:'no question'};
  const q = JSON.parse(m.question);
  if(String(b.qid)!==String(q.id)) return {ok:false,error:'stale question'};
  const rows = sh('quiz').getDataRange().getValues().slice(1);
  if(rows.some(r=>String(r[1])===String(b.table) && String(r[2])===String(b.qid))) return {ok:false,error:'already'};
  sh('quiz').appendRow([new Date(), b.table, b.qid, b.answer]);
  return {ok:true};
}
function setMode(b){
  if(b.pin!==getPinValue()) return {ok:false,error:'auth'};
  setState('mode', b.mode);
  setState('closed', b.open? 'false':'true');
  return {ok:true};
}
function getPinValue(){ return stateMap().pin || PIN; }
function nextQuestion(b){
  if(b.pin!==getPinValue()) return {ok:false,error:'auth'};
  const qs = sh('questions');
  if(qs.getLastRow()<=1){ qs.appendRow(['id','idx','type','text','options','answer','answerText']); }
  const rows = qs.getDataRange().getValues().slice(1);
  const idx = rows.filter(r=>String(r[6])!=='published').length; // 다음 미공개 문제
  const q = rows[idx];
  if(!q) return {ok:false,error:'no more questions'};
  const question = {id:q[0], idx:q[1], type:q[2], text:q[3],
    options:String(q[4]).split('|'), answer:q[5], answerText:q[6]||String(q[5])};
  setState('question', JSON.stringify(question));
  setState('mode','quiz'); setState('closed','false');
  return {ok:true, question};
}
