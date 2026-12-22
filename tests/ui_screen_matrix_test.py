"""화면 3대 × 전체 모드 표시 점검.

  스크린 3대를 동시에 띄워, 행사에서 쓰는 모든 화면 종류가
  · 3대 모두 제대로 송출되는지
  · 1920×1080 안에 들어가는지(가로·세로 넘침 0)
  · JS 오류가 없는지
  를 모드별로 확인한다.

  모드: 대기 / 가왕전 메인 / 투표 / 퀴즈(문제) / 정답 공개 / 결과(순차 공개) / 대상(우승자)
       pzriz(INVITED)…qz: PRIZES / PRIZES(추첨) / PRIZES(모아보기) / 마감(크레딧) / 준비영상

  python3 tests/ui_screen_matrix_test.py   (SN_BASE 로 모의 서버 주소 지정)
"""
import os, json, time, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
PIN = '1226'
errs, results = [], []

def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)) if (extra and not cond) else ''))
    results.append((bool(cond), msg))
    if not cond: errs.append(msg)

def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=15).read())

def wait_state(fn, timeout=8):
    end = time.time() + timeout
    while time.time() < end:
        if fn(api('getState')): return True
        time.sleep(250)
    return False

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 1280, 'height': 1700})
    screens = [b.new_page(viewport={'width': 1920, 'height': 1080}) for _ in range(3)]
    js_errors, net_errors = [], []
    for i, pg in enumerate(screens):
        pg.on('pageerror', lambda e, i=i: js_errors.append(f'screen{i+1}: {e}'))
        pg.on('response', lambda r, i=i: net_errors.append(f'screen{i+1}: {r.status} {r.url[-40:]}') if r.status >= 400 else None)
    adm.on('dialog', lambda d: d.accept())

    api('seedDemo', pin=PIN)
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', PIN); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]', timeout=15000)
    for s in screens:
        s.goto(B + '?screen=auto')
    adm.wait_for_timeout(1500)

    # 준비물
    api('setGuests', pin=PIN, d=json.dumps({'pin': PIN, 'guests': [
        {'group': '한글학교', 'song': '곡A'}, {'group': '한글학교', 'song': '곡B'},
        {'group': '양곤 한인교회 성가대', 'song': '고요한 밤 거룩한 밤'}]}))
    api('setPrizes', pin=PIN, d=json.dumps({'pin': PIN, 'prizes': [
        {'name': '1등 — 롯데호텔 숙박권', 'number': None}, {'name': '2등 — 대한항공 왕복', 'number': None},
        {'name': '3등 — 커피 쿠폰', 'number': None}]}))
    api('setTickets', pin=PIN, d=json.dumps({'pin': PIN, 'tickets': [str(i) for i in range(1, 101)]}))
    adm.wait_for_timeout(1200)

    def check_mode(label, want_kind, needle=None, expect_rows=None):
        """3대 화면이 원하는 화면으로 바뀌고, 넘침 없이, 내용이 채워졌는지"""
        ok_kind = True
        for s in screens:
            try:
                s.wait_for_selector(f'[data-kind={want_kind}]', timeout=9000)
            except Exception:
                ok_kind = False
        chk(ok_kind, f'{label}: 화면 3대 모두 {want_kind}')
        if not ok_kind: return
        ov = [s.evaluate("()=>{const d=document.documentElement;return {x:d.scrollWidth-d.clientWidth,y:d.scrollHeight-d.clientHeight};}") for s in screens]
        chk(all(o['x'] <= 0 for o in ov), f'{label}: 가로 넘침 0', [o['x'] for o in ov])
        chk(all(o['y'] <= 2 for o in ov), f'{label}: 세로 넘침 0', [o['y'] for o in ov])
        texts = [s.inner_text('[data-testid=screen-root]') for s in screens]
        # 준비영상 화면은 가운데 문구만 있어 짧다 — 내용이 있는지(빈 화면 아닌지)만 본다
        chk(all(len(t.strip()) >= 5 for t in texts), f'{label}: 화면에 내용 표시', [len(t.strip()) for t in texts])
        if needle:
            chk(all(needle in t for t in texts), f'{label}: "{needle}" 표시', texts[0][:100])
        if expect_rows is not None:
            chk(all(s.locator('[data-testid=final-row]').count() == expect_rows for s in screens),
                f'{label}: 순위 {expect_rows}줄', [s.locator('[data-testid=final-row]').count() for s in screens])

    # ① 대기
    api('setMode', pin=PIN, mode='idle', open='false'); adm.wait_for_timeout(1500)
    check_mode('대기', 'idle', '한인회 송년의 밤')
    # ② 가왕전 메인
    api('setMode', pin=PIN, mode='songmain', open='false'); adm.wait_for_timeout(1500)
    check_mode('가왕전 메인', 'songmain')
    # ③ 투표
    api('setMode', pin=PIN, mode='vote', open='true'); adm.wait_for_timeout(1500)
    check_mode('투표', 'vote')
    api('setMode', pin=PIN, mode='vote', open='false'); adm.wait_for_timeout(1200)
    # ④ 퀴즈(문제)
    api('askQuestion', qid='q1', pin=PIN); api('setMode', pin=PIN, mode='quiz', open='true')
    adm.wait_for_timeout(1500)
    check_mode('퀴즈(문제)', 'quiz')
    # ⑤ 정답 공개(답안 카드)
    api('quizAnswer', table=7, qid='q1', answer=3, pw=1049)
    api('setMode', pin=PIN, mode='quiz', open='false'); adm.wait_for_timeout(2200)
    check_mode('정답 공개', 'quiz')
    chk(all(s.locator('[data-testid=screen-answers] .a-card').count() >= 1 for s in screens), '정답 공개: 답안 카드 표시')
    # ⑥ 결과(순차 공개) — 0줄 → 전부
    adm.click('[data-testid=tab-song]'); adm.wait_for_timeout(500)
    nt = len(api('getState').get('teams') or [])
    for i in range(1, nt + 1):
        el = adm.locator(f'[data-testid=judge-score-{i}]')
        if el.count(): el.first.fill(str(60 + i * 5))
    adm.click('[data-testid=judge-save]'); adm.wait_for_timeout(1200)
    adm.click('[data-testid=act-result-reveal]'); adm.wait_for_timeout(2000)
    check_mode('결과 공개(0단계)', 'result', expect_rows=0)
    rc = (api('getState').get('reveal') or {}).get('revealCount', 0)
    for i in range(rc):
        adm.click('[data-testid=act-reveal-next]')
        for s in screens:
            try:
                s.wait_for_function("n=>document.querySelectorAll('[data-testid=final-row]').length===n", arg=i + 1, timeout=9000)
            except Exception: pass
    check_mode('결과 공개(전체)', 'result', expect_rows=rc)
    # ⑦ 대상(우승자)
    adm.click('[data-testid=act-winner]'); adm.wait_for_timeout(2500)
    check_mode('대상(우승자)', 'winner')
    # ⑧ 초청 공연
    api('setMode', pin=PIN, mode='guests', open='true'); adm.wait_for_timeout(2000)
    check_mode('초청 공연', 'guests', '한글학교')
    # ⑨ 행운권(추첨 화면)
    adm.click('[data-testid=tab-event]'); adm.wait_for_timeout(600)
    adm.click('[data-testid=act-prize-show-1]'); adm.wait_for_timeout(2200)
    check_mode('행운권(추첨)', 'prizes', '경품')
    # ⑩ 행운권(축하)
    adm.wait_for_selector('[data-testid=prize-current-num]', timeout=10000)
    adm.fill('[data-testid=prize-current-num]', '127')
    adm.click('[data-testid=act-prize-announce]'); adm.wait_for_timeout(2500)
    check_mode('행운권(축하)', 'prizes', '축하합니다')
    chk(all(s.locator('[data-testid=screen-congrats]').count() == 1 for s in screens), '행운권: 축하 화면 표시')
    # ⑪ 행운권(모아보기)
    adm.click('[data-testid=act-prize-board]')
    for s in screens:
        try:
            s.wait_for_function("()=>document.querySelectorAll('[data-testid=screen-board-row]').length>0", timeout=12000)
        except Exception: pass
    adm.wait_for_timeout(1200)
    check_mode('행운권(모아보기)', 'prizes')
    chk(all(s.locator('[data-testid=screen-board-row]').count() > 0 for s in screens), '행운권: 당첨 목록 표시')
    # ⑫ 마감(후원 크레딧)
    api('setMode', pin=PIN, mode='credits', open='false'); adm.wait_for_timeout(2200)
    check_mode('마무리(크레딧)', 'credits', '함께해주시는')
    # ⑬ 준비영상
    api('setMode', pin=PIN, mode='transit', open='true'); adm.wait_for_timeout(2200)
    check_mode('준비영상', 'transit', '준비중입니다')
    chk(all('잠시만 기다려주십시오' in s.inner_text('[data-testid=screen-root]') for s in screens),
        '준비영상: "잠시만 기다려주십시오" 표시')
    chk(all(s.locator('[data-testid=screen-transit-msg]').count() == 1 for s in screens),
        '준비영상: 가운데 문구 한 개 표시')
    # 문구가 화면 정중앙에 있는지 (1920x1080 기준 좌우·상하 중앙에서 12% 이내)
    ctr = [s.evaluate("()=>{const e=document.querySelector('[data-testid=screen-transit-msg]');if(!e)return null;const r=e.getBoundingClientRect();return {dx:Math.abs((r.left+r.right)/2-innerWidth/2),dy:Math.abs((r.top+r.bottom)/2-innerHeight/2)};}") for s in screens]
    chk(all(c and c['dx'] < 1920*0.12 and c['dy'] < 1080*0.12 for c in ctr),
        '준비영상: 문구가 화면 중앙', ctr)
    chk(all('한인회 송년의 밤' in s.inner_text('[data-testid=screen-root]') for s in screens),
        '준비영상: 행사 제목 표시')
    # 배경 영상(assets/transit-video.mp4)이 실제로 재생되는지
    for s in screens:
        try:
            s.wait_for_function("()=>{const v=document.getElementById('sVideo');return !!v && v.videoWidth>0 && !v.paused;}", timeout=15000)
        except Exception:
            pass
    vid = [s.evaluate("()=>{const v=document.getElementById('sVideo');return v?{w:v.videoWidth,rs:v.readyState,paused:v.paused}:null}") for s in screens]
    chk(all(v and v['w'] > 0 and not v['paused'] for v in vid),
        '준비영상: 배경 영상 재생', vid)
    # ⑭ 대기 복귀
    api('setMode', pin=PIN, mode='idle', open='false'); adm.wait_for_timeout(1800)
    check_mode('대기 복귀', 'idle', '한인회 송년의 밤')

    b.close()

passed = sum(1 for okk, _ in results if okk)
print('\n===== 결과 =====')
print('점검 항목: %d 통과 / %d 실패' % (passed, len(results) - passed))
print('JS 오류: %d건' % len(js_errors))
for e in js_errors[:6]: print('  - ' + e[:160])
print('네트워크 오류(4xx/5xx): %d건' % len(net_errors))
for e in net_errors[:6]: print('  - ' + e[:160])
if errs:
    print('실패 항목:')
    for e in errs: print('  - ' + str(e)[:160])
raise SystemExit(0 if (not errs and not js_errors) else 1)
