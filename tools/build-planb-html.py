#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""비상 2안(v19-planb) — 구글 Apps Script 가 화면을 직접 보내도록 붙여넣을 HTML 두 개를 만든다.

  python3 tools/build-planb-html.py
  → docs/planb/app.html     : index.html + style.css + config.js + credits-parse.js + app.js 를 한 파일로
                              (Apps Script 편집기에서 ＋ → HTML → 이름 'app' 으로 만들고 전부 붙여넣기)
  → docs/planb/poster.html  : 대기 포스터를 작게 줄여 글자로 바꾼 것(data:image/jpeg;base64,...)
                              (같은 방법으로 이름 'poster'. 없어도 화면은 돌아가고 무늬 배경만 보인다)

github.io 쪽 화면(index.html 등)은 바꾸지 않는다. 화면 코드를 고치면 이 스크립트를 다시 돌려 다시 붙여넣는다.
"""
import base64, io, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'docs', 'planb')


def read(p):
    return open(os.path.join(ROOT, p), encoding='utf-8').read()


def safe_js(s):
    # 인라인 <script> 안에서 문서가 끊기지 않게
    return s.replace('</script', '<\\/script')


STORAGE_SHIM = """(function(){
  function mem(){ var m={}; return { getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},
    setItem:function(k,v){m[k]=String(v);}, removeItem:function(k){delete m[k];}, clear:function(){m={};},
    key:function(i){return Object.keys(m)[i]||null;}, get length(){return Object.keys(m).length;} }; }
  ['localStorage','sessionStorage'].forEach(function(n){
    var ok=false; try{ var s=window[n]; s.setItem('__sn_t','1'); s.removeItem('__sn_t'); ok=true; }catch(e){}
    if(!ok){ try{ Object.defineProperty(window, n, {value:mem(), configurable:true}); }catch(e){} }
  });
})();"""


def main():
    os.makedirs(OUT, exist_ok=True)
    css = read('assets/style.css')
    head = ('<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8" />\n'
            '<meta name="theme-color" content="#0a1230" />\n'
            '<title>2026 미얀마 한인회 송년회 · QR 참여</title>\n'
            '<base target="_top">\n'
            '<style>\n' + css + '\n</style>\n</head>\n<body>\n<div id="app"></div>\n'
            '<noscript><p style="padding:24px;text-align:center">이 화면은 자바스크립트가 필요합니다.</p></noscript>\n')
    js = [
        '/*__SN_BOOT__*/',                    # 서버가 table·pw·screen·admin 값과 /exec 주소를 여기 넣는다
        # 구글 틀 안에서는 브라우저 설정(제3자 저장 차단 등)에 따라 localStorage 가 막힐 수 있다.
        # 막히면 화면이 멈추지 않게 메모리 저장소로 대신한다(새로고침하면 QR 을 다시 스캔하면 된다).
        STORAGE_SHIM,
        read('config.js'),
        read('credits-parse.js'),
        read('app.js'),
    ]
    body = ''.join('<script>\n' + safe_js(x) + '\n</script>\n' for x in js)
    html = head + body + '</body>\n</html>\n'
    ap = os.path.join(OUT, 'app.html')
    open(ap, 'w', encoding='utf-8').write(html)

    from PIL import Image
    im = Image.open(os.path.join(ROOT, 'assets', 'wait-poster.jpg')).convert('RGB')
    im.thumbnail((1280, 720))
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=72, optimize=True, progressive=True)
    data = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    pp = os.path.join(OUT, 'poster.html')
    open(pp, 'w', encoding='utf-8').write(data)
    for f in (ap, pp):
        print(f, os.path.getsize(f), 'bytes')


if __name__ == '__main__':
    main()
