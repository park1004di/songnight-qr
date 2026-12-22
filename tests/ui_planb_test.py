# 비상 2안(v19-planb) 핵심 확인 — 화면을 서버(/exec)가 직접 보내는 경우
#   세 화면(스크린·관리자·테이블)이 열리는가 / 투표 1건 / 퀴즈 답 1건 / 화면 전환
#   python3 tools/build-planb-html.py && node tools/planb-local-server.js 8799 &
#   SN_EXEC=http://127.0.0.1:8799/exec python3 tests/ui_planb_test.py
import os, json, urllib.request, sys
from playwright.sync_api import sync_playwright

E = os.environ.get('SN_EXEC', 'http://127.0.0.1:8799/exec')
ok = fail = 0
def chk(c, n, x=''):
    global ok, fail
    if c: ok += 1; print('PASS', n)
    else: fail += 1; print('FAIL', n, x)
def api(a, **kw):
    return json.load(urllib.request.urlopen(E + '?' + urllib.parse.urlencode(dict(action=a, **kw)), timeout=20))
import urllib.parse
def fr(pg):   # 구글처럼 화면은 안쪽 iframe 에 있다
    pg.wait_for_selector('iframe#sandboxFrame')
    return pg.frame_locator('iframe#sandboxFrame')
def wait_in(pg, sel, sub, t=15000):
    f = [x for x in pg.frames if '/userhtml/' in x.url][0]
    try:
        f.wait_for_function("([s,x])=>{const e=document.querySelector(s);return e&&e.textContent.includes(x)}", arg=[sel, sub], timeout=t); return True
    except Exception: return False

chk(api('version').get('version') == 'v19-planb', '서버 버전 v19-planb')
st = api('selftest'); chk(st.get('ok') is True, 'selftest 통과 %s/%s' % (st.get('passed'), st.get('total')), json.dumps([c for c in st.get('checks', []) if not c.get('ok')])[:200])
raw = urllib.request.urlopen(E + '?action=getState').read().decode()
chk(raw.startswith('{'), 'action 있는 호출은 예전처럼 JSON')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    errs = []; req404 = []
    def page(w, h):
        pg = b.new_context(viewport={'width': w, 'height': h}).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('response', lambda r: req404.append(r.url) if r.status == 404 else None)
        pg.on('dialog', lambda d: d.accept('초기화'))
        return pg
    adm = page(900, 1100); scr = page(1920, 1080); ph = page(390, 844)
    # 관리자
    adm.goto(E + '?admin=1'); a = fr(adm)
    a.locator('[data-testid=admin-pin]').fill('1226'); a.locator('[data-testid=admin-login]').click()
    a.locator('[data-testid=admin-root]').wait_for(timeout=15000)
    chk(True, '관리자 화면 열림·PIN 로그인')
    a.locator('summary').first.click(); a.locator('[data-testid=act-seed]').click()
    chk(wait_in(adm, '[data-testid=admin-toast]', '초기화했습니다'), '초기화')
    a.locator('summary').first.click()
    # 스크린
    scr.goto(E + '?screen=auto')
    chk(wait_in(scr, '[data-testid=screen-root]', '송년의 밤'), '스크린 화면 열림(대기)')
    sf = [x for x in scr.frames if '/userhtml/' in x.url][0]
    sf.wait_for_selector('#sWMedia img.wait-poster', timeout=8000)
    chk(sf.evaluate("document.querySelector('#sWMedia img.wait-poster').src.startsWith('data:image/jpeg')"), '스크린 대기 포스터(화면 안에 넣은 그림) 표시')
    # 테이블 (QR 주소: 비밀번호 포함)
    ph.goto(E + '?table=1&pw=1007')
    chk(wait_in(ph, '[data-testid=guest-body]', '준비 중'), '테이블 1 QR 주소로 바로 입장(iframe 안에서도 table·pw 읽힘)')
    chk(1 in (api('getState').get('joinedTables') or []), '서버에 테이블 1 입장 기록')
    # 투표 1건
    a.locator('[data-testid=act-vote-toggle]').click()
    chk(wait_in(scr, '[data-testid=screen-root]', '이제부터 투표를 시작합니다'), '화면 전환: 스크린 투표 화면')
    pf = [x for x in ph.frames if '/userhtml/' in x.url][0]
    pf.wait_for_selector('[data-testid=guest-score-send], [data-testid=guest-vote-send]', timeout=30000)
    if pf.locator('[data-testid=guest-score-send]').count():
        n = pf.locator('[data-testid^=guest-score-team-]').count()
        for t in range(n): pf.click(f'[data-testid=guest-score-{t+1}-8]')
        pf.click('[data-testid=guest-score-send]'); pf.click('[data-testid=guest-score-confirm-send]')
    else:
        pf.click('[data-testid=guest-team-2]'); pf.click('[data-testid=guest-vote-send]')
    chk(wait_in(ph, '[data-testid=guest-body]', '투표 완료'), '투표 1건 완료')
    chk(wait_in(adm, '[data-testid=vote-count]', '1'), '관리자 집계 1표')
    # 퀴즈 답 1건
    a.locator('[data-testid=tab-quiz]').click(); a.locator('[data-testid=quiz-item-3]').click()
    chk(wait_in(scr, '[data-testid=screen-root]', '퀴즈 3'), '화면 전환: 스크린 퀴즈 3')
    pf.wait_for_selector('[data-testid=guest-q-input]', timeout=30000)
    pf.fill('[data-testid=guest-q-input]', '체주팅바데'); pf.click('[data-testid=guest-q-send]')
    chk(wait_in(ph, '[data-testid=guest-body]', '제출 완료'), '퀴즈 답 1건 제출')
    chk(wait_in(adm, '[data-testid=quiz-order]', '1위 1번'), '관리자 제출 순서에 1번')
    # 준비영상(2안에서는 영상 대신 포스터 대체화면)
    a.locator('[data-testid=tab-transit]').click(); a.locator('[data-testid=act-transit]').click()
    chk(wait_in(scr, '[data-testid=screen-root]', '준비중입니다'), '화면 전환: 준비영상(대체 화면)')
    chk(sf.locator('#sVideo').count() == 0 and sf.locator('#sWait').is_visible(), '준비영상 자리에 포스터 대체 화면')
    scr.screenshot(path='/tmp/opencode/planb_screen_transit.png'); ph.screenshot(path='/tmp/opencode/planb_phone.png')
    # 로그아웃이 바깥 주소로 튀지 않는지
    chk(not errs, '화면 오류 없음', str(errs[:3]))
    chk(not req404, '없는 파일 요청 없음', str(req404[:3]))
    b.close()
print('ERRORS:', fail, '| 결과', ok, '통과 /', fail, '실패')
sys.exit(1 if fail else 0)
