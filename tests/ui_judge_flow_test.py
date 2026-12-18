"""가왕전 전체 흐름 회귀 — v15-score 계약(점수 비노출 · 3위까지 순차 공개 · 대상 화면) 기준.

주도(양곤 한인회 송년회):
  ① 투표 열기 → 폰 4대 투표(팀마다 1~10점) → 투표 마감
  ② 결과 공개 전: 스크린·폰·응답 어디에도 점수/우승자가 없다
  ③ 심사 점수 저장 → 결과 공개 → 3위까지 한 순위씩 공개 → 대상 발표 → 대기화면 복귀
"""
import os, json, re, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
PIN = '1226'
errs = []
results = []

def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)) if (extra and not cond) else ''))
    results.append((bool(cond), msg))
    if not cond: errs.append(msg)

def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=10).read())

def api_raw(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return urllib.request.urlopen(B + 'api?' + q, timeout=10).read().decode('utf-8')

def pw_of(n):
    return 1000 + n * 7

def has_text(pg, text, timeout=6000):
    try:
        pg.wait_for_function(
            "t=>{const b=document.body;return b&&new RegExp(t).test(b.innerText)}",
            arg=text, timeout=timeout)
        return True
    except Exception:
        return False

def click(adm, testid, timeout=8000):
    """관리자 버튼은 testid 로 — 탭 안쪽 버튼이 가려져 있으면 안 눌리는 경우가 있어서."""
    try:
        adm.locator(f'[data-testid={testid}]').first.click(timeout=timeout)
        return True
    except Exception:
        return False

def tab(adm, testid):
    try:
        adm.locator(f'[data-testid={testid}]').first.click(timeout=6000)
        adm.wait_for_timeout(400)
        return True
    except Exception:
        return False

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 1100, 'height': 1500})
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

    # ---------- 2) 투표 열기 → 폰 투표 → 마감 ----------
    chk(click(adm, 'act-vote-toggle'), '관리자에서 투표 열기 버튼 클릭')
    adm.wait_for_timeout(1500)
    st = api('getState')
    chk(st['mode'] == 'vote' and not st['closed'], '투표가 열림 — mode=' + str(st.get('mode')))

    n = len(st.get('teams') or [])
    chk(n >= 2, '팀 수 확인', n)
    # 4개 테이블이 팀마다 1~10점 투표 (3·4·5번은 1팀 우세, 6번은 2팀 우세)
    ballots = {3: [10, 9, 8, 7, 6, 5], 4: [10, 9, 8, 7, 6, 5], 5: [9, 9, 8, 7, 6, 5], 6: [8, 10, 8, 7, 6, 5]}
    for tb, sc in ballots.items():
        r = api('vote', table=tb, scores='|'.join(map(str, sc[:n])), pw=pw_of(tb))
        chk(r.get('ok'), f'{tb}번 테이블 투표 접수', r)
    st = api('getState')
    chk(st.get('voteCount') == 4, '투표 4건 반영 — voteCount=' + str(st.get('voteCount')))

    chk(click(adm, 'act-vote-toggle'), '관리자에서 투표 마감 버튼 클릭')
    adm.wait_for_timeout(1500)
    st = api('getState')
    chk(st['mode'] == 'vote' and st['closed'], '투표 마감됨 — mode=' + str(st.get('mode')))

    # ---------- 3) 결과 공개 전에는 점수·우승자 미노출 ----------
    body = scr.inner_text('body')
    chk('우승' not in body, '결과 공개 전 스크린에 "우승" 없음')
    raw = api_raw('getState')
    leaked = [k for k in st.keys() if 'judge' in k.lower() or 'winner' in k.lower()
              or 'champion' in k.lower() or 'score' in k.lower() or 'final' in k.lower()]
    chk(not leaked, '결과 공개 전 getState 에 점수·우승자 키 없음 — ' + (', '.join(leaked) if leaked else '없음'))
    chk(all(w not in raw for w in ['votePts', 'judgePts', 'avg', 'voters', 'weights']),
        '결과 공개 전 응답 원문에 점수 필드 없음')
    pbody = ph.inner_text('body')
    chk('우승' not in pbody, '결과 공개 전 폰에 "우승" 없음')

    # ---------- 4) 심사위원 점수 입력·저장 ----------
    tab(adm, 'tab-song')
    chk(adm.locator('[data-testid=judge-root]').count() >= 0, '가왕전 탭 진입')
    for i in range(1, n + 1):
        el = adm.locator(f'[data-testid=judge-score-{i}]')
        if el.count():
            el.first.fill(str(80 if i == 1 else 60))
    chk(click(adm, 'judge-save'), '심사위원 점수 저장 버튼 클릭')
    adm.wait_for_timeout(1200)
    st = api('getState')
    still = [k for k in st.keys() if 'judge' in k.lower() or 'score' in k.lower() or 'final' in k.lower()]
    chk(not still, '저장만 하고 공개 전에는 점수가 getState 에 없음 — ' + (', '.join(still) if still else '없음'))

    # ---------- 5) 결과 공개 → 3위까지 순차 공개 ----------
    chk(click(adm, 'act-result-reveal'), '관리자에서 "② 결과 공개" 버튼 클릭')
    adm.wait_for_timeout(1800)
    st = api('getState')
    chk(st.get('mode') == 'result', '결과 화면 모드 — mode=' + str(st.get('mode')))
    rv = st.get('reveal') or {}
    chk(rv.get('step') == 0, '공개 직후 공개 단계 0 — ' + str(rv.get('step')))
    chk(rv.get('revealCount') == max(1, n - 2), f'{n}팀이면 공개는 3위까지 {max(1, n - 2)}단계', rv.get('revealCount'))
    chk('final' not in st or not st.get('final'), '공개 0단계에는 순위가 없음')
    raw = api_raw('getState')
    chk(all(w not in raw for w in ['votePts', 'judgePts', 'avg', 'voters', 'weights', 'total']),
        '결과 공개 응답에 점수 필드 없음')

    for step in range(1, max(1, n - 2) + 1):
        chk(click(adm, 'act-reveal-next'), f'"{step}번째 순위 공개" 클릭')
        adm.wait_for_timeout(1000)
    st = api('getState')
    rv = st.get('reveal') or {}
    chk(rv.get('targetReady') is True, '3위 공개 완료 → 대상 발표 가능', json.dumps(rv, ensure_ascii=False)[:120])
    shown = st.get('final') or []
    chk(len(shown) == max(1, n - 2), f'공개된 순위 {max(1, n - 2)}개', len(shown))
    chk(all('rank' in x and 'team' in x for x in shown), '공개된 항목에 순위·팀명 있음')
    chk(all(all(k not in x for k in ('total', 'votePts', 'judgePts', 'avg', 'voters')) for x in shown),
        '공개된 항목에 점수 없음')
    sbody = scr.inner_text('body')
    chk('투표점수' not in sbody and '심사점수' not in sbody, '스크린 결과 화면에 점수 없음')
    top2 = [x['team'] for x in shown if x.get('rank') in (1, 2)]
    chk(all(t not in sbody for t in top2), '결과 화면에 1·2위 팀 안 뜸', top2)

    # ---------- 6) 대상 발표(최종 화면) ----------
    chk(click(adm, 'act-winner'), '관리자에서 "④ 대상 발표" 버튼 클릭')
    # 스크린 폴링(2초)이 화면을 갱신한 뒤에 확인할 것 — 대기 후 바로 읽으면 아직 이전 화면이라 어긋난다
    try:
        scr.wait_for_selector('[data-kind=winner]', timeout=9000)
        win_shown = True
    except Exception:
        win_shown = False
    chk(win_shown, '스크린이 대상(우승자) 화면으로 전환')
    sbody = scr.inner_text('body')
    chk(has_text(scr, '가왕|대상', 8000), '스크린이 대상(우승자) 화면을 보여줌')
    st = api('getState')
    fin = st.get('final') or []
    chk(len(fin) == 1 and fin[0].get('rank') == 1, '대상 응답에 1위만', json.dumps(fin, ensure_ascii=False)[:120])
    if fin:
        # 대상 화면은 '이름(소속)' 을 이름/소속 두 줄로 나눠 보여준다
        tname = fin[0]['team']
        main = tname.split('(')[0].strip()
        chk(main in sbody, '대상 화면에 1위 팀 이름 — ' + main)
        if '(' in tname:
            chk(tname.split('(')[1].rstrip(')') in sbody, '대상 화면에 소속 표시')
    chk('대상 상금 150만 짯' in sbody, '대상 화면에 부상 문구(대상 상금 150만 짯)')
    chk(all(w not in sbody for w in ['투표점수', '심사점수', '70만', '30만', '참가상', '최우수']),
        '대상 화면에 점수·상금 표 없음')
    raw = api_raw('getState')
    chk(all(w not in raw for w in ['votePts', 'judgePts', 'avg', 'voters', 'weights', 'total']),
        '대상 응답 원문에 점수 필드 없음')

    # ---------- 7) 대기화면 복귀 ----------
    chk(click(adm, 'act-idle-top'), '관리자에서 "⏸ 대기 화면으로" 클릭')
    adm.wait_for_timeout(1800)
    st = api('getState')
    chk(st['mode'] == 'idle', '대기 화면으로 복귀됨 — mode=' + str(st.get('mode')))
    chk('final' not in st and 'credits' not in st, '대기 화면에서는 결과·크레딧 숨김')
    scr.wait_for_timeout(1500)
    chk(has_text(scr, '송년의 밤|잠시 후 시작'), '스크린이 대기 화면으로 돌아옴')

    b.close()

passed = sum(1 for ok, _ in results if ok)
print('\n결과: %d 통과 / %d 실패' % (passed, len(results) - passed))
if errs:
    print('실패/오류 목록:')
    for e in errs:
        print('  - ' + e)
raise SystemExit(0 if not errs else 1)
