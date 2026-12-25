#!/usr/bin/env python3
"""초청공연 · 행운권 추첨 화면 테스트 (서버 계약 v17-guests-raffle)
먼저 실행: node tests/mock-server.mjs . 8787 300     (SN_BASE 로 주소 변경, SN_SHOTS=캡처 폴더)
확인: 관리자 두 섹션(기본 3줄·추가/빼기·저장) · 줄마다 띄우기 · 다음 무대 · 스크린 1920 글자 크기 ·
      경품 띄우기(긴장 화면) · 번호 발표 → 축하합니다 · 무작위 추첨 · 번호 여러 장 · 참가자 폰 ·
      경품 40개·발표 25건 모아보기 페이지 넘김(1/4…) · 25개 → 3페이지 · 새 당첨 시 그 쪽으로 이동 ·
      옛 서버(필드 없음) 안내 · 다른 화면 복귀 · JS 오류 없음
"""
import os, re, json, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
B = os.environ.get('SN_BASE', 'http://127.0.0.1:8787/')
SHOTS = os.environ.get('SN_SHOTS', '/tmp/opencode/sn-shots'); os.makedirs(SHOTS, exist_ok=True)
errs = []; npass = 0
def chk(c, m, extra=None):
    global npass
    print(('PASS ' if c else 'FAIL ') + m + ((' — ' + str(extra)[:160]) if (not c and extra is not None) else ''))
    if c: npass += 1
    else: errs.append(m)
def api(action, **kw):
    q = {'action': action}; d = {}
    for k, v in kw.items():
        d[k] = v
        if not isinstance(v, (list, dict)) and len(str(v)) < 300: q[k] = str(v)
    q['d'] = json.dumps(d, ensure_ascii=False)
    with urllib.request.urlopen(B + 'api?' + urllib.parse.urlencode(q)) as r: return json.loads(r.read().decode())
def st(): return api('getState')

