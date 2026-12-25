#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""app.js 에 적용하는 두 가지 변경
   ① 테이블 50대까지(41~44번 쓸 수 있게)
   ② 경품 당첨번호 '추가(이어붙이기)' 버튼 — 빠진 사람을 지우지 않고 더하기

   python3 tools/patch-app-tables50.py <app.js> [app2.js ...]
"""
import sys

PATCHES = [
    # ① 테이블 한도 40 → 50
    ("if(!(tableNo>=1 && tableNo<=40)){", "if(!(tableNo>=1 && tableNo<=50)){"),
    ('id="tableCountIn" min="1" max="40"', 'id="tableCountIn" min="1" max="50"'),
    ("const TABLE_MAX = 40;", "const TABLE_MAX = 50;"),
    ("if(n>=1 && n<=40) location.search = '?table='+n;", "if(n>=1 && n<=50) location.search = '?table='+n;"),
    ('data-testid="vote-table-count">40</span>', 'data-testid="vote-table-count">${tableCountManual()}</span>'),
    # ② '추가' 버튼
    ("'pzCurDraw','pzCurSet','pzEdit']);", "'pzCurDraw','pzCurSet','pzAdd','pzCurAdd','pzEdit']);"),
    ("""<button type="button" class="btn ghost" data-act="pzSet" data-i="${i}" data-testid="act-prize-set-${i+1}">발표</button></span>""",
     """<button type="button" class="btn ghost" data-act="pzSet" data-i="${i}" data-testid="act-prize-set-${i+1}">발표</button><button type="button" class="btn ghost" data-act="pzAdd" data-i="${i}" data-testid="act-prize-add-${i+1}" title="이미 당첨한 번호는 그대로 두고 빠진 사람만 더하기">＋추가</button></span>"""),
    ("""<button type="button" class="btn ghost" data-act="pzCurDraw" data-testid="act-prize-current-draw" ${T.length ? '' : 'disabled'}>🎲 무작위</button>""",
     """<button type="button" class="btn ghost" data-act="pzCurDraw" data-testid="act-prize-current-draw" ${T.length ? '' : 'disabled'}>🎲 무작위</button><button type="button" class="btn ghost" data-act="pzCurAdd" data-testid="act-prize-current-add" title="이미 당첨한 번호는 그대로 두고 빠진 사람만 더하기">＋추가</button>"""),
    ("""  if(act==='pzSet' || act==='pzCurSet' || act==='pzClear'){
    if(evNeedNew()) return;
    const i = act==='pzCurSet' ? curI : +t.dataset.i;""",
     """  if(act==='pzSet' || act==='pzCurSet' || act==='pzClear' || act==='pzAdd' || act==='pzCurAdd'){
    if(evNeedNew()) return;
    const isAdd = (act==='pzAdd' || act==='pzCurAdd');   /* v21: 추가(이어붙이기) */
    const i = (act==='pzCurSet' || act==='pzCurAdd') ? curI : +t.dataset.i;"""),
    ("""    let nlist = act==='pzClear' ? [] : pzNums(inp ? inp.value : '');""",
     """    let nlist = act==='pzClear' ? [] : pzNums(inp ? inp.value : '');
    if(isAdd && !nlist.length){ toast('추가할 번호를 적어 주세요'); return; }"""),
    ("""    let r = await call('setPrizeWinner', {pin:A.pin, index:i, number:num});""",
     """    let r = await call('setPrizeWinner', {pin:A.pin, index:i, number:num, append:isAdd?1:0});"""),
    ("""    return evShow(null, 'prizes', 'prize:' + i, nlist.length > 1 ? `🎉 발표: ${P[i].name} — ${nlist.length}명` : `🎉 발표: ${P[i].name} — ${num}번`);""",
     """    if(isAdd) return evShow(null, 'prizes', 'prize:' + i, `➕ 추가: ${P[i].name} — 이제 ${pzNums(r.number||'').length}명`);
    return evShow(null, 'prizes', 'prize:' + i, nlist.length > 1 ? `🎉 발표: ${P[i].name} — ${nlist.length}명` : `🎉 발표: ${P[i].name} — ${num}번`);"""),
]

for path in sys.argv[1:]:
    s = open(path, encoding='utf-8').read()
    orig = s
    miss = []
    for old, new in PATCHES:
        if old in s:
            s = s.replace(old, new)
        else:
            miss.append(old[:60])
    open(path, 'w', encoding='utf-8').write(s)
    print('%s: %d/%d 적용%s' % (path, len(PATCHES) - len(miss), len(PATCHES),
                                (' — 안 맞은 것: ' + ' | '.join(miss)) if miss else ''))
