"""한 테이블 = 폰 한 대: 두 번째 폰 확인창 → 예 → 첫 폰 자동 로그아웃. SN_BASE, SN_PWS 필요(시험 서버 전용: 초기화함)"""
import json, os, urllib.request as u, urllib.parse as q
from playwright.sync_api import sync_playwright
B=os.environ['SN_BASE']; P=json.load(open(os.environ['SN_PWS'])); PIN=os.environ['SN_PIN']; OUT=os.environ.get('SN_OUT','/tmp'); bad=0
api=lambda a,**k:json.loads(u.urlopen(B+'api?'+q.urlencode(dict(action=a,**k))).read())
def chk(c,m):
    global bad; bad+=not c; print('PASS' if c else 'FAIL',m)
api('seedDemo',pin=PIN)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); errs=[]
    def phone():
        g=b.new_context(viewport={'width':390,'height':844}).new_page(); g.on('pageerror',lambda e:errs.append(str(e))); return g
    T=lambda t:f'[data-testid={t}]'; U=lambda n:B+f'?table={n}&pw={P[str(n)]}'
    def has(g,t,to=12000):
        try: g.wait_for_function("h=>document.body.innerText.includes(h)",arg=t,timeout=to); return True
        except Exception: return False
    A,C,D=phone(),phone(),phone()
    A.goto(U(3)); chk(has(A,'준비 중'),'첫 폰 입장'); A.reload(); chk(has(A,'준비 중'),'첫 폰 새로고침은 묻지 않음')
    C.goto(U(3)); chk(has(C,'이미 로그인한 폰이 있습니다'),'두 번째 폰에 확인창'); C.screenshot(path=OUT+'/ask.png')
    C.click(T('seat-no')); chk(has(C,'로그인하지 않았습니다'),'아니요 → 못 들어감'); A.wait_for_timeout(7000); chk(has(A,'준비 중',500),'첫 폰은 그대로')
    api('setMode',pin=PIN,mode='vote',open='true'); chk(has(A,'점수 보내기'),'첫 폰 투표 화면')
    C.click(T('seat-back')); C.click(T('seat-yes')); chk(has(C,'점수 보내기'),'예 → 두 번째 폰 투표 화면')
    chk(has(A,'로그아웃되었습니다',8000),'첫 폰 자동 로그아웃'); A.screenshot(path=OUT+'/kicked.png')
    A.reload(); chk(has(A,'이미 로그인한 폰이 있습니다'),'로그아웃된 폰은 새로고침해도 다시 물어봄')
    s='|'.join(['5']*6); chk(api('vote',table=3,pw=P['3'],scores=s,dev='x').get('error')=='moved','로그아웃된 폰의 표는 거절'); chk(api('vote',table=3,pw=P['3'],scores=s).get('error')=='moved','고유값 없는 요청도 거절')
    for i in range(6): C.click(T(f'guest-score-{i+1}-7'))
    C.click(T('guest-score-send')); C.click(T('guest-score-confirm-send')); chk(has(C,'투표 완료') and api('getState')['voteCount']==1,'바꾼 폰으로 투표 1표')
    D.goto(U(3)); D.click(T('seat-yes')); chk(has(D,'투표 완료'),'투표 뒤 또 바꿔도 "투표 완료" (두 번 투표 불가)'); chk(has(C,'로그아웃되었습니다'),'이전 폰 로그아웃')
    qid=api('listQuestions',pin=PIN)['questions'][0]['id']; api('askQuestion',pin=PIN,qid=qid); D.click(T('guest-opt-4')); D.click(T('guest-q-send')); chk(has(D,'제출 완료'),'바꾼 폰으로 퀴즈 답')
    C.click(T('seat-back')); C.click(T('seat-yes')); chk(has(C,'제출 완료') and len(api('getState')['answerOrder'])==1,'답 낸 뒤 바꿔도 "제출 완료"')
    chk('dev' not in json.dumps(api('getState')) and not api('tableLogin',table=3,pw='0000',dev='z',force=1)['ok'],'틀린 비밀번호로는 바꿀 수 없음')
    api('clearJoined',pin=PIN); C.wait_for_timeout(7000); chk(has(C,'제출 완료',500),'입장 기록을 지워도 쓰던 폰은 유지')
    E=phone(); E.goto(B+'?table=4'); E.fill(T('table-pw'),P['4']); E.click(T('table-login')); chk(has(E,'제출하기'),'비밀번호 직접 입력 입장')
    F=phone(); F.goto(B+'?table=4'); F.fill(T('table-pw'),P['4']); F.click(T('table-login')); chk(has(F,'이미 로그인한 폰이 있습니다'),'직접 입력도 확인창')
    chk(not errs,'화면 오류 0 '+str(errs[:2])); b.close()
api('seedDemo',pin=PIN); print('실패',bad); raise SystemExit(bad)
