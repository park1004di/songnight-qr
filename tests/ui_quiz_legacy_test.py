# 옛 백엔드(퀴즈 문제 편집 미지원)일 때 "저장 성공"처럼 보이지만 실제로는 저장이 안 되는 문제를 막는지 확인
# 먼저 실행: node tests/mock-server.mjs . 8791 300   (SN_BASE=http://127.0.0.1:8791/)
# 배경: Apps Script 의 default 분기는 모르는 액션을 {ok:true, mode:'ready'} 로 조용히 돌려준다.
#        → 화면은 "✅ 문제를 추가했습니다" 를 띄우지만 목록은 그대로, 입력한 문제도 사라진다.
# 주의: tests/ui_quiz_edit_test.py 안의 '옛 서버면 새 버전 배포 안내' 항목은 안내 문구·입력 유지를 본다.
#        이 파일은 그 밖의 조용한 실패(서버 미저장·목록에 없는 문제 안 생김·복구)를 본다.
import os, json, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
B=os.environ.get('SN_BASE','http://127.0.0.1:8791/'); SHOTS=os.environ.get('SN_SHOTS','')
errs=[]
def chk(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg)
    if not cond: errs.append(msg)
def api(action, **kw):
    return json.loads(urllib.request.urlopen(B+'api?'+urllib.parse.urlencode(dict(action=action,**kw)),timeout=10).read())
def qlist(): return api('listQuestions',pin='1226')['questions']
def wait_text(pg, sel, sub, t=8000):
    try: pg.wait_for_function("([s,x])=>{const e=document.querySelector(s);return e&&e.textContent.includes(x)}", arg=[sel,sub], timeout=t); return True
    except Exception: return False

with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    adm=b.new_page(viewport={'width':390,'height':844})
    adm.on('pageerror',lambda e: errs.append('admin js: '+str(e)))
    api('seedDemo',pin='1226')
    adm.goto(B+'?admin=1'); adm.fill('[data-testid=admin-pin]','1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]')
    adm.click('[data-testid=tab-quiz]')
    adm.wait_for_selector('[data-testid=quiz-item-7]')
    adm.click('[data-testid=qe-open]')
    adm.wait_for_selector('[data-testid=qe-row-7]')

    # ---- 서버를 옛 백엔드로 내린다 (save/delete/move 를 조용히 무시)
    api('__oldServer',q='1')
    adm.click('[data-testid=qe-add-mc]')
    adm.fill('[data-testid=qe-text]','옛 백엔드에서 추가한 문제')
    for i,v in enumerate(['하나','둘','셋','넷'],1): adm.fill(f'[data-testid=qe-opt-{i}]',v)
    adm.check('[data-testid=qe-ans-1]')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-err]','저장하지 못했습니다'),'옛 백엔드에서 저장 실패 표시')
    chk(adm.input_value('[data-testid=qe-text]')=='옛 백엔드에서 추가한 문제','입력한 내용이 지워지지 않음')
    chk(len(qlist())==7 and all(q['text']!='옛 백엔드에서 추가한 문제' for q in qlist()),'서버에는 저장이 안 됐음')
    chk(not adm.locator('[data-testid=qe-row-8]').count(),'목록에 없는 문제가 추가된 척 하지 않음')
    if SHOTS: adm.screenshot(path=f'{SHOTS}/qe_legacy_guard.png',full_page=True)

    # ---- 서버를 되돌리면 정상 저장
    api('__oldServer',q='0')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-row-8]','옛 백엔드에서 추가한 문제',8000),'갱신 후 정상 저장')
    chk(len(qlist())==8,'서버에 반영')

    print('\n결과: %d 통과 / %d 실패'%(7-len(errs),len(errs)))
    if errs: print('실패:',errs); raise SystemExit(1)
