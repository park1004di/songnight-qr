# 관리자 퀴즈 문제 편집: 추가→저장→목록 반영→출제→스크린 표시, 수정, 삭제, 순서 변경, 저장 실패 시 입력 유지
# 먼저 실행: node tests/mock-server.mjs . 8787 300   (SN_BASE=다른 주소, SN_SHOTS=캡처 폴더)
import os, json, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
B=os.environ.get('SN_BASE','http://127.0.0.1:8787/'); SHOTS=os.environ.get('SN_SHOTS','')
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
    adm=b.new_page(viewport={'width':390,'height':844}); scr=b.new_page(viewport={'width':1920,'height':1080})
    for pg,n in ((adm,'admin'),(scr,'screen')): pg.on('pageerror',lambda e,n=n: errs.append(f'{n} js: '+str(e)))
    dialogs=[]
    def on_dialog(d):
        dialogs.append(d.message); d.accept()
    adm.on('dialog', on_dialog)
    api('seedDemo',pin='1226')
    adm.goto(B+'?admin=1'); adm.fill('[data-testid=admin-pin]','1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]')
    scr.goto(B+'?screen=auto')
    adm.click('[data-testid=tab-quiz]')
    adm.wait_for_selector('[data-testid=quiz-item-7]')

    # ---- 편집 열기
    adm.click('[data-testid=qe-open]')
    adm.wait_for_selector('[data-testid=qe-row-7]')
    chk(adm.locator('[data-testid=quiz-list]').is_hidden(),'편집 중엔 출제 목록 숨김')
    chk('7 / 50' in adm.inner_text('[data-testid=qe-count]'),'문제 수 7 / 50')

    # ---- 객관식 추가: 검증 → 보기 추가·삭제 → 정답 선택 → 저장
    adm.click('[data-testid=qe-add-mc]')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-err]','문제를 입력'),'빈 문제 저장 막힘')
    adm.fill('[data-testid=qe-text]','양곤에서 가장 큰 불탑은?')
    for i,v in enumerate(['쉐다곤','술레','보타타웅','짜익티요'],1): adm.fill(f'[data-testid=qe-opt-{i}]',v)
    adm.click('[data-testid=qe-opt-add]')
    chk(adm.locator('[data-testid=qe-opt-5]').count()==1,'보기 5번 칸 추가')
    adm.fill('[data-testid=qe-opt-5]','지울 보기')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-err]','동그라미'),'정답 미선택 저장 막힘')
    adm.click('[data-testid=qe-opt-del-5]')
    chk(adm.locator('[data-testid=qe-opt-5]').count()==0,'보기 5번 삭제')
    chk(adm.input_value('[data-testid=qe-text]')=='양곤에서 가장 큰 불탑은?','보기 지워도 문제 글 유지')
    adm.check('[data-testid=qe-ans-1]')
    adm.fill('[data-testid=qe-note]','쉐다곤 파고다 — 높이 99m')
    adm.click('[data-testid=qe-save]')
    adm.wait_for_selector('[data-testid=qe-row-8]',timeout=8000)
    qs=qlist(); q8=qs[-1]
    chk(len(qs)==8 and q8['text']=='양곤에서 가장 큰 불탑은?' and q8['options']==['쉐다곤','술레','보타타웅','짜익티요'] and int(q8['answer'])==0,'서버에 객관식 저장 '+json.dumps(q8,ensure_ascii=False)[:120])
    chk(q8['answerText']=='쉐다곤 파고다 — 높이 99m','정답 설명 저장')

    # ---- 주관식 추가
    adm.click('[data-testid=qe-add-dt]')
    adm.fill('[data-testid=qe-text]','미얀마 화폐 단위는?')
    adm.fill('[data-testid=qe-answer]','짯')
    adm.click('[data-testid=qe-save]')
    adm.wait_for_selector('[data-testid=qe-row-9]',timeout=8000)
    chk(qlist()[-1]['type']=='dt' and qlist()[-1]['answer']=='짯','주관식 저장')
    if SHOTS:
        adm.click('[data-testid=qe-add-mc]'); adm.fill('[data-testid=qe-text]','송년회 행운권 1등 상품은?')
        for i,v in enumerate(['TV','항공권','쌀 20kg','호텔 숙박권'],1): adm.fill(f'[data-testid=qe-opt-{i}]',v)
        adm.check('[data-testid=qe-ans-2]'); adm.wait_for_timeout(200)
        adm.screenshot(path=f'{SHOTS}/qe_add_form.png',full_page=True)
        adm.click('[data-testid=qe-cancel]')

    # ---- 편집 마치기 → 출제 목록 반영 → 출제 → 스크린
    adm.click('[data-testid=qe-close]')
    chk(adm.locator('[data-testid=quiz-item-8]').count()==1 and adm.locator('[data-testid=quiz-item-9]').count()==1,'출제 목록에 8·9번 반영')
    chk('쉐다곤' in adm.inner_text('[data-testid=quiz-item-8]'),'출제 목록 8번 정답 표시')
    adm.click('[data-testid=quiz-item-8]')
    chk(wait_text(scr,'body','양곤에서 가장 큰 불탑은?',10000),'스크린에 새 문제 표시')
    chk(wait_text(scr,'body','짜익티요',3000),'스크린에 보기 표시')
    adm.wait_for_function("()=>{const e=document.querySelector('[data-testid=admin-mode]');return e&&e.dataset.mode==='quiz:open'&&!e.textContent.includes('반영 중')}",timeout=10000)
    adm.click('[data-testid=act-reveal]')
    chk(wait_text(scr,'body','쉐다곤 파고다',10000),'정답 공개 때 설명 표시')

    # ---- 수정 (출제 중이던 8번)
    adm.click('[data-testid=qe-open]'); adm.wait_for_selector('[data-testid=qe-row-8]')
    chk('지금 출제 중' in adm.inner_text('[data-testid=qe-row-8]'),'편집 목록에 출제 중 표시')
    adm.click('[data-testid=qe-edit-8]')
    chk(adm.input_value('[data-testid=qe-text]')=='양곤에서 가장 큰 불탑은?','수정 폼에 기존 문제')
    chk(adm.input_value('[data-testid=qe-opt-4]')=='짜익티요' and adm.is_checked('[data-testid=qe-ans-1]'),'수정 폼에 기존 보기·정답')
    adm.fill('[data-testid=qe-text]','양곤의 대표 불탑은?')
    adm.check('[data-testid=qe-ans-2]')
    # 저장 실패 → 입력 유지
    api('__failNext',q='saveQuestion')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-err]','저장하지 못했습니다',8000),'저장 실패 오류 표시')
    chk(adm.input_value('[data-testid=qe-text]')=='양곤의 대표 불탑은?' and adm.is_checked('[data-testid=qe-ans-2]'),'실패해도 입력 유지')
    chk(qlist()[7]['text']=='양곤에서 가장 큰 불탑은?','실패 시 서버 그대로')
    if SHOTS: adm.screenshot(path=f'{SHOTS}/qe_save_error.png',full_page=True)
    api('__failNext',q='')
    # 옛 서버(편집 미지원)는 ok 만 돌려줌 → 저장된 척하지 않고 배포 안내
    api('__oldServer',q='1')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-err]','v11-qedit',8000),'옛 서버면 새 버전 배포 안내')
    chk(adm.input_value('[data-testid=qe-text]')=='양곤의 대표 불탑은?','옛 서버여도 입력 유지')
    api('__oldServer',q='0')
    adm.click('[data-testid=qe-save]')
    chk(wait_text(adm,'[data-testid=qe-row-8]','양곤의 대표 불탑은?',8000),'수정 저장 후 목록 반영')
    q8=qlist()[7]; chk(q8['text']=='양곤의 대표 불탑은?' and int(q8['answer'])==1 and len(qlist())==9,'서버에 수정 반영(같은 자리)')

    # ---- 순서 변경: 9번(주관식)을 위로 → 8번 자리
    adm.click('[data-testid=qe-up-9]')
    chk(wait_text(adm,'[data-testid=qe-row-8]','미얀마 화폐 단위는?',8000),'▲ 이동 화면 반영')
    ids=[q['text'] for q in qlist()]; chk(ids[7]=='미얀마 화폐 단위는?' and ids[8]=='양곤의 대표 불탑은?','서버 순서 반영')
    chk([q['idx'] for q in qlist()]==list(range(1,10)),'번호 1~9 연속')
    adm.click('[data-testid=qe-down-1]')
    chk(wait_text(adm,'[data-testid=qe-row-2]','옛 수도',8000),'▼ 이동 화면 반영')
    chk(adm.locator('[data-testid=qe-up-1]').is_disabled() and adm.locator('[data-testid=qe-down-9]').is_disabled(),'맨 위 ▲·맨 아래 ▼ 비활성')
    if SHOTS: adm.screenshot(path=f'{SHOTS}/qe_list.png',full_page=True)

    # ---- 삭제 (출제 중이던 문제 → 진행 유지)
    n0=len(dialogs)
    adm.click('[data-testid=qe-del-9]')
    adm.wait_for_function("()=>!document.querySelector('[data-testid=qe-row-9]')",timeout=8000)
    chk(len(dialogs)==n0+1 and '지울까요' in dialogs[-1] and '출제 중' in dialogs[-1],'삭제 확인 한 번(출제 중 안내 포함)')
    chk(len(qlist())==8 and not any(q['text']=='양곤의 대표 불탑은?' for q in qlist()),'서버에서 삭제')
    st=api('getState'); chk(st['mode']=='quiz' and st['question']['text']=='양곤에서 가장 큰 불탑은?','출제 중 문제 지워도 진행 상태 유지')
    adm.click('[data-testid=qe-close]')
    chk(adm.locator('[data-testid=quiz-item-9]').count()==0 and adm.locator('[data-testid=quiz-item-8]').count()==1,'출제 목록 8개로 갱신')
    chk('화폐' in adm.inner_text('[data-testid=quiz-item-8]'),'출제 목록 순서 반영')
    # 순서 바뀐 뒤 출제
    adm.click('[data-testid=quiz-item-8]')
    chk(wait_text(scr,'body','미얀마 화폐 단위는?',10000),'옮긴 주관식 출제·스크린 표시')
    # 폰 화면 가로 넘침 없음
    adm.click('[data-testid=qe-open]'); adm.click('[data-testid=qe-add-mc]')
    ov=adm.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
    chk(ov<=1,f'폰 폭(390)에서 가로 넘침 없음 ({ov})')
    adm.click('[data-testid=qe-cancel]')
    b.close()
print('ERRORS',errs)
