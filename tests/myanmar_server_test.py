#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""고투미얀마 서버용 Node 서버(tools/myanmar-server/server.js) 검증.

실제 Apps Script 백엔드 계약 그대로 확인한다:
  · 화면(앱)이 HTML 로 나가는지
  · 투표·정답·입장기록·결과공개·경품·초청공연·크레딧 API 가 동작하는지
  · 저장(서버를 껐다 켜도 데이터가 남는지)

  python3 tests/myanmar_server_test.py
"""
import json, os, socket, subprocess, sys, time, urllib.request, urllib.parse, tempfile, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRV = os.path.join(ROOT, 'tools', 'myanmar-server', 'server.js')
PIN = '1226'
DATA = tempfile.mkdtemp(prefix='mm-srv-')
errs, results = [], []


def chk(cond, msg, extra=None):
    print(('PASS ' if cond else 'FAIL ') + msg + ((' — ' + str(extra)[:160]) if (not cond and extra is not None) else ''))
    results.append((bool(cond), msg))
    if not cond:
        errs.append(msg)


def free_port():
    s = socket.socket(); s.bind(('', 0)); p = s.getsockname()[1]; s.close(); return p


PORT = free_port()
BASE = 'http://127.0.0.1:%d' % PORT


def start():
    env = dict(os.environ, SN_SEED_MOCK_PWS='1', SN_DATA=DATA, PORT=str(PORT))
    p = subprocess.Popen(['node', SRV], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(50):
        try:
            urllib.request.urlopen(BASE + '/api?action=version', timeout=3).read(); return p
        except Exception:
            time.sleep(0.3)
    out = p.stdout.read(2000).decode('utf-8', 'replace') if p.stdout else ''
    raise SystemExit('서버가 뜨지 않음:\n' + out)


def api(action, **kw):
    params = {'action': action}
    d = kw.pop('d', None)
    params.update({k: str(v) for k, v in kw.items() if v is not None})
    if d is not None:
        params['d'] = json.dumps(d, ensure_ascii=False)
    url = BASE + '/api?' + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=20) as r:
        return json.loads(r.read().decode('utf-8'))


proc = start()
try:
    # 1) 버전
    v = api('version')
    chk(v.get('ok') and 'v18' in str(v.get('version')), '버전 응답', v)

    # 2) 앱(화면) HTML
    with urllib.request.urlopen(BASE + '/?table=1&pw=1007', timeout=20) as r:
        html = r.read().decode('utf-8', 'replace')
    chk(r.status == 200 and '한인회 송년의 밤' in html, '화면 HTML 제공')
    chk('__SN_API__' not in html and ('/api' in html), 'API 주소 자동 치환', '__SN_API__' in html)

    # 3) 시드 + 투표
    chk(api('seedDemo', pin=PIN).get('ok'), '초기화(시드)')
    chk(api('setMode', pin=PIN, mode='vote', open='true').get('ok'), '투표 모드 열기')
    SCORES = '8|7|9|8|7|9'   # 시드로 생긴 6개 팀
    r1 = api('vote', table=1, pw=1007, scores=SCORES)
    chk(r1.get('ok'), '투표 접수', r1)
    r2 = api('vote', table=1, pw=1007, scores=SCORES)
    chk(not r2.get('ok'), '중복 투표 차단', r2)

    # 4) QR 입장 기록
    tl = api('tableLogin', table=1, pw=1007)
    chk(tl.get('ok'), 'QR 입장 기록', tl)
    bad = api('tableLogin', table=2, pw=9999)
    chk(not bad.get('ok'), '비밀번호 틀리면 입장 실패', bad)

    # 5) 문제 저장 → 출제 → 정답 제출 → 정답 공개
    q = api('saveQuestion', pin=PIN, d={'item': {'text': '미얀마 수도는?', 'options': ['양곤', '만달레이'], 'answer': 0, 'type': 'mc'}})
    chk(q.get('ok') and q.get('id'), '문제 저장', q)
    qid = q.get('id')
    a = api('askQuestion', qid=qid, pin=PIN)
    chk(a.get('ok'), '문제 출제', a)
    api('setMode', pin=PIN, mode='quiz', open='true')
    ans = api('quizAnswer', table=1, qid=qid, answer=0, pw=1007)
    chk(ans.get('ok'), '정답 제출', ans)
    api('setMode', pin=PIN, mode='quiz', open='false')
    st = api('getState')
    chk(len(st.get('answers') or []) >= 1, '정답 공개 상태에 답안 표시', st.get('answers'))

    # 6) 팀 · 초청공연 · 경품 · 크레딧
    chk(api('setTeams', pin=PIN, d={'teams': [{'name': '한인회 A', 'song': '노래1'}]}).get('ok'), '팀 저장')
    chk(len(api('getState').get('teams') or []) >= 1, '팀 목록 반환')
    g = api('setGuests', pin=PIN, d={'guests': [{'group': '한글학교', 'song': '곡A'}]})
    chk(g.get('ok') and len(api('getState').get('guests') or []) == 1, '초청공연 목록', g)
    pz = api('setPrizes', pin=PIN, d={'prizes': [{'name': '1등', 'number': None}]})
    chk(pz.get('ok'), '경품 저장', pz)
    api('setTickets', pin=PIN, d={'tickets': ['1', '2', '3']})
    dr = api('drawPrize', pin=PIN, index=0)
    chk(dr.get('ok') and dr.get('number'), '행운권 추첨', dr)
    api('setPrizeWinner', pin=PIN, index=0, number='2')
    chk(str((api('getState').get('prizes') or [{}])[0].get('number')) == '2', '당첨 번호 직접 입력')
    c = api('setCredits', pin=PIN, d={'heading': '후원자', 'title': '함께해 주신 곳', 'credits': 'A - 기획\nB - 후원'})
    chk(c.get('ok'), '크레딧 저장', c)
    api('setMode', pin=PIN, mode='credits', open='true')
    chk(len((api('getState').get('credits') or {}).get('items') or []) == 2, '크레딧 반환')

    # 7) 점수 비노출 규칙(결과 모드에 점수 없음)
    api('setMode', pin=PIN, mode='result', open='true')
    res = api('getState')
    txt = json.dumps(res, ensure_ascii=False)
    chk('judgePts' not in txt and 'votePts' not in txt, '결과 화면에 점수 필드 없음')

    # 8) 서버를 껐다 켜도 데이터가 남아야 한다(저장 파일)
    proc.terminate(); proc.wait(timeout=10)
    proc = start()
    st2 = api('getState')
    cr = api('getCredits', pin=PIN)
    chk(len(st2.get('teams') or []) >= 1 and cr.get('count') == 2,
        '재시작 후에도 데이터 유지', {'teams': len(st2.get('teams') or []), 'credits': cr.get('count')})
    chk(len(api('listTablePws', pin=PIN).get('pws') or []) == 40, '테이블 비밀번호 40개')
finally:
    try:
        proc.terminate(); proc.wait(timeout=10)
    except Exception:
        pass
    shutil.rmtree(DATA, ignore_errors=True)

passed = sum(1 for ok, _ in results if ok)
print('\n===== 결과 =====')
print('점검 항목: %d 통과 / %d 실패' % (passed, len(results) - passed))
for e in errs:
    print('  - ' + str(e)[:200])
sys.exit(1 if errs else 0)
