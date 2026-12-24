"""경품 하나에 당첨 번호 여러 개(최대 60개): 입력·저장·스크린 1~3줄·모아보기·폰. 시험 서버 전용(초기화함). SN_BASE SN_PIN SN_PWS SN_OUT"""
import json,os,urllib.request as u,urllib.parse as q
from playwright.sync_api import sync_playwright
B=os.environ['SN_BASE'];PIN=os.environ['SN_PIN'];O=os.environ['SN_OUT'];PW=json.load(open(os.environ['SN_PWS']))['7'];bad=0
def api(a,**d): d['pin']=PIN; return json.loads(u.urlopen(B+'api?'+q.urlencode({'action':a,'d':json.dumps(d)})).read())
def chk(c,m,x=''):
    global bad; bad+=not c; print('PASS' if c else 'FAIL',m,'' if c else x)
J="""s=>{const r=[...document.querySelectorAll(s)].map(e=>e.getBoundingClientRect());const f=document.querySelector('.s-inner').getBoundingClientRect();
 const over=[...document.querySelectorAll(s)].filter(e=>e.scrollWidth>e.clientWidth+1).length;
 return {n:r.length,lines:new Set(r.map(x=>Math.round(x.top))).size,out:r.filter(x=>x.left<0||x.right>innerWidth||x.bottom>innerHeight-10||x.top<0).length,over,h:Math.min(...[...document.querySelectorAll(s)].map(e=>parseFloat(getComputedStyle(e).fontSize)))/innerHeight*100,
 all:[...document.querySelectorAll('.s-inner>*:not(.ev-confetti):not(.w-rays):not(.w-dust)')].filter(e=>{const b=e.getBoundingClientRect();return b.height&&(b.bottom>innerHeight||b.top<0)}).length}}"""
api('seedDemo'); names=['롯데호텔 숙박권','롯데호텔 뷔페','세도나호텔 숙박권 / 지니투어','고급이불','로얄 노래방 쿠폰','김치','마스크','상품권']
api('setPrizes',prizes=[{'name':n} for n in names]); api('setTickets',tickets=[str(i) for i in range(1,1001)])
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']);er=[];dl=[]
    def pg(w,h,u_):
        g=b.new_context(viewport={'width':w,'height':h}).new_page();g.on('pageerror',lambda e:er.append(str(e)));g.goto(B+u_);return g
    A=pg(1280,1000,'?admin=1');A.on('dialog',lambda d:(dl.append(d.message),d.accept()));A.fill('[data-testid=admin-pin]',PIN);A.keyboard.press('Enter')
    S=[pg(1920,1080,'?screen=auto'),pg(1280,720,'?screen=auto'),pg(1024,768,'?screen=auto')];F=pg(390,844,f'?table=7&pw={PW}')
    A.click('[data-testid=tab-event]');A.wait_for_selector('[data-testid=prize-row-1]')
    def announce(i,nums,sep=','):
        A.fill(f'[data-testid=prize-num-{i}]',sep.join(map(str,nums)));A.click(f'[data-testid=act-prize-set-{i}]')
        for s in S:s.wait_for_function("([n,l])=>document.querySelectorAll('[data-testid=screen-prize-number] span').length===n&&document.body.innerText.includes(l)",arg=[len(set(nums)),names[i-1]],timeout=12000)
        A.wait_for_timeout(1300)
    cases=[(1,[10,20,30,40,50,60,70,80,90,100],2),(2,list(range(101,121)),3),(3,[7,12,33,45],1),(4,list(range(701,731)),3),(5,[str(x) for x in range(1001,1011)],2),(6,list(range(301,316)),3),(7,[5],1),(8,list(range(801,861)),3)]
    for i,nums,l in cases:
        announce(i,nums,', ' if i%2 else ' ')
        for k,s in enumerate(S):
            r=s.evaluate(J,'[data-testid=screen-prize-number] span');chk(r['n']==len(nums) and r['lines']==l and not r['out'] and not r['over'] and not r['all'],f'{len(nums)}개 {l}줄 화면{k+1} 글자 {r["h"]:.1f}%',r)
        S[0].screenshot(path=f'{O}/c{len(nums)}_{i}.png')
        chk([x for x in api('getState')['prizes'][i-1]['number'].split(', ')]==[str(x) for x in nums],f'{len(nums)}개 저장')
    F.wait_for_timeout(7000);F.screenshot(path=O+'/phone.png');chk('860' in F.inner_text('body') and F.evaluate('document.documentElement.scrollWidth<=innerWidth'),'폰에 번호 모두')
    A.screenshot(path=O+'/admin.png')
    A.click('[data-testid=act-prize-board]');seen=set()
    S[0].wait_for_selector('[data-testid=screen-board]',timeout=9000);S[1].wait_for_selector('[data-testid=screen-board]');S[2].wait_for_selector('[data-testid=screen-board]')
    n=int(S[0].get_attribute('[data-testid=screen-board]','data-pages'));print('쪽수',n)
    for t in range(n):
        A.wait_for_timeout(500)
        for k,s in enumerate(S):
            r=s.evaluate(J,'.pz-row');f=s.evaluate(J,'.pz-row.many .num b') if s.query_selector('.pz-row.many') else {'out':0,'over':0,'h':0}
            pgn=s.get_attribute('[data-testid=screen-board]','data-page');chk(not r['out'] and not r['all'] and not f['out'] and not f['over'],f'모아보기 {pgn}쪽 화면{k+1} 글자 {f["h"]:.1f}%',(r,f))
        seen|=set(S[0].evaluate("()=>[...document.querySelectorAll('.pz-row')].map(e=>+e.dataset.i)"));S[0].screenshot(path=f'{O}/b{t+1}.png')
        for s in S:s.keyboard.press('ArrowRight')
    chk(seen==set(range(8)),'모아보기에 경품 모두',seen)
    dl.clear();A.fill('[data-testid=prize-num-7]','5, 6, 6, 10');A.click('[data-testid=act-prize-set-7]');A.wait_for_timeout(1500)
    chk(any('두 번' in d for d in dl) and any('이미 다른' in d for d in dl) and api('getState')['prizes'][6]['number']=='5, 6, 10','같은 번호·다른 경품과 겹침 알림',dl)
    A.fill('[data-testid=prize-num-7]',','.join(map(str,range(1,62))));A.click('[data-testid=act-prize-set-7]');A.wait_for_timeout(500);chk('60개까지' in A.inner_text('body'),'61개는 안내')
    A.fill('[data-testid=prize-num-7]','');chk(True,'');dl.clear();A.click('[data-testid=act-prize-clear-1]');A.wait_for_timeout(1500);chk(api('getState')['prizes'][0]['number'] is None,'여러 번호 취소')
    api('setTickets',tickets=['801','802','999']);chk(api('drawPrize',index=0)['number']=='999','무작위는 여러 명 경품의 번호도 피함')
    chk(not er,'오류 0',er);b.close()
api('seedDemo');print('실패',bad)
