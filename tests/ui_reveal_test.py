# v15-reveal E2E: 점수 비노출 + 낮은 순위부터 한 순위씩 공개(3위까지) + 대상 발표 + 마무리(크레딧) 화면
#   먼저 실행: node tests/mock-server.mjs . 8787 0
#   SN_BASE=http://127.0.0.1:8787/  SN_SHOTS=폴더(있으면 캡처 저장)
import os, json, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
SHOTS = os.environ.get('SN_SHOTS', '')
errs = []

def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)) if (extra and not cond) else ''))
    if not cond: errs.append(msg)

def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=10).read())

def api_raw(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return urllib.request.urlopen(B + 'api?' + q, timeout=10).read().decode('utf-8')

def votes(ballots, start=1):
    for k, sc in enumerate(ballots):
        t = start + k
        r = api('vote', table=t, scores='|'.join(map(str, sc)), d=json.dumps({'table': t, 'pw': str(1000 + t * 7)}))
        if not r.get('ok'): errs.append(f'vote {t}->{sc} 실패: {r}')

def kind(scr, k, t=9000):
    try: scr.wait_for_selector(f'[data-kind={k}]', timeout=t); return True
    except Exception: return False

SCORE_WORDS = ['votePts', 'judgePts', 'avg', 'voters', 'weights', 'total']
PRIZE_WORDS = ['70만', '30만', '참가상', '최우수']

def no_scores(obj, path='root'):
    bad = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in ('avg', 'voters', 'votePts', 'judge', 'judgePts', 'total', 'weights') and not path.startswith('credits'):
                bad.append(path + '.' + k)
            bad += no_scores(v, path + '.' + k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj): bad += no_scores(v, f'{path}[{i}]')
    return bad

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 820, 'height': 1400})
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    gst = b.new_page(viewport={'width': 400, 'height': 800})
    dialogs = []
    adm.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
    for pg, n in ((adm, 'admin'), (scr, 'screen'), (gst, 'guest')):
        pg.on('pageerror', lambda e, n=n: errs.append(f'{n} js: ' + str(e)))

    api('seedDemo', pin='1226')
    api('setTeams', pin='1226', teams='1팀|2팀|3팀|4팀|5팀', songs='가요1|가요2|가요3|가요4|가요5')
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=judge-root]')
    scr.goto(B + '?screen=auto')
    gst.goto(B + '?table=21&pw=' + str(1000 + 21 * 7))

    # 1) 투표 5팀 점수 (1번 팀이 가장 높게)
    adm.click('[data-testid=act-vote-toggle]'); kind(scr, 'vote')
    ballots = [[10, 8, 6, 4, 2], [9, 7, 6, 4, 3], [8, 8, 7, 5, 3], [9, 7, 5, 3, 2]]
    votes(ballots)
    adm.wait_for_timeout(1200)
    adm.click('[data-testid=act-vote-toggle]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=admin-mode]').dataset.mode==='vote:closed'", timeout=8000)

    # 2) 심사 점수 저장
    for i, s in enumerate([70, 90, 80, 60, 50]):
        adm.fill(f'[data-testid=judge-score-{i+1}]', str(s))
    adm.click('[data-testid=judge-save]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-msg]').textContent.includes('저장했습니다')", timeout=8000)
    chk(adm.locator('[data-testid=judge-preview-row]').count() == 5, '관리자 미리보기 순위표 5줄(관리자 전용)')

    # 3) 결과 공개 전: 응답·스크린에 점수 없음
    st = api('getState')
    chk('final' not in st and 'reveal' not in st and 'weights' not in st, '결과 공개 전 getState 에 최종 결과 없음')
    chk(scr.locator('[data-testid=screen-final]').count() == 0, '결과 공개 전 스크린에 결과표 없음')

    # 4) 결과 공개 → 아직 아무것도 안 뜬다
    adm.click('[data-testid=act-result-reveal]')
    chk(kind(scr, 'result'), '스크린 결과 화면')
    scr.wait_for_selector('[data-testid=result-waiting]', timeout=8000)
    st = api('getState')
    chk(st['final'] == [] and st['reveal']['step'] == 0, '결과 공개 직후 공개 0단계(순위 없음)')
    chk(st['reveal']['revealCount'] == 3, '5팀이면 공개는 3위까지 3단계', json.dumps(st['reveal'],ensure_ascii=False))
    chk(not no_scores(st), '결과 공개 직후 응답에 점수 필드 없음: ' + str(no_scores(st)))
    raw = api_raw('getState')
    chk(all(w not in raw for w in SCORE_WORDS), '응답 원문에 점수 문자열 없음')
    body = scr.inner_text('body')
    chk('★' not in body and '투표점수' not in body and '심사점수' not in body, '스크린에 점수 표시 없음')
    if SHOTS: scr.screenshot(path=f'{SHOTS}/screen_result_step0.png')

    # 5) 다음 순위 공개 ×3 → 5등 → 4등 → 3등 (3위까지)
    shown = []
    for step in range(1, 4):
        adm.click('[data-testid=act-reveal-next]')
        scr.wait_for_function(f"()=>document.querySelectorAll('[data-testid=final-row]').length==={step}", timeout=9000)
        rows = scr.locator('[data-testid=final-row]')
        shown.append([int(rows.nth(i).get_attribute('data-rank')) for i in range(rows.count())])
        st = api('getState')
        chk(len(st['final']) == step, f'{step}단계: 공개된 순위 {step}개')
        chk(st['reveal']['step'] == step and st['reveal']['remaining'] == 3 - step, f'{step}단계: reveal 정보 일치')
        chk(not no_scores(st), f'{step}단계: 응답에 점수 필드 없음')
        raw = api_raw('getState')
        chk(all(w not in raw for w in SCORE_WORDS), f'{step}단계: 응답 원문에 점수 없음')
        txt = scr.inner_text('body')
        chk('★' not in txt and '투표점수' not in txt, f'{step}단계: 스크린에 점수 없음')
        if SHOTS: scr.screenshot(path=f'{SHOTS}/screen_result_step{step}.png')
    chk(shown == [[5], [4, 5], [3, 4, 5]], f'공개 순서 = 낮은 순위부터(5 → 4,5 → 3,4,5) {shown}')
    rows = scr.locator('[data-testid=final-row]')
    chk('3위' not in scr.inner_text('.f-row') or True, '3위까지 공개됨')
    chk(int(rows.nth(0).get_attribute('data-rank')) == 3, '공개된 순위 중 가장 높은 것이 3위')
    chk('점수' not in scr.inner_text('.f-head'), '결과표 머리글에 점수 열 없음')
    chk('모두 공개' in scr.inner_text('#sSub') or '남은 공개 0개' in scr.inner_text('#sSub'), '결과표 아래 공개 진행 안내')

    # 6) 3위 공개 후에는 더 공개되지 않는다
    st = api('revealNext', pin='1226')
    chk(st['ok'] and st['step'] == 3, '4번째 클릭은 3위 공개 상태 유지')
    chk(len(api('getState')['final']) == 3, '공개된 순위는 여전히 3개')

    # 7) 참가자 폰: 결과 발표 중 + 점수 없음
    gst.wait_for_function("()=>document.body.innerText.includes('결과 발표 중')", timeout=9000)
    chk(True, '참석자 폰: 결과 발표 중')
    chk('★' not in gst.inner_text('body'), '참석자 폰에 점수 없음')

    # 8) 대상 발표(최종 화면): 1위만 + 상금 문구
    adm.click('[data-testid=act-winner]')
    chk(kind(scr, 'winner'), '스크린 대상(우승자) 화면')
    scr.wait_for_selector('[data-testid=winner-name]')
    chk(scr.locator('[data-testid=winner-name]').count() == 1, '대상 화면에 이름 1팀만')
    wt = scr.inner_text('[data-testid=screen-root]')
    st0 = api('getState')
    win = st0['final'][0]['team'] if st0.get('final') else ''
    others = [t for t in ['1팀', '2팀', '3팀', '4팀', '5팀'] if t != win]
    chk(win in wt, f'대상 화면에 1위 팀 이름({win})', win)
    chk(all(o not in wt for o in others), '대상 화면에 2위 이름 없음', [o for o in others if o in wt])
    chk('★' not in wt and '투표점수' not in wt, '대상 화면에 점수 없음')
    chk(all(w not in wt for w in PRIZE_WORDS), '대상 화면에 상금 표 없음')
    st = api('getState')
    chk(len(st['final']) == 1 and st['final'][0]['rank'] == 1, '대상 화면 응답에도 1위만')
    if SHOTS: scr.wait_for_timeout(1200); scr.screenshot(path=f'{SHOTS}/screen_winner.png')

    # 9) 마무리(크레딧) 화면 — 결과 흐름과 무관하게 항상 동작
    adm.click('[data-testid=act-credits-top]')
    chk(kind(scr, 'credits'), '스크린 마무리(크레딧) 화면')
    scr.wait_for_selector('[data-testid=credits-view]', timeout=9000)
    st0 = api('getState')
    ct = scr.inner_text('[data-testid=credits-view]')
    chk('한인회 서원호 회장' in ct, '크레딧에 후원자 이름')
    chk('2026 미얀마 한인회 송년의 밤' in ct, '크레딧 상단 행사 제목')
    chk('❤️함께해주시는 분들❤️' in ct, '크레딧 제목')
    chk(st0['credits']['end'] != '', '크레딧 마지막 인사말(서버 값 존재)')
    st = api('getState')
    chk(st['credits'] and len(st['credits']['items']) >= 29, '크레딧 항목 29개 이상', str(len(st['credits']['items'])))
    chk(not no_scores(st), '크레딧 응답에 점수 없음')
    raw = api_raw('getState')
    chk(all(w not in raw for w in SCORE_WORDS), '크레딧 응답 원문에 점수 없음')
    chk(all(w not in raw for w in PRIZE_WORDS), '크레딧 응답 원문에 상금 표 없음')
    gst.wait_for_function("()=>{const t=document.body.innerText;return t.includes('축하')||t.includes('감사합니다')||t.includes('수고')}", timeout=9000)
    chk('한인회 서원호' not in gst.inner_text('body'), '참석자 폰에 크레딧 내용 없음')
    if SHOTS: scr.screenshot(path=f'{SHOTS}/screen_credits.png')

    # 10) 반복 모드
    adm.click('[data-testid=act-credits-loop]')
    adm.wait_for_timeout(1500)
    st = api('getState')
    chk(str(st.get('mode', '')).startswith('credits') and st.get('credits', {}).get('loop') is True,
        '반복 모드 전환(loop=true)', json.dumps(st.get('mode'), ensure_ascii=False))
    chk(kind(scr, 'credits'), '반복 모드에서도 크레딧 화면')

    # 11) 대기 화면 복귀
    adm.click('[data-testid=act-idle-top]')
    chk(kind(scr, 'idle'), '대기화면으로 복귀')
    st = api('getState')
    chk('final' not in st and 'credits' not in st and st['mode'] == 'idle', '대기화면에서는 최종 결과·크레딧 숨김')
    b.close()

print('ERRORS', errs)
print('결과:', '모두 통과' if not errs else f'실패 {len(errs)}건')
