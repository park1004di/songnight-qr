"""41~44번 테이블(업데이트 후 추가) + 안 나온 당첨 번호 바꾸기. 시험 서버 전용. SN_BASE SN_PWS(1~44) SN_PIN SN_OUT"""
import json,os,urllib.request as u,urllib.parse as q
from playwright.sync_api import sync_playwright
B=os.environ['SN_BASE'];PIN=os.environ['SN_PIN'];O=os.environ['SN_OUT'];PW=json.load(open(os.environ['SN_PWS']));bad=0
def api(a,**d): d.setdefault('pin',PIN); return json.loads(u.urlopen(B+'api?'+q.urlencode({'action':a,'d':json.dumps(d)})).read())
def chk(c,m,x=''):
    global bad; bad+=not c; print('PASS' if c else 'FAIL',m,'' if c else x)
s=api('getState');chk(s['voteCount']==1 and s['prizes'][0]['number']=='11,12','업데이트 뒤 표·당첨 번호 유지',s['voteCount'])
L={str(n):p for n,p in api('listTablePws')['pws']};chk(L==PW,'비밀번호 44개, 1~40번 그대로',len(L))
chk(all(api('tableLogin',table=n,pw=PW[str(n)],dev=f'd{n}')['ok'] for n in range(1,45) if n!=5),'44개(먼저 투표한 5번 제외) 모두 로그인');chk(not api('tableLogin',table=45,pw='1111')['ok'] and not api('tableLogin',table=41,pw='0000')['ok'],'45번·틀린 비밀번호 거절')
api('seedDemo');chk(len(api('listTablePws')['pws'])==44,'초기화해도 44개')
api('setTickets',tickets=[]);api('setPrizes',prizes=[{'name':'10만짯 쿠폰 x 10매'},{'name':'머큐어 호텔 디럭스 룸 1박 1매'},{'name':'식사권 × 5매'}]);n6='|'.join(['7']*6)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']);er=[];dl=[]
    def pg(w,h,x):
        g=b.new_context(viewport={'width':w,'height':h}).new_page();g.on('pageerror',lambda e:er.append(str(e)));g.goto(B+x);return g
    T=lambda t:f'[data-testid={t}]'
    A=pg(1280,1000,'?admin=1');A.on('dialog',lambda d:(dl.append(d.message),d.accept()));A.fill(T('admin-pin'),PIN);A.keyboard.press('Enter');A.wait_for_selector(T('tab-event'))
    S=pg(1920,1080,'?screen=auto');F=pg(390,844,f'?table=44&pw={PW["44"]}');F.wait_for_selector(T('guest-body'))
    X=pg(390,844,'?table=45');chk('올바르지 않습니다' in X.inner_text('body'),'45번 화면은 안내')
    api('setMode',mode='vote',open=True);F.wait_for_selector(T('guest-score-1-7'),timeout=15000)
    for i in range(6):F.click(T(f'guest-score-{i+1}-7'))
    F.click(T('guest-score-send'));F.click(T('guest-score-confirm-send'));F.wait_for_function("()=>document.body.innerText.includes('투표 완료')")
    for n in range(1,44):api('vote',table=n,pw=PW[str(n)],scores=n6,dev=f'd{n}')
    A.wait_for_timeout(4000);chk(api('getState')['voteCount']==44 and A.inner_text(T('vote-count'))=='44' and A.inner_text(T('vote-table-count'))=='44','44표, 관리자 44/44')
    qid=api('listQuestions')['questions'][0]['id'];api('askQuestion',qid=qid);F.click(T('guest-opt-4'),timeout=15000);F.click(T('guest-q-send'));F.wait_for_function("()=>document.body.innerText.includes('제출 완료')")
    for n in range(1,44):api('quizAnswer',table=n,qid=qid,answer=n%4,pw=PW[str(n)],dev=f'd{n}')
    api('setMode',mode='quiz',open=False);S.wait_for_function("()=>document.querySelectorAll('.a-card').length===44",timeout=12000);S.wait_for_timeout(900)
    r=S.evaluate("()=>[...document.querySelectorAll('.a-card')].filter(e=>{const c=e.getBoundingClientRect();return c.bottom>innerHeight-8||c.right>innerWidth||e.scrollHeight>e.clientHeight+2}).length");chk(r==0,'스크린 답안 카드 44장 안 잘림',r);S.screenshot(path=O+'/quiz44.png')
    # 안 나온 번호 바꾸기
    A.click(T('tab-event'));A.click(T('act-prize-show-1'));A.fill(T('prize-num-1'),'3,15,27,48,66,102,134,178,205,251');A.click(T('act-prize-set-1'))
    A.wait_for_selector(T('prize-replace'),timeout=12000);A.click(T('absent-27'));A.click(T('absent-178'));A.fill(T('replace-num'),'311, 7');A.wait_for_timeout(4500)
    chk(A.locator('.pz-chip.off').count()==2 and A.input_value(T('replace-num'))=='311, 7','적는 중에 화면이 새로 그려지지 않음')
    A.locator(T('prize-replace')).scroll_into_view_if_needed();A.locator('#pzCur').screenshot(path=O+'/replace.png');A.click(T('act-prize-replace'))
    S.wait_for_function("()=>document.querySelectorAll('.ev-nums span.fr').length===2",timeout=12000);S.wait_for_timeout(1500);S.screenshot(path=O+'/fresh.png')
    num=lambda i:api('getState')['prizes'][i]['number'];chk(num(0)=='3, 15, 311, 48, 66, 102, 134, 7, 205, 251','빠진 자리에 새 번호, 나머지 유지',num(0))
    F.wait_for_timeout(7000);chk(F.locator('.ev-ph-n b.fr').count()==2,'폰에도 새 번호 강조')
    chk(not dl,'개수가 같으면 확인창 없음',dl);A.wait_for_selector(T('absent-311'))
    A.fill(T('replace-num'),'15');A.click(T('absent-3'));A.click(T('act-prize-replace'));A.wait_for_timeout(600);chk('이미 나온 번호' in A.inner_text('body') and '15, 311' in num(0),'이미 나온 번호는 막음')
    A.fill(T('replace-num'),'');A.locator(T('absent-251')).click();A.click(T('act-prize-replace'));A.wait_for_timeout(1500);chk(num(0)=='15, 311, 48, 66, 102, 134, 7, 205' and '빼기만' in dl[-1],'빼기만 하기',(num(0),dl))
    A.wait_for_timeout(1500);A.fill(T('replace-num'),'400,401');A.click(T('act-prize-replace'));A.wait_for_timeout(1500);chk(num(0).endswith('205, 400, 401'),'나중에 새 번호 추가',num(0))
    A.wait_for_timeout(500);A.click(T('act-prize-show-2'));A.fill(T('prize-num-2'),'88');A.click(T('act-prize-set-2'));A.wait_for_selector(T('absent-88'),timeout=12000);A.click(T('absent-88'));A.fill(T('replace-num'),'89');A.click(T('act-prize-replace'))
    S.wait_for_function("()=>{const e=document.querySelector('[data-testid=screen-prize-number]');return e&&e.innerText.includes('89')}",timeout=12000);chk(num(1)=='89','1매 경품도 교체')
    chk(not er,'화면 오류 0',er);b.close()
api('seedDemo');print('실패',bad)
