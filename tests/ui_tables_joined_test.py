# 오늘 쓰는 테이블: QR 입장 테이블 기록(서버 v18) → 관리자 투표 현황이 입장한 테이블 기준, 1~N 직접 지정, 기록 지우기
# 먼저 실행: node tests/mock-server.mjs . 8787 300   (SN_BASE 로 주소 변경)
import os, json, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
def api(a, **kw): return json.load(urllib.request.urlopen(B + 'api?' + urllib.parse.urlencode(dict(action=a, **kw)), timeout=10))
ok = fail = 0
def chk(c, n):
    global ok, fail
    if c: ok += 1; print('PASS', n)
    else: fail += 1; print('FAIL', n)
api('seedDemo', pin='1226'); api('__joinedOld', q='0')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    errs = []
    ctx = b.new_context(viewport={'width': 1200, 'height': 900})
    adm = ctx.new_page(); adm.on('pageerror', lambda e: errs.append(str(e))); adm.on('dialog', lambda d: d.accept())
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=vote-missing] .miss-t', timeout=15000)
    chk(adm.inner_text('[data-testid=joined-count]') == '0', '입장 0곳')
    chk(adm.inner_text('[data-testid=vote-table-count]') == '40' and adm.locator('[data-testid=vote-missing] .miss-t').count() == 40, '입장 기록 없으면 1~40번 기준')
    # 폰 4대가 QR로 입장 (서로 다른 기기)
    for t in (3, 8, 15, 22):
        c2 = b.new_context(viewport={'width': 390, 'height': 844}); ph = c2.new_page(); ph.on('pageerror', lambda e: errs.append(str(e)))
        ph.goto(B + f'?table={t}&pw={1000 + t * 7}'); ph.wait_for_selector('[data-testid=guest-body]', timeout=15000)
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-count]').textContent==='4'", timeout=15000)
    chk('3, 8, 15, 22' in adm.inner_text('[data-testid=joined-list]'), '입장한 번호 목록')
    chk(adm.inner_text('[data-testid=vote-table-count]') == '4', '투표 현황 n / 4')
    chk([x.inner_text() for x in adm.locator('[data-testid=vote-missing] .miss-t').all()] == ['3', '8', '15', '22'], '미투표 목록에 입장한 4곳만')
    api('setMode', pin='1226', mode='vote', open='true')
    nT = len(api('getState')['teams'])
    api('vote', table='8', pw=str(1000 + 8 * 7), scores='|'.join(['5'] * nT))
    api('vote', table='30', pw=str(1000 + 30 * 7), scores='|'.join(['5'] * nT))   # QR 기록 없이 투표만 한 곳도 포함
    adm.wait_for_function("()=>document.querySelector('[data-testid=vote-count]').textContent==='2'", timeout=15000)
    adm.wait_for_function("()=>document.querySelector('[data-testid=vote-table-count]').textContent==='5'", timeout=15000)
    chk([x.inner_text() for x in adm.locator('[data-testid=vote-missing] .miss-t').all()] == ['3', '15', '22'], '투표하면 미투표에서 빠지고, 투표한 곳은 입장으로 포함(2 / 5)')
    # 직접 지정 1~30
    adm.click('[data-testid=admin-tools] summary')
    adm.check('[data-testid=table-basis-count]'); adm.fill('[data-testid=table-count-input]', '30'); adm.click('[data-testid=act-save-table-count]')
    adm.wait_for_timeout(600)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '30' and adm.locator('[data-testid=vote-missing] .miss-t').count() == 28, '1~30번 직접 지정 → n / 30, 미투표 28곳')
    adm.reload(); adm.wait_for_selector('[data-testid=vote-missing] .miss-t', timeout=15000)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '30', '새로고침해도 설정 유지')
    adm.click('[data-testid=admin-tools] summary')
    adm.check('[data-testid=table-basis-joined]'); adm.click('[data-testid=act-save-table-count]'); adm.wait_for_timeout(600)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '5', '입장 기준으로 되돌림')
    adm.click('[data-testid=act-clear-joined]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-count]').textContent==='0'", timeout=15000)
    chk(adm.locator('[data-testid=vote-missing] .miss-t').count() == 40 - 2 or adm.inner_text('[data-testid=vote-table-count]') in ('40', '30'), '기록 지우기 → 입장 0곳, 다시 번호 기준')
    # 옛 서버(v17): 안내만, 1~N 기준
    api('__joinedOld', q='1')
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-list]').textContent.includes('v18')", timeout=15000)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '30', '옛 서버면 1~N 기준으로 자동 전환')
    api('__joinedOld', q='0')
    chk(not errs, '화면 오류 없음 ' + str(errs[:3]))
    adm.locator('[data-testid=vote-status]').scroll_into_view_if_needed(); adm.screenshot(path=os.environ.get('SN_SHOT', '/tmp/opencode/tables_joined.png'))
    b.close()
print('ERRORS:', fail, '| 결과', ok, '통과 /', fail, '실패')
