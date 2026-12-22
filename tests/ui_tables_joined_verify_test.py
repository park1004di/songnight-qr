# v18-tables 독립 검증(MiniMax) — 클과장 구현의 빈 구간을 확인한다.
#   ① 서버 계약: 40대 동시 입장에서도 기록이 하나도 빠지지 않는가
#   ② 잘못된 비밀번호는 기록되지 않는가 / 같은 테이블 재접속은 중복 집계되지 않는가
#   ③ 폰 경로: QR(비밀번호 포함 URL) · 비밀번호 직접 입력 · 재접속 — 셋 다 '입장'으로 잡히는가
#   ④ 관리자 화면: 입장 목록·수, 미투표 집계, 기준 전환(입장 / 1~N), 기록 지우기
# 실행: python3 tests/ui_tables_joined_verify_test.py
#   환경변수 SN_BASE(모의 서버 주소) · SN_API_BASE(실 백엔드 로컬 주소)
import os, json, urllib.request, urllib.parse, subprocess, time, socket, sys
from playwright.sync_api import sync_playwright

B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
A = os.environ.get('SN_API_BASE', 'http://127.0.0.1:8793/api')
PIN = '1226'
ok = fail = 0
def chk(c, n, extra=''):
    global ok, fail
    if c: ok += 1; print('PASS', n)
    else: fail += 1; print('FAIL', n, extra)

MOCK_API = B.rstrip('/') + '/api'   # 모의 서버는 /api 경로
def api(a, base=None, **kw):
    u = (base or MOCK_API) + '?' + urllib.parse.urlencode(dict(action=a, **kw))
    return json.load(urllib.request.urlopen(u, timeout=20))
def pw(n): return str(1000 + n * 7)

def free_port():
    s = socket.socket(); s.bind(('', 0)); p = s.getsockname()[1]; s.close(); return p

# ── ① 서버 계약(실 백엔드 = docs/apps-script-backend.js 를 Apps Script 런타임 목으로 돌린 것) ──
print('== ① 서버 계약(실 백엔드 로컬) ==')
# 실 백엔드(문서/apps-script-backend.js 를 Apps Script 런타임 목으로 실행)가 떠 있어야 한다.
#   bash tools/run-joined-verify.sh
# 안 떠 있으면 이 항목만 건너뛴다(나머지 UI 검증은 그대로 진행).
try:
    api('version', base=A)
    HAS_API = True
except Exception as e:
    HAS_API = False
    print('SKIP ① 실 백엔드 미기동(%s) — tools/run-joined-verify.sh 로 실행' % str(e)[:60])
if HAS_API:
  api('seedDemo', base=A, pin=PIN)
  st = api('getState', base=A)
  chk(st.get('version') is None and isinstance(st.get('joinedTables'), list), 'v18 응답에 joinedTables 가 있다', json.dumps(st)[:120])
  chk(st.get('joinedTables') == [], '초기화 직후 입장 기록 0건', json.dumps(st.get('joinedTables')))

  # 40대 동시 입장 (실제 행사 상황을 흉내)
  import threading
  res = []
  def login(n):
    try: res.append(api('tableLogin', base=A, table=n, pw=pw(n)))
    except Exception as e: res.append({'ok': False, 'err': str(e)})
  t0 = time.time()
  th = [threading.Thread(target=login, args=(n,)) for n in range(1, 41)]
  for t in th: t.start()
  for t in th: t.join()
  el = time.time() - t0
  good = sum(1 for r in res if r.get('ok'))
  st = api('getState', base=A)
  j = st.get('joinedTables') or []
  chk(good == 40, '40대 동시 로그인 전부 성공', '성공 %d' % good)
  chk(len(j) == 40 and sorted(j) == list(range(1, 41)), '40대 동시에도 기록이 하나도 빠지지 않는다', '기록 %d건' % len(j))
  chk(j == sorted(j) and len(set(j)) == len(j), '기록이 정렬·중복 없이 들어 있다', json.dumps(j)[:120])
  print('   (동시 40대 로그인 소요 %.1f초)' % el)

  # 같은 테이블 재접속은 중복 집계되지 않는다
  api('tableLogin', base=A, table=7, pw=pw(7))
  api('tableLogin', base=A, table=7, pw=pw(7))
  st = api('getState', base=A)
  chk((st.get('joinedTables') or []).count(7) == 1, '같은 테이블 재접속은 1개로만 집계된다', json.dumps(st.get('joinedTables'))[:120])

  # 잘못된 비밀번호는 기록되지 않는다
  api('clearJoined', base=A, pin=PIN)
  api('tableLogin', base=A, table=11, pw='0000')
  st = api('getState', base=A)
  chk((st.get('joinedTables') or []) == [], '비밀번호가 틀리면 입장 기록되지 않는다', json.dumps(st.get('joinedTables')))
  chk(api('clearJoined', base=A, pin='0000').get('ok') is False, '기록 지우기는 PIN 없으면 거부된다')
  chk(api('clearJoined', base=A, pin=PIN).get('ok') is True, '기록 지우기(PIN)는 동작한다')

