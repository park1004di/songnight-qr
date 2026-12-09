# 노래자랑·퀴즈 메인화면 흐름 (먼저 실행: node tests/mock-server.mjs . 8787 300)
from playwright.sync_api import sync_playwright
B='http://127.0.0.1:8787/'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); errs=[]
    adm=b.new_page(viewport={'width':820,'height':1100}); scr=b.new_page(viewport={'width':1920,'height':1080}); ph=b.new_page(viewport={'width':390,'height':800})
    for pg in (adm,scr,ph): pg.on('pageerror',lambda e: errs.append(str(e)))
    adm.goto(B+'?admin=1'); adm.fill('[data-testid=admin-pin]','1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]')
    scr.goto(B+'?screen=auto'); ph.goto(B+'?table=3')
    adm.click('[data-testid=act-song-main]')
    scr.wait_for_selector('[data-kind=songmain]',timeout=8000); print('PASS 스크린 노래자랑 메인', scr.locator('.s-li').count(),'팀')
    adm.wait_for_timeout(500); print('관리자 상태:', adm.inner_text('[data-testid=admin-mode]'))
    adm.click('[data-testid=tab-quiz]'); adm.click('[data-testid=act-quiz-main]')
    scr.wait_for_selector('[data-kind=quizmain]',timeout=8000); print('PASS 스크린 퀴즈 메인')
    adm.click('[data-testid=tab-song]'); adm.click('[data-testid=act-vote-toggle]')
    scr.wait_for_selector('[data-kind=vote]',timeout=8000); print('PASS 투표 열면 투표 화면')
    adm.click('[data-testid=tab-quiz]'); adm.click('[data-testid=act-back-vote]')
    scr.wait_for_selector('[data-kind=songmain]',timeout=8000); print('PASS 퀴즈 뒤 노래자랑 복귀는 메인화면(투표 닫힘)')
    print('ERRORS',errs); b.close()
