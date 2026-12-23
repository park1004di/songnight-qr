#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""미얀마용 '단일 HTML' 앱 만들기 (Apps Script 가 직접 서빙할 수 있는 형태).

왜 이것이 필요한가
  - 미얀마 통신망에서 github.io 가 막히면 QR 에 찍힌 주소가 그대로 죽는다.
  - script.google.com 은 미얀마에서 정상 동작이므로, **구글 서버가 앱을 직접 서빙**하면 된다.
  - Apps Script 는 여러 파일을 상대경로로 나눠 Serve 할 수 없다 → 앱을 한 파일로 묶는다.

만드는 것
  dist/songnight-single.html
    · assets/style.css        → <style> 로 인라인
    · config.js / credits-parse.js / app.js → <script> 로 인라인
    · firebase 파일은 제외 (BACKEND 가 appsscript 이라 쓰이지 않는다)
    · 대기화면 포스터(wait-poster.jpg) → data URI 로 인라인 (외부 요청 0)
    · app.js 패치 3곳
        1) location.search 대신 window.SN_QS (HtmlService 안에서도 ?table=1 이 정확히 전달되게)
        2) WAIT_FILES 비움 + W.file 을 포스터 data URI 로 (포스터 탐색 요청이 없어짐)
        3) waitMediaHtml 의 캐시버전 ?w= 를 data URI 에 붙이지 않게
        4) 준비영상 mp4 는 미러에 없음 → 빈 소스(폴백 포스터가 뜨게)

    python3 tools/build-single-html.py
"""
import base64, io, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
OUT = os.path.join(DIST, 'songnight-single.html')


def read(p):
    with open(os.path.join(ROOT, p), encoding='utf-8') as f:
        return f.read()


def poster_data_uri():
    """대기화면 포스터 — 용량을 줄이되 1920x1080 해상도는 유지."""
    from PIL import Image
    src = Image.open(os.path.join(ROOT, 'assets', 'wait-poster.jpg')).convert('RGB')
    if src.size != (1920, 1080):
        src = src.resize((1920, 1080), Image.LANCZOS)
    buf = io.BytesIO()
    src.save(buf, 'JPEG', quality=72, optimize=True, progressive=True)
    b = buf.getvalue()
    print('포스터 %d KB → data URI %.0f KB' % (len(b) / 1024, len(b) * 4 / 3 / 1024))
    return 'data:image/jpeg;base64,' + base64.b64encode(b).decode('ascii')


def patch_app(js, poster, video_src=''):
    before = js
    # 1) 쿼리 파라미터는 서버가 넣어 준 window.SN_QS 를 우선 사용
    js = js.replace(
        "const qs = new URLSearchParams(location.search);",
        "const qs = new URLSearchParams(window.SN_QS || location.search);")
    # 2) 포스터를 직접 물고 쓰므로 탐색(HEAD 요청) 대상 목록은 비운다
    js = re.sub(r"const WAIT_FILES = \[[^\]]*\];",
                "const WAIT_FILES = [];", js)
    js = js.replace("const W = { file:'', tag:'' };",
                    "const W = { file:%s, tag:'mirror' };" % json_str(poster))
    # 3) data URI 에는 캐시버전 쿼리를 붙이지 않는다
    js = js.replace("const src = W.file + '?w=' + W.tag;",
                    "const src = W.file.indexOf('data:') === 0 ? W.file : (W.file + '?w=' + W.tag);")
    # 4) 준비영상 mp4 는 미러에 없다 → 소스를 비워 포스터 폴백이 뜨게 한다
    if video_src:
        js = js.replace('<video id="sVideo" src="assets/transit-video.mp4"',
                        '<video id="sVideo" src="%s"' % video_src)
    else:
        js = js.replace('<video id="sVideo" src="assets/transit-video.mp4"',
                        '<video id="sVideo" src=""')
    if js == before:
        raise SystemExit('app.js 패치가 하나도 적용되지 않았다 — app.js 가 바뀌었는지 확인')
    return js


def json_str(s):
    return '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'


def build(api_base=None, out=None, video_src=''):
    css = read('assets/style.css')
    cfg = read('config.js')
    if api_base:
        import re as _re
        cfg2 = _re.sub(r'API_URL:\s*"[^"]*"', 'API_URL: "%s"' % api_base, cfg)
        if cfg2 == cfg:
            raise SystemExit('config.js 의 API_URL 을 찾지 못했습니다')
        cfg = cfg2
    cp = read('credits-parse.js')
    app = patch_app(read('app.js'), poster_data_uri(), video_src)

    html = ['<!doctype html>', '<html lang="ko">', '<head>', '<meta charset="utf-8" />',
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
            '<meta name="theme-color" content="#0a1230" />',
            '<title>2026 미얀마 한인회 송년회 · QR 참여</title>',
            '<script>window.SN_QS="__SN_QS__";</script>',
            '<style>', css, '</style>', '</head>', '<body>',
            '<div id="app"></div>',
            '<noscript><p style="padding:24px;text-align:center">이 화면은 자바스크립트가 필요합니다.</p></noscript>',
            '<script>', cfg, '</script>',
            '<script>', cp, '</script>',
            '<script>', app, '</script>',
            '</body>', '</html>']
    body = '\n'.join(html)
    os.makedirs(DIST, exist_ok=True)
    path = out or OUT
    d = os.path.dirname(path)
    if d:
        os.makedirs(d, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(body)
    print('완료: %s (%.0f KB)' % (path, len(body.encode('utf-8')) / 1024))
    return path


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--api-base', help='config.js 의 API_URL 을 이 값으로 바꾼다 (예: __SN_API__ 는 서버가 치환)')
    ap.add_argument('--out', help='출력 파일 경로')
    ap.add_argument('--video-src', default='',
                    help='준비영상 주소(같은 서버에서 제공할 때 예: assets/transit-video.mp4). 비우면 포스터 폴백')
    a = ap.parse_args()
    build(a.api_base, a.out, a.video_src)
