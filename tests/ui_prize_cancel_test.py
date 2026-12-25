# 행운권 당첨 취소: 잘못 넣은 번호를 경품별로 취소 → 스크린이 다시 추첨 전 화면 → 다시 발표
# 먼저 실행: node tests/mock-server.mjs . 8787 300   (SN_BASE 로 주소 변경)
import os, json, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
def api(a, **kw):
    q = urllib.parse.urlencode(dict(action=a, **kw)); return json.load(urllib.request.urlopen(B + 'api?' + q, timeout=10))
ok = fail = 0
def chk(c, n, extra=None):
    global ok, fail
    if c: ok += 1; print('PASS', n)
    else: fail += 1; print('FAIL', n, '— ' + str(extra) if extra else '')
api('seedDemo', pin='1226')
api('setPrizes', pin='1226', d=json.dumps({'pin': '1226', 'prizes': [{'name': '롯데호텔 숙박권'}, {'name': '롯데호텔 뷔페'}, {'name': '세도나호텔 숙박권'}]}))
api('setTickets', pin='1226', d=json.dumps({'pin': '1226', 'tickets': [str(n) for n in range(1, 301)]}))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 1200, 'height': 900}); scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    scr2 = b.new_page(viewport={'width': 1920, 'height': 1080}); ph = b.new_page(viewport={'width': 390, 'height': 844})
    errs = []
    for pg, n in ((adm, 'admin'), (scr, 'screen'), (scr2, 'screen2'), (ph, 'phone')): pg.on('pageerror', lambda e, n=n: errs.append(n + ': ' + str(e)))
    dialogs = []
    adm.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    scr.goto(B + '?screen=auto'); scr2.goto(B + '?screen=auto')
    ph.goto(B + '?table=7&pw=' + os.environ.get('SN_PW7', '1049'))
    adm.click('[data-testid=tab-event]')
    adm.wait_for_selector('[data-testid=prize-row-1]', timeout=15000)
    chk(adm.locator('[data-testid=act-prize-clear-1]').count() == 0, '발표 전에는 취소 버튼 없음')
    adm.fill('[data-testid=prize-num-1]', '400'); adm.click('[data-testid=act-prize-set-1]')
    scr.wait_for_function("()=>document.body.innerText.includes('축하합니다')", timeout=15000)
    chk('400' in scr.inner_text('body'), '잘못 넣은 400번이 스크린에 나옴')
    adm.wait_for_selector('[data-testid=act-prize-clear-1]', timeout=10000)
    chk(adm.locator('[data-testid=act-prize-current-clear]').count() == 1, '지금 스크린 칸에도 당첨 취소 버튼')
    adm.click('[data-testid=act-prize-clear-1]')
    adm.wait_for_timeout(500)
    chk(any('취소' in m for m in dialogs), '취소 전 확인 창')
    scr.wait_for_function("()=>!document.body.innerText.includes('축하합니다')", timeout=15000)
    st = api('getState')
    chk(st['prizes'][0].get('number') in (None, ''), '서버에서 1번 경품 번호 지워짐')
    chk(not st.get('lastDraw'), '방금 뽑은 당첨 없음')
    chk('롯데호텔 숙박권' in scr.inner_text('body') and '400' not in scr.inner_text('body'), '스크린이 같은 경품의 추첨 전 화면')
    adm.wait_for_function("()=>!document.querySelector('[data-testid=act-prize-clear-1]')", timeout=10000)
    chk(adm.input_value('[data-testid=prize-num-1]') == '', '관리자 번호 칸 비워짐')
    # 참가자 폰(5초 주기)에서도 지워진 번호가 사라져야 한다
    try:
        ph.wait_for_function("()=>!document.body.innerText.includes('400')", timeout=15000); phone_ok = True
    except Exception: phone_ok = False
    chk(phone_ok, '취소 후: 참가자 폰에도 번호 없음', ph.inner_text('body')[:90])
    scr2.wait_for_function("()=>!document.body.innerText.includes('400')", timeout=15000)
    chk(scr2.locator('[data-testid=screen-congrats]').count() == 0, '취소 후: 스크린 2대 모두 추첨 전으로')
    adm.fill('[data-testid=prize-num-1]', '127'); adm.click('[data-testid=act-prize-set-1]')
    scr.wait_for_function("()=>document.body.innerText.includes('축하합니다') && document.body.innerText.includes('127')", timeout=15000)
    chk(True, '다시 127번 발표 → 축하합니다')
    try:
        ph.wait_for_function("()=>document.body.innerText.includes('127')", timeout=15000); phone2 = True
    except Exception: phone2 = False
    chk(phone2, '재발표: 참가자 폰에도 새 번호 표시')
    # 다른 경품은 영향 없음 + 무작위 뒤 취소
    adm.click('[data-testid=act-prize-draw-2]'); adm.wait_for_selector('[data-testid=act-prize-clear-2]', timeout=10000)
    adm.click('[data-testid=act-prize-clear-2]'); adm.wait_for_function("()=>!document.querySelector('[data-testid=act-prize-clear-2]')", timeout=10000)
    st = api('getState')
    chk(st['prizes'][0]['number'] == '127' and st['prizes'][1].get('number') in (None, ''), '무작위 당첨 취소 · 1번 경품은 그대로')
    # 취소한 번호는 다시 뽑을 수 있어야 한다(뽑힌 번호가 소진되지 않음)
    adm.click('[data-testid=act-prize-draw-2]'); adm.wait_for_selector('[data-testid=act-prize-clear-2]', timeout=10000)
    drawn2 = (api('getState')['prizes'][1] or {}).get('number')
    adm.click('[data-testid=act-prize-clear-2]'); adm.wait_for_function("()=>!document.querySelector('[data-testid=act-prize-clear-2]')", timeout=10000)
    adm.click('[data-testid=act-prize-draw-2]'); adm.wait_for_timeout(1200)
    drawn3 = (api('getState')['prizes'][1] or {}).get('number')
    chk(drawn2 and drawn3, '취소 후 다시 뽑기: 새 번호 배정됨', f'{drawn2} → {drawn3}')
    adm.click('[data-testid=act-prize-clear-2]'); adm.wait_for_timeout(600)
    adm.screenshot(path=os.environ.get('SN_SHOT', '/tmp/opencode/prize_cancel_admin.png'))
    chk(not errs, '화면 오류 없음 ' + str(errs))
    b.close()
print('ERRORS:', fail, '| 결과', ok, '통과 /', fail, '실패')
