# 퀴즈 정답 공개 때 테이블별 답안 카드 (먼저 실행: node tests/mock-server.mjs . 8787 300)
# 환경변수: SN_BASE=다른 주소, SN_SHOTS=캡처 저장 폴더(있으면 1920x1080 캡처 두 장)
import os, json, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
B=os.environ.get('SN_BASE','http://127.0.0.1:8787/'); SHOTS=os.environ.get('SN_SHOTS','')
errs=[]
def chk(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg)
    if not cond: errs.append(msg)
def api(action, **kw):
    q=urllib.parse.urlencode(dict(action=action,**kw))
    return json.loads(urllib.request.urlopen(B+'api?'+q,timeout=10).read())
def wait_text(pg, sel, sub, t=8000):
    try: pg.wait_for_function("([s,x])=>{const e=document.querySelector(s);return e&&e.textContent.includes(x)}", arg=[sel,sub], timeout=t); return True
    except Exception: return False

with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    adm=b.new_page(viewport={'width':820,'height':1100}); scr=b.new_page(viewport={'width':1920,'height':1080})
    for pg,n in ((adm,'admin'),(scr,'screen')): pg.on('pageerror',lambda e,n=n: errs.append(f'{n} js: '+str(e)))
    api('seedDemo',pin='1226')
    adm.goto(B+'?admin=1'); adm.fill('[data-testid=admin-pin]','1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]')
    scr.goto(B+'?screen=auto')
    adm.click('[data-testid=tab-quiz]')

    # ---- 객관식: q1 (정답 3 = 네피도), 12개 테이블, 실제 폰 1대 + 나머지 일괄
    adm.click('[data-testid=quiz-item-1]')
    scr.wait_for_selector('[data-kind=quiz]',timeout=8000)
    ph=b.new_page(viewport={'width':390,'height':844}); ph.on('pageerror',lambda e: errs.append('phone js: '+str(e)))
    ph.goto(B+'?table=7&pw=1049'); ph.wait_for_selector('[data-testid=guest-opt-4]',timeout=15000)
    ph.click('[data-testid=guest-opt-4]'); ph.click('[data-testid=guest-q-send]')
    chk(wait_text(ph,'[data-testid=guest-body]','제출 완료'),'폰(7번) 객관식 제출')
    mc=[[12,3],[3,1],[25,3],[18,0],[1,2],[33,3],[9,1],[40,3],[21,0],[5,3],[14,2]]
    api('__bulkAnswers',list=json.dumps(mc))
    st=api('getState')
    chk(st.get('answers')==[],'받는 중 getState answers는 빈 배열')
    scr.wait_for_timeout(3500)
    chk(scr.locator('[data-testid=screen-answers] .a-card').count()==0,'받는 중 스크린에 답안 카드 없음')
    chk(adm.locator('[data-testid^=quiz-answer-]').count()==0,'받는 중 관리자에 답 없음')
    adm.click('[data-testid=act-reveal]') if adm.locator('[data-testid=act-reveal]').count() else None
    if not adm.locator('[data-testid=act-reveal]').count():
        api('setMode',pin='1226',mode='quiz',open='false')
    scr.wait_for_selector('[data-testid=screen-answers] .a-card',timeout=10000)
    cards=scr.locator('[data-testid=screen-answers] .a-card')
    chk(cards.count()==12,f'공개 후 카드 12장 ({cards.count()})')
    chk(cards.nth(0).get_attribute('data-table')=='7','첫 카드가 가장 먼저 낸 7번')
    chk('4번 네피도' in scr.inner_text('[data-testid=answer-card-7]'),'객관식 답이 "4번 네피도"로 표시')
    chk('2번 만달레이' in scr.inner_text('[data-testid=answer-card-3]'),'오답도 보기 글자로 표시')
    ok_tables=sorted(int(x) for x in scr.eval_on_selector_all('.a-card.ok','els=>els.map(e=>e.dataset.table)'))
    chk(ok_tables==[5,7,12,25,33,40],f'정답 카드 금색 강조 {ok_tables}')
    chk(scr.locator('.a-card .fast').count()==5,'빠른 정답 배지 5개')
    chk(scr.locator('#sFast').is_hidden(),'TOP5 줄은 카드 배지로 대체')
    chk(wait_text(scr,'[data-testid=screen-answers]','정답 6개'),'정답 개수 표시')
    chk(wait_text(adm,'[data-testid=quiz-order]','4번 네피도',6000),'관리자 목록에 각 답 표시')
    chk(adm.locator('[data-testid=quiz-answer-3]').count()==1 and '2번 만달레이' in adm.inner_text('[data-testid=quiz-answer-3]'),'관리자 3번 테이블 답')
    over=scr.evaluate("(()=>{const i=document.querySelector('.s-inner');const r=i.getBoundingClientRect();return [...document.querySelectorAll('.a-card')].filter(c=>{const b=c.getBoundingClientRect();return b.bottom>r.bottom-4||b.right>r.right-4}).length})()")
    chk(over==0,'객관식 카드가 화면 안에 들어감')
    if SHOTS: scr.wait_for_timeout(700); scr.screenshot(path=f'{SHOTS}/screen_quiz_mc_reveal.png'); adm.screenshot(path=f'{SHOTS}/admin_quiz_answers.png',full_page=True)

    # ---- 주관식: q3 (정답 체주팅바데), 40개 테이블 꽉 참
    adm.click('[data-testid=quiz-item-3]')
    scr.wait_for_function("()=>document.querySelector('.s-title')&&document.querySelector('.s-title').textContent.includes('퀴즈 3')",timeout=10000)
    chk(scr.locator('[data-testid=screen-answers] .a-card').count()==0,'새 문제 출제 시 이전 카드 사라짐')
    pool=['체주팅바데','체주 팅바데','CHEZU TINBADE','쩨주띤바데','감사합니다','밍갈라바','체주팅바데!!','몰라요 ㅋㅋ','땡큐','체주','아리가또 고자이마스 정말 감사합니다 미얀마 최고','체주팅바데','쩨주','쩨주띤바데','체쭈띤바대','체주팅바데','Thank you','깜사함다','체주팅바데','쩨주띤바데']
    dt=[[t, pool[(t*7)%len(pool)] if t!=2 else '체주 팅 바 데'] for t in range(1,41)]
    api('__bulkAnswers',list=json.dumps(dt))
    scr.wait_for_timeout(3500)
    chk(scr.locator('[data-testid=screen-answers] .a-card').count()==0,'주관식 받는 중 카드 없음')
    api('setMode',pin='1226',mode='quiz',open='false')
    scr.wait_for_function("()=>document.querySelectorAll('.a-card').length===40",timeout=10000)
    chk(True,'주관식 공개 후 카드 40장')
    chk(scr.locator('[data-testid=answer-card-2].ok').count()==1,'공백 다른 정답도 강조(단순 비교)')
    exp_ok=[t for t,a in dt if a.replace(' ','').lower()=='체주팅바데']
    got_ok=sorted(int(x) for x in scr.eval_on_selector_all('.a-card.ok','els=>els.map(e=>e.dataset.table)'))
    chk(got_ok==sorted(exp_ok),f'주관식 정답 강조 {len(got_ok)}개')
    over=scr.evaluate("(()=>{const i=document.querySelector('.s-inner');const r=i.getBoundingClientRect();return [...document.querySelectorAll('.a-card')].filter(c=>{const b=c.getBoundingClientRect();return b.bottom>r.bottom-4||b.right>r.right-4||b.top<r.top}).length})()")
    chk(over==0,'40장이 1920x1080 한 화면에 들어감')
    if SHOTS: scr.wait_for_timeout(700); scr.screenshot(path=f'{SHOTS}/screen_quiz_dt_reveal40.png')

    # ---- answers 없는 서버(이전 서버)와 같은 상태: 카드 없이 기존 화면
    scr.route('**/api?action=getState*', lambda r: (lambda resp: r.fulfill(response=resp, body=json.dumps({k:v for k,v in resp.json().items() if k!='answers'})))(r.fetch()))
    adm.click('[data-testid=quiz-item-2]')
    api('setMode',pin='1226',mode='quiz',open='false')
    scr.wait_for_function("()=>document.querySelector('.s-title')&&document.querySelector('.s-title').textContent.includes('퀴즈 2')",timeout=10000)
    chk(wait_text(scr,'#sAnswer','정답',8000),'answers 없음: 정답 공개는 그대로')
    chk(scr.locator('.a-card').count()==0 and not scr.evaluate("document.querySelector('.s-inner').classList.contains('ans-on')"),'answers 없음: 카드 없이 기존 화면')
    print('ERRORS',errs); b.close()
