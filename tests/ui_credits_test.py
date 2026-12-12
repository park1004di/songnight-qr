#!/usr/bin/env python3
"""후원자 영상(엔딩 크레딧) 테스트 — 줄 해석 29곳 · 스크롤 진행 · 마지막 인사 정지 · 폴링 중 재시작 없음 ·
1920 화면 글자 크기 · 반복 재생 · 관리자 저장/미리보기 · 참가자 폰 · 대기화면 복귀 · 옛 서버 안내
먼저 실행: node tests/mock-server.mjs . 8841 200     (SN_BASE 로 주소 변경 가능)
"""
import os, sys, json, time, urllib.request, urllib.parse, subprocess
from playwright.sync_api import sync_playwright
B = os.environ.get('SN_BASE', 'http://127.0.0.1:8841/')
# SN_REAL=1: tools/apps-script-backend-server.js(실제 서버 코드) 에 붙여 돌린다 — 목서버 전용 흉내(__votes·옛 서버)는 건너뛴다
REAL = os.environ.get('SN_REAL') == '1'
HERE = os.path.dirname(os.path.abspath(__file__))
EXP = json.load(open(os.path.join(HERE, 'fixtures/credits-expected.json'), encoding='utf8'))
SAMPLE = open(os.path.join(HERE, 'fixtures/credits-sample.txt'), encoding='utf8').read()
errs = []; npass = 0
def chk(c, m):
    global npass
    print(('PASS ' if c else 'FAIL ') + m)
    if c: npass += 1
    else: errs.append(m)
def api(action, **kw):
    q = {'action': action}; d = {}
    for k, v in kw.items():
        if isinstance(v, bool): v = 'true' if v else 'false'
        d[k] = v
        if len(str(v)) < 300: q[k] = str(v)
    q['d'] = json.dumps(d, ensure_ascii=False)
    with urllib.request.urlopen(B + 'api?' + urllib.parse.urlencode(q)) as r: return json.loads(r.read().decode())

# 0) 해석기 단독: 원문(번호·역슬래시 포함) / 번호 뺀 기본 목록 둘 다 29곳 기대값과 같다
node = subprocess.run(['node', '-e', '''
const c=require(process.argv[1]); const fs=require("fs");
const s=c.parseCredits(fs.readFileSync(process.argv[2],"utf8")); const d=c.creditsView({});
console.log(JSON.stringify({s, d}));''', os.path.join(HERE, '../credits-parse.js'), os.path.join(HERE, 'fixtures/credits-sample.txt')], capture_output=True, text=True)
R = json.loads(node.stdout)
chk(R['s'] == EXP, '원문(번호·\\ 포함) 해석 = 기대값 29곳 (제목·소제목 분리 포함)')
chk(R['d']['items'] == EXP['items'] and len(R['d']['items']) == 29, f"기본 목록(번호 뺀 상태) 해석 29곳 = 기대값 ({len(R['d']['items'])})")
chk(R['d']['heading'] == '2026 미얀마 한인회 송년의 밤' and R['d']['title'] == '❤️함께해주시는 분들❤️', '기본 제목·소제목')
by = {x['name']: x['detail'] for x in R['s']['items']}
chk(by.get('리얼스타 이수원 대표') == '협찬 200만쨧' and by.get('그린가멘 이한철 이사') == '협찬 100 만짯', '15·16번 다음 줄이 앞 항목 내용으로 합쳐짐')
chk(by.get('김진란-유진(톱테이 대표)') == '김치 400인분', "이름 속 '-' 유지, ':' 로 나눔")
chk(by.get('양곤시니어클럽') == '200만짯' and by.get('파리지엥 박구영 대표') == '200만짯', '구분자 없는 줄: 끝 금액/직함 뒤로 나눔')

