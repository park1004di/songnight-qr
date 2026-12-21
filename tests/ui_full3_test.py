"""화면 3대 전체 흐름 점검 — 모든 기능 송출 확인 + 오류 스윕.

  · 스크린 3대를 동시에 띄우고, 각 단계에서 '세 화면이 같은 내용을 제대로 보여주는지' 를 본다
  · 대기 → 가왕전 투표 → 퀴즈 → 결과 공개(순차) → 대상 발표 → 초청 공연 → 행운권 추첨 → 마무리 크레딧 → 대기 복귀
  · JS 오류 · 콘솔 오류 · 4xx/5xx 응답 · 실패한 요청 을 전부 모아 마지막에 보고

  python3 tests/ui_full3_test.py   (SN_BASE 로 모의 서버 주소 지정)
"""
import os, json, re, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
PIN = '1226'
errs, results, js_errors, net_errors, console_errors = [], [], [], [], []

def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)) if (extra and not cond) else ''))
    results.append((bool(cond), msg))
    if not cond: errs.append(msg)

def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=15).read())

def pw_of(n): return 1000 + n * 7

def wire(page, name):
    """JS 오류 · 콘솔 오류 · 실패한 네트워크 요청을 모은다"""
    page.on('pageerror', lambda e: js_errors.append(f'{name}: {e}'))
    page.on('console', lambda m: console_errors.append(f'{name}: {m.text}') if m.type == 'error' else None)
    page.on('response', lambda r: net_errors.append(f'{name}: {r.status} {r.url[:110]}') if r.status >= 400 else None)
    page.on('requestfailed', lambda r: net_errors.append(f'{name}: 실패 {r.url[:110]} — {r.failure}'))

def kinds(pages, want, timeout=9000):
    """모든 화면이 원하는 종류로 바뀌었는지"""
    for p in pages:
        try:
            p.wait_for_selector(f'[data-kind={want}]', timeout=timeout)
        except Exception:
            return False
    return True

def texts(pages):
    return [p.inner_text('[data-testid=screen-root]') for p in pages]

