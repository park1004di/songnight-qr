#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""행운권 '많이 뽑기' 지원 검증 (경품 하나에 여러 당첨 번호 + 번호 풀 대량 입력).

  1) setTicketRange 로 서버가 직접 번호 풀을 만든다(수천 개) — 주소 길이 제한을 안 받음
  2) drawPrize count=10 → 한 경품에 10개 당첨 번호가 그대로 들어간다(잘리지 않음)
  3) 다른 경품에서는 이미 뽑힌 번호를 다시 못 뽑는다
  4) getState 왕복 후에도 번호가 그대로다
  5) 경품 당첨번호를 직접 입력해도 길이 제한으로 잘리지 않는다

  python3 tests/raffle_many_test.py
"""
import json, os, socket, subprocess, sys, tempfile, time, urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIN = '1226'
errs = []


def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)[:160]) if (not cond and extra is not None) else ''))
    if not cond:
        errs.append(msg)


def free_port():
    s = socket.socket(); s.bind(('', 0)); p = s.getsockname()[1]; s.close(); return p


PORT = free_port()
BASE = 'http://127.0.0.1:%d/' % PORT
DATA = tempfile.mkdtemp(prefix='raffle-')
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
    # 1) 번호 풀 대량 입력 (서버가 직접 생성)
    r = api('setTicketRange', pin=PIN, **{'from': 1, 'to': 2000})
    chk(r.get('ok') and r.get('count') == 2000, 'setTicketRange 로 2000개 담기', r.get('count') or r.get('error'))
    st = api('getState')
    chk(len(st.get('tickets') or []) == 2000, '티켓 풀 2000개 저장됨', len(st.get('tickets') or []))

    # 2) 경품 2개 준비
    api('setPrizes', pin=PIN, d={'prizes': [{'name': '1등', 'number': None}, {'name': '2등', 'number': None}]})

    # 3) 한 경품에 10개 뽑기
    d1 = api('drawPrize', pin=PIN, index=0, count=10)
    nums1 = [x for x in str(d1.get('number') or '').split(',') if x]
    chk(d1.get('ok') and len(nums1) == 10, '한 번에 10개 뽑힘', d1.get('number') or d1.get('error'))
    chk(len(set(nums1)) == len(nums1), '뽑은 10개가 서로 다름', nums1)
    chk(all(1 <= int(x) <= 2000 for x in nums1 if x.isdigit()), '번호 범위 안의 값', nums1[:5])

    # 4) 잘리지 않고 저장/왕복
    st = api('getState')
    got = (st.get('prizes') or [{}])[0].get('number')
    chk(str(got) == str(d1.get('number')), '당첨 번호 10개가 잘리지 않고 왕복', got)

    # 5) 다른 경품은 이미 뽑힌 번호를 못 뽑는다
    d2 = api('drawPrize', pin=PIN, index=1, count=10)
    nums2 = [x for x in str(d2.get('number') or '').split(',') if x]
    chk(d2.get('ok') and len(nums2) == 10, '다른 경품도 10개 뽑힘', d2.get('number') or d2.get('error'))
    chk(not (set(nums1) & set(nums2)), '이미 뽑힌 번호는 중복 안 됨', list(set(nums1) & set(nums2))[:5])

    # 6) 당첨번호 직접 입력도 길이 제한으로 잘리지 않는다
    many = ','.join(str(i) for i in range(100, 130))
    api('setPrizes', pin=PIN, d={'prizes': [{'name': '1등', 'number': many}]})
    st = api('getState')
    chk((st.get('prizes') or [{}])[0].get('number') == many, '직접 입력 30개 번호가 그대로', (st.get('prizes') or [{}])[0].get('number'))
finally:
    try:
        srv.terminate(); srv.wait(timeout=8)
    except Exception:
        pass

print('\n실패 %d건' % len(errs))
for e in errs:
    print('  - ' + str(e)[:160])
sys.exit(1 if errs else 0)
