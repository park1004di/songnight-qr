"""행사 전체 리허설: 참석자 폰 40대(QR 주소) + 스크린 + 관리자를 진짜 브라우저로 띄워 설명서 순서대로 진행한다.
   끝나면(중간에 실패해도) 시험 기록을 지우고 시작 전 값으로 되돌린 뒤 비교한다.
   python3 tests/rehearsal_40_test.py --base https://.../ --pws pws.json --out 폴더      (PIN 은 SN_PIN)
"""
import argparse, asyncio, json, os, random, sys, time, urllib.parse, urllib.request
from playwright.async_api import async_playwright
ap = argparse.ArgumentParser(); ap.add_argument('--base', required=True); ap.add_argument('--pws', required=True); ap.add_argument('--out', required=True)
a = ap.parse_args(); B = a.base.rstrip('/') + '/'; PIN = os.environ['SN_PIN']; OUT = a.out; os.makedirs(OUT, exist_ok=True)
PWS = {int(k): v for k, v in json.load(open(a.pws)).items()}; N = 40
res, probs = [], []
def chk(c, m, x=None):
    res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + m + ('' if c or x is None else ' — ' + str(x)[:300]), flush=True)
def api(act, d=None, **kw):
    q = dict(action=act, **kw)
    if d is not None: q['d'] = json.dumps(dict(d, pin=PIN), ensure_ascii=False)
    return json.loads(urllib.request.urlopen(B + 'api?' + urllib.parse.urlencode(q), timeout=20).read())
def snap():
    s = api('getState')
    qs = [{k: q[k] for k in ('type', 'text', 'options', 'answer', 'answerText')} for q in api('listQuestions', pin=PIN)['questions']]
    c = api('getCredits', pin=PIN); j = api('getJudge', pin=PIN)['judge']
    return dict(teams=s['teams'], guests=s['guests'], prizes=s['prizes'], tickets=s['tickets'], questions=qs, judge=j,
                credits={k: c.get(k) for k in ('heading', 'title', 'credits', 'end', 'speed')}, mode=s['mode'], voteCount=s['voteCount'])
def restore(b4):
    api('seedDemo', pin=PIN)
    api('setTeams', {'teams': '|'.join(t['name'] for t in b4['teams']), 'songs': '|'.join(t['song'] for t in b4['teams'])})
    now = snap()
    if now['questions'] != b4['questions']:
        for q in api('listQuestions', pin=PIN)['questions']: api('deleteQuestion', {'qid': q['id'], 'id': q['id']})
        for q in b4['questions']: api('saveQuestion', {'item': dict(q, options=q['options'] if q['type'] == 'mc' else [])})
    api('setPrizes', {'prizes': b4['prizes']}); api('setTickets', {'tickets': b4['tickets']}); api('setGuests', {'guests': b4['guests']})
    for i, p in enumerate(b4['prizes']): api('setPrizeWinner', {'index': i, 'number': p['number'] or ''})
    api('setJudgeScores', {'voteWeight': b4['judge']['weights']['vote'], 'prize': b4['judge']['prize']})
    api('setMode', {'mode': 'credits' if b4['mode'] == 'credits' else 'idle', 'open': b4['mode'] == 'credits', 'loop': b4['mode'] == 'credits'})
    api('clearJoined', pin=PIN)

