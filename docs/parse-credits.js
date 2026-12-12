// 송년의 밤 엔딩 크레딧 파서 — 서버(Apps Script)·관리자 미리보기 공용. ES5만 사용.
// 입력: 대표님이 한 칸에 붙여넣은 원문. 출력: {title, subtitle, items:[{name, detail}]}
function parseCredits(raw) {
  var lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  var out = { title: '', subtitle: '', items: [] };
  var NUM = /^\s*\d+\s*[.)]\s*/;
  var rows = [];
  for (var i = 0; i < lines.length; i++) {
    var orig = lines[i].replace(/\\/g, '');           // 채팅 복사 때 붙는 '1\.' 의 \ 제거
    var t = orig.trim();
    if (!t) continue;
    if (!rows.length && !out.items.length) {
      var m = t.match(/^\[(.+)\]$/);
      if (m && !out.title) { out.title = m[1].trim(); continue; }
      if (/❤|♥|함께해/.test(t) && !out.subtitle && !NUM.test(t)) { out.subtitle = t; continue; }
    }
    rows.push({ text: t, num: NUM.test(t), indent: /^\s/.test(orig) });
  }
  var numbered = false;
  for (var j = 0; j < rows.length; j++) if (rows[j].num) { numbered = true; break; }
  var cur = null;
  for (var k = 0; k < rows.length; k++) {
    var r = rows[k];
    var cont = cur && (r.indent || (numbered && !r.num));
    if (cont) {
      cur.detail = cur.detail ? cur.detail + ' ' + r.text : r.text;
      continue;
    }
    cur = splitCredit(r.text.replace(NUM, ''));
    out.items.push(cur);
  }
  return out;
}
function splitCredit(s) {
  s = s.trim();
  var m;
  // 1) 구분자: 양쪽 중 한쪽이라도 띄운 '-', 또는 ':', 또는 숫자 바로 앞 '-'  (김진란-유진 같은 이름 속 '-'는 그대로)
  m = s.match(/^(.*?)(?:\s+-\s*|\s*-\s+|\s*:\s*|-(?=\s*\d))(.+)$/);
  if (m && m[1].trim()) return { name: m[1].trim(), detail: m[2].trim() };
  // 2) 직함 뒤에서 나누기: '... 대표 200만짯', '(서동재 대표) 100만짯'
  m = s.match(/^(.*?(?:^|\s|\()(?:대표|회장|부회장|이사|법인장|원장|지점장)\)?)\s+(.+)$/);
  if (m) return { name: m[1].trim(), detail: m[2].trim() };
  // 3) 끝의 금액: '양곤시니어클럽 200만짯'
  m = s.match(/^(.+?)\s+(\d[\d,.]*\s*만\s*\S*.*)$/);
  if (m) return { name: m[1].trim(), detail: m[2].trim() };
  return { name: s, detail: '' };
}
if (typeof module !== 'undefined') module.exports = { parseCredits: parseCredits, splitCredit: splitCredit };