api('__creditsOld', q='0'); api('__creditsNoStart', q='0')
api('seedDemo', pin='1226')
# 초기화해도 명단은 남으므로(설계) 기본 29곳으로 되돌려 놓고 시작
DEF = json.loads(subprocess.run(['node', '-e', 'console.log(JSON.stringify(require(process.argv[1]).CREDITS_DEFAULT))', os.path.join(HERE, '../credits-parse.js')], capture_output=True, text=True).stdout)
chk(api('setCredits', pin='1226', heading=DEF['heading'], title=DEF['title'], credits=DEF['credits'], end=DEF['end'], speed='normal').get('ok'), '시작 전 기본 29곳으로 저장')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    adm = b.new_page(viewport={'width': 820, 'height': 1200})
    ph = b.new_page(viewport={'width': 390, 'height': 800})
    for pg, nm in ((scr, 'screen'), (adm, 'admin'), (ph, 'phone')):
        pg.on('pageerror', lambda e, nm=nm: errs.append(f'{nm} js: {e}'))
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.keyboard.press('Enter')
    adm.wait_for_selector('[data-testid=act-song-main]')
    scr.goto(B + '?screen=auto'); ph.goto(B + '?table=3&pw=1021')
    adm.on('dialog', lambda d: d.accept())

    # 투표가 열린 상태에서 영상 → 확인 후 전환(이미 받은 표 유지), 폰은 감사 화면
    adm.click('[data-testid=act-vote-toggle]'); adm.wait_for_timeout(800)
    if REAL: api('vote', table=5, scores='9|8|7|6|5|4', pw='1035')
    else: api('__votes', list=json.dumps([[5, [9, 8, 7, 6, 5, 4]]]))
    adm.click('[data-testid=tab-transit]')
    chk(adm.locator('[data-testid=credits-preview] [data-testid=credits-prev-row]').count() == 29, '관리자 미리보기 29줄 (기본 목록)')
    chk('29곳' in adm.text_content('[data-testid=credits-count]'), '미리보기 줄 수 표시: ' + adm.text_content('[data-testid=credits-count]'))
    adm.click('[data-testid=act-credits-once]')
    scr.wait_for_selector('[data-kind=credits]', timeout=8000)
    chk(True, '마무리 화면 버튼 → 스크린 credits')
    st = api('getState')
    chk(st['mode'] == 'credits' and st['voteCount'] == 1, f"투표 열린 중 전환해도 받은 표 유지 (voteCount={st['voteCount']})")
    chk(st['credits']['loop'] is False and len(st['credits']['items']) == 29, 'getState credits: loop=false, items 29')
    ph.wait_for_function("()=>{const t=document.querySelector('[data-testid=guest-done]')?.innerText||'';return t.includes('축하')||t.includes('수고')}", timeout=12000)
    chk(True, '참가자 폰: 마무리 감사 화면')
    adm.wait_for_timeout(3500)
    chk('마무리' in adm.inner_text('[data-testid=admin-mode]'), '관리자 상태줄: ' + adm.inner_text('[data-testid=admin-mode]'))

    # 화면 행 = 기대값
    rows = scr.evaluate("()=>[...document.querySelectorAll('[data-testid=credit-row]')].map(r=>({name:r.querySelector('.cr-nm')?.textContent||'',detail:r.querySelector('.cr-dt')?.textContent||''}))")
    chk(rows == EXP['items'], f'스크린 크레딧 29줄 이름·내용 일치 ({len(rows)})')
    # 글자 크기 (1080p)
    fs = scr.evaluate("""()=>{const px=s=>parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
      return {nm:px('.cr-nm'),dt:px('.cr-dt'),hd:px('.cr-heading'),tt:px('.cr-title'),end:px('.cr-end')}}""")
    chk(fs['nm'] >= 46 and fs['dt'] >= 46, f"이름·내용 글자 46px 이상 ({fs['nm']:.0f}/{fs['dt']:.0f}px)")
    chk(fs['hd'] > fs['nm'] and fs['tt'] > fs['nm'] and fs['end'] > fs['nm'], f"제목·소제목·마지막 인사가 더 큼 ({fs['hd']:.0f}/{fs['tt']:.0f}/{fs['end']:.0f}px)")
    # 두 칸 정렬: 이름 오른쪽 끝 < 가운데 < 내용 왼쪽 끝, 정렬 방향
    geo = scr.evaluate("""()=>{const r=document.querySelector('.cr-row:not(.one)');const n=r.querySelector('.cr-nm'),d=r.querySelector('.cr-dt');
      const rn=document.createRange();rn.selectNodeContents(n);const rd=document.createRange();rd.selectNodeContents(d);
      return {nR:rn.getBoundingClientRect().right,dL:rd.getBoundingClientRect().left,na:getComputedStyle(n).textAlign,da:getComputedStyle(d).textAlign}}""")
    chk(geo['nR'] < 960 < geo['dL'] and geo['na'] == 'right' and geo['da'] == 'left', f"가운데 축 기준 왼쪽 이름(오른쪽 정렬)·오른쪽 내용(왼쪽 정렬) {geo}")
    lotte = scr.evaluate("""()=>{const r=[...document.querySelectorAll('.cr-row')].find(x=>x.textContent.includes('롯데호텔'));const d=r.querySelector('.cr-dt').getBoundingClientRect();return {h:d.height,r:d.right}}""")
    chk(lotte['h'] > fs['dt'] * 1.8 and lotte['r'] <= 1920, f"긴 내용(롯데호텔) 줄바꿈되어 화면 안 (높이 {lotte['h']:.0f}px)")

    # 제목 카드 → 스크롤 진행
    c0 = scr.evaluate('window.__credits')
    chk(c0['phase'] in ('title', 'scroll'), f"시작 단계 {c0['phase']}")
    scr.wait_for_function("()=>window.__credits && window.__credits.phase==='scroll' && window.__credits.y>40", timeout=15000)
    y1 = scr.evaluate('window.__credits.y'); scr.wait_for_timeout(2000); y2 = scr.evaluate('window.__credits.y')
    chk(y2 - y1 > 80, f'스크롤 진행 ({y1:.0f}→{y2:.0f}px / 2초)')
    tf = scr.evaluate("getComputedStyle(document.getElementById('crTrack')).transform")
    chk(tf.startswith('matrix'), 'transform 으로 이동 ' + tf[:40])
    # 폴링 중 재시작 없음: 6초(폴링 3회) 동안 시작 시각 그대로, 위치는 계속 증가, 화면 요소는 같은 것
    scr.evaluate("window.__mark = document.getElementById('crTrack')")
    sa = scr.evaluate('window.__credits.startedAt'); ys = []
    for _ in range(6): scr.wait_for_timeout(1000); ys.append(scr.evaluate('window.__credits.y'))
    same_el = scr.evaluate("window.__mark === document.getElementById('crTrack')")
    chk(same_el and scr.evaluate('window.__credits.startedAt') == sa and all(b2 > a2 for a2, b2 in zip(ys, ys[1:])), f'폴링 3회 지나도 처음부터 재시작 없음 (y {ys[0]:.0f}→{ys[-1]:.0f})')
    scr.screenshot(path='/tmp/opencode/credits_2_scroll.png')
    # 새로고침해도 이어서
    yb = scr.evaluate('window.__credits.y'); scr.reload(); scr.wait_for_selector('#crTrack'); scr.wait_for_timeout(1200)
    chk(scr.evaluate('window.__credits.y') > yb, '스크린을 새로고침해도 이어서 재생')
    # 다른 스크린(나중에 켠 것)도 같은 위치
    scr2 = b.new_page(viewport={'width': 1920, 'height': 1080}); scr2.goto(B + '?screen=auto'); scr2.wait_for_selector('#crTrack'); scr2.wait_for_timeout(1500)
    da = abs(scr2.evaluate('window.__credits.t') - scr.evaluate('window.__credits.t'))
    chk(da < 1.5, f'두 번째 스크린도 같은 위치 (차이 {da:.2f}초)'); scr2.close()

    # 마지막 인사: 끝 지점으로 시각을 당겨 확인 → 가운데에서 멈춤, 계속 유지
    scr.evaluate("CR.t0 = Date.now() - (6 + window.__credits.y1 / (72*innerHeight/1080) + 2)*1000")
    scr.wait_for_timeout(600)
    e1 = scr.evaluate("({c:window.__credits, r:document.querySelector('.cr-end').getBoundingClientRect().toJSON()})")
    chk(e1['c']['phase'] == 'end', '마지막 인사 단계 도달')
    cy = (e1['r']['top'] + e1['r']['bottom']) / 2
    chk(380 < cy < 640, f'마지막 인사가 화면 가운데 근처 (중심 {cy:.0f}px / 1080)')
    scr.wait_for_timeout(4000)
    e2 = scr.evaluate("({c:window.__credits, r:document.querySelector('.cr-end').getBoundingClientRect().toJSON()})")
    chk(e2['c']['phase'] == 'end' and abs(e2['r']['top'] - e1['r']['top']) < 1, '마무리 모드: 마지막 인사에서 멈춘 채 유지')
    chk('수고 많으셨습니다' in scr.inner_text('[data-testid=credits-end-text]'), '마지막 인사 문구')
    chk(scr.locator('.cr-end br').count() == 1, "줄바꿈 없이 쓴 인사도 문장 끝에서 두 줄로 ('다.'만 넘어가지 않음)")
    scr.wait_for_timeout(2600)
    scr.screenshot(path='/tmp/opencode/credits_3_end.png')

    # 처음부터 다시
    sa1 = scr.evaluate('window.__credits.startedAt')
    adm.click('[data-testid=act-credits-restart]')
    scr.wait_for_function(f"()=>window.__credits && window.__credits.startedAt !== {sa1} && window.__credits.phase==='title'", timeout=10000)
    chk(True, "'처음부터 다시' → 제목부터 재시작")
    scr.wait_for_timeout(2600); scr.screenshot(path='/tmp/opencode/credits_1_title.png')

    # 반복 모드: 한 바퀴 지나면 다시 처음부터
    adm.click('[data-testid=act-credits-loop]')
    scr.wait_for_function("()=>window.__credits && window.__credits.loop===true", timeout=10000)
    chk(api('getState')['credits']['loop'] is True, '반복 버튼 → loop=true')
    ph.wait_for_function("()=>document.querySelector('[data-testid=guest-done]')?.innerText.includes('감사합니다')", timeout=12000)
    chk(True, '참가자 폰: 반복(식사 시간) 감사 화면')
    scr.evaluate("CR.t0 = Date.now() - (6 + window.__credits.y1 / (72*innerHeight/1080) + 10 + 1.6 + 1)*1000")
    scr.wait_for_timeout(500)
    c = scr.evaluate('window.__credits')
    chk(c['loopN'] >= 1 and c['phase'] == 'title', f"반복: 마지막 인사 뒤 처음부터 다시 (loopN={c['loopN']}, {c['phase']})")
    scr.evaluate("CR.t0 = Date.now() - (6 + window.__credits.y1 / (72*innerHeight/1080) + 10.8)*1000")
    scr.wait_for_timeout(300)
    chk(scr.evaluate('window.__credits.phase') == 'fade', '반복: 마지막 인사 10초 뒤 어둡게 사라짐')

    # 관리자 저장 → 스크린 반영 (줄 추가, 번호·역슬래시 포함 원문)
    adm.click('[data-testid=credits-edit-open]')
    adm.fill('[data-testid=credits-list]', SAMPLE + '\n30. 테스트상사 홍길동 대표 - 50만짯\n')
    adm.fill('[data-testid=credits-end]', '올해 한 해 수고 많으셨습니다.\n감사합니다.')
    adm.wait_for_timeout(400)
    chk('30곳' in adm.inner_text('[data-testid=credits-count]'), '입력 중 미리보기 줄 수 갱신 30곳')
    adm.click('[data-testid=credits-save]')
    adm.wait_for_function("()=>document.querySelector('[data-testid=credits-msg]').textContent.includes('저장했습니다')", timeout=8000)
    chk(True, '영상 내용 저장 성공 표시')
    scr.wait_for_function("()=>document.querySelectorAll('[data-testid=credit-row]').length===30", timeout=8000)
    chk(True, '저장 → 스크린 30줄로 바로 반영')
    chk(scr.locator('.cr-end br').count() == 1, '마지막 인사 줄바꿈 반영')
    adm.reload(); adm.wait_for_selector('[data-testid=credits-list]', state='attached'); adm.wait_for_timeout(1500)
    chk('테스트상사' in adm.input_value('[data-testid=credits-list]'), '관리자 다시 열면 저장한 원문이 칸에 채워짐')

    # 대기 화면 복귀 → 포스터 정상
    adm.click('[data-testid=tab-transit]')
    adm.click('[data-testid=act-idle-credits]')
    scr.wait_for_selector('[data-kind=idle]', timeout=8000); scr.wait_for_timeout(1500)
    chk(scr.evaluate("()=>!!document.querySelector('#sWMedia img, #sWMedia video')"), '대기 화면 복귀 → 대기 포스터/영상 정상')
    chk(scr.evaluate('window.__credits') is None, '크레딧 애니메이션 정지')

    # 옛 서버: 안내만, 화면은 기본 목록으로 정상
    if REAL: b.close(); print(f'PASS {npass} / FAIL {len(errs)}'); print('ERRORS:', errs); sys.exit(1 if errs else 0)
    api('__creditsOld', q='1')
    adm.reload(); adm.wait_for_selector('[data-testid=credits-msg]', state='attached')
    adm.wait_for_function("()=>document.querySelector('[data-testid=credits-msg]').textContent.includes('서버 업데이트')", timeout=8000)
    chk(True, "옛 서버: 관리자에 '서버 업데이트가 필요' 안내")
    adm.click('[data-testid=tab-transit]'); adm.click('[data-testid=act-credits-once]')
    scr.wait_for_selector('[data-kind=credits]', timeout=8000); scr.wait_for_timeout(800)
    chk(scr.locator('[data-testid=credit-row]').count() == 29, '옛 서버여도 스크린은 기본 29곳으로 정상')
    chk(scr.evaluate('window.__credits.loop') is False, '옛 서버: 마무리(open=false) → 멈춤 모드')
    api('__creditsOld', q='0')
    api('setMode', pin='1226', mode='idle', open=False)
    b.close()

print(f'PASS {npass} / FAIL {len(errs)}')
print('ERRORS:', errs)
sys.exit(1 if errs else 0)
