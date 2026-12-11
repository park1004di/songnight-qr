# ============================================================
#  가왕전 결과 발표 흐름 E2E (v13-judge)
# ------------------------------------------------------------
#  실백엔드(tools/apps-script-backend-server.js → docs/apps-script-backend.js)
#  + 실제 app.js 로 한 바퀴를 통째로 확인한다:
#    대기 → 투표 열기 → 투표 마감 → 심사위원 점수 입력 → 비중(%) 입력
#    → 결과 공개 → 우승자 전체화면 → 대기화면 복귀
#
#  ★ 반드시 확인해야 하는 것 2가지:
#    ① 결과 공개 전에는 스크린·참석자 폰 어디에도 점수·우승자가 나오지 않는다
#    ② 50:50 합산(가중치 %)이 숫자로 맞게 계산된다 (존재만 확인하지 않는다)
#
#  먼저 실행: node tools/apps-script-backend-server.js . 8795
#  환경변수: SN_BASE=다른 주소
# ============================================================
import os, json, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8795/')
PIN = '1226'
errs = []
results = []


def chk(cond, msg):
    results.append((bool(cond), msg))
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond:
        errs.append(msg)


def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=10).read())


def pw_of(n):
    return 1000 + n * 7


def find_by_text(pg, tags, text, timeout=8000):
    """testid 를 몰라도 되도록: data-testid 또는 화면에 보이는 글자로 요소를 찾는다.
    Kl과장 구현의 testid 명칭 차이에 흔들리지 않게 하는 것이 목적."""
    import re
    deadline = timeout
    step = 250
    while deadline > 0:
        for tag in tags:
            for sel in (f'[data-testid="{text}"]', f'[data-testid*="{text}"]'):
                el = pg.query_selector(sel)
                if el:
                    return el
            # 글자 match
            for el in pg.query_selector_all(tag):
                try:
                    txt = (el.inner_text() or '').strip()
                except Exception:
                    txt = ''
                if re.search(text, txt):
                    return el
        pg.wait_for_timeout(step)
        deadline -= step
    return None


def click_text(pg, tags, text, timeout=8000):
    el = find_by_text(pg, tags, text, timeout)
    if not el:
        return False
    try:
        el.click(timeout=4000)
        return True
    except Exception:
        try:
            el.click(force=True, timeout=2000)
            return True
        except Exception:
            return False


