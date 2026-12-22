#!/usr/bin/env python3
"""미얀마(양곤) 회선에서 운영 주소가 실제로 열리는지 외부 프로브로 확인한다.

무료 API: Globalping (https://globalping.io) — 미얀마 프로브가 실제 양곤 회선에서 요청을 보낸다.
  · 운영 화면  https://park1004di.github.io/songnight-qr/
  · 백엔드     https://script.google.com/macros/<ID>/exec?action=version

    python3 tools/check-myanmar-access.py

주의: Globalping 은 'path 에 쿼리문 포함'을 지원하지 않는다(?가 붙으면 404 가 된다).
      백엔드는 쿼리 없이(302) 접속 가능 여부만 확인하고, 실제 응답은 로컬에서 함께 찍는다.
"""
import json, sys, time, urllib.request, urllib.parse

API = 'https://api.globalping.io/v1/measurements'
SITE = 'park1004di.github.io'
SITE_PATH = '/songnight-qr/'
API_HOST = 'script.google.com'
EXEC = 'AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg'
EXEC_PATH = '/macros/s/%s/exec' % EXEC
COUNTRY = 'MM'


def post(payload):
    req = urllib.request.Request(API, data=json.dumps(payload).encode(),
                                 headers={'Content-Type': 'application/json', 'Accept': 'application/json'})
    return json.loads(urllib.request.urlopen(req, timeout=45).read())


def get(url):
    return json.loads(urllib.request.urlopen(url, timeout=45).read())


def probe(label, target, path):
    r = post({'type': 'http', 'target': target,
              'locations': [{'country': COUNTRY}],
              'measurementOptions': {'request': {'method': 'GET', 'path': path}}})
    rid = r.get('id')
    if not rid:
        print('%-10s 측정 요청 실패: %s' % (label, r.get('error', {}).get('message', '')))
        return
    for _ in range(20):
        time.sleep(3)
        d = get('%s/%s' % (API, rid))
        if d.get('status') == 'finished':
            break
    for res in d.get('results', []):
        p = res['probe']; r2 = res['result']
        print('%-10s %s / %s (ASN %s) → HTTP %s, %.2f초' % (
            label, p.get('city'), p.get('network'), p.get('asn'),
            r2.get('statusCode'), ((r2.get('timings') or {}).get('total') or 0) / 1000.0))


def local(url):
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=45) as r:
            body = r.read(200).decode('utf-8', 'replace')
            print('로컬 확인   %s → HTTP %s, %s' % (url[:70], r.status, body[:90]))
    except Exception as e:
        print('로컬 확인   %s → 실패 %s' % (url[:70], e))


if __name__ == '__main__':
    print('=== 미얀마(양곤) 프로브 측정 ===')
    probe('운영 화면', SITE, SITE_PATH)
    probe('백엔드', API_HOST, EXEC_PATH)
    print('=== 내 위치에서 직접 확인 ===')
    local('https://%s%s' % (SITE, SITE_PATH))
    local('https://%s%s?action=version' % (API_HOST, EXEC_PATH))