# ── ② 폰 경로 3종 (모의 서버) ──
print('== ② 폰 경로 + 관리자 화면(모의 서버) ==')
api('seedDemo', base=MOCK_API, pin=PIN); api('__joinedOld', base=MOCK_API, q='0')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    errs = []
    adm = b.new_context(viewport={'width': 1200, 'height': 900}).new_page()
    adm.on('pageerror', lambda e: errs.append(str(e))); adm.on('dialog', lambda d: d.accept())
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=vote-status]', timeout=15000)

    # (a) QR 스티커처럼 주소에 비밀번호가 박힌 폰
    c1 = b.new_context(viewport={'width': 390, 'height': 844}); ph1 = c1.new_page()
    ph1.on('pageerror', lambda e: errs.append(str(e)))
    ph1.goto(B + f'?table=4&pw={pw(4)}'); ph1.wait_for_selector('[data-testid=guest-body]', timeout=15000)
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-count]').textContent==='1'", timeout=15000)
    chk(True, 'QR(비밀번호 포함 주소)로 들어온 폰 → 입장 1곳')

    # (b) 비밀번호를 직접 입력하는 폰 (URL에 비밀번호 없음)
    c2 = b.new_context(viewport={'width': 390, 'height': 844}); ph2 = c2.new_page()
    ph2.on('pageerror', lambda e: errs.append(str(e)))
    ph2.goto(B + '?table=9')
    ph2.wait_for_selector('[data-testid=table-pw]', timeout=15000)
    ph2.fill('[data-testid=table-pw]', pw(9)); ph2.click('[data-testid=table-login]')
    ph2.wait_for_selector('[data-testid=guest-body]', timeout=15000)
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-count]').textContent==='2'", timeout=15000)
    chk(True, '비밀번호 직접 입력으로 들어온 폰 → 입장 2곳')

    # (c) 이미 들어온 폰이 화면을 다시 열 때 (재접속)
    ph1.reload(); ph1.wait_for_selector('[data-testid=guest-body]', timeout=15000)
    time.sleep(4)
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-count]').textContent==='2'", timeout=15000)
    chk(True, '이미 들어온 폰이 다시 열어도 중복 집계되지 않는다(2곳 유지)')

    # (d) 관리자 화면 표시
    jl = adm.inner_text('[data-testid=joined-list]')
    chk('4' in jl and '9' in jl, '관리자에 입장한 번호 목록이 보인다', jl)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '2', '투표 현황 분모가 입장한 테이블 수(2)', adm.inner_text('[data-testid=vote-table-count]'))
    miss = [x.inner_text() for x in adm.locator('[data-testid=vote-missing] .miss-t').all()]
    chk(miss == ['4', '9'], '미투표 목록 = 입장했지만 아직 투표 안 한 곳', str(miss))

    # (e) 직접 지정(1~30)
    adm.click('[data-testid=admin-tools] summary')
    adm.check('[data-testid=table-basis-count]'); adm.fill('[data-testid=table-count-input]', '30')
    adm.click('[data-testid=act-save-table-count]'); adm.wait_for_timeout(700)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '30', '1~30번 직접 지정 → 분모 30', adm.inner_text('[data-testid=vote-table-count]'))
    chk(adm.locator('[data-testid=vote-missing] .miss-t').count() == 30, '1~30번 직접 지정 + 투표 0 → 미투표 30곳', str(adm.locator('[data-testid=vote-missing] .miss-t').count()))

    # (f) 잘못된 값(0 / 99 / 공백)은 거부
    adm.fill('[data-testid=table-count-input]', '0'); adm.click('[data-testid=act-save-table-count]'); adm.wait_for_timeout(400)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '30', '잘못된 값(0)은 적용되지 않는다', adm.inner_text('[data-testid=vote-table-count]'))
    adm.fill('[data-testid=table-count-input]', '99'); adm.click('[data-testid=act-save-table-count]'); adm.wait_for_timeout(400)
    chk(adm.inner_text('[data-testid=vote-table-count]') == '30', '잘못된 값(99)은 적용되지 않는다', adm.inner_text('[data-testid=vote-table-count]'))

    # (g) 기록 지우기
    adm.check('[data-testid=table-basis-joined]'); adm.click('[data-testid=act-save-table-count]'); adm.wait_for_timeout(600)
    adm.click('[data-testid=act-clear-joined]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=joined-count]').textContent==='0'", timeout=15000)
    chk(adm.inner_text('[data-testid=joined-count]') == '0', '기록 지우기 → 입장 0곳')
    chk(adm.locator('[data-testid=vote-missing] .miss-t').count() == 30, '기록을 지우면 마지막 지정값(1~30) 기준으로 되돌아간다', str(adm.locator('[data-testid=vote-missing] .miss-t').count()))
    chk('1~30' in adm.inner_text('[data-testid=table-basis-info]'), '기준 안내 문구에 현재 기준이 보인다', adm.inner_text('[data-testid=table-basis-info]'))

    chk(not errs, '화면 오류 없음', str(errs[:3]))
    adm.locator('[data-testid=vote-status]').scroll_into_view_if_needed()
    adm.screenshot(path=os.environ.get('SN_SHOT', '/tmp/opencode/tables_joined_verify.png'))
    b.close()
print('ERRORS:', fail, '| 결과', ok, '통과 /', fail, '실패')
sys.exit(1 if fail else 0)