def has_text(pg, text, timeout=6000):
    import re
    try:
        pg.wait_for_function(
            "t=>{const b=document.body;return b&&new RegExp(t).test(b.innerText)}",
            arg=text, timeout=timeout)
        return True
    except Exception:
        return False


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 900, 'height': 1200})
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    ph = b.new_page(viewport={'width': 390, 'height': 844})
    for pg, n in ((adm, 'admin'), (scr, 'screen'), (ph, 'phone')):
        pg.on('pageerror', lambda e, n=n: errs.append(n + ' js: ' + str(e)))

    # ---------- 준비 ----------
    chk(api('seedDemo', pin=PIN)['ok'], 'seedDemo (실백엔드 초기화)')
    adm.goto(B + '?admin=1')
    adm.fill('[data-testid=admin-pin]', PIN)
    adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]', timeout=15000)
    scr.goto(B + '?screen=auto')
    ph.goto(B + '?table=3&pw=%d' % pw_of(3))
    ph.wait_for_selector('[data-testid=guest-body]', timeout=15000)

    # ---------- 1) 대기 화면 ----------
    st = api('getState')
    chk(st['mode'] == 'idle', '시작 상태가 대기(idle) — mode=' + str(st.get('mode')))
    chk(has_text(scr, '송년의 밤|잠시 후 시작'), '스크린이 대기 화면을 보여줌')

    # ---------- 2) 투표 열기 → 마감 ----------
    chk(click_text(adm, ['button'], '투표 열기', 6000), '관리자에서 투표 열기 버튼 클릭')
    st = api('getState')
    chk(st['mode'] == 'vote' and not st['closed'], '투표가 열림 — mode=' + str(st.get('mode')))

    # 폰 3대 투표 (1번=3표, 2번=1표)
    for tb, team in ((3, 0), (4, 0), (5, 0), (6, 1)):
        api('vote', table=tb, team=team, pw=pw_of(tb))
    st = api('getState')
    chk(st.get('voteCount') == 4, '투표 4건 반영 — voteCount=' + str(st.get('voteCount')))

    chk(click_text(adm, ['button'], '투표 마감', 6000), '관리자에서 투표 마감 버튼 클릭')
    st = api('getState')
    chk(st['mode'] == 'vote' and st['closed'], '투표 마감됨 — mode=' + str(st.get('mode')))

    # ---------- 3) 결과 공개 전에는 점수·우승자 미노출 ----------
    body = scr.inner_text()
    chk('우승' not in body, '결과 공개 전 스크린에 "우승" 없음')
    st = api('getState')
    leaked = [k for k in st.keys() if 'judge' in k.lower() or 'winner' in k.lower()
              or 'champion' in k.lower() or 'score' in k.lower()]
    chk(not leaked, '결과 공개 전 getState 에 점수·우승자 키 없음 — ' + (', '.join(leaked) if leaked else '없음'))
    pbody = ph.inner_text()
    chk('우승' not in pbody, '결과 공개 전 폰에 "우승" 없음')

    # ---------- 4) 심사위원 점수 입력 ----------
    judge_tab = find_by_text(adm, ['button'], '결과', 4000)
    if judge_tab:
        try:
            judge_tab.click()
            adm.wait_for_timeout(400)
        except Exception:
            pass
    # 팀별 점수 입력칸 찾기 (숫자 input)
    inputs = adm.query_selector_all('input[type=number]')
    chk(len(inputs) >= 5, '관리자에 팀별 점수 입력칸 있음 — %d개' % len(inputs))
    # 비중(%) 입력칸
    pct_inputs = [i for i in adm.query_selector_all('input')
                  if '%' in (i.get_attribute('placeholder') or '') or
                     'weight' in (i.get_attribute('name') or '').lower() or
                     'weight' in (i.get_attribute('data-testid') or '').lower()]
    chk(len(pct_inputs) >= 1, '관리자에 비중(%) 입력칸 있음 — %d개' % len(pct_inputs))

    if len(inputs) >= 5:
        vals = [80, 100, 0, 0, 0]   # 1위팀 심사 80, 2위팀 심사 100
        for el, v in zip(inputs[:5], vals):
            el.fill(str(v))
        adm.wait_for_timeout(200)
        saved = click_text(adm, ['button'], '저장', 8000)
        chk(saved, '심사위원 점수 저장 버튼 클릭')
        adm.wait_for_timeout(1200)
        st = api('getState')
        still = [k for k in st.keys() if 'judge' in k.lower() or 'score' in k.lower()]
        chk(not still, '저장만 하고 공개 전에는 점수가 getState 에 없음 — ' + (', '.join(still) if still else '없음'))

    # ---------- 5) 결과 공개 ----------
    opened = click_text(adm, ['button'], '결과 공개', 8000)
    chk(opened, '관리자에서 "결과 공개" 버튼 클릭')
    adm.wait_for_timeout(1800)
    st = api('getState')
    w = st.get('winner') or st.get('champion') or (st.get('result') or {}).get('winner')
    chk(w is not None and w != '', '결과 공개 후 getState 에 우승자 있음 — ' + json.dumps(w, ensure_ascii=False)[:120])

    # 합산 수치 검증 (득표 3:1 · 심사 80:100 · 50:50 → 팀1 90점, 팀2 66.67점)
    rows = st.get('results') or (st.get('result') or {}).get('rows') or st.get('scores') or st.get('finalScores')
    if isinstance(rows, list) and rows:
        def total_of(row, idx):
            t = row.get('total', row.get('score', row.get('finalScore', row.get('sum'))))
            try:
                return float(t)
            except Exception:
                return None
        t1 = total_of(rows[0], 0)
        t2 = total_of(rows[1], 1)
        chk(t1 is not None and abs(t1 - 90.0) < 1.0,
            '1위 팀 총점 = 투표50 + 심사40 = 90 (실측 %s)' % t1)
        chk(t2 is not None and abs(t2 - 66.7) < 1.0,
            '2위 팀 총점 = 투표16.7 + 심사50 = 66.7 (실측 %s)' % t2)
        chk(t1 is not None and t2 is not None and t1 > t2, '득표 3표 팀이 최종 1위')
    else:
        chk(False, '결과 행(팀별 점수)을 getState 에서 찾지 못함 — keys=' + json.dumps(list(st.keys()), ensure_ascii=False)[:200])

    # 스크린에 결과가 보여야 함
    chk(has_text(scr, '결과|우승|1위|팀', 10000), '스크린에 결과 화면 내용 표시')

    # ---------- 6) 우승자 전체화면 ----------
    win_clicked = click_text(adm, ['button'], '우승자', 8000)
    chk(win_clicked, '관리자에서 "우승자" 화면 버튼 클릭')
    scr.wait_for_timeout(2500)
    sbody = scr.inner_text()
    chk('우승' in sbody, '스크린이 우승자 화면을 보여줌')
    chk('대한항공' in sbody or '상품권' in sbody or '항공권' in sbody,
        '우승자 화면에 대한항공 왕복 상품권 문구가 있음')
    # 우승자 이름·곡명
    teams = st.get('teams') or []
    t1name = teams[0]['name'] if len(teams) > 0 else ''
    t1song = teams[0].get('song', '') if len(teams) > 0 else ''
    if t1name:
        chk(t1name in sbody, '우승자 이름 표시 — ' + t1name)
    if t1song:
        chk(t1song in sbody, '우승자 곡명 표시 — ' + t1song)

    # ---------- 7) 대기화면 복귀 ----------
    back = click_text(adm, ['button'], '대기', 8000)
    chk(back, '관리자에서 "대기 화면" 버튼 클릭')
    adm.wait_for_timeout(2000)
    st = api('getState')
    chk(st['mode'] == 'idle', '대기 화면으로 복귀됨 — mode=' + str(st.get('mode')))
    scr.wait_for_timeout(2000)
    chk(has_text(scr, '송년의 밤|잠시 후 시작'), '스크린이 대기 화면으로 돌아옴')

    b.close()

passed = sum(1 for ok, _ in results if ok)
print('\n결과: %d 통과 / %d 실패' % (passed, len(results) - passed))
if errs:
    print('실패/오류 목록:')
    for e in errs:
        print('  - ' + e)
raise SystemExit(0 if not errs else 1)
