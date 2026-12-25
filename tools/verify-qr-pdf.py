#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""테이블 QR 스티커 PDF 검증 — QR 을 해독해서 주소·테이블·비밀번호를 확인한다.

    python3 tools/verify-qr-pdf.py <qr.pdf> [--expect-host songnight.gotomyanmar.com] [--pws docs/table-passwords.txt]

확인하는 것
  · QR 개수(40개여야 함) · 테이블 번호(1~40, 중복 없음)
  · 전부 같은 주소(host)인지
  · QR 에 들어간 비밀번호가 실제 표 비밀번호와 맞는지
"""
import argparse, json, os, re, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def decode(pdf):
    tmp = tempfile.mkdtemp(prefix='qrpdf-')
    subprocess.run(['pdftoppm', '-r', '300', '-png', pdf, os.path.join(tmp, 'p')], check=True)
    found = {}
    for f in sorted(os.listdir(tmp)):
        if not f.endswith('.png'):
            continue
        out = subprocess.run(['zbarimg', '--quiet', '--raw', os.path.join(tmp, f)],
                             capture_output=True, text=True).stdout
        for line in out.splitlines():
            line = line.strip()
            m = re.match(r'^(https?://[^?]+)\?table=(\d+)&pw=(\d+)$', line)
            if m:
                found[int(m.group(2))] = (m.group(1), m.group(3))
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pdf')
    ap.add_argument('--expect-host', help='QR 에 들어갈 주소(예: songnight.gotomyanmar.com)')
    ap.add_argument('--pws', default=os.path.join(ROOT, 'docs', 'table-passwords.txt'))
    ap.add_argument('--tables', type=int, default=40)
    ap.add_argument('--expect', help='이 번호들만 검사(쉼표 구분). 예: 41,42,43,44')
    a = ap.parse_args()

    found = decode(a.pdf)
    ok = True
    print('해독된 QR: %d개' % len(found))
    want = [int(x) for x in a.expect.split(',') if x.strip()] if a.expect else list(range(1, a.tables + 1))
    if sorted(found.keys()) != sorted(want):
        print('!! %s 여야 합니다' % (a.expect or ('1~%d' % a.tables))); ok = False
    missing = [n for n in want if n not in found]
    if missing:
        print('!! 해독 안 된 테이블:', missing); ok = False
    hosts = sorted(set(u.split('?')[0] for u, _ in found.values()))
    print('주소:', hosts)
    if a.expect_host:
        bad = [h for h in hosts if a.expect_host not in h]
        if bad:
            print('!! 다른 주소가 섞여 있음:', bad); ok = False
    if os.path.exists(a.pws):
        raw = open(a.pws, encoding='utf-8').read()
        pws = {int(k): str(v) for k, v in re.findall(r'(\d{1,2})\s*[:=\s]\s*(\d{4})', raw)}
        diff = [(n, pw, pws.get(n)) for n, (_, pw) in found.items() if pws.get(n) != pw]
        if diff:
            print('!! 비밀번호 불일치:', diff[:10]); ok = False
        else:
            print('비밀번호: %d/%d 일치' % (len(found), len(found)))
    else:
        print('(비밀번호 대조 파일 없음:', a.pws, ')')
    print('PASS' if ok else 'FAIL')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
