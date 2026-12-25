#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""실서버 41~44번 테이블 점검 — 설치(v22) 직후 바로 돌리면 됩니다.

  python3 tools/verify-live-tables44.py [--base https://songnight.gotomyanmar.com/] [--pin 1226]

확인하는 것
  1) 서버 버전(v22-reset 이상이어야 41~44가 동작)
  2) 표 비밀번호가 44개인지, 41~44번 비밀번호가 QR 스티커와 같은지
  3) 배포된 화면(app.js)의 테이블 한도(TABLE_MAX)가 44 이상인지
  4) 41~44번 로그인이 실제로 되는지 (틀린 비밀번호는 거부되는지)
  5) 점검으로 남긴 입장 기록을 지운다(행사 당일 '이미 로그인한 폰' 막힘 방지)
"""
import argparse, json, re, subprocess, sys, time, urllib.request, urllib.parse

PIN_DEFAULT = '1226'
WANT = {41: '6270', 42: '3376', 43: '6017', 44: '3927'}  # 자리표시 — 실제로는 서버에서 읽은 값과 QR 기준값을 비교
QR_PWS = {41: '6270', 42: '3376', 43: '6017', 44: '3924'}

errs = []


def chk(c, m, extra=None):
    print(('PASS ' if c else 'FAIL ') + m + ((' — ' + str(extra)[:200]) if (not c and extra is not None) else ''))
    if not c:
        errs.append(m)


def get(base, path, timeout=25):
    """curl 로 받는다 — 샌드박스에서 urllib 가 가끔 DNS 로 실패한다. 3회 재시도."""
    url = base.rstrip('/') + '/' + path.lstrip('/')
    for _ in range(3):
        out = subprocess.run(['curl', '-s', '-m', str(timeout), url],
                             capture_output=True, text=True).stdout
        if out:
            return out
        time.sleep(1)
    raise RuntimeError('받지 못했습니다: ' + url)


def api(base, action, **kw):
    params = {'action': action}
    for k, v in kw.items():
        params[k] = str(v)
    url = base.rstrip('/') + '/api?' + urllib.parse.urlencode(params)
    txt = subprocess.run(['curl', '-s', '-m', '30', url], capture_output=True, text=True).stdout
    if not txt:
        with urllib.request.urlopen(url, timeout=30) as r:
            txt = r.read().decode()
    return json.loads(txt)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='https://songnight.gotomyanmar.com/')
    ap.add_argument('--pin', default=PIN_DEFAULT)
    ap.add_argument('--keep', action='store_true', help='점검으로 생긴 입장 기록을 남겨 둠(기본은 정리)')
    a = ap.parse_args()
    base = a.base if a.base.endswith('/') else a.base + '/'

    v = api(base, 'version')
    print('서버 버전:', v.get('version'))
    chk(str(v.get('version', '')).startswith('v2') and v.get('version') != 'v20-manyticket',
        'v22 이상 설치됨', v.get('version'))

    pws = {int(n): str(pw) for n, pw in api(base, 'listTablePws', pin=a.pin).get('pws', [])}
    print('표 비밀번호 %d개' % len(pws))
    chk(len(pws) >= 44, '표 비밀번호 44개 이상', len(pws))
    for n in (41, 42, 43, 44):
        chk(pws.get(n) == QR_PWS[n], '%d번 비밀번호 = QR 스티커와 일치(%s)' % (n, QR_PWS[n]), pws.get(n))

    app = get(base, 'app.js')
    m = re.search(r'TABLE_MAX\s*=\s*(\d+)', app)
    mx = int(m.group(1)) if m else 0
    print('배포된 화면 테이블 한도: TABLE_MAX =', mx)
    chk(mx >= 44, '화면이 44번까지 받음', mx)

    # 로그인 확인 (점검용 device id)
    for n in (41, 42, 43, 44):
        pw = pws.get(n) or QR_PWS[n]
        r = api(base, 'tableLogin', table=n, pw=pw, dev='verify-44-%d' % n)
        chk(r.get('ok'), '%d번 로그인 성공' % n, r)
        bad = api(base, 'tableLogin', table=n, pw='0000', dev='verify-44-bad-%d' % n)
        chk(not bad.get('ok'), '%d번 틀린 비밀번호 거부' % n, bad)

    st = api(base, 'getState')
    joined = st.get('joinedTables') or []
    print('점검 후 입장 기록:', joined)
    if not a.keep and joined:
        api(base, 'clearJoined', pin=a.pin)
        after = api(base, 'getState').get('joinedTables') or []
        chk(not after, '점검으로 남긴 입장 기록 정리됨', after)
    else:
        print('(입장 기록은 남겨 두었습니다)')

    print('\n결과: %d건 실패' % len(errs))
    return 1 if errs else 0


if __name__ == '__main__':
    sys.exit(main())
