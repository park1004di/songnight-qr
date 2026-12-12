# 팀별 1~10점 투표(서버 v15) + 심사위원 점수 → 결과 공개 → 우승자 화면 → 대기화면 (먼저 실행: node tests/mock-server.mjs . 8787 300)
#   실백엔드로도 돌릴 수 있다: node tools/apps-script-backend-server.js . 8792
#   SN_BASE=http://127.0.0.1:8787/  SN_SHOTS=폴더(있으면 1920x1080 캡처 저장)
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
def votes(ballots, start=1):
    # 실제 투표 API 로 넣는다(모의 서버·실백엔드 둘 다 동작). 투표가 열려 있어야 한다.
    # ballots: 테이블마다 팀별 점수 목록 [[9,7,..], ...]
    for k, sc in enumerate(ballots):
        t = start + k
        r = api('vote', table=t, scores='|'.join(map(str, sc)), d=json.dumps({'table': t, 'pw': str(1000 + t * 7)}))
        if not r.get('ok'): errs.append(f'vote {t}->{sc} 실패: {r}')
def kind(scr, k, t=9000):
    try: scr.wait_for_selector(f'[data-kind={k}]', timeout=t); return True
    except Exception: return False

def expect_final(st, vw, scores, ballots):
    """테스트 쪽에서 따로 계산한 기대 순위 (서버와 같은 공식: 평균 ÷ 10 × 투표 비율)"""
    r1 = lambda x: round(x * 10 + 1e-9) / 10 if x >= 0 else -round(-x * 10) / 10
    n = len(scores)
    avgs = [round(sum(b[i] for b in ballots) / len(ballots) * 100 + 1e-9) / 100 if ballots else 0 for i in range(n)]
    rows = []
    for i, a in enumerate(avgs):
        vp = r1(a * 10 / 100 * vw) if ballots else 0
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
    api('seedDemo', pin='1226'); api('setTeams', pin='1226', d=json.dumps({'pin':'1226','teams':'김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)','songs':'내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지'}))  # 기본 시드는 6팀, 이 시나리오는 5팀 기준
    teams = [t['name'] for t in api('getState')['teams']]
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=judge-root]')
    scr.goto(B + '?screen=auto')
    gst.goto(B + '?table=21&pw=' + str(1000 + 21 * 7))

    # 0) 공식 설명·기본 비율
    adm.wait_for_selector('[data-testid=judge-score-5]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-formula]').textContent.includes('평균 점수')", timeout=8000)
    chk('평균 점수 ÷ 10 × 50' in adm.inner_text('[data-testid=judge-formula]'), '관리자 화면에 공식 설명(평균 ÷ 10 × 50)')
    chk(adm.input_value('[data-testid=judge-vote-weight]') == '50' and adm.input_value('[data-testid=judge-judge-weight]') == '50', '기본 비율 50 / 50')

    # 1) 투표 열기 → 표 넣기 → 마감
    adm.click('[data-testid=act-vote-toggle]'); kind(scr, 'vote')
    # 4테이블 점수: 평균 = 9, 7.5, 6, 4, 2.5
    ballots = [[10, 8, 6, 4, 2], [9, 7, 6, 4, 3], [8, 8, 7, 5, 3], [9, 7, 5, 3, 2]]
    counts = ballots
    votes(ballots)
    gst.wait_for_selector('[data-testid=guest-score-send]', timeout=9000)
    chk(gst.locator('[data-testid^=guest-score-team-]').count() == 5, '테이블 폰: 5팀 점수 입력 화면')
    st0 = api('getState')
    chk(st0.get('votes') == [] and 'final' not in st0 and st0.get('voteCount') == 4, '투표 중 평균 비공개 · 낸 테이블 4곳만 표시')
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
    adm.wait_for_timeout(1500)   # 상태 확인(서버 1회 호출) 뒤에야 확인 창이 뜬다
    chk(any('비어 있는 팀' in d and '3번' in d for d in dialogs), '빈 팀 있으면 결과 공개 전 확인 창', dialogs)
    chk(kind(scr, 'result'), '스크린 결과 화면')
    scr.wait_for_selector('[data-testid=screen-final]', timeout=8000)
    # ★ v15-score 화면 규칙: 공개 응답·스크린에는 순위·팀명·노래만. 점수(평균·투표점수·심사점수·합계)는 안 나온다.
    st = api('getState')
    chk(st['reveal']['revealCount'] == 3, '5팀이면 공개는 3위까지 3단계', json.dumps(st.get('reveal'), ensure_ascii=False))
    chk(scr.locator('[data-testid=final-row]').count() == 0, '결과 공개 직후 순위표 0행')
    chk(all(k not in json.dumps(st.get('final') or []) for k in ('total', 'votePts', 'judgePts', 'avg', 'voters')), '공개 응답에 점수 필드 없음')
    # ★ 합계 검증은 '관리자 미리보기'(내부 서류 경로)에서 한다 — 화면엔 절대 없다.
    exp = expect_final(None, 50, scores, counts)
    j = api('getJudge', pin='1226')
    want = [(x['i'], x['rank'], x['tot']) for x in exp]
    got = [(q['i'], q['rank'], q['total']) for q in j['preview']]
    chk(got == want, f'관리자 미리보기 순위·합계 = 따로 계산한 값 {want} (실제 {got})')
    for _k in range(1, 4):
        adm.click('[data-testid=act-reveal-next]')
        scr.wait_for_function(f"()=>document.querySelectorAll('[data-testid=final-row]').length==={_k}", timeout=9000)
    rows = scr.locator('[data-testid=final-row]')
    chk(rows.count() == 3, '3위까지 공개 → 순위표 3행')
    body = scr.inner_text('body')
    chk('투표점수' not in body and '심사점수' not in body and '합계' not in body, '결과 화면에 점수 없음')
    chk('박미영' not in body and '김철수' not in body, '결과 화면에 1위·2위 없음(대상 화면에서만)', body[:150])
    chk('공개된 순위' in scr.inner_text('#sSub'), '결과표 아래 공개 진행 안내')
    chk(adm.locator('[data-testid=judge-preview-row]').nth(0).inner_text().count('★') == 1, '관리자 미리 보기에 평균 ★ (관리자 전용)')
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
    exp = expect_final(None, 70, scores, counts)
    j = api('getJudge', pin='1226')
    want = [(x['i'], x['rank'], x['tot']) for x in exp]
    got = [(q['i'], q['rank'], q['total']) for q in j['preview']]
    chk(got == want, f'70:30 관리자 미리보기 합계 {want} (실제 {got})')
    # 70:30 팀0: 63 + 21 = 84 / 팀1: 52.5 + 27 = 79.5
    chk(any(abs(q['total'] - 84.0) < 0.01 for q in j['preview']), '70:30 김철수 84.0점(관리자 미리보기)')
    scr.wait_for_timeout(1200)
    body = scr.inner_text('body')
    chk('84.0' not in body and '투표점수' not in body, '비율 바꿔도 화면에 점수 없음')
    # 다시 50:50 (저장하면 공개 단계가 0으로 초기화된다 → 다시 3위까지 공개)
    adm.fill('[data-testid=judge-judge-weight]', '50'); adm.dispatch_event('[data-testid=judge-judge-weight]', 'input')
    chk(adm.input_value('[data-testid=judge-vote-weight]') == '50', '심사 50 입력 → 투표 50 자동')
    adm.click('[data-testid=judge-save]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=judge-msg]').textContent.includes('투표 50%')", timeout=8000)
    for _k in range(1, 4):
        adm.click('[data-testid=act-reveal-next]')
        scr.wait_for_function(f"()=>document.querySelectorAll('[data-testid=final-row]').length==={_k}", timeout=9000)
    chk(api('getState')['reveal']['targetReady'] is True, '3위 공개 완료 → 대상 발표 가능 상태')

    # 6) 우승자 화면
    adm.wait_for_timeout(5600)
    adm.click('[data-testid=act-winner]')
    chk(kind(scr, 'winner'), '스크린 우승자 화면')
    scr.wait_for_selector('[data-testid=winner-name]')
    chk(scr.locator('[data-testid=winner-name]').count() == 1, '우승자 1명')
    wt = scr.inner_text('[data-testid=screen-root]')
    chk('박미영' in wt and '하늘을 달리다' in wt and '가왕' in wt, '우승자 이름·노래·가왕')
    chk('대상 상금 150만 짯' in scr.inner_text('[data-testid=winner-prize]'), '부상: 대상 상금 150만 짯')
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
    api('seedDemo', pin='1226'); api('setTeams', pin='1226', d=json.dumps({'pin':'1226','teams':'김철수(솔로몬 상점가)|박미영(양곤 한인교회 찬양팀)|이동현(플렉스패스 듀오)|최수진(한글학교 엄마합창단)|정대호(해병전우회 김영웅)','songs':'내 사랑 내 고향|하늘을 달리다|아로요|그리움의 약속|아 버지'}))  # 기본 시드는 6팀, 이 시나리오는 5팀 기준
    api('setMode', pin='1226', mode='vote', open='true')
    votes([[8, 8, 5, 3, 3], [9, 9, 6, 3, 3]])
    api('setMode', pin='1226', mode='vote', open='false')
    api('setJudgeScores', pin='1226', d=json.dumps({'pin': '1226', 'scores': [80, 80, 60, '', ''], 'prize': '대상 상금 150만 짯 + 꽃다발'}))
    api('setMode', pin='1226', mode='winner', open='true')
    chk(kind(scr, 'winner'), '공동 1위 우승자 화면')
    scr.wait_for_function("()=>document.querySelectorAll('[data-testid=winner-name]').length===2", timeout=9000)
    wt = scr.inner_text('[data-testid=screen-root]')
    chk('공동 가왕' in wt and '김철수' in wt and '박미영' in wt, '공동 1위 두 명 모두 표시')
    chk('꽃다발' in scr.inner_text('[data-testid=winner-prize]'), '바꾼 부상 문구 반영')
    st = api('getState')
    chk([x['rank'] for x in st['final']] == [1, 1], '대상(우승자) 응답에는 1위(공동)만 — 3위 없음')
    api('setMode', pin='1226', mode='result', open='true')
    scr.wait_for_selector('[data-testid=screen-final]', timeout=9000)
    # ★ 결과 화면에는 1위가 안 나온다(순차 공개는 3위까지) → '결과 화면 공동 1위 둘 다 강조' 는 대상 화면에서만 성립
    chk(scr.locator('.f-row.first').count() == 0, '결과 화면에는 1위 강조 없음(공개 0단계)')
    api('setMode', pin='1226', mode='idle', open='false')
    b.close()

print('ERRORS', errs)
