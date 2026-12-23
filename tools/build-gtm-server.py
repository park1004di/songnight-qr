#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""고투미얀마 서버용 행사 서버 묶음(zip) 만들기.

  python3 tools/build-gtm-server.py [--seed seed.json] [--out 경로.zip]

  songnight-gtm.zip 안:
    server.js  backend.js(=docs/apps-script-backend.js 그대로)  setup.sh  remove.sh  seed.json
    public/    index.html · app.js · credits-parse.js · firebase-*.js · assets/(style.css·wait-poster.jpg·transit-video.mp4)
  config.js 는 서버가 직접 만들어 준다(API 주소 = 같은 서버의 /api). 화면 코드는 github.io 판과 한 글자도 다르지 않다.
"""
import argparse, json, os, shutil, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRV = os.path.join(ROOT, 'gtm-server')

PUBLIC = ['index.html', 'app.js', 'credits-parse.js', 'firebase-config.js', 'firebase-api.js',
          'assets/style.css', 'assets/wait-poster.jpg', 'assets/transit-video.mp4']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--seed', default=os.path.join(SRV, 'seed.json'))
    ap.add_argument('--out', default='/tmp/opencode/songnight-gtm.zip')
    a = ap.parse_args()
    if not os.path.exists(a.seed):
        sys.exit('seed.json 이 없습니다: ' + a.seed)
    json.load(open(a.seed, encoding='utf-8'))
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with zipfile.ZipFile(a.out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(os.path.join(SRV, 'server.js'), 'server.js')
        z.write(os.path.join(ROOT, 'docs', 'apps-script-backend.js'), 'backend.js')
        for f in ('setup.sh', 'remove.sh'):
            zi = zipfile.ZipInfo(f); zi.external_attr = 0o755 << 16; zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, open(os.path.join(SRV, f), 'rb').read())
        z.write(a.seed, 'seed.json')
        for f in PUBLIC:
            z.write(os.path.join(ROOT, f), 'public/' + f)
    print('완료:', a.out, os.path.getsize(a.out), 'bytes')


if __name__ == '__main__':
    main()
