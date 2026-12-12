#!/usr/bin/env python3
"""대기화면(포스터) 테스트 — 남색·금빛 포스터 + 가운데 문구 + 움직이는 느낌
먼저 실행: node tests/mock-server.mjs . 8787 300
"""
import os, sys, time, json, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
B = os.environ.get('SN_BASE','http://127.0.0.1:8787/')
errs = []

def api(action, **params):
    q = {'action': action}
    q.update({k: str(v) for k, v in params.items()})
    with urllib.request.urlopen(B + 'api?' + urllib.parse.urlencode(q)) as r:
        return json.loads(r.read().decode())

def chk(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: errs.append(msg)

# 대기(idle) 상태로 맞춘다 (다른 테스트가 남긴 상태를 덮어씀)
api('setMode', mode='idle', open='false', pin='1226')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    scr.on('pageerror', lambda e: errs.append('screen js: ' + str(e)))
    scr.goto(B + '?screen=auto')
    scr.wait_for_timeout(4000)

    art = scr.evaluate("()=>{const m=document.querySelector('#sWMedia');return m?m.dataset.art:null;}")
    chk(art == 'poster', f'대기화면 포스터 배경 사용 (art={art})')

    title = scr.evaluate("()=>document.querySelector('.s-wtitle')?.textContent||''")
    chk(title.strip() == '한인회 송년의 밤', f'가운데 제목: {title!r}')

    tag = scr.evaluate("()=>document.querySelector('.s-wtag')?.textContent||''")
    chk('더 빛나는 내일을 위해' in tag, f'가운데 부제: {tag!r}')

    # 일시·시간·장소는 없음
    body = scr.evaluate("()=>document.querySelector('#sWMedia')?.innerText||''")
    chk(('12월' not in body) and ('시부터' not in body) and ('호텔' not in body),
        '일시·시간·장소 문구 없음')

    # 움직이는 느낌: 배경 이미지 애니메이션 + 금빛 입자
    anim = scr.evaluate("()=>{const i=document.querySelector('.wait-poster');return i?getComputedStyle(i).animationName:'none';}")
    chk(anim == 'posterFloat', f'배경 떠다니는 애니메이션 ({anim})')
    motes = scr.evaluate("()=>document.querySelectorAll('.s-motes i').length")
    chk(motes >= 6, f'떠오르는 금빛 입자 {motes}개')

    # 금빛·남색 톤
    color = scr.evaluate("()=>{const t=document.querySelector('.s-wtitle');return t?getComputedStyle(t).color:'';}")
    chk('232, 200, 119' in color, f'제목 금빛 ({color})')

    scr.screenshot(path='/tmp/opencode/wait_poster_test.png')

print('ERRORS:', errs)
sys.exit(1 if errs else 0)
