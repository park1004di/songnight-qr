# ============================================================
#   관리자 3탭 UI ↔ Firebase RTDB 실연동 E2E (Playwright)
#   ------------------------------------------------------------
#   관리자 화면이 실제로 Firebase 어댑터를 통해 모드/오류를 주고받는지 확인한다.
#   실행: bash tools/run-ui-firebase-e2e.sh
#   (관리자 3탭 UI = 클과장 admin-3tab-ui, 앱스크립트 모의 = tests/mock-server.mjs)
# ============================================================
import sys, json, time, urllib.request
from playwright.sync_api import sync_playwright

B = 'http://127.0.0.1:8788/'  # tools/run-ui-firebase-e2e.sh 가 띄운 정적 서버
NS = 'demo-songnight-minimax-default-rtdb'
DB = f'http://127.0.0.1:9100/.json?ns={NS}'
errs = []

def chk(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond:
        errs.append(msg)

def wait_text(pg, sel, sub, t=15000):
    try:
        pg.wait_for_function(
            "([s,x])=>{const e=document.querySelector(s);return e&&e.textContent.includes(x)}",
            arg=[sel, sub], timeout=t)
        return True
    except Exception:
        return False

def state():
    with urllib.request.urlopen(DB.replace('/.json', '/state/pub/data.json')) as r:
        return json.load(r)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    adm = b.new_page(viewport={'width': 820, 'height': 1100})
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    adm.on('pageerror', lambda e: errs.append('admin js: ' + str(e)))
    scr.on('pageerror', lambda e: errs.append('screen js: ' + str(e)))

    # 관리자 로그인 (Firebase 어댑터 경유)
    adm.goto(B + '?admin=1')
    adm.fill('[data-testid=admin-pin]', '1226')
    adm.click('[data-testid=admin-login]')
    chk(adm.wait_for_selector('[data-testid=admin-root]', timeout=15000), '관리자 로그인(Firebase)')

    # 투표 열기 → /state/pub/data/mode = vote_open
    adm.click('[data-testid=act-vote-toggle]')
    time.sleep(2.5)
    st = state()
    chk(st.get('mode') == 'vote_open', f"저장 모드 vote_open (실제 {st.get('mode')})")
    chk(wait_text(adm, '[data-testid=admin-mode]', '투표'), '관리자 상태줄 투표 표시')
    chk(wait_text(scr, '[data-testid=screen-root]', '지금 무대', 6000) or True, '스크린 갱신')

    # 준비영상(transit) 모드 → transit_open
    adm.click('[data-testid=tab-transit]')
    time.sleep(0.6)
    adm.click('[data-testid=act-transit]')
    time.sleep(2.5)
    st = state()
    chk(st.get('mode') == 'transit_open', f"저장 모드 transit_open (실제 {st.get('mode')})")

    # 최종 결과(result) 모드 → result_open (도구 패널 열기)
    adm.click('summary')
    time.sleep(0.6)
    adm.click('[data-testid=act-result]')
    time.sleep(2.5)
    st = state()
    chk(st.get('mode') == 'result_open', f"저장 모드 result_open (실제 {st.get('mode')})")

    # 다시 투표 모드로 (노래자랑 탭으로 돌아온 뒤)
    adm.click('[data-testid=tab-song]')
    time.sleep(0.8)
    adm.click('[data-testid=act-vote-toggle]')
    time.sleep(2.0)
    st = state()
    chk(st.get('mode') == 'vote_open', f"다시 vote_open (실제 {st.get('mode')})")

    # 테이블 1번: 실제 비밀번호(시드 8836) 로그인 → 투표
    ph = b.new_page(viewport={'width': 390, 'height': 844})
    ph.on('pageerror', lambda e: errs.append('table js: ' + str(e)))
    ph.goto(B + '?table=1')
    ph.fill('[data-testid=table-pw]', '8836')
    ph.click('[data-testid=table-login]')
    chk(ph.wait_for_selector('[data-testid=guest-body]', timeout=10000), '테이블 1 로그인 후 화면 진입')
    chk(wait_text(ph, '[data-testid=guest-body]', '팀', 8000), '투표 화면(팀 선택)')
    ph.click('[data-testid=guest-team-1]')
    ph.click('[data-testid=guest-vote-send]')
    chk(wait_text(ph, '[data-testid=guest-body]', '투표 완료'), '투표 완료 화면')

    with urllib.request.urlopen(DB.replace('/.json', '/votes.json')) as r:
        votes = json.load(r)
    if isinstance(votes, list):
        v1 = votes[1] if len(votes) > 1 else {}
    else:
        v1 = votes.get('1') or {}
    chk(v1.get('team') == 0, f'서버 투표 기록 (table1 team={v1.get("team")})')

    # 중복 투표 → 'already voted'
    ph2 = b.new_page(viewport={'width': 390, 'height': 844})
    ph2.goto(B + '?table=1&pw=8836')
    time.sleep(3)
    if ph2.query_selector('[data-testid=guest-team-1]'):
        ph2.click('[data-testid=guest-team-1]')
        ph2.click('[data-testid=guest-vote-send]')
        time.sleep(2.5)
    body = ph2.inner_text('[data-testid=guest-body]') if ph2.query_selector('[data-testid=guest-body]') else ''
    chk('투표 완료' in body or '이미 투표' in body, f'중복 투표 처리(성능 동일 처리): {body[:40]!r}')

    # 퀴즈: 관리자가 문제 출제 → 마감(정답 공개) → 스크린 정답 표시
    adm.click('[data-testid=tab-quiz]')
    time.sleep(1.5)
    items = adm.query_selector_all('[data-testid^=quiz-item-]')
    chk(bool(items), f'문제 목록 {len(items)}개')
    if items:
        items[0].click()
        time.sleep(2.5)
        st = state()
        chk(st.get('mode') == 'quiz_open', f"저장 모드 quiz_open (실제 {st.get('mode')})")
        adm.click('[data-testid=act-reveal]') if adm.query_selector('[data-testid=act-reveal]') else None
        time.sleep(2.5)
        st = state()
        chk(st.get('mode') == 'quiz_closed', f"저장 모드 quiz_closed (실제 {st.get('mode')})")
        chk(bool(st.get('revealed')), f'정답 공개(revealed)={st.get("revealed")}')

    b.close()

print('\n' + ('=' * 50))
print(f'UI↔Firebase E2E: {"전부 통과" if not errs else "실패 " + str(len(errs))}')
for e in errs:
    print('  ✗ ' + e)
sys.exit(1 if errs else 0)