api('seedDemo', pin='1226'); api('setGuests', pin='1226', guests=[]); api('setPrizes', pin='1226', prizes=[]); api('setTickets', pin='1226', tickets=[])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    scr = b.new_page(viewport={'width': 1920, 'height': 1080})
    adm = b.new_page(viewport={'width': 820, 'height': 1400})
    ph = b.new_page(viewport={'width': 390, 'height': 844})
    for pg, nm in ((scr, 'screen'), (adm, 'admin'), (ph, 'phone')): pg.on('pageerror', lambda e, nm=nm: errs.append(nm + ' js: ' + str(e)))
    scr.goto(B + '?screen=auto')
    adm.goto(B + '?admin=1'); adm.fill('[data-testid=admin-pin]', '1226'); adm.click('[data-testid=admin-login]')
    adm.wait_for_selector('[data-testid=tab-event]'); adm.click('[data-testid=tab-event]')
    ph.goto(B + '?table=7&pw=1049'); ph.wait_for_selector('[data-testid=guest-body]')

    # ① 초청공연 — 기본 3줄 · 추가/빼기 · 저장
    adm.wait_for_selector('[data-testid=guest-row-3]')
    chk(adm.locator('#gRows .g-row').count() == 3, '초청공연 기본 3줄')
    chk(adm.locator('[data-testid=ev-old]').is_hidden(), '새 서버: 업데이트 안내 숨김')
    adm.click('[data-testid=act-guest-add]'); adm.click('[data-testid=act-guest-add]')
    chk(adm.locator('#gRows .g-row').count() == 5, '+ 줄 추가 → 5줄')
    adm.click('[data-testid=act-guest-del]')
    chk(adm.locator('#gRows .g-row').count() == 4, '− 빼기 → 4줄')
    rows = [('한글학교', '곡A'), ('한글학교', '곡B'), ('양곤 한인교회 성가대', '고요한 밤 거룩한 밤')]
    for i, (g, s) in enumerate(rows, 1):
        adm.fill(f'[data-testid=guest-group-{i}]', g); adm.fill(f'[data-testid=guest-song-{i}]', s)
    adm.click('[data-testid=act-guest-save]'); adm.wait_for_selector('[data-testid=guest-msg]:has-text("저장했습니다")')
    chk(st()['guests'] == [{'group': g, 'song': s} for g, s in rows], '저장: 빈 줄 빼고 3줄이 서버에 (한글학교-곡A, 한글학교-곡B)')
    adm.wait_for_timeout(3500)
    chk(adm.locator('#gRows .g-row').count() == 3, '폴링 뒤에도 저장된 3줄 유지(최소 3줄)')

    # 줄마다 띄우기 → 스크린
    adm.click('[data-testid=act-guest-show-1]')
    scr.wait_for_selector('[data-testid=screen-guest-group]', timeout=10000)
    s0 = st(); chk(s0['mode'] == 'guests' and s0['highlightTeam'] == 'guest:0', "띄우기: mode 'guests' + 지금 줄 표시")
    chk(scr.locator('.s-title').inner_text() == '초청공연', '스크린 큰 타이틀 "초청공연"')
    chk(scr.locator('[data-testid=screen-guest-group]').inner_text() == '한글학교' and '곡A' in scr.locator('[data-testid=screen-guest-song]').inner_text(), '스크린: 한글학교 / ♪ 곡A')
    fs = scr.evaluate("parseFloat(getComputedStyle(document.querySelector('[data-testid=screen-guest-group]')).fontSize)")
    fs2 = scr.evaluate("parseFloat(getComputedStyle(document.querySelector('[data-testid=screen-guest-song]')).fontSize)")
    chk(fs >= 100 and fs2 >= 85, f'1920×1080 글자 크기: 단체 {fs:.0f}px · 곡 {fs2:.0f}px')
    scr.wait_for_timeout(1200); scr.screenshot(path=f'{SHOTS}/초청공연 스크린.png')
    ph.wait_for_selector('[data-testid=phone-guest-group]', timeout=12000)
    chk('한글학교' in ph.inner_text('[data-testid=guest-body]') and '곡A' in ph.inner_text('[data-testid=guest-body]'), '참가자 폰: 초청공연 단체·곡')
    adm.click('[data-testid=act-guest-next]')
    scr.wait_for_function("document.querySelector('[data-testid=screen-guest-song]') && document.querySelector('[data-testid=screen-guest-song]').innerText.includes('곡B')", timeout=10000)
    chk(True, '다음 무대 ▶ → 한글학교 - 곡B')
    adm.click('[data-testid=act-guest-next]')
    scr.wait_for_function("document.querySelector('[data-testid=screen-guest-group]') && document.querySelector('[data-testid=screen-guest-group]').innerText.includes('성가대')", timeout=10000)
    over = scr.evaluate("(()=>{const e=document.querySelector('[data-testid=screen-guest-song]').getBoundingClientRect();return e.right<=1920&&e.left>=0})()")
    chk(over, '긴 곡명도 화면 안')
    adm.wait_for_timeout(500); adm.click('[data-testid=act-guest-next]'); adm.wait_for_timeout(500)
    chk('마지막 무대' in adm.inner_text('[data-testid=admin-toast]'), '마지막 줄에서 다음 무대 → 안내')
    adm.click('[data-testid=act-guest-list]')
    scr.wait_for_selector('[data-testid=screen-guest-list]', timeout=10000)
    chk(scr.locator('[data-testid=screen-guest-list] .s-li').count() == 3, '전체 목록 띄우기: 3줄')
    adm.locator('[data-testid=guest-root]').screenshot(path=f'{SHOTS}/관리자 초청공연.png')

    # ② 행운권 — 목록 · 번호 범위 · 경품 띄우기 · 발표
    names = ['롯데호텔 숙박권 (레이크뷰·2인 조식)', '대한항공 서울 왕복 항공권', '로얄 노래방 10만짯 쿠폰'] + [f'경품 {i}' for i in range(4, 41)]
    chk(adm.locator('[data-testid=prize-edit-box]').is_visible(), '경품이 없으면 편집 칸이 열려 있음')
    adm.fill('[data-testid=prize-text]', '\n'.join(names))
    chk('40개' in adm.inner_text('[data-testid=prize-text-count]'), '입력 중 개수 표시 40개')
    adm.click('[data-testid=act-prize-save]'); adm.wait_for_selector('[data-testid=prize-msg]:has-text("40개")')
    chk(len(st()['prizes']) == 40 and all(x['number'] is None for x in st()['prizes']), '경품 40개 저장(번호 없음)')
    adm.fill('[data-testid=ticket-from]', '1'); adm.fill('[data-testid=ticket-to]', '300'); adm.click('[data-testid=act-ticket-save]')
    adm.wait_for_selector('[data-testid=prize-msg]:has-text("300개")')
    chk(len(st()['tickets']) == 300, '행운권 번호 1~300 저장')
    adm.wait_for_selector('[data-testid=prize-row-40]')
    chk(adm.locator('.pz-item').count() == 40, '관리자 경품 목록 40줄(번호 표시)')
    adm.click('[data-testid=act-prize-show-1]')
    scr.wait_for_selector('[data-testid=screen-lucky-title]', timeout=10000)
    chk(st()['mode'] == 'prizes', "경품 띄우기: mode 'prizes'")
    chk(scr.locator('[data-testid=screen-lucky-title]').inner_text() == '행운권 추첨' and '롯데호텔' in scr.inner_text('[data-testid=screen-prize-name]'), '스크린: 행운권 추첨 / 경품명')
    chk(scr.locator('[data-testid=screen-congrats]').count() == 0, '발표 전에는 축하 화면 없음')
    pfs = scr.evaluate("parseFloat(getComputedStyle(document.querySelector('[data-testid=screen-prize-name]')).fontSize)")
    chk(pfs >= 85, f'경품명 글자 {pfs:.0f}px')
    scr.wait_for_timeout(1500); scr.screenshot(path=f'{SHOTS}/행운권 경품 표시.png')
    ph.wait_for_selector('[data-testid=phone-prize-name]', timeout=12000)
    chk('롯데호텔' in ph.inner_text('[data-testid=phone-prize-name]'), '참가자 폰: 이번 경품')
    adm.wait_for_selector('[data-testid=prize-current-num]')
    adm.fill('[data-testid=prize-current-num]', '127'); adm.click('[data-testid=act-prize-announce]')
    scr.wait_for_selector('[data-testid=screen-congrats]', timeout=10000)
    chk(st()['prizes'][0]['number'] == '127', '당첨 발표: 서버에 127')
    chk(scr.inner_text('[data-testid=screen-congrats]') == '축하합니다!' and '127' in scr.inner_text('[data-testid=screen-prize-number]') and '롯데호텔' in scr.inner_text('[data-testid=screen-prize-name]'), '스크린: 축하합니다! + 경품 + 127')
    nfs = scr.evaluate("parseFloat(getComputedStyle(document.querySelector('[data-testid=screen-prize-number] span')).fontSize)")
    chk(nfs >= 180, f'당첨 번호 글자 {nfs:.0f}px')
    chk(scr.locator('[data-testid=screen-confetti] i').count() >= 30, '금빛 꽃가루')
    scr.wait_for_timeout(2500); scr.screenshot(path=f'{SHOTS}/행운권 축하합니다.png')
    ph.wait_for_selector('[data-testid=phone-prize-number]', timeout=12000)
    chk('127' in ph.inner_text('[data-testid=phone-prize-number]') and '롯데호텔' in ph.inner_text('[data-testid=phone-prize-list]'), '참가자 폰: 축하 + 번호 + 당첨 목록')
    ph.screenshot(path=f'{SHOTS}/참가자 폰 행운권.png')

    # 다음 경품 → 무작위 추첨
    adm.click('[data-testid=act-prize-next]')
    scr.wait_for_function("document.querySelector('[data-testid=screen-prize-name]') && document.querySelector('[data-testid=screen-prize-name]').innerText.includes('대한항공') && !document.querySelector('[data-testid=screen-congrats]')", timeout=10000)
    chk(True, '다음 경품 ▶ → 2번 대한항공(긴장 화면)')
    adm.wait_for_selector('[data-testid=act-prize-current-draw]'); adm.wait_for_timeout(400)
    adm.click('[data-testid=act-prize-current-draw]')
    scr.wait_for_selector('[data-testid=screen-congrats]', timeout=10000)
    n2 = st()['prizes'][1]['number']
    chk(n2 and 1 <= int(n2) <= 300 and n2 != '127', f'🎲 무작위: 안 쓰인 번호 {n2}')
    chk(n2 in scr.inner_text('[data-testid=screen-prize-number]'), '무작위 번호가 스크린에')
    # 번호 여러 장
    adm.fill('[data-testid=prize-num-3]', '5, 66, 201'); adm.click('[data-testid=act-prize-set-3]')
    scr.wait_for_function("document.querySelectorAll('[data-testid=screen-prize-number] span').length===3", timeout=10000)
    chk(st()['prizes'][2]['number'] == '5, 66, 201', '여러 장 번호: 한 칸에 "5, 66, 201"')
    adm.wait_for_timeout(3500)
    nums12 = ', '.join(str(x) for x in range(210, 222))
    adm.fill('[data-testid=prize-num-4]', nums12); adm.wait_for_timeout(300)
    if adm.input_value('[data-testid=prize-num-4]') != nums12:   # 목록 갱신으로 지워졌으면 다시 적는다
        adm.fill('[data-testid=prize-num-4]', nums12); adm.wait_for_timeout(300)
    adm.click('[data-testid=act-prize-set-4]'); adm.wait_for_timeout(600)
    # v21 이후: 경품 하나에 여러 번호(최대 60개 · 600자) 허용 → 12장이면 그대로 들어간다
    p4 = st()['prizes'][3]['number'] or ''
    chk(len(p4.split(',')) == 12, '번호 12장도 한 경품에 들어감(60개까지)', p4)
    api('setPrizeWinner', pin='1226', index=3, number='1, 2, 3, 4, 5, 6, 7'); api('highlight', pin='1226', team='prize:3')
    scr.wait_for_function("document.querySelectorAll('[data-testid=screen-prize-number] span').length===7", timeout=10000)
    fit = scr.evaluate("(()=>{const r=document.querySelector('[data-testid=screen-prize-number]').getBoundingClientRect();return r.bottom<=1080&&r.right<=1920})()")
    chk(fit, '번호 7장도 화면 안에(작은 그리드)')
    scr.screenshot(path=f'{SHOTS}/행운권 번호 여러 장.png')

    # 모아보기: 발표 25건 · 40개 → 4쪽
    pz = st()['prizes']
    for i in range(4, 25): pz[i]['number'] = str(300 - i)
    api('setPrizes', pin='1226', prizes=pz)
    chk(sum(1 for x in st()['prizes'] if x['number']) == 25, '발표 25건 준비')
    adm.click('[data-testid=act-prize-board]')
    scr.wait_for_selector('[data-testid=screen-board]', timeout=10000)
    # v21 이후: 쪽마다 경품 수(무게)가 달라진다 → 고정 개수 대신 '페이지에 경품이 뜨고 / 다음 쪽 번호가 커지는지' 로 확인
    rows1 = scr.locator('[data-testid=screen-board-row]').count()
    chk(rows1 >= 1, '모아보기: 1쪽에 경품 표시')
    pg1 = scr.inner_text('[data-testid=screen-page]')
    chk(pg1.startswith('1 / ') and '페이지' in pg1, '페이지 표시 "%s"' % pg1)
    no1 = int(scr.locator('[data-testid=screen-board-row] .no').first.inner_text())
    bot = scr.evaluate("document.querySelector('.pz-foot').getBoundingClientRect().bottom")
    rfs = scr.evaluate("parseFloat(getComputedStyle(document.querySelector('.pz-row')).fontSize)")
    chk(bot <= 1060 and rfs >= 24, f'쪽이 1080 안에 · 글자 {rfs:.0f}px · 아래 끝 {bot:.0f}px')
    scr.screenshot(path=f'{SHOTS}/행운권 당첨자 모아보기 1쪽.png')
    # v22 화면: 쪽은 '관리자가 고른 쪽'(서버 highlight)이 기준 — 화면의 로컬 넘김은 그걸 따라간다
    adm.click('[data-testid=act-page-next]'); adm.wait_for_timeout(1200)
    hl = st().get('highlightTeam')
    chk(hl == 'board:2', '관리자 다음 페이지 ▶ → 2쪽 선택')
    scr.wait_for_function("document.querySelector('[data-testid=screen-page]') && document.querySelector('[data-testid=screen-page]').innerText.startsWith('2 /')", timeout=10000)
    no2 = int(scr.locator('[data-testid=screen-board-row] .no').first.inner_text())
    chk(no2 > no1, '2쪽은 1쪽보다 뒤의 경품부터', no2)
    adm.click('[data-testid=act-page-prev]'); adm.wait_for_timeout(1200)
    hl = st().get('highlightTeam')
    chk(hl == 'board:1', '관리자 이전 페이지 ◀ → 1쪽 선택')
    scr.wait_for_function("document.querySelector('[data-testid=screen-page]') && document.querySelector('[data-testid=screen-page]').innerText.startsWith('1 /')", timeout=10000)
    # 자동 넘김(20초) 타이머가 켜져 있는지
    chk(scr.evaluate('!!S.pzTimer'), '자동 넘김 타이머 켜짐(2쪽 이상)')
    # 폴링이 와도 보던 쪽 유지
    scr.wait_for_timeout(4500)
    chk(scr.inner_text('[data-testid=screen-page]').startswith('1 /'), '폴링 뒤에도 보던 쪽 유지')
    # 새 당첨 → 그 쪽으로 이동 + 강조
    api('setPrizeWinner', pin='1226', index=36, number='77')
    scr.wait_for_function("!!document.querySelector('.pz-row.fresh')", timeout=10000)
    chk(scr.locator('.pz-row.fresh .no').inner_text() == '37', '새 당첨(37번 경품) → 4쪽으로 넘어가 그 줄 강조')
    scr.screenshot(path=f'{SHOTS}/행운권 모아보기 새 당첨.png')
    adm.locator('body').click(position={'x': 5, 'y': 300}); adm.wait_for_timeout(3500)
    adm.locator('[data-testid=prize-root]').screenshot(path=f'{SHOTS}/관리자 행운권.png')
    chk('발표 26개' in adm.inner_text('[data-testid=prize-list]'), '관리자: 발표 개수 표시')
    chk(adm.locator('.pz-item.done').count() == 26, '관리자: 발표 끝난 경품 흐리게 표시')

    # 25개 → 3페이지
    api('setPrizes', pin='1226', prizes=[{'name': f'경품 {i}', 'number': None} for i in range(1, 26)])
    scr.wait_for_function("document.querySelector('[data-testid=screen-page]') && document.querySelector('[data-testid=screen-page]').innerText.endsWith('/ 3 페이지')", timeout=10000)
    chk(True, '경품 25개 → "/ 3 페이지"')
    api('setPrizes', pin='1226', prizes=[{'name': f'경품 {i}', 'number': None} for i in range(1, 9)])
    scr.wait_for_function("document.querySelectorAll('[data-testid=screen-board-row]').length===8", timeout=10000)
    chk(scr.locator('[data-testid=screen-page]').count() == 0 and scr.locator('[data-testid=screen-page-next]').count() == 0, '10개 이하: 페이지 표시·버튼 없음')
    chk(not scr.evaluate("!!S.pzTimer"), '10개 이하: 자동 넘김 꺼짐')
    api('setTickets', pin='1226', tickets=['1'])
    api('setPrizeWinner', pin='1226', index=0, number='1')
    adm.wait_for_timeout(3500); adm.click('[data-testid=act-prize-draw-2]'); adm.wait_for_timeout(1500)
    chk('뽑을 번호가 남아 있지 않습니다' in adm.inner_text('[data-testid=admin-toast]'), '번호가 다 쓰이면 안내(no tickets)')

    # 다른 화면 복귀 + 투표 정상
    adm.click('[data-testid=tab-song]'); adm.click('[data-testid=act-vote-toggle]')
    scr.wait_for_selector('#sVTitle', timeout=10000)
    s1 = st(); chk(s1['mode'] == 'vote' and s1['highlightTeam'] == '', '투표 열기: 행운권 표시가 풀리고 투표 화면')
    ph.wait_for_selector('[data-testid=guest-body] .sc-row, [data-testid=guest-body] button', timeout=12000)
    chk('점' in ph.inner_text('[data-testid=guest-body]') or '투표' in ph.inner_text('[data-testid=guest-body]'), '참가자 폰: 투표 화면으로 정상 전환')
    api('setMode', pin='1226', mode='idle', open='false')

    # 옛 서버(guests/prizes 없음) 흉내: 화면 안 깨지고 안내
    adm2 = b.new_page(viewport={'width': 820, 'height': 1200}); adm2.on('pageerror', lambda e: errs.append('admin2 js: ' + str(e)))
    adm2.route('**/api?action=getState*', lambda route: (lambda r: route.fulfill(status=200, content_type='application/json',
        body=json.dumps({k: v for k, v in json.loads(r.text()).items() if k not in ('guests', 'prizes', 'tickets')})))(route.fetch()))
    adm2.goto(B + '?admin=1'); adm2.fill('[data-testid=admin-pin]', '1226'); adm2.click('[data-testid=admin-login]')
    adm2.wait_for_selector('[data-testid=tab-event]'); adm2.click('[data-testid=tab-event]'); adm2.wait_for_timeout(3500)
    chk(adm2.locator('[data-testid=ev-old]').is_visible() and 'v17-guests-raffle' in adm2.inner_text('[data-testid=ev-old]'), "옛 서버: '서버 업데이트 필요(v17-guests-raffle)' 안내")
    adm2.click('[data-testid=act-guest-save]'); adm2.wait_for_timeout(400)
    chk('서버 업데이트가 필요' in adm2.inner_text('[data-testid=admin-toast]'), '옛 서버: 저장 누르면 안내만(요청 안 보냄)')
    adm2.click('[data-testid=tab-song]')
    chk(adm2.locator('[data-testid=team-card-1]').is_visible(), '옛 서버: 가왕전 탭 정상')
    scr2 = b.new_page(viewport={'width': 1920, 'height': 1080}); scr2.on('pageerror', lambda e: errs.append('screen2 js: ' + str(e)))
    scr2.route('**/api?action=getState*', lambda route: (lambda r: route.fulfill(status=200, content_type='application/json',
        body=json.dumps(dict({k: v for k, v in json.loads(r.text()).items() if k not in ('guests', 'prizes', 'tickets')}, mode='prizes'))))(route.fetch()))
    scr2.goto(B + '?screen=auto'); scr2.wait_for_selector('[data-kind=prizes]', timeout=10000)
    chk('곧 추첨을 시작합니다' in scr2.inner_text('body'), '옛 서버 응답 + prizes 모드여도 스크린이 깨지지 않음')
    b.close()
chk(not [e for e in errs if ' js: ' in e], 'JS 오류 없음')
print(f'\n결과: {npass} 통과 / {len(errs)} 실패')
for e in errs: print('  -', e)
raise SystemExit(1 if errs else 0)
