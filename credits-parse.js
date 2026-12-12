/* ============================================================
   송년의 밤 엔딩 크레딧(후원자 영상) — 줄 해석기 + 기본 내용
   서버(Apps Script)·관리자 미리보기·스크린·모의 서버가 같은 함수를 쓴다(ES5만 사용).
   입력: 대표님이 한 칸에 붙여넣은 원문 → {title, subtitle, items:[{name, detail}]}
   - 앞 번호(1. 14. 1\.)와 역슬래시 제거, 빈 줄 무시
   - '이름 - 내용', '이름-내용'(숫자 앞), '이름: 내용' → 두 칸 / 이름 속 '-'(김진란-유진)는 그대로
   - 구분자 없으면 직함(대표·회장…) 뒤나 끝의 금액(200만짯)에서 나눔, 못 나누면 한 칸(가운데)
   - 들여쓴 줄, 또는 번호 매긴 목록에서 번호 없는 줄은 앞 항목 내용에 이어 붙임
   - 첫 줄 [제목] 은 title, 하트 줄은 subtitle 로 따로 뺀다
   ============================================================ */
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

/* 기본 내용(대표님이 보내 주신 29곳, 번호 뺀 상태). 서버에 저장한 값이 없거나 옛 서버일 때 쓴다. */
var CREDITS_DEFAULT = {
  heading: '2026 미얀마 한인회 송년의 밤',
  title: '❤️함께해주시는 분들❤️',
  credits: "한인회 서원호 회장 - 대한항공 서울 왕복 티켓 1매\n서호그룹 서원호 회장 -  1,000만 짯\n수랏간 한식당- 200만짯\n지니투어 박찬수 대표 -200만짯\n봉제협회 - 300만짯\n한인회 김원석 부회장 -200만짯\n파도골프 & Gym 강철승 대표 - 마스크 1000장\nKHM 강인식 회장 -500만짯\n한인회 조영철 부회장-100만짯\n미얀스타 정동진 회장 - 500만짯\nJBJ GLOBAL 정분자 회장 - 고급이불 10개(400만짯 상당)\n로얄 KTV 최장훈 대표 로얄 노래방 사용권 10만짯 쿠폰 10장\n김진란-유진(톱테이 대표): 김치 400인분\n다문화 가족 협회-300만짯\n리얼스타 이수원 대표\n     협찬 200만쨧\n그린가멘 이한철 이사\n     협찬 100 만짯\n파리지엥 박구영 대표 200만짯\n요진미얀마 황성택 법인장 100만짯\n양곤시니어클럽 200만짯\nGENIWAVE 법무회계 김천환 100만짯\n민주평통 (지회장 전종민) 100만짯\n골든메모리 (서동재 대표) 100만짯\n코코야자 (서동재 대표) 100만짯\n나디아퍼시픽 신길원 대표 500만짯\n더테이블 김민석 대표-200만짯\n롯데호텔 - 숙박권1매(레이크뷰,2인조식포함)/주말 시푸드뷔페 1매(2인용)/주중 뷔페1매(2인용)\n제이랜드 홍석철 대표 - 200만짯\n채움 한은희 대표-100만짯\n라온 미얀마 강연희 대표-100만짯",
  end: '올해 한 해 수고 많으셨습니다. 감사합니다.',
  seconds: 0
};
/* 화면에 쓸 형태로: {heading, title, items, end} — 저장한 제목 칸이 있으면 그 값, 없으면 원문 첫 줄 */
function creditsView(c) {
  c = c || {};
  var raw = c.credits !== undefined ? c.credits : CREDITS_DEFAULT.credits;
  var p = parseCredits(raw);
  function pick(a, b, d) { a = String(a === undefined || a === null ? '' : a).trim(); if (a) return a; b = String(b || '').trim(); return b || d; }
  return {
    heading: pick(c.heading, p.title, CREDITS_DEFAULT.heading),
    title: pick(c.title, p.subtitle, CREDITS_DEFAULT.title),
    items: p.items,
    end: pick(c.end, '', CREDITS_DEFAULT.end)
  };
}
if (typeof module !== 'undefined') module.exports = { parseCredits: parseCredits, splitCredit: splitCredit, CREDITS_DEFAULT: CREDITS_DEFAULT, creditsView: creditsView };
