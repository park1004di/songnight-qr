#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""테이블별 QR 스티커 인쇄본 생성 (A4, 한 장에 10개, 기본 1~44번)

각 스티커에 담기는 것:
  - 큰 테이블 번호
  - QR 코드 (주소 + 비밀번호를 그대로 실어 둬서 '스캔만' 하면 바로 들어감)
  - 4자리 비밀번호 (QR 스캔이 안 될 때 직접 입력용 — QR 스티커 옆에 적혀 있다는 안내와 일치)
  - 행사명

사용법:
  python3 tools/make-table-qr.py [--pws live-pws.json] [--outdir <디렉터리>]
  (비밀번호는 실서버 listTablePws(관리자 PIN) 또는 docs/table-passwords.txt 에서 가져온다)
"""
import argparse, io, json, os, re, sys, urllib.parse, urllib.request

BASE = 'https://park1004di.github.io/songnight-qr/'
API = ('https://script.google.com/macros/s/'
       'AKfycbwx_appi5DMa-pJ_s-Zu-lSpWpxsOiYxPaXG1qOsUqRrWn3mr0lAe2098vgJ67CDavHjg/exec')
TABLES = 44
FIRST = 1
PER_PAGE = 10
EVENT = '2026 미얀마 한인회 송년회 · 가왕전 · 퀴즈'


def pws_from_live(pin):
    u = API + '?' + urllib.parse.urlencode({'action': 'listTablePws', 'pin': pin})
    d = json.loads(urllib.request.urlopen(u, timeout=30).read())
    return {int(n): str(p) for n, p in d['pws']}


def pws_from_file(path):
    txt = open(path, encoding='utf-8').read()
    found = dict(re.findall(r'(\d{1,2})\s*[:=\s]\s*(\d{4})', txt))
    return {int(k): v for k, v in found.items()}


def qr_svg(url, box=12, border=3):
    import qrcode
    from qrcode.image.svg import SvgPathImage
    img = qrcode.make(url, image_factory=SvgPathImage, box_size=box, border=border,
                      error_correction=qrcode.constants.ERROR_CORRECT_M)
    buf = io.BytesIO()
    img.save(buf)
    svg = buf.getvalue().decode('utf-8')
    return svg.replace('<?xml version="1.0" standalone="yes"?>', '').strip()


def build_html(pws, title_suffix='', base=None):
    pages = []
    for start in range(FIRST, TABLES + 1, PER_PAGE):
        cards = []
        for n in range(start, min(start + PER_PAGE, TABLES + 1)):
            pw = pws[n]
            url = f'{(base or BASE)}?table={n}&pw={pw}'
            cards.append(f"""
      <div class="card">
        <div class="left">
          <div class="no">{n}</div>
          <div class="nolab">번 테이블</div>
          <div class="pwlab">비밀번호</div>
          <div class="pw">{pw}</div>
        </div>
        <div class="qr">{qr_svg(url)}</div>
        <div class="foot">{EVENT}</div>
      </div>""")
        first = start == FIRST
        head = f"""<header><h1>{EVENT} — 테이블별 QR</h1>
          <p>QR 을 스캔하면 이 테이블로 바로 들어갑니다 · 스캔이 안 되면 <b>비밀번호</b> 를 직접 입력하세요</p>
          <p class="sheetno">{(start - FIRST) // PER_PAGE + 1}장 · {start}~{min(start + PER_PAGE - 1, TABLES)}번 테이블</p></header>""" if first else f"""<header class="sub"><h1>테이블별 QR</h1><p class="sheetno">{(start - FIRST) // PER_PAGE + 1}장 · {start}~{min(start + PER_PAGE - 1, TABLES)}번 테이블</p></header>"""
        pages.append(f'<section class="page">{head}<div class="grid">{"".join(cards)}</div></section>')
    return f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>테이블별 QR {title_suffix}</title>
<style>
  @page {{ size: A4 portrait; margin: 8mm; }}
  * {{ box-sizing: border-box; }}
  body {{ margin:0; font-family:'Noto Sans CJK KR','NanumGothic','Apple SD Gothic Neo',sans-serif; color:#1a1330; }}
  .page {{ page-break-after: always; width:194mm; }}
  .page:last-child {{ page-break-after: auto; }}
  header {{ border-bottom:2px solid #c8a24a; padding-bottom:2.5mm; margin-bottom:3.5mm; }}
  header h1 {{ margin:0 0 1.5mm; font-size:15pt; color:#2a1a5e; letter-spacing:-.2px; }}
  header p {{ margin:0; font-size:9.5pt; color:#5b5170; }}
  header .sheetno {{ margin-top:1mm; font-size:9pt; color:#8a7fb0; }}
  header.sub {{ padding-bottom:1.5mm; margin-bottom:2.5mm; }}
  header.sub h1 {{ font-size:12pt; }}
  .grid {{ display:grid; grid-template-columns:1fr 1fr; grid-auto-rows:48mm; gap:3.5mm 4mm; }}
  .card {{ border:1.4pt solid #2a1a5e; border-radius:4mm; padding:3mm 3.5mm;
           display:flex; align-items:center; gap:3mm; position:relative; background:#fff;
           break-inside:avoid; }}
  .left {{ width:33mm; text-align:center; flex:none; }}
  .no {{ font-size:30pt; font-weight:800; line-height:.95; color:#2a1a5e; }}
  .nolab {{ font-size:8.5pt; color:#6b6180; margin-top:-1mm; }}
  .pwlab {{ margin-top:2.5mm; font-size:8pt; color:#8a7fb0; letter-spacing:.5px; }}
  .pw {{ font-size:21pt; font-weight:700; letter-spacing:3px; color:#b8860b;
         font-family:'Noto Sans Mono CJK KR','NanumGothic',monospace; }}
  .qr {{ flex:1; display:flex; align-items:center; justify-content:center; }}
  .qr svg {{ width:41mm; height:41mm; display:block; }}
  .foot {{ position:absolute; left:4mm; right:4mm; bottom:1.6mm; text-align:center;
           font-size:7pt; color:#9a92ad; }}
</style></head>
<body>{"".join(pages)}</body></html>"""


def main():
    global BASE, FIRST, TABLES
    ap = argparse.ArgumentParser()
    ap.add_argument('--pws', help='비밀번호 JSON(테이블번호:비밀번호) 또는 docs/table-passwords.txt 경로')
    ap.add_argument('--pin', default='1226', help='실서버에서 가져올 때 관리자 PIN')
    ap.add_argument('--outdir', default='/tmp/opencode/qr')
    ap.add_argument('--base', default=BASE,
                    help='QR 에 들어갈 사이트 주소(미러 주소로 바꿀 때 사용). 예: https://script.google.com/macros/s/ID/exec')
    ap.add_argument('--first', type=int, default=FIRST)
    ap.add_argument('--last', type=int, default=TABLES)
    args = ap.parse_args()
    FIRST, TABLES = args.first, args.last
    BASE = args.base if args.base.endswith('/') else args.base + '/'

    if args.pws and args.pws.endswith('.json'):
        pws = {int(k): str(v) for k, v in json.load(open(args.pws, encoding='utf-8')).items()}
    elif args.pws:
        pws = pws_from_file(args.pws)
    else:
        pws = pws_from_live(args.pin)
    missing = [n for n in range(FIRST, TABLES + 1) if n not in pws]
    if missing:
        print('비밀번호 없음:', missing, file=sys.stderr); sys.exit(1)

    os.makedirs(args.outdir, exist_ok=True)
    html = build_html(pws, base=BASE)
    hp = os.path.join(args.outdir, 'table-qr.html')
    open(hp, 'w', encoding='utf-8').write(html)

    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = b.new_page()
        pg.goto('file://' + hp)
        pg.wait_for_timeout(800)
        pdf = os.path.join(args.outdir, f'테이블별 QR {FIRST}~{TABLES} 고투미얀마.pdf')
        pg.pdf(path=pdf, format='A4', print_background=True,
               margin={'top': '8mm', 'bottom': '8mm', 'left': '8mm', 'right': '8mm'})
        # 페이지별 PNG 미리보기는 pdftoppm 으로 (정확한 페이지 단위)
        b.close()
    print('완료:', pdf)
    for f in sorted(os.listdir(args.outdir)):
        print('  ', f, os.path.getsize(os.path.join(args.outdir, f)), 'bytes')


if __name__ == '__main__':
    main()
