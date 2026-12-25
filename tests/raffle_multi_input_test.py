#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""행운권 '한 경품에 여러 당첨 번호' 회귀 검증 (v20 통합본).

배경: 당첨 번호 문자열이 20자로 잘리던 문제(직접 입력 경로)가 남아 있었고,
      쉼표가 아닌 공백으로 번호를 나열하면 '이미 사용된 번호' 로 인식하지 못했었다.

  1) setPrizeWinner 로 15개 번호 직접 입력 → 15개 모두 유지(잘리지 않음)
  2) drawPrize count=10 → 10개 뽑기, 서로 다름
  3) 공백으로 나열한 당첨 번호도 다음 추첨에서 제외됨(경품 간 중복 없음)
  4) setTicketRange 로 번호 1000개 담기(서버 생성 → 주소 길이 제한 없음)
  5) getState 왕복 후에도 당첨 번호 유지

  python3 tests/raffle_multi_input_test.py
"""
import json, os, socket, subprocess, sys, tempfile, time, urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIN = '1226'
errs = []


def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)[:200]) if (not cond and extra is not None) else ''))
    if not cond:
        errs.append(msg)


def free_port():
    s = socket.socket(); s.bind(('', 0)); p = s.getsockname()[1]; s.close(); return p


PORT = free_port()
BASE = 'http://127.0.0.1:%d/' % PORT
DATA = tempfile.mkdtemp(prefix='raffle-multi-')
env = dict(os.environ, SN_SEED_MOCK_PWS='1', SN_DATA=DATA, PORT=str(PORT),
           SN_BACKEND=os.path.join(ROOT, 'docs', 'apps-script-backend.js'),
           SN_APP=os.path.join(ROOT, 'dist', 'songnight-single-php.html'))
srv = subprocess.Popen(['node', os.path.join(ROOT, 'tools', 'myanmar-server', 'server.js')], env=env,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
for _ in range(60):
    try:
        urllib.request.urlopen(BASE + 'api?action=version', timeout=3).read(); break
    except Exception:
        time.sleep(0.3)


def api(action, **kw):
    params = {'action': action}
    d = kw.pop('d', None)
    params.update({k: str(v) for k, v in kw.items() if v is not None})
    if d is not None:
        params['d'] = json.dumps(d, ensure_ascii=False)
    url = BASE + 'api?' + urllib.parse.urlencode(params)
    try:
        with urllib.request.urlopen(url, timeout=40) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return {'ok': False, 'error': 'http%d' % e.code}


try:
    v = api('version')
    chk(str(v.get('version','')).startswith('v2'), '버전 확인(%s)' % v.get('version'), v)

    # 경품 3개 준비(당첨번호 없음)
    r = api('setPrizes', pin=PIN, d={'prizes': [{'name': '경품 A', 'number': ''}, {'name': '경품 B', 'number': ''},
                                              {'name': '경품 C', 'number': ''}]})
    chk(r.get('ok'), '경품 3개 준비', r)

    # 1) 직접 입력 15개 → 안 잘림
    many = ','.join(str(x) for x in range(3000, 3015))
    r = api('setPrizeWinner', pin=PIN, index=0, number=many)
    got = r.get('number') or ''
    chk(r.get('ok') and len(got.split(',')) == 15, '직접 입력 15개 번호 유지', got)

    # 2) 번호 풀 1000개(서버 생성)
    r = api('setTicketRange', pin=PIN, **{'from': 1, 'to': 1000})
    chk(r.get('ok') and r.get('count') == 1000, '번호 1000개 서버 생성 담기', r.get('count'))

    # 3) 10개 뽑기
    r = api('drawPrize', pin=PIN, index=1, count=10)
    nums = (r.get('number') or '').split(',')
    chk(r.get('ok') and len(nums) == 10, '한 경품에 10개 뽑기', r.get('number'))
    chk(len(set(nums)) == len(nums), '뽑은 10개가 서로 다름', nums)

    # 4) 경품 간 중복 없음(경품 A 의 번호는 다시 뽑히지 않음)
    r2 = api('drawPrize', pin=PIN, index=2, count=10)
    nums2 = (r2.get('number') or '').split(',')
    chk(r2.get('ok') and len(nums2) == 10, '다른 경품 10개 뽑기', r2.get('number'))
    chk(not (set(nums) & set(nums2)), '경품 간 중복 없음', set(nums) & set(nums2))
    chk(not (set(range(3000, 3015)) & set(nums2)), '이미 당첨된 번호 재당첨 없음', set(range(3000, 3015)) & set(nums2))

    # 5) 공백으로 나열한 당첨 번호도 '사용됨' 으로 처리
    r = api('setPrizeWinner', pin=PIN, index=0, number='5000 5001 5002')
    chk(r.get('ok') and len((r.get('number') or '').split()) == 3, '공백 구분 3개 번호 입력', r.get('number'))
    r = api('drawPrize', pin=PIN, index=1, count=20)
    nxt = set((r.get('number') or '').split(','))
    chk(not ({'5000', '5001', '5002'} & nxt), '공백 구분 당첨 번호도 재당첨 안 됨', {'5000', '5001', '5002'} & nxt)

    # 6) 왕복 유지
    st = api('getState')
    p = st.get('prizes') or []
    chk(len((p[0].get('number') or '').replace(',', ' ').split()) == 3, 'getState 왕복: 경품 A 3개 유지', p[0].get('number'))
    chk(len((p[1].get('number') or '').split(',')) == 20, 'getState 왕복: 경품 B 20개 유지', p[1].get('number'))
finally:
    srv.terminate()
    try:
        out = srv.communicate(timeout=10)[0].decode('utf-8', 'ignore')
    except Exception:
        out = ''
    if errs:
        print('\n--- 서버 로그(뒤쪽) ---')
        print('\n'.join(out.splitlines()[-25:]))

print('\n결과: %d건 실패' % len(errs))
sys.exit(1 if errs else 0)
