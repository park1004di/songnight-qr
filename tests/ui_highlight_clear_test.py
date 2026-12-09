# '지금 무대' 강조가 화면 전환 때 풀리는지 (먼저 실행: node tests/mock-server.mjs . 8787 300)
import os, json, urllib.request
from playwright.sync_api import sync_playwright
B=os.environ.get('SN_BASE','http://127.0.0.1:8787/')
errs=[]
def chk(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg)
    if not cond: errs.append(msg)
def hl(): return json.loads(urllib.request.urlopen(B+'api?action=getState',timeout=10).read()).get('highlightTeam','')
def stage_on(scr):
    return scr.evaluate("(()=>{const e=document.getElementById('sStage');return !!e&&!e.hidden})()")
def wait_stage(scr, on, t=8000):
    try: scr.wait_for_function("(on)=>{const e=document.getElementById('sStage');return on ? (!!e&&!e.hidden) : (!e||e.hidden)}", arg=on, timeout=t); return True
    except Exception: return False
def wait_hl(adm, txt, t=8000):
    try: adm.wait_for_function("(x)=>{const e=document.querySelector('[data-testid=admin-highlight]');return e&&e.textContent.trim()===x}", arg=txt, timeout=t); return True
    except Exception: return False

with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    adm=b.new_page(viewport={'width':820,'height':1100}); scr=b.new_page(viewport={'width':1920,'height':1080})
    for pg,n in ((adm,'admin'),(scr,'screen')): pg.on('pageerror',lambda e,n=n: errs.append(f'{n} js: '+str(e)))
    urllib.request.urlopen(B+'api?action=seedDemo&pin=1226',timeout=10).read()
    adm.goto(B+'?admin=1'); adm.fill('[data-testid=admin-pin]','1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]')
    scr.goto(B+'?screen=auto')

    # 1) 메인화면 → 카드 강조 → 메인화면 버튼 → 강조 사라짐 → 카드 다시 → 강조 뜸
    adm.click('[data-testid=act-song-main]'); scr.wait_for_selector('[data-kind=songmain]',timeout=8000)
    adm.click('[data-testid=team-card-2]')
    chk(wait_stage(scr,True),'카드 누르면 스크린에 지금 무대')
    chk(wait_hl(adm,'박미영(양곤 한인교회 찬양팀)'),'관리자 강조 표시')
    adm.wait_for_timeout(5500)   # 버튼 배지가 사라질 때까지
    adm.click('[data-testid=act-song-main]')
    chk(wait_stage(scr,False),'메인화면 버튼 → 스크린 지금 무대 사라짐')
    chk(wait_hl(adm,'없음'),'관리자 강조 표시 "없음"')
    chk(hl()=='','서버 highlightTeam 비움')
    chk(scr.locator('.s-li.hl').count()==0,'목록에 강조 줄 없음')
    adm.click('[data-testid=team-card-3]')
    chk(wait_stage(scr,True),'메인화면에서 카드 다시 누르면 지금 무대 뜸')
    chk(wait_hl(adm,'이동현(플렉스패스 듀오)'),'관리자 다시 강조 표시')
    chk(scr.locator('.s-li.hl').count()==1,'목록 강조 줄 1개')

    # 2) 다른 화면 전환 때도 강조가 남지 않음
    def after(label, action):
        adm.click('[data-testid=tab-song]'); adm.click('[data-testid=team-card-1]')
        wait_hl(adm,'김철수(솔로몬 상점가)'); adm.wait_for_timeout(5500)
        action()
        chk(wait_hl(adm,'없음') and hl()=='', f'{label} → 강조 해제')
    after('투표 열기', lambda: adm.click('[data-testid=act-vote-toggle]'))
    adm.wait_for_timeout(5500); adm.click('[data-testid=act-vote-toggle]'); wait_hl(adm,'없음')   # 투표 닫기
    after('퀴즈 메인', lambda: (adm.click('[data-testid=tab-quiz]'), adm.click('[data-testid=act-quiz-main]')))
    after('퀴즈 출제', lambda: (adm.click('[data-testid=tab-quiz]'), adm.click('[data-testid=quiz-item-2]')))
    def go_result():
        adm.evaluate("document.querySelector('[data-act=result]').click()")
    after('최종 결과', go_result)
    def go_idle():
        adm.evaluate("document.querySelector('[data-act=idle]').click()")
    after('대기화면', go_idle)
    scr.wait_for_selector('[data-kind=idle]',timeout=8000)
    chk(wait_stage(scr,False),'대기화면에 지금 무대 없음')
    print('ERRORS',errs); b.close()
