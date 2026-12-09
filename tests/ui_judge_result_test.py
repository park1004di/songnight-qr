# 심사위원 점수 → 결과 공개 → 우승자 화면 → 대기화면 (먼저 실행: node tests/mock-server.mjs . 8787 300)
#   SN_BASE=http://127.0.0.1:8787/  SN_SHOTS=폴더(있으면 1920x1080 캡처 저장)
import os, json, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
SHOTS = os.environ.get('SN_SHOTS', '')
errs = []
def chk(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: errs.append(msg)
def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=10).read())
def votes(pairs):
    # 실제 투표 API 로 넣는다(모의 서버·실백엔드 둘 다 동작). 투표가 열려 있어야 한다.
    for t, team in pairs:
        r = api('vote', table=t, team=team, d=json.dumps({'table': t, 'team': team, 'pw': str(1000 + t * 7)}))
        if not r.get('ok'): errs.append(f'vote {t}->{team} 실패: {r}')
def kind(scr, k, t=9000):
    try: scr.wait_for_selector(f'[data-kind={k}]', timeout=t); return True
    except Exception: return False

def expect_final(st, vw, scores, counts):
    """테스트 쪽에서 따로 계산한 기대 순위 (서버와 같은 공식)"""
    r1 = lambda x: round(x * 10 + 1e-9) / 10 if x >= 0 else -round(-x * 10) / 10
    mx = max(counts)
    rows = []
    for i, c in enumerate(counts):
        vp = r1(c / mx * vw) if mx > 0 else 0
        jp = 0 if scores[i] is None else r1(scores[i] / 100 * (100 - vw))
        rows.append(dict(i=i, vp=vp, jp=jp, tot=r1(vp + jp)))
    for a in rows:
        a['rank'] = 1 + sum(1 for b in rows if b['tot'] > a['tot'] or (b['tot'] == a['tot'] and b['jp'] > a['jp']))
    return sorted(rows, key=lambda x: (x['rank'], x['i']))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 820, 'height': 1400})
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    gst = b.new_page(viewport={'width': 400, 'height': 800})
    dialogs = []
    def on_dialog(d):
        dialogs.append(d.message); d.accept()
    adm.on('dialog', on_dialog)
    for pg, n in ((adm, 'admin'), (scr, 'screen'), (gst, 'guest')):
        pg.on('pageerror', lambda e, n=n: errs.append(f'{n} js: ' + str(e)))
    api('seedDemo', pin='1226')
    teams = [t['name'] for t in api('getState')['teams']]
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=judge-root]')
    scr.goto(B + '?screen=auto')
    gst.goto(B + '?table=21&pw=' + str(1000 + 21 * 7))

    # 0) 공식 설명·기본 비율
    adm.wait_for_selector('[data-testid=judge-score-5]')
    chk('최다 득표 × 50' in adm.inner_text('[data-testid=judge-formula]'), '관리자 화면에 공식 설명(50:50)')
    chk(adm.input_value('[data-testid=judge-vote-weight]') == '50' and adm.input_value('[data-testid=judge-judge-weight]') == '50', '기본 비율 50 / 50')

    # 1) 투표 열기 → 표 넣기 → 마감
    adm.click('[data-testid=act-vote-toggle]'); kind(scr, 'vote')
    counts = [6, 4, 2, 0, 1]
    pairs = []; t = 1
    for team, c in enumerate(counts):
        for _ in range(c): pairs.append([t, team]); t += 1
    votes(pairs)
    adm.wait_for_timeout(5600)
    adm.click('[data-testid=act-vote-toggle]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=admin-mode]').dataset.mode==='vote:closed'", timeout=8000)

    # 2) 심사 점수 입력·저장 (3번 팀은 비움)
    scores = [70, 90, None, 80, 60]
    for i, s in enumerate(scores):
        adm.fill(f'[data-testid=judge-score-{i+1}]', '' if s is None else str(s))
    adm.click('[data-testid=judge-save]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-msg]').textContent.includes('저장했습니다')", timeout=8000)
    chk('빈 팀 1곳' in adm.inner_text('[data-testid=judge-msg]'), '저장 메시지에 빈 팀 수')
    chk(adm.locator('[data-testid=judge-preview-row]').count() == 5, '관리자 미리 보기 순위표 5줄')
    if SHOTS:
        adm.set_viewport_size({'width': 1920, 'height': 1080})
        adm.evaluate("(()=>{const e=document.querySelector('[data-testid=judge-root]');const top=e.getBoundingClientRect().top+scrollY-130;scrollTo(0,top)})()")
        adm.wait_for_timeout(400)
        adm.screenshot(path=f'{SHOTS}/admin_judge.png')
        adm.set_viewport_size({'width': 820, 'height': 1400})
    # 새로고침 뒤에도 저장값이 다시 보인다
    adm.reload(); adm.wait_for_selector('[data-testid=judge-score-5]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-score-2]').value==='90'", timeout=8000)
    chk(adm.input_value('[data-testid=judge-score-1]') == '70' and adm.input_value('[data-testid=judge-score-3]') == '', '새로고침 뒤 저장된 점수 다시 보임')

    # 3) 공개 전: getState·스크린에 점수 없음
    st = api('getState')
    chk('final' not in st and 'weights' not in st and st.get('votes') == [], '결과 공개 전 getState 에 점수 없음')
    scr.wait_for_timeout(2500)
    chk(scr.locator('[data-testid=screen-final]').count() == 0 and '85.0' not in scr.inner_text('body'), '결과 공개 전 스크린에 점수 없음')

    # 4) 결과 공개 (빈 팀 확인 창 1회)
    dialogs.clear()
    adm.click('[data-testid=act-result-reveal]')
    chk(any('비어 있는 팀' in d and '3번' in d for d in dialogs), '빈 팀 있으면 결과 공개 전 확인 창')
    chk(kind(scr, 'result'), '스크린 결과 화면')
    scr.wait_for_selector('[data-testid=screen-final]', timeout=8000)
    exp = expect_final(None, 50, scores, counts)
    st = api('getState')
    got = [(x['i'], x['rank'], x['total']) for x in st['final']]
    want = [(x['i'], x['rank'], x['tot']) for x in exp]
    chk(got == want, f'서버 순위·합계 = 따로 계산한 값 {want} (실제 {got})')
    rows = scr.locator('[data-testid=final-row]')
    chk(rows.count() == 5, '스크린 순위표 5줄')
    first = rows.nth(0).inner_text()
    chk('김철수' in first and '솔로몬 상점가' in first and '85.0' in first and '50.0' in first and '35.0' in first, '1위 줄: 팀·투표 50.0·심사 35.0·합계 85.0')
    chk('first' in (rows.nth(0).get_attribute('class') or ''), '1위 강조')
    chk('78.3' in rows.nth(1).inner_text(), '2위 78.3점(33.3+45.0)')
    head = scr.inner_text('.f-head')
    chk('투표 (50%)' in head and '심사 (50%)' in head, '열 머리글에 현재 비율 50/50')
    gst.wait_for_function("()=>document.body.innerText.includes('결과 발표 중')", timeout=9000)
    chk(True, '참석자 폰: 결과 발표 중')
    if SHOTS: scr.wait_for_timeout(600); scr.screenshot(path=f'{SHOTS}/screen_result.png')

    # 5) 비율 70:30 — 관리자에서 투표 비율 바꾸면 심사 비율 자동
    adm.fill('[data-testid=judge-vote-weight]', '70')
    adm.dispatch_event('[data-testid=judge-vote-weight]', 'input')
    chk(adm.input_value('[data-testid=judge-judge-weight]') == '30', '투표 70 입력 → 심사 30 자동')
    chk('× 70' in adm.inner_text('[data-testid=judge-formula]'), '공식 설명도 70/30')
    adm.click('[data-testid=judge-save]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-msg]').textContent.includes('투표 70%')", timeout=8000)
    scr.wait_for_function("()=>{const h=document.querySelector('.f-head');return h&&h.innerText.includes('70%')}", timeout=9000)
    st = api('getState')
    exp = expect_final(None, 70, scores, counts)
    got = [(x['i'], x['rank'], x['total']) for x in st['final']]
    want = [(x['i'], x['rank'], x['tot']) for x in exp]
    chk(got == want, f'70:30 순위·합계 {want} (실제 {got})')
    chk('91.0' in scr.locator('[data-testid=final-row]').nth(0).inner_text(), '70:30 스크린 1위 91.0점')
    # 다시 50:50
    adm.fill('[data-testid=judge-judge-weight]', '50'); adm.dispatch_event('[data-testid=judge-judge-weight]', 'input')
    chk(adm.input_value('[data-testid=judge-vote-weight]') == '50', '심사 50 입력 → 투표 50 자동')
    adm.click('[data-testid=judge-save]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-msg]').textContent.includes('투표 50%')", timeout=8000)

    # 6) 우승자 화면
    adm.wait_for_timeout(5600)
    adm.click('[data-testid=act-winner]')
    chk(kind(scr, 'winner'), '스크린 우승자 화면')
    scr.wait_for_selector('[data-testid=winner-name]')
    chk(scr.locator('[data-testid=winner-name]').count() == 1, '우승자 1명')
    wt = scr.inner_text('[data-testid=screen-root]')
    chk('김철수' in wt and '내 사랑 내 고향' in wt and '가왕' in wt, '우승자 이름·노래·가왕')
    chk('대한항공 왕복 항공권' in scr.inner_text('[data-testid=winner-prize]'), '부상: 대한항공 왕복 항공권')
    chk('미얀마 한인회 송년회 가왕전' in wt, '행사 제목')
    chk('결과 발표 중' in gst.inner_text('body'), '참석자 폰: 우승자 화면 동안에도 결과 발표 중')
    if SHOTS: scr.wait_for_timeout(1500); scr.screenshot(path=f'{SHOTS}/screen_winner.png')

    # 7) 대기화면 복귀
    adm.wait_for_timeout(5600)
    adm.click('[data-testid=act-idle-flow]')
    chk(kind(scr, 'idle'), '대기화면으로 복귀')
    st = api('getState')
    chk('final' not in st and st['mode'] == 'idle', '대기화면에서는 점수 다시 숨김')

    # 8) 공동 1위 + 부상 문구 변경
    api('seedDemo', pin='1226')
    api('setMode', pin='1226', mode='vote', open='true')
    votes([[1, 0], [2, 1], [3, 2]])
    api('setMode', pin='1226', mode='vote', open='false')
    api('setJudgeScores', pin='1226', d=json.dumps({'pin': '1226', 'scores': [80, 80, 60, '', ''], 'prize': '대한항공 왕복 항공권 2매'}))
    api('setMode', pin='1226', mode='winner', open='true')
    chk(kind(scr, 'winner'), '공동 1위 우승자 화면')
    scr.wait_for_function("()=>document.querySelectorAll('[data-testid=winner-name]').length===2", timeout=9000)
    wt = scr.inner_text('[data-testid=screen-root]')
    chk('공동 가왕' in wt and '김철수' in wt and '박미영' in wt, '공동 1위 두 명 모두 표시')
    chk('2매' in scr.inner_text('[data-testid=winner-prize]'), '바꾼 부상 문구 반영')
    st = api('getState')
    chk([x['rank'] for x in st['final']][:3] == [1, 1, 3], '공동 1위 다음은 3위')
    api('setMode', pin='1226', mode='result', open='true')
    scr.wait_for_selector('[data-testid=screen-final]', timeout=9000)
    chk(scr.locator('.f-row.first').count() == 2, '결과 화면 공동 1위 둘 다 강조')
    api('setMode', pin='1226', mode='idle', open='false')
    b.close()

print('ERRORS', errs)
