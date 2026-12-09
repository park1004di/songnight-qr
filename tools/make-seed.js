#!/usr/bin/env node
/* ============================================================
   RTDB 시드 데이터 생성기
   ------------------------------------------------------------
   기존 구글시트 데이터를 RTDB 초기 JSON 으로 변환합니다.

     node tools/make-seed.js [--pin 1226] [--pws tools/table-pws.json]
                             [--out docs/firebase-seed.json] [--salt <salt>]

   --pws : {"1":"1234","2":"5678",...} 형태의 테이블 비밀번호 파일
           (구글시트 tablepw 탭을 그대로 옮기면 됩니다)
           없으면 salt 기반으로 결정론적 4자리 비밀번호를 생성합니다.

   생성된 파일은 Firebase 콘솔 > RTDB > ⋮ > "가져오기(Import JSON)" 로
   그대로 넣을 수 있습니다.
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pin') out.pin = argv[++i];
    else if (a === '--pws') out.pws = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--salt') out.salt = argv[++i];
  }
  return out;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function hashSecret(salt, ctx, secret) {
  return sha256(`${salt}|${ctx}|${secret}`);
}

const args = parseArgs(process.argv);
const SALT = args.salt || 'songnight-2026-mn';
const PIN = args.pin || '1226';
const OUT = path.resolve(ROOT, args.out || 'docs/firebase-seed.json');
const TABLES = 40;

/* ---- 테이블 비밀번호 ---- */
let tablePws = {};
if (args.pws) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(ROOT, args.pws), 'utf8'));
  Object.keys(raw).forEach((k) => { tablePws[String(Number(k))] = String(raw[k]); });
}
for (let t = 1; t <= TABLES; t++) {
  if (tablePws[String(t)]) continue;
  const h = parseInt(sha256(`${SALT}|pw|${t}`).slice(0, 8), 16);
  tablePws[String(t)] = String(1000 + (h % 9000));
}

/* ---- 문제 bank (기존 시트 questions 탭과 동일) ---- */
const QUESTIONS = [
  ['q1', 1, 'mc', '미얀마의 옛 수도는 양곤 — 현재 수도는 어디인가요?', ['양곤', '만달레이', '바간', '네피도'], 3, '네피도 — 현재 미얀마의 수도예요. 한때 수도였던 곳은 양곤입니다.'],
  ['q2', 2, 'mc', '한국의 설날에 먹는 대표 음식은?', ['떡국', '김치찌개', '삼계탕', '팥죽'], 0, '떡국 — 한 그릇 먹으면 나이 한 살 더 먹는다고 하죠!'],
  ['q3', 3, 'dt', '미얀마의 공용어로 "감사합니다"를 무엇이라고 하나요?', [], '체주팅바데', '체주팅바데 — 다 같이 한번 불러봅시다!'],
  ['q4', 4, 'mc', '미얀마 전통 인사 "밍갈라바"의 뜻은?', ['안녕하세요', '감사합니다', '죄송합니다', '잘자요'], 0, '안녕하세요 — 아침·점심·저녁 모두 같은 말로 인사합니다.'],
  ['q5', 5, 'dt', '이번 송년회 노래자랑 대상 상품은 무엇인가요? (힌트: 새하얀 날개)', [], '대한항공 왕복 항공권', '대한항공 왕복 항공권 — 여러분의 표가 이 상품을 바꿉니다!'],
  ['q6', 6, 'dt', '한국과 미얀마의 시차는 몇 시간인가요? (미얀마가 늦음)', [], '2시간 30분', '2시간 30분 — 한국이 2시간 30분 더 빠릅니다.'],
  ['q7', 7, 'mc', '한인회 송년회가 열리는 호텔 이름은?', ['세던나', '롯데호텔', '챠트리움', '인야호텔'], 1, '롯데호텔 양곤 크리스탈볼룸입니다!']
];

const TEAMS = [
  { name: '김철수(솔로몬 상점가)', song: '내 사랑 내 고향' },
  { name: '박미영(양곤 한인교회 찬양팀)', song: '하늘을 달리다' },
  { name: '이동현(플렉스패스 듀오)', song: '아로요' },
  { name: '최수진(한글학교 엄마합창단)', song: '그리움의 약속' },
  { name: '정대호(해병전우회 김영웅)', song: '아 버지' }
];

const questions = {};
const qanswers = {};
QUESTIONS.forEach(([id, idx, type, text, options, answer, answerText]) => {
  questions[id] = { id, idx, type, text, options };
  qanswers[id] = { answer, answerText };
});

const tablePwsNode = {};
Object.keys(tablePws).sort((a, b) => Number(a) - Number(b)).forEach((t) => {
  tablePwsNode[t] = {
    pw: tablePws[t],
    h: hashSecret(SALT, `tbl:${t}`, tablePws[t])
  };
});

const seed = {
  state: {
    pub: {
      data: {
      mode: 'idle_closed',
      closed: true,
      question: null,
      revealed: null,
      teams: TEAMS,
      songs: TEAMS.map((t) => t.song),
      highlightTeam: '',
      qSeq: 0
      }
    }
  },
  secrets: {
    adminPin: { h: hashSecret(SALT, 'admin', PIN) },
    tablePws: tablePwsNode
  },
  questions,
  qanswers
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(seed, null, 2), 'utf8');

/* 검증용 평문 목록도 함께 남긴다 (표지 인쇄용) */
const pwList = path.resolve(ROOT, 'docs/table-passwords.txt');
fs.writeFileSync(pwList, Object.keys(tablePwsNode)
  .sort((a, b) => Number(a) - Number(b))
  .map((t) => `${t}\t${tablePwsNode[t].pw}`).join('\n') + '\n', 'utf8');

console.log(`시드 생성 완료: ${path.relative(ROOT, OUT)}`);
console.log(`관리자 PIN 해시(salt=${SALT}): ${seed.secrets.adminPin.h}`);
console.log(`테이블 ${TABLES}개 비밀번호 생성 (평문 목록: ${path.relative(ROOT, pwList)})`);