def all_have(pages, needle):
    return all(needle in t for t in texts(pages))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 1280, 'height': 1700})
    s1 = b.new_page(viewport={'width': 1920, 'height': 1080})
    s2 = b.new_page(viewport={'width': 1920, 'height': 1080})
    s3 = b.new_page(viewport={'width': 1920, 'height': 1080})
    ph = b.new_page(viewport={'width': 390, 'height': 844})
    for pg, n in ((adm, 'admin'), (s1, 'screen1'), (s2, 'screen2'), (s3, 'screen3'), (ph, 'phone')):
        wire(pg, n)
    adm.on('dialog', lambda d: d.accept())   # 확인창(빈 팀 등)은 자동으로 승인
    screens = [s1, s2, s3]

    # ---------- 준비 ----------
    api('seedDemo', pin=PIN)
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', PIN); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]', timeout=15000)
    for s in screens:
        s.goto(B + '?screen=auto')
    ph.goto(B + '?table=7&pw=%d' % pw_of(7)); ph.wait_for_selector('[data-testid=guest-body]', timeout=15000)
    adm.wait_for_timeout(1500)

    # ---------- 1. 대기 화면 ----------
    chk(kinds(screens, 'idle'), '대기: 화면 3대 모두 대기 화면')
    chk(all_have(screens, '송년의 밤') or all_have(screens, '잠시 후'), '대기: 안내 문구 표시')

    # ---------- 2. 가왕전 투표 ----------
    adm.click('[data-testid=tab-song]'); adm.wait_for_timeout(400)
    adm.click('[data-testid=act-vote-toggle]'); adm.wait_for_timeout(1200)
    chk(kinds(screens, 'vote'), '투표: 화면 3대 모두 투표 화면')
    chk(all_have(screens, '1~10') or all_have(screens, '10점'), '투표: 채점 안내 표시')
    # 폰으로 실제 투표(6팀 1~10점)
    try:
        ph.wait_for_selector('[data-testid=guest-score-1-9]', timeout=20000)
        nt = ph.locator('[data-testid^=guest-score-team-]').count()
        for t in range(nt):
            ph.click(f'[data-testid=guest-score-{t+1}-{[9, 8, 7, 6, 5, 4][t % 6]}]')
        ph.click('[data-testid=guest-score-send]'); ph.click('[data-testid=guest-score-confirm-send]')
        ph.wait_for_timeout(900)
        chk('제출' in ph.inner_text('body') or '완료' in ph.inner_text('body'), '투표: 폰에서 제출 완료')
    except Exception as e:
        errs.append('폰 투표: %s' % e); print('FAIL 폰 투표 — %s' % e)
    st = api('getState')
    chk(st.get('voteCount', 0) >= 1, '투표: 서버에 표 반영', st.get('voteCount'))
    adm.click('[data-testid=act-vote-toggle]'); adm.wait_for_timeout(1200)
    chk(kinds(screens, 'vote'), '마감: 화면 3대 모두 투표(마감) 화면')

    # ---------- 3. 퀴즈 ----------
    adm.click('[data-testid=tab-quiz]'); adm.wait_for_timeout(500)
    adm.click('[data-testid=quiz-item-1]'); adm.wait_for_timeout(1000)
    chk(kinds(screens, 'quiz'), '퀴즈: 화면 3대 모두 문제 화면')
    try:
        ph.wait_for_selector('[data-testid=guest-opt-1]', timeout=15000)
        ph.click('[data-testid=guest-opt-1]'); ph.click('[data-testid=guest-q-send]')
        ph.wait_for_timeout(700)
    except Exception as e:
        errs.append('폰 답안: %s' % e)
    adm.click('[data-testid=act-reveal]'); adm.wait_for_timeout(1500)
    chk(kinds(screens, 'quiz'), '정답 공개: 화면 3대 모두 정답 화면')
    adm.wait_for_timeout(2500)
    chk(all(s.locator('[data-testid=screen-answers] .a-card').count() >= 1 for s in screens), '정답 공개: 답안 카드가 화면 3대에 표시')

    # ---------- 4. 결과 공개(순차) → 대상 발표 ----------
    adm.click('[data-testid=tab-song]'); adm.wait_for_timeout(500)
    nt = len(api('getState').get('teams') or [])
    for i in range(1, nt + 1):
        el = adm.locator(f'[data-testid=judge-score-{i}]')
        if el.count():
            el.first.fill(str(60 + i * 5))
    adm.click('[data-testid=judge-save]'); adm.wait_for_timeout(1200)
    adm.click('[data-testid=act-result-reveal]'); adm.wait_for_timeout(2000)
    chk(kinds(screens, 'result'), '결과 공개: 화면 3대 모두 결과 화면')
    chk(all(s.locator('[data-testid=final-row]').count() == 0 for s in screens), '결과 공개 직후: 화면 3대 모두 순위 0행')
    st = api('getState')
    rc = (st.get('reveal') or {}).get('revealCount', 0)
    for i in range(rc):
        adm.click('[data-testid=act-reveal-next]')
        # 스크린 폴링(2초)이 반영될 때까지 기다린다 — 화면 3대가 모두 해당 개수가 되어야 다음 단계로
        for sc in screens:
            try:
                sc.wait_for_function("n=>document.querySelectorAll('[data-testid=final-row]').length===n", arg=i + 1, timeout=9000)
            except Exception:
                pass
    chk(all(s.locator('[data-testid=final-row]').count() == rc for s in screens), '순차 공개: 화면 3대 모두 %d개 순위 표시' % rc)
    chk(all('투표점수' not in t and '심사점수' not in t for t in texts(screens)), '결과 화면: 점수 없음')
    adm.click('[data-testid=act-winner]'); adm.wait_for_timeout(2500)
    chk(kinds(screens, 'winner'), '대상 발표: 화면 3대 모두 대상(우승자) 화면')
    st = api('getState')
    fin = st.get('final') or []
    if fin:
        nm = fin[0]['team'].split('(')[0].strip()
        chk(all_have(screens, nm), '대상 화면: 1위 팀 이름 표시(%s)' % nm)
        others = [str(t.get('name', '')).split('(')[0].strip() for t in (st.get('teams') or []) if t.get('name') != fin[0]['team']]
        chk(all(all(o not in t for o in others) for t in texts(screens)), '대상 화면: 2위 이름 없음')

    # ---------- 5. 초청 공연 ----------
    adm.click('[data-testid=tab-event]'); adm.wait_for_timeout(600)
    try:
        adm.wait_for_selector('[data-testid=guest-row-3]', timeout=8000)
        chk(adm.locator('#gRows .g-row').count() == 3, '초청공연: 관리자에 기본 3줄')
        rows = [('한글학교', '곡A'), ('한글학교', '곡B'), ('양곤 한인교회 성가대', '고요한 밤 거룩한 밤')]
        for i, (g, s) in enumerate(rows, 1):
            adm.fill(f'[data-testid=guest-group-{i}]', g); adm.fill(f'[data-testid=guest-song-{i}]', s)
        adm.click('[data-testid=act-guest-save]')
        adm.wait_for_selector('[data-testid=guest-msg]:has-text("저장했습니다")', timeout=8000)
        chk(True, '초청공연: 저장 완료')
    except Exception as e:
        errs.append('초청공연 저장: %s' % e); print('FAIL 초정공연 저장 — %s' % e)
    api('setMode', pin=PIN, mode='guests', open='true'); adm.wait_for_timeout(1500)
    chk(kinds(screens, 'guests'), '초청공연: 화면 3대 모두 초청공연 화면')
    chk(all_have(screens, '한글학교'), '초청공연: 단체 이름 표시')
    chk(all_have(screens, '곡A'), '초청공연: 곡 표시')
    chk(all_have(screens, '곡B'), '초청공연: 같은 단체 다른 곡도 표시')

    # ---------- 6. 행운권 추첨 ----------
    adm.click('[data-testid=tab-event]'); adm.wait_for_timeout(400)
    try:
        adm.wait_for_selector('[data-testid=prize-text]', timeout=8000)
        txt = '\n'.join(f'{i+1}. 경품 {i+1}' for i in range(25))
        adm.fill('[data-testid=prize-text]', txt)
        adm.click('[data-testid=act-prize-save]')
        adm.wait_for_selector('[data-testid=prize-msg]:has-text("25")', timeout=8000)
        chk(len(api('getState').get('prizes') or []) == 25, '행운권: 경품 25개 저장')
        adm.fill('[data-testid=ticket-from]', '1'); adm.fill('[data-testid=ticket-to]', '100')
        adm.click('[data-testid=act-ticket-save]')
        adm.wait_for_selector('[data-testid=prize-msg]:has-text("100")', timeout=8000)
        chk(len(api('getState').get('tickets') or []) == 100, '행운권: 번호 1~100 저장')
    except Exception as e:
        errs.append('행운권 저장: %s' % e); print('FAIL 행운권 저장 — %s' % e)
    # 경품 띄우기(화면 모드 전환)
    try:
        adm.click('[data-testid=act-prize-show-1]'); adm.wait_for_timeout(2200)
        chk(kinds(screens, 'prizes'), '행운권: 화면 3대 모두 행운권 화면')
        chk(all_have(screens, '경품 1'), '행운권: 경품명 표시')
        chk(all(s.locator('[data-testid=screen-congrats]').count() == 0 for s in screens), '발표 전: 축하 화면 없음')
    except Exception as e:
        errs.append('행운권 화면: %s' % e); print('FAIL 행운권 화면 — %s' % e)
    # 번호 발표 → 축하 화면
    try:
        adm.wait_for_selector('[data-testid=prize-current-num]', timeout=10000)
        adm.fill('[data-testid=prize-current-num]', '127')
        adm.click('[data-testid=act-prize-announce]'); adm.wait_for_timeout(2500)
        chk(kinds(screens, 'prizes'), '당첨 발표 후: 화면 3대 모두 행운권 화면 유지')
        chk(all(s.locator('[data-testid=screen-congrats]').count() == 1 for s in screens), '당첨 발표: 축하 화면 표시')
        chk(all_have(screens, '축하합니다'), '당첨 발표: 축하합니다! 표시')
        chk(all_have(screens, '127'), '당첨 발표: 당첨번호 표시')
        chk(all_have(screens, '경품 1'), '당첨 발표: 경품명 표시')
        chk((api('getState').get('prizes') or [{}])[0].get('number') == '127', '당첨 발표: 서버에 127 저장')
        chk((api('getState').get('lastDraw') or {}).get('number') == '127', '당첨 발표: lastDraw 갱신')
    except Exception as e:
        errs.append('당첨 발표: %s' % e); print('FAIL 당첨 발표 — %s' % e)
    # 모아보기 + 쪽 넘김
    try:
        adm.click('[data-testid=act-prize-board]')
        # 스크린 폴링(2초)이 반영될 때까지 기다린다
        for sc in screens:
            try:
                sc.wait_for_function("()=>document.querySelectorAll('[data-testid=screen-board-row]').length>0", timeout=12000)
            except Exception:
                pass
        chk(kinds(screens, 'prizes'), '모아보기: 화면 3대 모두 행운권 화면')
        chk(all(s.locator('[data-testid=screen-board-row]').count() > 0 for s in screens), '모아보기: 당첨 목록 행 표시')
        t = texts(screens)[0]
        chk(re.search(r'\d+\s*/\s*\d+\s*페이지', t) is not None, '모아보기: 쪽 표시(2 / 3 페이지)', t[-140:])
    except Exception as e:
        errs.append('모아보기: %s' % e); print('FAIL 모아보기 — %s' % e)

    # ---------- 7. 마무리(후원) 크레딧 ----------
    api('setMode', pin=PIN, mode='credits', open='false'); adm.wait_for_timeout(1800)
    chk(kinds(screens, 'credits'), '마무리: 화면 3대 모두 크레딧 화면')
    chk(all_have(screens, '함께해주시는'), '마무리: 크레딧 제목 표시')

    # ---------- 8. 대기 복귀 ----------
    api('setMode', pin=PIN, mode='idle', open='false'); adm.wait_for_timeout(1800)
    chk(kinds(screens, 'idle'), '대기 복귀: 화면 3대 모두 대기 화면')
    st = api('getState')
    chk(st.get('mode') == 'idle' and 'final' not in st and 'credits' not in st, '대기 복귀: 결과·크레딧 응답에서 사라짐')
    ph.wait_for_timeout(800)
    ptext = ph.inner_text('body')
    chk(len(ptext.strip()) > 0, '참가자 폰: 안내 문구 표시', ptext[:120])
    print('   [참가자 폰 화면] ' + ' / '.join(x for x in ptext.split('\n')[:4] if x.strip())[:160])

    b.close()

passed = sum(1 for okk, _ in results if okk)
print('\n===== 결과 =====')
print('점검 항목: %d 통과 / %d 실패' % (passed, len(results) - passed))
print('JS 오류: %d건' % len(js_errors))
for e in js_errors[:8]: print('  - ' + e[:200])
print('콘솔 오류: %d건' % len(console_errors))
for e in console_errors[:8]: print('  - ' + e[:200])
print('네트워크 오류(4xx/5xx/실패): %d건' % len(net_errors))
for e in net_errors[:10]: print('  - ' + e[:200])
if errs:
    print('실패 항목:')
    for e in errs: print('  - ' + str(e)[:200])
raise SystemExit(0 if (not errs and not js_errors and not console_errors and not net_errors) else 1)
