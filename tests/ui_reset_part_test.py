"""구간별 초기화: 버튼마다 고른 것만 지워지고 나머지는 그대로인지. 시험 서버 전용. SN_BASE SN_PIN SN_PWS SN_LIVE(실서버 값 사본 폴더) SN_OUT; 인자 seed 면 자료만 넣음"""
import json,os,sys,urllib.request as u,urllib.parse as q
B=os.environ['SN_BASE'];PIN=os.environ['SN_PIN'];LV=os.environ['SN_LIVE'];PW=json.load(open(os.environ['SN_PWS']));bad=0
def api(a,**d): d.setdefault('pin',PIN); return json.loads(u.urlopen(B+'api?'+q.urlencode({'action':a,'d':json.dumps(d)})).read())
L=lambda n:json.load(open(f'{LV}/live-{n}.json'))
def chk(c,m,x=''):
    global bad; bad+=not c; print('PASS' if c else 'FAIL',m,'' if c else str(x)[:400])
def seed():
    s=L('getState');api('setTeams',teams='|'.join(t['name'] for t in s['teams']),songs='|'.join(t['song'] for t in s['teams']))
    for x in api('listQuestions')['questions']: api('deleteQuestion',id=x['id'],qid=x['id'])
    for x in L('listQuestions')['questions']: api('saveQuestion',item={k:x[k] for k in ('type','text','options','answer','answerText')})
    api('setPrizes',prizes=[{'name':p['name']} for p in s['prizes']]);api('setGuests',guests=s['guests']);api('setTickets',tickets=[str(i) for i in range(1,501)]);run()
def run():
    n=len(api('getState')['teams'])
    for t in (1,2,3): api('tableLogin',table=t,pw=PW[str(t)],dev=f'd{t}')
    api('setMode',mode='vote',open=True)
    for t in (1,2,3): api('vote',table=t,pw=PW[str(t)],scores='|'.join(['7']*n),dev=f'd{t}')
    api('setMode',mode='vote',open=False);r=api('setJudgeScores',scores=[50]*n,voteWeight=60,prize='시험 부상');assert r['ok'],r
    Q=api('listQuestions')['questions']
    if Q:
        api('askQuestion',qid=Q[0]['id'])
        for t in (1,2,3): api('quizAnswer',table=t,qid=Q[0]['id'],answer='0',pw=PW[str(t)],dev=f'd{t}')
    if api('getState')['prizes']: api('setPrizeWinner',index=0,number='11, 12, 13')
def snap():
    s=api('getState');j=api('getJudge')['judge']
    return dict(팀=s['teams'],문제=[x['text'] for x in api('listQuestions')['questions']],초청=s['guests'],경품=[p['name'] for p in s['prizes']],번호범위=len(s['tickets']),후원=api('getCredits')['credits'],비율=j['weights'],부상=j['prize'],비번=len(api('listTablePws')['pws']),
      표=s['votedTables'],심사=j['scores'],답=sorted(map(int,s['answerOrder'])),당첨=[p['number'] for p in s['prizes']],입장=s['joinedTables'],로그인=sorted(s.get('seats',{})))
if sys.argv[1:]==['seed']: seed();print('자료 넣음',{k:(len(v) if isinstance(v,(list,str)) else v) for k,v in snap().items()});json.dump(snap(),open(LV+'/snap.json','w'),ensure_ascii=False);sys.exit()
from playwright.sync_api import sync_playwright
chk(api('version')['version']=='v22-reset' and snap()==json.load(open(LV+'/snap.json')) or {k:v for k,v in snap().items() if k!='비번'}=={k:v for k,v in json.load(open(LV+'/snap.json')).items() if k!='비번'},'지금 서버(v20)에서 업데이트해도 자료 그대로')
chk(not api('resetPart',part='records',pin='0000')['ok'] and not api('resetPart',part='zzz')['ok'],'틀린 PIN·없는 구간 거절')
CL=dict(song={'표','심사'},quiz={'답'},guests=set(),prizes={'당첨'},joined={'입장','로그인'},records={'표','심사','답','당첨','입장','로그인'},questions={'문제','답'},guestlist={'초청'},prizelist={'경품','당첨'})
OWN=dict(song='result',quiz='quiz',guests='guests',prizes='prizes')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']);er=[];dl=[];ans={'t':'비우기'}
    A=b.new_page(viewport={'width':1280,'height':1000});A.on('pageerror',lambda e:er.append(str(e)))
    def ond(d):
        dl.append(d.message)
        d.accept(ans['t']) if d.type=='prompt' else (d.accept() if ans['t'] else d.dismiss())
    A.on('dialog',ond);A.goto(B+'?admin=1');A.fill('[data-testid=admin-pin]',PIN);A.keyboard.press('Enter');A.wait_for_selector('[data-testid=tab-event]');A.click('[data-testid=admin-tools]>summary')
    ans['t']='';k=snap();A.click('[data-testid=act-reset-song]');A.click('[data-testid=act-reset-prizelist]');A.wait_for_timeout(600);chk(snap()==k,'취소하면 아무것도 안 지워짐');ans['t']='비우기'
    A.locator('[data-testid=reset-tools]').screenshot(path=os.environ['SN_OUT']+'/tools.png');A.locator('[data-testid=reset-lists]').screenshot(path=os.environ['SN_OUT']+'/lists.png')
    for part,cl in CL.items():
        run();api('setMode',mode='credits',open=True,loop=True);k=snap();A.click(f'[data-testid=act-reset-{part}]');A.wait_for_timeout(900);n=snap()
        diff={x for x in k if k[x]!=n[x]};empty=all(not [v for v in n[x] if v is not None] for x in cl)
        chk(diff==cl and empty,f'{part}: 지워진 것 {sorted(diff)}',(diff,cl));chk(api('getState')['mode']=='credits',f'{part}: 다른 화면은 그대로')
        if part in OWN:
            run();api('highlight',team='prize:0' if part=='prizes' else 'guest:0' if part=='guests' else '');api('setMode',mode=OWN[part],open=False);A.click(f'[data-testid=act-reset-{part}]');A.wait_for_timeout(900);chk(api('getState')['mode']=='idle',f'{part}: 보고 있던 화면이면 대기 화면으로')
    # 지운 뒤 다시 정상 진행
    F=b.new_page(viewport={'width':390,'height':844});api('resetPart',part='records');F.goto(B+f'?table=1&pw={PW["1"]}');F.wait_for_selector('[data-testid=guest-body]');api('setMode',mode='vote',open=True)
    nt=len(api('getState')['teams'])
    def vote():
        for i in range(nt):F.click(f'[data-testid=guest-score-{i+1}-8]',timeout=15000)
        F.click('[data-testid=guest-score-send]');F.click('[data-testid=guest-score-confirm-send]');F.wait_for_function("()=>document.body.innerText.includes('투표 완료')")
    vote();F.evaluate("()=>Object.keys(localStorage).filter(k=>k.endsWith('_at')).forEach(k=>localStorage[k]=Date.now()-70000)");A.click('[data-testid=act-reset-song]');A.wait_for_timeout(900);api('setMode',mode='vote',open=True);vote();chk(api('getState')['votedTables']==[1],'초기화 뒤 같은 폰으로 다시 투표됨')
    chk(not er,'화면 오류 0',er);b.close()
print('실패',bad)
