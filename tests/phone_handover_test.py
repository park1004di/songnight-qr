#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""폰 갈아타기(기기 교체) 기능 검증.

  1) 폰 A가 테이블 로그인 → 정상 진입
  2) 폰 B가 같은 테이블 로그인 → '이미 로그인한 폰이 있습니다' 확인 화면
  3) '예' → B가 자리 takeover, A는 자동으로 로그아웃(투표도 막힘 — 서버가 'moved' 로 거절)
  4) 다른 테이블은 아무도 물어보지 않고 바로 진입

  python3 tests/phone_handover_test.py
"""
import json, os, socket, subprocess, sys, tempfile, time, urllib.request, urllib.parse

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIN = '1226'
errs = []


def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)[:140]) if (not cond and extra is not None) else ''))
    if not cond:
        errs.append(msg)


def free_port():
    s = socket.socket(); s.bind(('', 0)); p = s.getsockname()[1]; s.close(); return p


PORT = free_port()
BASE = 'http://127.0.0.1:%d' % PORT
DATA = tempfile.mkdtemp(prefix='handover-')
PW = {1: '1007', 7: '1049', 8: '1056'}   # 모의 공식(1000+n*7)


def api(action, **kw):
    p = {'action': action}
    d = kw.pop('d', None)
    p.update({k: str(v) for k, v in kw.items() if v is not None})
    if d is not None:
        p['d'] = json.dumps(d, ensure_ascii=False)
    with urllib.request.urlopen(BASE + '/api?' + urllib.parse.urlencode(p), timeout=20) as r:
        return json.loads(r.read().decode())


env = dict(os.environ, SN_SEED_MOCK_PWS='1', SN_DATA=DATA, PORT=str(PORT),
           SN_BACKEND=os.path.join(ROOT, 'docs', 'apps-script-backend.js'),
           SN_APP=os.path.join(ROOT, 'dist', 'songnight-single-php.html'))
srv = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'myanmar-server', 'server.js')], env=env,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
for _ in range(60):
    try:
        urllib.request.urlopen(BASE + '/api?action=version', timeout=3).read(); break
    except Exception:
        time.sleep(0.3)

try:
    api('seedDemo', pin=PIN)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ca, cb, cc = b.new_context(viewport={'width': 390, 'height': 844}), b.new_context(viewport={'width': 390, 'height': 844}), b.new_context(viewport={'width': 390, 'height': 844})
        A, Bp, C = ca.new_page(), cb.new_page(), cc.new_page()
        errs_js = []
        for pg in (A, Bp, C):
            pg.on('pageerror', lambda e: errs_js.append(str(e)))

        # 1) 폰 A 로그인
        A.goto(BASE + '/?table=7&pw=1049', wait_until='domcontentloaded')
        A.wait_for_timeout(6000)
        chk(A.locator('[data-testid=seat-ask]').count() == 0, '첫 로그인은 확인 화면 없음')
        chk('7번 테이블' in A.inner_text('body'), '폰 A 테이블 7 인식')

        # 2) 폰 B 로그인 → 확인 화면
        Bp.goto(BASE + '/?table=7&pw=1049', wait_until='domcontentloaded')
        Bp.wait_for_selector('[data-testid=seat-ask]', timeout=20000)
        chk(Bp.locator('[data-testid=seat-ask]').count() == 1, '폰 B에 "이미 로그인" 확인 화면')
        chk('이미 로그인한 폰이 있습니다' in Bp.inner_text('body'), '확인 문구 표시')

        # 3) 아니오 → 진입하지 않음
        Bp.click('[data-testid=seat-no]')
        Bp.wait_for_timeout(1200)
        chk('로그인하지 않았습니다' in Bp.inner_text('body'), '거절하면 안내 후 대기')

        # 4) 다시 시도 → 예 → takeover
        Bp.goto(BASE + '/?table=7&pw=1049', wait_until='domcontentloaded')
        Bp.wait_for_selector('[data-testid=seat-ask]', timeout=20000)
        Bp.click('[data-testid=seat-yes]')
        Bp.wait_for_timeout(7000)
        chk(Bp.locator('[data-testid=seat-ask]').count() == 0, '폰 B 자리 넘김 완료')

        # 5) 폰 A는 자동 로그아웃
        A.wait_for_selector('[data-testid=seat-kicked]', timeout=25000)
        chk(A.locator('[data-testid=seat-kicked]').count() == 1, '폰 A 자동 로그아웃 표시')

        # 6) 투표 모드에서 B만 투표 가능
        api('setMode', pin=PIN, mode='vote', open='true')
        Bp.wait_for_timeout(7000)
        r = api('vote', table=7, pw='1049', scores='8|7|9|8|7|9', dev=Bp.evaluate("()=>localStorage.getItem('sn_dev')||''"))
        chk(r.get('ok'), '폰 B 투표 접수', r)
        r2 = api('vote', table=7, pw='1049', scores='8|7|9|8|7|9', dev=A.evaluate("()=>localStorage.getItem('sn_dev')||''"))
        chk(not r2.get('ok') and r2.get('error') == 'moved', '폰 A 투표는 막힘', r2)

        # 7) 다른 테이블은 바로 진입
        C.goto(BASE + '/?table=8&pw=1056', wait_until='domcontentloaded')
        C.wait_for_timeout(6000)
        chk(C.locator('[data-testid=seat-ask]').count() == 0 and '8번 테이블' in C.inner_text('body'), '다른 테이블은 바로 진입')

        chk(not errs_js, 'JS 오류 없음', errs_js[:3])
        b.close()
finally:
    try:
        srv.terminate(); srv.wait(timeout=8)
    except Exception:
        pass

print('\n실패 %d건' % len(errs))
for e in errs:
    print('  - ' + str(e)[:160])
sys.exit(1 if errs else 0)
