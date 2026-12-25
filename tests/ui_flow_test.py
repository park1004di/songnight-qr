import sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
import os; B=os.environ.get('SN_BASE','http://127.0.0.1:8787/')  # 먼저 실행: node tests/mock-server.mjs . 8787 300
errs=[]
def chk(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg)
    if not cond: errs.append(msg)
def wait_text(pg, sel, sub, t=8000):
    try: pg.wait_for_function("([s,x])=>{const e=document.querySelector(s);return e&&e.textContent.includes(x)}", arg=[sel,sub], timeout=t); return True
    except Exception: return False
def open_tools(adm):
    """v22: '⚙ 설정 · 준비 도구'(details.a-tools)는 화면이 갱신되면 접힌다 → 필요할 때 펼친다"""
    try:
        if not adm.evaluate("!!document.querySelector('details.a-tools[open]')"):
            adm.click('details.a-tools summary'); adm.wait_for_timeout(250)
    except Exception:
        pass


def run(rnd, shots):
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    adm=b.new_page(viewport={'width':820,'height':1100}); scr=b.new_page(viewport={'width':1920,'height':1080})
    adm.on('pageerror',lambda e:errs.append('admin js: '+str(e))); scr.on('pageerror',lambda e:errs.append('screen js: '+str(e)))
    # 관리자: 틀린 PIN 거부
    adm.goto(B+'?admin=1'); adm.fill('[data-testid=admin-pin]','0000'); adm.click('[data-testid=admin-login]')
    chk(wait_text(adm,'[data-testid=admin-login-err]','올바르지 않습니다'),'틀린 PIN 거부')
    adm.fill('[data-testid=admin-pin]','1226'); adm.click('[data-testid=admin-login]')
    adm.wait_for_selector('[data-testid=admin-root]')
    # 초기화
    adm.on('dialog',lambda d:d.accept('초기화'))
    # v22: '⚙ 설정 · 준비 도구'(details.a-tools) 안에, '연습용 예시로 되돌리기'(details.rs-demo)가 또 접혀 있다
    adm.click('details.a-tools summary'); adm.wait_for_timeout(300)
    adm.click('details.rs-demo summary'); adm.wait_for_timeout(200); adm.click('[data-testid=act-seed]')
    chk(wait_text(adm,'[data-testid=admin-toast]','초기화했습니다'),'초기화')
    adm.click('details.rs-demo summary')
    root_id = adm.evaluate("window.__rid = Math.random()")
    scr.goto(B+'?screen=auto')
    chk(wait_text(scr,'[data-testid=screen-root]','송년의 밤'),'스크린 대기화면')
    # 테이블 3대
    phones=[]
    for t in (1,2,3):
        ph=b.new_page(viewport={'width':390,'height':844}); ph.on('pageerror',lambda e,t=t:errs.append(f'table{t} js: '+str(e)))
        if t==1: ph.goto(B+f'?table={t}&pw={1000+t*7}')
        else:
            ph.goto(B+f'?table={t}'); ph.fill('[data-testid=table-pw]','9999'); ph.click('[data-testid=table-login]')
            if t==2: chk(wait_text(ph,'[data-testid=table-err]','맞지 않습니다'),'테이블 틀린 비밀번호 거부')
            ph.fill('[data-testid=table-pw]',str(1000+t*7)); ph.click('[data-testid=table-login]')
        chk(wait_text(ph,'[data-testid=guest-body]','준비 중'),f'테이블{t} 대기화면')
        phones.append(ph)
    # 팀1 강조
    t0=time.time(); adm.click('[data-testid=team-card-1]')
    chk(wait_text(adm,'[data-testid=admin-highlight]','김철수'),'관리자 강조 표시')
    chk(wait_text(scr,'[data-testid=screen-root]','지금 무대',4000),f'스크린 팀1 강조 ({time.time()-t0:.1f}s)')
    # 투표 열기
    adm.click('[data-testid=act-vote-toggle]')
    chk(wait_text(adm,'[data-testid=admin-mode]','투표 진행'),'관리자 상태줄: 투표 진행')
    chk(wait_text(scr,'[data-testid=screen-root]','이제부터 투표를 시작합니다',4000),'스크린 자동 투표화면')
    # 서버 v15 는 팀마다 1~10점(점수 화면), 옛 서버는 1팀 1표 화면 — 화면이 고른 쪽으로 진행한다
    for i,ph in enumerate(phones):
        ph.wait_for_selector('[data-testid=guest-team-1], [data-testid=guest-score-1-1]',timeout=90000)
    SCORE = phones[0].locator('[data-testid=guest-score-send]').count()==1
    print('투표 방식:', '팀마다 1~10점' if SCORE else '1팀 1표')
    if SCORE:
        phones[0].click('[data-testid=guest-score-2-9]'); phones[0].wait_for_timeout(6500)
        chk(phones[0].locator('[data-testid=guest-score-2-9].on').count()==1,'폴링 뒤에도 고른 점수 유지')
        for i,ph in enumerate(phones):
            NT=ph.locator('[data-testid^=guest-score-team-]').count()
            for t in range(NT): ph.click(f'[data-testid=guest-score-{t+1}-{[9,7,8,6,5,4][(t+i)%6]}]')
            ph.click('[data-testid=guest-score-send]'); ph.click('[data-testid=guest-score-confirm-send]')
            chk(wait_text(ph,'[data-testid=guest-body]','투표 완료'),f'테이블{i+1} 점수 투표 완료')
    else:
        phones[0].click('[data-testid=guest-team-2]'); phones[0].wait_for_timeout(6500)
        chk(phones[0].locator('[data-testid=guest-team-2].sel').count()==1,'폴링 뒤에도 선택 유지')
        for i,ph in enumerate(phones):
            ph.click(f'[data-testid=guest-team-{i+1 if i else 2}]'); ph.click('[data-testid=guest-vote-send]')
            chk(wait_text(ph,'[data-testid=guest-body]','투표 완료'),f'테이블{i+1} 투표 완료')
    chk(wait_text(adm,'[data-testid=vote-count]','3',5000),'관리자 집계 3표')
    chk(wait_text(scr,'[data-testid=screen-root]','테이블 폰에서 팀마다 1~10점' if SCORE else '테이블 폰에서 투표',3000),'스크린 투표 진행 문구')
    # 득표수 비공개 + 미투표 테이블 표시
    chk(scr.locator('.s-team .vt, .s-team .bar').count()==0,'투표 중 스크린에 득표수·막대 없음')
    chk(adm.locator('.t-card .vt:visible').count()==0,'투표 중 관리자 팀 카드에 득표수 없음')
    # 서버 v18: QR 로 입장한 테이블(1~3번)만 기준 → 셋 다 투표했으면 미투표 없음. 옛 서버면 1~40번 기준(37곳)
    if adm.locator('[data-testid=joined-list]').count() and 'v18' not in adm.inner_text('[data-testid=joined-list]'):
        chk(wait_text(adm,'[data-testid=vote-missing]','모든 테이블이 투표',5000) and adm.inner_text('[data-testid=vote-table-count]')=='3','관리자: 입장 3곳 모두 투표(3 / 3)')
        chk(adm.locator('[data-testid=vote-missing] .miss-t').count()==0,'미투표 목록 비어 있음')
    else:
        chk(wait_text(adm,'[data-testid=vote-missing-count]','37곳',5000),'관리자 미투표 37곳')
        miss=adm.eval_on_selector_all('[data-testid=vote-missing] .miss-t','els=>els.map(e=>+e.textContent)')
        chk(miss[:3]==[4,5,6] and 1 not in miss and 3 not in miss and len(miss)==37,f'미투표 목록에서 투표한 1~3번 제외 ({miss[:5]}…)')
    chk(scr.locator('[data-kind=vote] .vt, [data-kind=vote] .bar, [data-kind=vote] button').count()==0 and '투표 완료' not in scr.inner_text('[data-testid=screen-root]'),'스크린 투표화면은 팀·곡 목록만(득표·선택·완료 수 없음)')
    chk(wait_text(scr,'#sVStatTxt','투표중',3000),'스크린 투표중 표시')
    # 중복 투표 (서버 직접)
    import urllib.request, json
    r=json.load(urllib.request.urlopen(B+('api?action=vote&table=1&scores=1|1|1|1|1|1&pw=1007' if SCORE else 'api?action=vote&table=1&team=0&pw=1007')))
    chk(r.get('error')=='already voted','서버 중복투표 거부')
    # 재렌더 없음 확인
    chk(adm.evaluate("window.__rid")==root_id,'관리자 페이지 리로드 없음')
    # 퀴즈: 3번 문제(순서 무관)
    adm.click('[data-testid=tab-quiz]')
    adm.click('[data-testid=quiz-item-3]')
    chk(wait_text(adm,'[data-testid=admin-mode]','퀴즈 진행'),'관리자 상태줄: 퀴즈')
    chk(wait_text(scr,'[data-testid=screen-root]','퀴즈 3',4000),'스크린 퀴즈3 자동 전환')
    chk(adm.locator('[data-testid=quiz-item-3].live').count()==1,'목록에 출제 중 표시(목록 유지)')
    for i,ph in enumerate(phones[::-1]):
        ph.wait_for_selector('[data-testid=guest-q-input]',timeout=90000)
        ph.fill('[data-testid=guest-q-input]','체주팅바데'); ph.click('[data-testid=guest-q-send]')
        chk(wait_text(ph,'[data-testid=guest-body]','제출 완료'),f'답 제출 {3-i}번')
    chk(wait_text(scr,'[data-testid=screen-root]','3번  →  2번  →  1번',4000),'스크린 빠른 제출 순서')
    chk(wait_text(adm,'[data-testid=quiz-order]','1위 3번',4000),'관리자 제출 순서')
    adm.click('[data-testid=act-reveal]')
    chk(wait_text(scr,'[data-testid=screen-root]','정답:',4000),'스크린 정답 공개')
    chk(wait_text(phones[0],'[data-testid=guest-body]','마감',90000),'폰 답 마감 표시')
    # 객관식 1번 문제도
    adm.click('[data-testid=quiz-item-1]')
    chk(wait_text(scr,'[data-testid=screen-root]','퀴즈 1',4000),'스크린 퀴즈1')
    phones[1].wait_for_selector('[data-testid=guest-opt-4]',timeout=90000)
    phones[1].click('[data-testid=guest-opt-4]'); phones[1].click('[data-testid=guest-q-send]')
    chk(wait_text(phones[1],'[data-testid=guest-body]','제출 완료'),'객관식 제출')
    if shots: scr.screenshot(path=f'{shots}/screen_quiz.png'); adm.screenshot(path=f'{shots}/admin_quiz.png'); phones[0].screenshot(path=f'{shots}/phone_quiz.png')
    # 준비영상
    adm.click('[data-testid=tab-transit]'); adm.click('[data-testid=act-transit]')
    chk(wait_text(scr,'[data-testid=screen-root]','준비중입니다',4000),'스크린 준비영상(대체화면)')
    chk(wait_text(phones[0],'[data-testid=guest-body]','준비 중',90000),'폰 대기 화면')
    if shots: scr.wait_for_timeout(2800); scr.screenshot(path=f'{shots}/screen_transit.png'); adm.screenshot(path=f'{shots}/admin_transit.png')
    # 노래자랑 복귀
    adm.click('[data-testid=act-vote-open-2]')
    chk(wait_text(scr,'[data-testid=screen-root]','이제부터 투표를 시작합니다',4000),'복귀: 스크린 투표')
    chk(wait_text(phones[0],'[data-testid=guest-body]','투표 완료',90000),'복귀: 이미 투표한 폰은 완료 화면')
    adm.click('[data-testid=tab-song]')
    if shots: adm.screenshot(path=f'{shots}/admin_song.png'); scr.screenshot(path=f'{shots}/screen_vote.png'); phones[0].screenshot(path=f'{shots}/phone_vote.png')
    # 마감
    adm.click('[data-testid=act-vote-toggle]')
    chk(wait_text(scr,'[data-testid=screen-root]','투표 마감',4000),'스크린 투표 마감')
    chk(wait_text(phones[2],'[data-testid=guest-body]','마감',90000),'폰 투표 마감')
    open_tools(adm); adm.click('[data-testid=act-result]')
    chk(wait_text(scr,'[data-testid=screen-root]','최종 결과',4000),'스크린 최종 결과')
    # ★ v15 이후 결과 공개는 '순차 공개' — 공개 버튼을 누르기 전에는 순위가 하나도 안 뜨고,
    #   점수도(득표·투표점수·심사점수·합계) 화면에 아예 없다. '다음 순위 공개' 를 누를 때마다 하나씩.
    chk(wait_text(scr,'#sSub','곧 순위를 공개합니다',4000),'결과 공개 직후: 아직 순위 없음')
    chk(scr.locator('[data-testid=final-row]').count()==0,'결과 공개 직후: 순위표 0행')
    st0=json.load(urllib.request.urlopen(B+'api?action=getState', timeout=10))
    chk('avg' not in json.dumps(st0.get('final') or []) and 'votePts' not in json.dumps(st0.get('final') or []),'결과 응답에 점수 필드 없음')
    adm.click('[data-testid=act-reveal-next]')
    chk(wait_text(scr,'#sSub','공개된 순위 1개',6000),'다음 순위 공개: 1개 공개')
    chk(scr.locator('[data-testid=final-row]').count()==1,'공개 후 순위표 1행')
    scr_txt=scr.inner_text('[data-testid=screen-root]')
    chk('투표점수' not in scr_txt and '심사점수' not in scr_txt and '합계' not in scr_txt,'결과 화면에 점수 열 없음')
    if shots: scr.screenshot(path=f'{shots}/screen_result.png')
    chk(adm.evaluate("window.__rid")==root_id,'전체 흐름 동안 관리자 리로드 없음')
    b.close()
for i in range(int(sys.argv[1]) if len(sys.argv)>1 else 1):
    print(f'=== 회차 {i+1} ==='); run(i, sys.argv[2] if len(sys.argv)>2 and i==0 else None)
print('ERRORS:', errs)
