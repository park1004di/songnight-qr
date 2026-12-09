# ============================================================
#  v12 실백엔드(getState answers) ↔ 실제 화면(app.js) 계약 검증
# -------------------------------------------------------------
#  tests/mock-server.mjs 는 v7 을 흉내 낸다. 이 테스트는
#  tools/apps-script-backend-server.js 로 docs/apps-script-backend.js 를
#  Apps Script 런타임 목에 진짜 돌려서, 배포본과 같은 answers 를 내려준다.
#  → 스크린 카드(테이블별 답안)·금색 정답 강조·⚡ 배지·관리자 목록이
#    실서버 응답으로 제대로 뜨는지 확인한다.
#
#  먼저 실행: node tools/apps-script-backend-server.js . 8791
#  환경변수: SN_BASE=다른 주소
# ============================================================
import os, json, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8791/')
PIN = '1226'
errs = []


def chk(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond:
        errs.append(msg)


def api(action, **kw):
    q = urllib.parse.urlencode(dict(action=action, **kw))
    return json.loads(urllib.request.urlopen(B + 'api?' + q, timeout=10).read())


def pw_of(n):
    return 1000 + n * 7


def wait_text(pg, sel, sub, t=8000):
    try:
        pg.wait_for_function("([s,x])=>{const e=document.querySelector(s);return e&&e.textContent.includes(x)}",
                             arg=[sel, sub], timeout=t)
        return True
    except Exception:
        return False


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 820, 'height': 1100})
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    for pg, n in ((adm, 'admin'), (scr, 'screen')):
        pg.on('pageerror', lambda e, n=n: errs.append(n + ' js: ' + str(e)))

    chk(api('seedDemo', pin=PIN)['ok'], 'seedDemo (실백엔드 초기화)')

    adm.goto(B + '?admin=1')
    adm.fill('[data-testid=admin-pin]', PIN)
    adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]', timeout=15000)
    scr.goto(B + '?screen=auto')
    adm.click('[data-testid=tab-quiz]')

    # ---- 객관식 q1 (정답 3 = 네피도) ----
    adm.click('[data-testid=quiz-item-1]')
    scr.wait_for_selector('[data-kind=quiz]', timeout=10000)
    chk(api('getState')['mode'] == 'quiz', 'q1 출제됨(모드 quiz)')

    # 폰 1대가 직접 제출(실백엔드 quizAnswer 경로)
    ph = b.new_page(viewport={'width': 390, 'height': 844})
    ph.on('pageerror', lambda e: errs.append('phone js: ' + str(e)))
    ph.goto(B + '?table=7&pw=%d' % pw_of(7))
    ph.wait_for_selector('[data-testid=guest-opt-4]', timeout=15000)
    ph.click('[data-testid=guest-opt-4]')
    ph.click('[data-testid=guest-q-send]')
    chk(wait_text(ph, '[data-testid=guest-body]', '제출 완료'), '폰(7번) 객관식 제출')

    # 나머지 11개는 API 로 (실백엔드 quizAnswer 액션)
    mc = [[3, 1], [12, 3], [25, 3], [18, 0], [1, 2], [33, 3], [9, 1], [40, 3], [21, 0], [5, 3], [14, 2]]
    okc = 0
    for t, a in mc:
        r = api('quizAnswer', table=t, pw=pw_of(t), qid='q1', answer=a)
        okc += 1 if r.get('ok') else 0
    chk(okc == len(mc), '나머지 11개 테이블 답 제출 %d/%d' % (okc, len(mc)))

    st = api('getState')
    chk(st.get('answers') == [], '받는 중 getState answers 는 빈 배열 (베끼기 방지)')
    chk(len(st.get('answerOrder') or []) == 12, '받는 중 answerOrder 에만 12개 표 번호')
    scr.wait_for_timeout(3500)
    chk(scr.locator('[data-testid=screen-answers] .a-card').count() == 0, '받는 중 스크린에 답안 카드 없음')
    chk(adm.locator('[data-testid^=quiz-answer-]').count() == 0, '받는 중 관리자에 답 없음')

    # ---- 마감(정답 공개) ----
    chk(api('setMode', pin=PIN, mode='quiz', open='false')['ok'], '퀴즈 마감(정답 공개)')
    st = api('getState')
    chk(len(st.get('answers') or []) == 12, '마감 후 answers 12건 (%s)' % len(st.get('answers') or []))
    chk(all(isinstance(x.get('table'), int) and isinstance(x.get('ts'), int) for x in st['answers']),
        'answers 형식 {table:int, answer, ts:int}')
    chk([x['table'] for x in st['answers']][0] == 7, '제출 순서대로 정렬(첫 카드 7번)')
    chk(st['answers'][0]['answer'] == 3, '객관식 answer 는 보기 번호 숫자')

    scr.wait_for_selector('[data-testid=screen-answers] .a-card', timeout=15000)
    cards = scr.locator('[data-testid=screen-answers] .a-card')
    chk(cards.count() == 12, '스크린 카드 12장 (%d)' % cards.count())
    chk(cards.nth(0).get_attribute('data-table') == '7', '첫 카드가 가장 먼저 낸 7번')
    chk('4번 네피도' in scr.inner_text('[data-testid=answer-card-7]'), '객관식 답이 "4번 네피도"로 표시')
    chk('2번 만달레이' in scr.inner_text('[data-testid=answer-card-3]'), '오답도 보기 글자로 표시')
    ok_tables = sorted(int(x) for x in scr.eval_on_selector_all('.a-card.ok', 'els=>els.map(e=>e.dataset.table)'))
    chk(ok_tables == [5, 7, 12, 25, 33, 40], '정답 카드 금색 강조 %s' % ok_tables)
    chk(scr.locator('.a-card .fast').count() == 5, '빠른 정답 ⚡ 배지 5개')
    chk(wait_text(scr, '[data-testid=screen-answers]', '정답 6개'), '정답 개수 표시')
    chk(wait_text(adm, '[data-testid=quiz-order]', '4번 네피도', 8000), '관리자 목록에 각 답 표시')
    chk(adm.locator('[data-testid=quiz-answer-3]').count() == 1 and '2번 만달레이' in adm.inner_text('[data-testid=quiz-answer-3]'),
        '관리자 3번 테이블 답 표시')
    over = scr.evaluate("(()=>{const i=document.querySelector('.s-inner');const r=i.getBoundingClientRect();"
                        "return [...document.querySelectorAll('.a-card')].filter(c=>{const b=c.getBoundingClientRect();"
                        "return b.bottom>r.bottom-4||b.right>r.right-4||b.top<r.top}).length})()")
    chk(over == 0, '카드가 화면 안에 들어감')

    # ---- 주관식 q3 : 40개 테이블 ----
    adm.click('[data-testid=quiz-item-3]')
    scr.wait_for_function("()=>document.querySelector('.s-title')&&document.querySelector('.s-title').textContent.includes('퀴즈 3')",
                          timeout=10000)
    chk(scr.locator('[data-testid=screen-answers] .a-card').count() == 0, '새 문제 출제 시 이전 카드 사라짐')
    pool = ['체주팅바데', '체주 팅 바 데', 'CHEZU TINBADE', '체주팅바데!!', '감사합니다', '체주', '체주팅바데',
            '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데',
            '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데',
            '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데',
            '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데',
            '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데', '체주팅바데']
    dt = [[t, pool[t - 1]] for t in range(1, 41)]
    okc = 0
    for t, a in dt:
        r = api('quizAnswer', table=t, pw=pw_of(t), qid='q3', answer=a)
        okc += 1 if r.get('ok') else 0
    chk(okc == 40, '주관식 40개 테이블 답 제출 %d/40' % okc)
    st = api('getState')
    chk(st['answers'] == [], '주관식 받는 중 answers 빈 배열')
    api('setMode', pin=PIN, mode='quiz', open='false')
    scr.wait_for_function("()=>document.querySelectorAll('.a-card').length===40", timeout=15000)
    chk(True, '주관식 공개 후 카드 40장')
    chk(scr.locator('[data-testid=answer-card-2].ok').count() == 1, '공백 다른 정답도 강조(단순 비교)')
    over = scr.evaluate("(()=>{const i=document.querySelector('.s-inner');const r=i.getBoundingClientRect();"
                        "return [...document.querySelectorAll('.a-card')].filter(c=>{const b=c.getBoundingClientRect();"
                        "return b.bottom>r.bottom-4||b.right>r.right-4||b.top<r.top}).length})()")
    chk(over == 0, '40장이 1920x1080 한 화면에 들어감')

    print('ERRORS', errs)
    b.close()

print('\n실패 %d건' % len(errs))
raise SystemExit(1 if errs else 0)
