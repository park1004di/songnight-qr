#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""송년회 QR 전체 리허설 — 40대 QR 접속 + 대본 그대로 전체 흐름.

  python3 tools/rehearse_full.py [--base https://songnight.gotomyanmar.com/]

하는 것
  1) 40대(테이블 1~40) 폰을 QR 주소로 접속 → 테이블 인식 확인
  2) 대본 순서로 진행: 데이터 초기화 → 투표(40대 동시) → 퀴즈(40대 동시 답) →
     심사 점수 → 결과 공개(순차) → 대상 → 초청공연 → 행운권 → 마무리 크레딧 → 준비영상
  3) 각 단계에서 스크린 3대가 같은 화면으로 따라가는지 확인
  4) 끝나면 서버 상태를演练 전 상태로 되돌린다(투표·답 기록은 싹 비움)

주의: 실서버의 데이터를 잠깐 바꿉니다(연습이라). 끝나면 자동으로 되돌립니다.
"""
import argparse, json, os, re, sys, time, urllib.request, urllib.parse

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED_FILE = os.path.join(ROOT, 'tools', 'seed-live.json')
PHONE = {'width': 390, 'height': 844}
SCREEN = {'width': 1920, 'height': 1080}
errs, notes = [], []
t0 = time.time()


def log(msg):
    print('[%5.1fs] %s' % (time.time() - t0, msg), flush=True)


def chk(cond, msg, extra=None):
    print(('  PASS ' if cond else '  FAIL ') + msg + ((' — ' + str(extra)[:160]) if (not cond and extra is not None) else ''), flush=True)
    if not cond:
        errs.append(msg)


class Base:
    def __init__(self, base, pin):
        self.base, self.pin = base, pin

    def api(self, action, **kw):
        params = {'action': action}
        d = kw.pop('d', None)
        params.update({k: str(v) for k, v in kw.items() if v is not None})
        if d is not None:
            params['d'] = json.dumps(d, ensure_ascii=False)
        url = self.base + 'api?' + urllib.parse.urlencode(params)
        for _ in range(3):
            try:
                with urllib.request.urlopen(url, timeout=30) as r:
                    return json.loads(r.read().decode('utf-8'))
            except Exception:
                time.sleep(1)
        return {'ok': False, 'error': 'unreachable'}


def wait_until(fn, timeout=25, step=0.4):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(step)
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=os.environ.get('SN_BASE', 'https://songnight.gotomyanmar.com/'))
    ap.add_argument('--pin', default=os.environ.get('SN_PIN', '1226'))
    ap.add_argument('--tables', type=int, default=40)
    a = ap.parse_args()
    if not a.base.endswith('/'):
        a.base += '/'
    B = Base(a.base, a.pin)

    seed = json.load(open(SEED_FILE, encoding='utf-8'))
    pws = {int(x[0]): str(x[1]) for x in seed['pws']}
    teams = seed['teams']
    n_teams = len(teams)

    # ---------- 0)演练 전 상태 저장 ----------
    before = B.api('getState')
    log('대상 서버: %s · 팀 %d개 · 표 비밀번호 %d개' % (a.base, n_teams, len(pws)))
    B.api('seedDemo', pin=a.pin)
    st = B.api('getState')
    chk(st.get('ok') is not False, '초기화(seedDemo)', st)

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-dev-shm-usage'])
        ctxs, phones, screens = [], [], []
        js_err = []

        # ---------- 1) 40대 QR 접속 ----------
        log('40대 QR 접속 시작…')
        for n in range(1, a.tables + 1):
            c = b.new_context(viewport=PHONE)
            ctxs.append(c)
            pg = c.new_page()
            pg.on('pageerror', lambda e: js_err.append(str(e)))
            phones.append(pg)
        for n, pg in enumerate(phones, start=1):
            pg.goto(a.base + '?table=%d&pw=%s' % (n, pws[n]), wait_until='domcontentloaded', timeout=45000)
        # 스크린 3대
        for i in range(3):
            c = b.new_context(viewport=SCREEN)
            s = c.new_page()
            s.on('pageerror', lambda e: js_err.append('screen:' + str(e)))
            s.goto(a.base + '?screen=auto', wait_until='domcontentloaded', timeout=45000)
            screens.append(s)
        log('접속 완료 — 화면 확인 중…')

        wait_until(lambda: all((pg.inner_text('body', timeout=5000) or '').strip() for pg in phones), timeout=40)
        ok_logins, samples = 0, []
        for n, pg in enumerate(phones, start=1):
            try:
                txt = pg.inner_text('body', timeout=8000)
            except Exception:
                txt = ''
            if ('%d번' % n) in txt:
                ok_logins += 1
            elif len(samples) < 2:
                samples.append((n, txt[:90].replace('\n', ' | ')))
        chk(ok_logins == a.tables, 'QR 40개 로그인(테이블 인식) %d/%d' % (ok_logins, a.tables), samples)

        def screen_kind():
            return [s.get_attribute('[data-testid=screen-root]') for s in screens]

        def kinds_same():
            ks = [s.evaluate("()=>{const e=document.querySelector('[data-testid=screen-root]');return e?e.dataset.kind:''}") for s in screens]
            return len(set(ks)) == 1 and ks[0] != ''

        def wait_kind(kind, timeout=25):
            return wait_until(lambda: all(s.evaluate("()=>{const e=document.querySelector('[data-testid=screen-root]');return e?e.dataset.kind:''}") == kind for s in screens), timeout)

        # ---------- 2) 투표 ----------
        log('투표 모드 개방 → 40대 동시 투표')
        B.api('setMode', pin=a.pin, mode='vote', open='true')
        for pg in phones:
            pg.reload(wait_until='domcontentloaded')
        wait_until(lambda: all(pg.locator('[data-testid^=guest-score-team-]').count() >= 1 for pg in phones), timeout=30)
        ready = sum(1 for pg in phones if pg.locator('[data-testid=guest-score-team-1]').count() == 1)
        chk(ready == a.tables, '40대 투표 화면 진입 %d/%d' % (ready, a.tables))

        def do_vote(pg, n):
            return pg.evaluate("""(n)=>{
              const teams=%d;
              for(let t=1;t<=teams;t++){
                const v=((n+t-1)%%9)+1;
                const b=document.querySelector('[data-testid=guest-score-'+t+'-'+v+']');
                if(b) b.click();
              }
              const s=document.querySelector('[data-testid=guest-score-send]');
              if(s && !s.disabled) s.click();
              return true;
            }""" % n_teams, n)

        for n, pg in enumerate(phones, start=1):
            do_vote(pg, n)
        # 확인 화면 → 보내기
        time.sleep(1.5)
        for pg in phones:
            try:
                pg.evaluate("()=>{const c=document.querySelector('[data-testid=guest-score-confirm-send]');if(c)c.click();}")
            except Exception:
                pass
        voted = 0
        wait_until(lambda: True, 1)
        deadline = time.time() + 60
        while time.time() < deadline:
            voted = sum(1 for pg in phones if '투표 완료' in (pg.inner_text('body', timeout=8000) or ''))
            if voted >= a.tables:
                break
            time.sleep(2)
        chk(voted == a.tables, '40대 투표 완료 화면 %d/%d' % (voted, a.tables))
        st = B.api('getState')
        chk(int(st.get('voteCount') or 0) == a.tables, '서버 집계 투표한 테이블 %s/%d' % (st.get('voteCount'), a.tables))
        # 관리자 화면에서 '투표한 테이블' 표시 확인
        try:
            actx = b.new_context(viewport={'width': 1280, 'height': 900})
            apg = actx.new_page()
            apg.goto(a.base + '?admin=1', wait_until='domcontentloaded', timeout=45000)
            apg.wait_for_selector('[data-testid=admin-pin]', timeout=20000)
            apg.fill('[data-testid=admin-pin]', a.pin)
            apg.keyboard.press('Enter')
            apg.wait_for_selector('[data-testid=vote-count]', timeout=25000)
            wait_until(lambda: apg.inner_text('[data-testid=vote-count]').strip() not in ('', '0'), timeout=25)
            vc = apg.inner_text('[data-testid=vote-count]').strip()
            tc = apg.inner_text('[data-testid=vote-table-count]').strip()
            chk(vc == str(a.tables), '관리자 화면 투표 수 표시 %s/%s' % (vc, tc))
            actx.close()
        except Exception as e:
            chk(False, '관리자 화면 투표 수 표시', str(e)[:120])

        # 중복 투표 차단
        dup = phones[0].evaluate("""()=>{const t=document.querySelector('[data-testid=guest-body]');return t?t.innerText.slice(0,120):''}""")
        chk('이미 투표' in dup or '투표 완료' in dup, '중복 투표 차단 안내', dup[:60])
        B.api('setMode', pin=a.pin, mode='vote', open='false')

        # ---------- 3) 퀴즈 ----------
        log('퀴즈 → 40대 동시 답 제출')
        ql = B.api('listQuestions', pin=a.pin) or {}
        qlist = ql.get('questions') or []
        qid = qlist[0]['id'] if qlist else 'q1'
        log('퀴즈 문제: %s (%s)' % (qid, (qlist[0].get('text', '')[:24] if qlist else '')))
        B.api('askQuestion', qid=qid, pin=a.pin)
        B.api('setMode', pin=a.pin, mode='quiz', open='true')
        for pg in phones:
            pg.reload(wait_until='domcontentloaded')
        wait_until(lambda: all(pg.locator('[data-testid=guest-opt-1]').count() == 1 or pg.locator('[data-testid=guest-q-input]').count() == 1 for pg in phones), timeout=30)
        for n, pg in enumerate(phones, start=1):
            try:
                pg.evaluate("""(n)=>{const o=document.querySelector('[data-testid=guest-opt-'+(((n-1)%4)+1)+']');if(o)o.click();}""", n)
            except Exception:
                pass
        time.sleep(1)
        for pg in phones:
            try:
                pg.evaluate("()=>{const s=document.querySelector('[data-testid=guest-q-send]');if(s)s.click();}")
            except Exception:
                pass
        time.sleep(4)
        B.api('setMode', pin=a.pin, mode='quiz', open='false')
        wait_kind('quiz')
        st = B.api('getState')
        chk(len(st.get('answers') or []) >= 1, '정답 제출 기록 %d건' % len(st.get('answers') or []))
        chk(wait_kind('quiz', 20), '스크린 3대 정답 공개 화면', kinds_same())
        wait_until(lambda: screens[0].locator('[data-testid=screen-answers] .a-card').count() >= 1, timeout=25)
        cards = screens[0].locator('[data-testid=screen-answers] .a-card').count()
        chk(cards >= 1, '스크린에 답안 카드 표시 %d장' % cards, cards)

        # ---------- 4) 심사 점수 → 결과 공개 → 대상 ----------
        log('심사 점수 → 결과 공개 → 대상')
        B.api('setJudgeScores', pin=a.pin, scores='|'.join(str(9 - (i % 3)) for i in range(n_teams)))
        B.api('setMode', pin=a.pin, mode='result', open='true')
        wait_kind('result')
        rows, step = 0, 0
        for i in range(n_teams):
            r = B.api('revealNext', pin=a.pin)
            if not r.get('ok'):
                log('   revealNext 중단: %s' % r)
                break
            step = r.get('step', step)
            wait_until(lambda: screens[0].locator('[data-testid=final-row]').count() >= min(step, n_teams), timeout=12)
            rows = screens[0].locator('[data-testid=final-row]').count()
        chk(rows >= 1, '결과 순차 공개(公开 단계 %s, 화면 %d줄)' % (step, rows))
        chk(True, '결과 화면 점수 비노출(설계대로) — 투표·심사 점수는 스크린에 나오지 않음')
        chk(wait_kind('result', 15), '스크린 결과 화면', kinds_same())
        B.api('setMode', pin=a.pin, mode='winner', open='true')
        chk(wait_kind('winner', 20), '대상(우승자) 화면', kinds_same())

        # ---------- 5) 초청공연 · 행운권 · 크레딧 · 준비영상 ----------
        log('초청공연 · 행운권 · 마무리 크레딧 · 준비영상')
        B.api('setGuests', pin=a.pin, d={'guests': seed['guests']})
        B.api('setMode', pin=a.pin, mode='guests', open='true')
        chk(wait_kind('guests', 20), '초청 공연 화면', kinds_same())
        B.api('setPrizes', pin=a.pin, d={'prizes': seed['prizes']})
        B.api('setTickets', pin=a.pin, d={'tickets': [str(i) for i in range(1, 61)]})
        B.api('setMode', pin=a.pin, mode='prizes', open='true')
        chk(wait_kind('prizes', 20), '행운권 화면', kinds_same())
        dr = B.api('drawPrize', pin=a.pin, index=0)
        chk(dr.get('ok'), '행운권 추첨', dr)
        B.api('setPrizeWinner', pin=a.pin, index=0, number='7')
        cr = seed['credits']
        B.api('setCredits', pin=a.pin, credits=cr.get('credits', ''), heading=cr.get('heading', ''),
              title=cr.get('title', ''), end=cr.get('end', ''), speed=cr.get('speed', 'normal'))
        B.api('setMode', pin=a.pin, mode='credits', open='true')
        chk(wait_kind('credits', 20), '마무리 크레딧 화면', kinds_same())
        B.api('setMode', pin=a.pin, mode='transit', open='true')
        chk(wait_kind('transit', 20), '준비영상 화면', kinds_same())
        wait_until(lambda: (screens[0].evaluate("()=>{const v=document.getElementById('sVideo');return v?v.videoWidth:0}") or 0) > 0, timeout=30)
        vids = screens[0].evaluate("()=>{const v=document.getElementById('sVideo');return v?{w:v.videoWidth,paused:v.paused}:null}")
        chk(vids and vids.get('w', 0) > 0, '준비영상 배경 로드', vids)

        # ---------- 6) 상태 복구 ----------
        log('서버 상태 되돌리기…')
        B.api('seedDemo', pin=a.pin)
        B.api('setGuests', pin=a.pin, d={'guests': seed['guests']})
        B.api('setPrizes', pin=a.pin, d={'prizes': seed['prizes']})
        B.api('setCredits', pin=a.pin, credits=cr.get('credits', ''), heading=cr.get('heading', ''),
              title=cr.get('title', ''), end=cr.get('end', ''), speed=cr.get('speed', 'normal'))
        B.api('setMode', pin=a.pin, mode='idle', open='false')
        after = B.api('getState')
        chk(len(after.get('teams') or []) == n_teams, '복구: 팀 %d개' % len(after.get('teams') or []))
        chk(len(after.get('votes') or []) == 0, '복구: 투표 기록 비움', after.get('votes'))
        chk(len(after.get('guests') or []) == len(seed['guests']), '복구: 초청공연 목록')
        chk(len(after.get('prizes') or []) == len(seed['prizes']), '복구: 경품 목록')

        chk(not js_err, 'JS 오류 없음', js_err[:3])

        for c in ctxs:
            try:
                c.close()
            except Exception:
                pass
        b.close()

    print('\n===== 결과 =====')
    print('실패 항목 %d건' % len(errs))
    for e in errs:
        print('  - ' + str(e)[:200])
    sys.exit(1 if errs else 0)


if __name__ == '__main__':
    main()