async def main(b4):
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-dev-shm-usage'])
        def wire(pg, n):
            pg.on('pageerror', lambda e: probs.append(f'{n} JS {e}'))
            pg.on('response', lambda r: probs.append(f'{n} {r.status} {r.url[:90]}') if r.status >= 400 else None)
            pg.on('requestfailed', lambda r: probs.append(f'{n} 요청실패 {r.url.split("?")[0][-60:]} {r.failure}') if 'mp4' not in r.url else None)
        adm = await (await br.new_context(viewport={'width': 1280, 'height': 1000})).new_page(); wire(adm, '관리자')
        scr = await (await br.new_context(viewport={'width': 1280, 'height': 720})).new_page(); wire(scr, '스크린')
        dlg = []
        async def ond(d): dlg.append(d.message); await d.accept()
        adm.on('dialog', lambda d: asyncio.ensure_future(ond(d)))
        T = lambda t: f'[data-testid={t}]'
        async def click(t): await adm.locator(T(t)).first.click(timeout=15000)
        async def tab(t): await click('tab-' + t); await adm.wait_for_timeout(300)
        async def screen(kind, m, *has):
            t0 = time.time()
            try:
                await scr.wait_for_function("([k,h])=>{const r=document.querySelector('[data-testid=screen-root]');return r&&r.dataset.kind===k&&h.every(x=>r.innerText.includes(x))}", arg=[kind, list(has)], timeout=15000)
                chk(True, f'{m}: 스크린 ({time.time()-t0:.1f}초)')
            except Exception: chk(False, m + ': 스크린', (await scr.inner_text('body'))[:200])
        phones = {}
        async def phones_have(txt, m, to=20000):
            async def one(n):
                try: await phones[n].wait_for_function("h=>document.body.innerText.includes(h)", arg=txt, timeout=to); return None
                except Exception: return n
            t0 = time.time(); bad = [x for x in await asyncio.gather(*[one(n) for n in phones]) if x]
            chk(not bad, f'{m}: 폰 {N-len(bad)}/{N} ({time.time()-t0:.1f}초)', bad)
        async def shot(pg, n): await pg.screenshot(path=f'{OUT}/{n}.png')

        print('== 1 대기 · QR 입장'); api('seedDemo', pin=PIN)
        api('setTeams', {'teams': '|'.join(t['name'] for t in b4['teams']), 'songs': '|'.join(t['song'] for t in b4['teams'])})
        await scr.goto(B + '?screen=auto'); await adm.goto(B + '?admin=1'); await adm.fill(T('admin-pin'), PIN); await adm.keyboard.press('Enter')
        await adm.wait_for_selector(T('act-song-main'), timeout=20000)
        await click('act-idle-top'); await screen('idle', '대기 화면')
        async def openp(n):
            pg = await (await br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)).new_page(); wire(pg, f'폰{n}'); phones[n] = pg
            t0 = time.time(); await pg.goto(B + f'?table={n}&pw={PWS[n]}', timeout=60000); await pg.wait_for_selector(T('guest-body'), timeout=40000); return time.time() - t0
        ts = await asyncio.gather(*[openp(n) for n in range(1, N + 1)], return_exceptions=True)
        er = [str(t)[:100] for t in ts if isinstance(t, Exception)]; chk(not er, f'QR 40장 동시 입장 (가장 느린 폰 {max([t for t in ts if not isinstance(t, Exception)] or [0]):.1f}초)', er)
        await phones_have('준비 중', '대기 안내'); chk(len(api('getState')['joinedTables']) == N, '서버에 40개 테이블 입장 기록')
        chk(not api('tableLogin', {'table': 1, 'pw': '0000'})['ok'], '틀린 비밀번호는 거절')
        await click('act-credits-loop'); await screen('credits', '후원자 영상 반복', '함께해주시는'); await phones_have('감사합니다', '후원자 영상')

        print('== 2 가왕전 공연'); await tab('song'); await click('act-song-main'); await screen('songmain', '가왕전 메인'); await phones_have('가왕전이 곧', '가왕전 메인')
        bad = []
        for i, t in enumerate(b4['teams']):
            await click(f'team-card-{i+1}')
            for _ in range(20):
                if api('getState')['highlightTeam'] != '': break
                await adm.wait_for_timeout(200)
            try: await scr.wait_for_function("h=>[...document.querySelectorAll('[data-testid=screen-root] *')].some(e=>/hl|live|now|on|cur/.test(e.className)&&e.innerText.includes(h))", arg=t['name'].split('(')[0], timeout=9000)
            except Exception: bad.append(i + 1)
        await shot(scr, '강조'); chk(not bad, '6팀 차례로 무대 강조', bad)
        r = api('vote', {'table': 1, 'pw': PWS[1], 'scores': '|'.join(['5'] * len(b4['teams']))}); chk(r.get('error') == 'closed', '투표 열기 전 투표는 거절', r)

        print('== 3 초청공연'); await tab('event')
        for i, g in enumerate(b4['guests']):
            await click(f'act-guest-show-{i+1}'); await screen('guests', f'초청공연 {i+1}', g['group'], g['song']); await phones_have(g['group'], f'초청공연 {i+1}')

        print('== 4 퀴즈'); await tab('quiz'); await click('act-quiz-main'); await screen('quizmain', '퀴즈 메인'); await phones_have('퀴즈가 곧', '퀴즈 메인')
        for qi, q in enumerate(b4['questions']):
            await click(f'quiz-item-{qi+1}'); await screen('quiz', f'퀴즈 {qi+1} 출제', q['text'][:12]); await phones_have(q['text'], f'퀴즈 {qi+1} 문제')
            chk('answer' not in (api('getState')['question'] or {}), f'퀴즈 {qi+1} 마감 전 정답 비공개')
            async def ans(n):
                right = n % 3 != 0; pg = phones[n]
                if q['type'] == 'mc':
                    k = int(q['answer']); k = k if right else (k + 1) % len(q['options']); await pg.locator(T(f'guest-opt-{k+1}')).click(timeout=15000)
                else: await pg.fill(T('guest-q-input'), str(q['answer']) if right else '모르겠어요')
                await pg.locator(T('guest-q-send')).click(timeout=15000)
            r = await asyncio.gather(*[ans(n) for n in phones], return_exceptions=True); er = [str(x)[:120] for x in r if x]
            await phones_have('제출 완료', f'퀴즈 {qi+1} 답 제출'); st = api('getState'); chk(len(set(map(int, st['answerOrder']))) == N and len(st['answerOrder']) == N and not er, f'퀴즈 {qi+1} 답 40개 저장', er or len(st['answerOrder']))
            await click('act-reveal'); await screen('quiz', f'퀴즈 {qi+1} 정답 공개', str(q['answerText'])[:8]); await phones_have('마감되었습니다', f'퀴즈 {qi+1} 마감')
            st = api('getState'); chk(len(st['answers']) == N, f'퀴즈 {qi+1} 답안 40개 공개', len(st['answers']))
            try: await scr.wait_for_function("()=>document.querySelectorAll('[data-testid=screen-answers] .a-card').length>0", timeout=12000)
            except Exception: chk(False, f'퀴즈 {qi+1} 답안 카드')
            if qi in (0, 2): await shot(scr, f'퀴즈{qi+1}정답')

        print('== 5 준비영상'); await tab('transit'); await click('act-transit'); await screen('transit', '준비영상', '준비중입니다')
        await adm.wait_for_timeout(1500); chk(await scr.evaluate("()=>{const v=document.querySelector('video');return !!v&&!v.paused&&v.currentTime>0}"), '준비영상이 실제로 재생됨')

        print('== 6 투표'); await tab('song'); await click('act-vote-toggle'); await screen('vote', '투표 열기'); await phones_have('점수 보내기', '투표 화면')
        rnd = random.Random(1226); nt = len(b4['teams']); SC = {n: [max(1, min(10, 9 - i + rnd.randint(-1, 1))) for i in range(nt)] for n in range(1, N + 1)}
        async def vote(n):
            pg = phones[n]
            for i, s in enumerate(SC[n]): await pg.locator(T(f'guest-score-{i+1}-{s}')).click(timeout=20000)
            await pg.locator(T('guest-score-send')).click(timeout=15000); await pg.locator(T('guest-score-confirm-send')).click(timeout=15000)
        first = [n for n in phones if n <= 37]
        r = await asyncio.gather(*[vote(n) for n in first], return_exceptions=True); er = [str(x)[:150] for x in r if x]; chk(not er, '폰 37대 동시 투표', er)
        await adm.wait_for_timeout(5000); chk((await adm.inner_text(T('vote-count'))).strip() == '37', '관리자: 투표 37'); m = await adm.inner_text(T('vote-missing')); chk(all(str(x) in m for x in (38, 39, 40)) and '37' not in m, '관리자: 안 낸 테이블 38·39·40', m)
        await shot(adm, '관리자 투표현황')
        r = await asyncio.gather(*[vote(n) for n in (38, 39, 40)], return_exceptions=True); await phones_have('투표 완료', '투표 완료')
        st = api('getState'); chk(st['voteCount'] == N, '서버에 40표', st['voteCount']); chk('avg' not in json.dumps(st), '투표 중 점수 비공개')
        chk(api('vote', {'table': 5, 'pw': PWS[5], 'scores': '|'.join(['10'] * nt)}).get('error') in ('already voted', 'moved'), '같은 테이블 두 번째 투표 거절')
        await phones[7].reload(); await phones[7].wait_for_timeout(3000); chk('투표 완료' in await phones[7].inner_text('body'), '폰 새로고침해도 투표 완료 유지')
        await click('act-vote-toggle'); await phones_have('투표가 마감', '투표 마감')

        print('== 7 심사 점수'); J = [70, 95, 80, 60, 85, 75][:nt]
        for i, s in enumerate(J): await adm.fill(T(f'judge-score-{i+1}'), str(s))
        await click('judge-save'); await adm.wait_for_timeout(1500); pv = api('getJudge', pin=PIN)['preview']
        w = b4['judge']['weights']; mine = []
        for i, t in enumerate(b4['teams']):
            av = sum(SC[n][i] for n in SC) / N; mine.append((av * 10 * w['vote'] / 100 + J[i] * w['judge'] / 100, t['name'], av))
        mine.sort(reverse=True); print('   내 계산', [(round(x[0], 2), x[1][:3]) for x in mine])
        chk([x['team'] for x in sorted(pv, key=lambda x: x['rank'])] == [x[1] for x in mine], '순위가 따로 계산한 값과 같음', [(x['team'], x['total']) for x in pv])
        chk(all(abs(next(x['total'] for x in pv if x['team'] == m[1]) - m[0]) < 0.11 for m in mine), '합산 점수도 일치', [(x['team'], x['total']) for x in pv])

        print('== 8 결과 공개'); await click('act-result-reveal'); await screen('result', '결과 공개'); await phones_have('결과 발표 중', '결과 발표')
        chk(await scr.locator(T('final-row')).count() == 0, '공개 전에는 순위 없음')
        for k in range(max(1, nt - 2)):
            await click('act-reveal-next'); nm = mine[nt - 1 - k][1].split('(')[0]
            await screen('result', f'{nt-k}등 공개 {nm}', nm)
            t = await scr.inner_text(T('screen-root')); chk(await scr.locator(T('final-row')).count() == k + 1 and mine[0][1].split('(')[0] not in t and mine[1][1].split('(')[0] not in t, f'{nt-k}등 공개 때 1·2등 이름 숨김')
        await shot(scr, '순위공개'); await click('act-winner'); await screen('winner', '대상 발표', mine[0][1].split('(')[0], b4['judge']['prize']); chk(mine[1][1].split('(')[0] not in await scr.inner_text(T('screen-root')), '대상 화면에 2등 이름 없음'); await scr.wait_for_timeout(1500); await shot(scr, '대상')

        print('== 9 행운권'); await tab('event'); np = len(b4['prizes'])
        ed = adm.locator('[data-act=pzEdit]'); await ed.first.click()
        await adm.fill(T('ticket-from'), '1'); await adm.fill(T('ticket-to'), '300'); await click('act-ticket-save'); await adm.wait_for_timeout(1200); chk(len(api('getState')['tickets']) == 300, '번호 1~300 저장')
        for i, z in enumerate(b4['prizes']):
            await click(f'act-prize-show-{i+1}'); await screen('prizes', f'경품 {i+1} 띄우기', '행운권 추첨', z['name'])
            await adm.wait_for_timeout(3500)
            if i == 0:
                await adm.fill(T('prize-current-num'), '127'); await click('act-prize-announce'); await screen('prizes', '번호 직접 발표', '축하합니다', '127'); await phones_have('127', '당첨 번호 127')
                await adm.wait_for_selector(T('act-prize-current-clear'), timeout=10000); await click('act-prize-current-clear')
                try: await scr.wait_for_function("()=>!document.body.innerText.includes('127')", timeout=12000); ok = True
                except Exception: ok = False
                chk(ok and api('getState')['prizes'][0]['number'] is None and any('취소' in d for d in dlg), '당첨 취소'); await adm.wait_for_timeout(3500)
            await click('act-prize-current-draw')
            for _ in range(30):
                num = api('getState')['prizes'][i]['number']
                if num: break
                await adm.wait_for_timeout(300)
            await screen('prizes', f'경품 {i+1} 무작위 {num}번', '축하합니다', str(num)); await phones_have(str(num), f'경품 {i+1} 당첨 번호')
        nums = [x['number'] for x in api('getState')['prizes']]; chk(len(set(nums)) == np and all(1 <= int(x) <= 300 for x in nums), '당첨 번호 겹치지 않음', nums); await shot(scr, '당첨')
        await click('act-prize-board'); await screen('prizes', '당첨자 모아보기', *[str(x) for x in nums]); await shot(scr, '모아보기')

        print('== 10 마무리'); await tab('transit'); await click('act-credits-once'); await screen('credits', '마무리 화면', '함께해주시는'); await phones_have('수고 많으셨습니다', '마무리')
        await click('act-idle-top'); await screen('idle', '대기로 복귀'); await phones_have('준비 중', '대기로 복귀')
        lat = []
        for _ in range(20): t0 = time.time(); api('getState'); lat.append(time.time() - t0)
        print(f'   폰 40대 연결 중 서버 응답 평균 {sum(lat)/20:.2f}초 최대 {max(lat):.2f}초'); await br.close()

b4 = snap(); json.dump(b4, open(OUT + '/before.json', 'w'), ensure_ascii=False)
if b4['voteCount']: sys.exit('이미 투표 기록이 있어 시작하지 않습니다')
t0 = time.time()
try: asyncio.run(asyncio.wait_for(main(b4), 1500))
except BaseException as e: chk(False, '중간에 멈춤', repr(e)[:500])
finally: restore(b4)
af = snap(); st = api('getState'); d = [k for k in b4 if b4[k] != af[k]]
chk(not d, '끝난 뒤 시작 전 값과 같음', {k: (b4[k], af[k]) for k in d}); chk(st['voteCount'] == 0 and not st['joinedTables'] and not st['answers'] and not st['lastDraw'], '시험 기록 모두 지움')
s = api('selftest'); chk(s['ok'] and s['passed'] == s['total'], '서버 자체 점검', [c for c in s['checks'] if not c['ok']])
print(f'\n결과 {sum(res)}/{len(res)} 통과 · {time.time()-t0:.0f}초 · 오류 {len(probs)}건'); [print(' -', x[:220]) for x in probs[:15]]
