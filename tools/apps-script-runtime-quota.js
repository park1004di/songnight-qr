#!/usr/bin/env node
/* ============================================================
   Apps Script "총 실행시간" 시뮬레이터 — 40대 동시 투표 현장 검증
   ------------------------------------------------------------
   ⚠️ 주의: 90분/6시간은 공식 표의 'Triggers total runtime'(트리거 실행) 값이다. 웹앱(doGet) 요청에는 문서화된
   일일 총 실행시간 수치가 없고, 왕복 시간(ms)은 서버 실행시간보다 길다. 이 도구의 결과는 최악 가정 참고치일 뿐이다.
   하루 실행시간 한도(트리거 기준): 개인(consumer) 90분 / Google Workspace 6시간.
   게스트 폰 40대가 매 N초마다 getState 를 부르면
   "요청 수 × 호출당 소요시간" 이 하루 한도를 그대로 소모한다.

   ★ tools/poll-quota-check.js 는 속성/캐시 읽기 할당량을 본다.
     이 도구는 그 다음 큰 병목인 "총 실행시간" 과 구조적 가능성을 본다.
     (둘 다 같이 돌리세요)

     node tools/apps-script-runtime-quota.js
     node tools/apps-script-runtime-quota.js --phones 40 --hours 4 --guest 6 --screen 2 --admin 3 --call-ms 400
     node tools/apps-script-runtime-quota.js --account workspace

   해석:
     · 호출당 실행시간은 "요청→응답" 전체(네트워크+서버) 를 1회로 센 값.
     · 통과 기준: 행사 시간 전체(4시간) 런타임이 하루 한도의 70% 이내.
   ============================================================ */
'use strict';
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (!v || String(v).startsWith('--')) ? true : v;
}

const PHONES = Number(arg('phones', 40));
const HOURS = Number(arg('hours', 4));
const GUEST_S = Number(arg('guest', 6));     // 폰 폴링 간격(초) — app.js guestTimer
const SCREEN_S = Number(arg('screen', 2));  // 스크린 폴링 간격(초) — app.js SCREEN_POLL_MS
const ADMIN_S = Number(arg('admin', 3));    // 관리자 폴링 간격(초) — app.js ADMIN_POLL_MS
const CALL_MS = Number(arg('call-ms', 400));// 호출당 소요시간(전체 왕복, ms)
const ACCOUNT = String(arg('account', 'consumer')); // consumer | workspace
const SAFE = 0.7;

const QUOTA_MIN = ACCOUNT === 'workspace' ? 360 : 90; // 하루 실행시간 한도(분)
const PROP_LIMIT = ACCOUNT === 'workspace' ? 500000 : 50000; // 속성 읽기/쓰기 하루 한도
const INSTANCES = Number(arg('instances', 5));   // 동시에 뜨는 Apps Script 인스턴스 수(추정)
const VIEW_TTL = Number(arg('view-ttl', 5));     // 백엔드 캐시 갱신 간격(초) — 속성 읽기 주기

const sec = HOURS * 3600;
/* 적응형 폴링(진행 중 빠르고 대기 중 느리게) 지원:
   --active-hours 진행중 구간(시간) · --active-poll 진행중 폴링(초) · --idle-poll 대기 폴링(초) */
const ACTIVE_H = Number(arg('active-hours', 0));
const ACTIVE_POLL = Number(arg('active-poll', 10));
const IDLE_POLL = Number(arg('idle-poll', 60));
let guestCalls;
if (ACTIVE_H > 0) {
  const idleH = Math.max(0, HOURS - ACTIVE_H);
  guestCalls = Math.floor(PHONES * (ACTIVE_H * 3600 / ACTIVE_POLL + idleH * 3600 / IDLE_POLL));
} else {
  guestCalls = Math.floor(PHONES * sec / GUEST_S);
}
const screenCalls = Math.floor(sec / SCREEN_S);
const adminCalls = Math.floor(sec / ADMIN_S);
const total = guestCalls + screenCalls + adminCalls;
const runtimeS = total * CALL_MS / 1000;
const runtimeMin = runtimeS / 60;
const quotaMin = QUOTA_MIN;
const ratio = runtimeMin / quotaMin;

/* 이벤트 중간에 쿼터가 떨어지는 시점 */
const perSec = total / sec;              // 초당 호출 수
const runtimePerWallSec = perSec * CALL_MS / 1000; // 실제시간 대비 실행시간 배수
const wallMinutesToExhaust = quotaMin / runtimePerWallSec;

function fmt(n) { return Math.round(n).toLocaleString('ko-KR'); }

console.log('==============================================================');
console.log(' Apps Script 쿼터 시뮬레이션 — 2026 송년회 QR');
console.log('==============================================================');
console.log(` 계정 유형          : ${ACCOUNT === 'workspace' ? 'Google Workspace (하루 6시간)' : '개인 계정 (하루 90분)'}`);
console.log(` 행사 길이          : ${HOURS}시간 (${fmt(sec)}초)`);
console.log(` 참가 테이블(폰)   : ${PHONES}대`);
console.log(ACTIVE_H > 0
  ? ` 폴링 간격          : 폰 진행중 ${ACTIVE_POLL}초(총 ${ACTIVE_H}시간) · 대기 ${IDLE_POLL}초 · 스크린 ${SCREEN_S}초 · 관리자 ${ADMIN_S}초`
  : ` 폴링 간격          : 폰 ${GUEST_S}초 · 스크린 ${SCREEN_S}초 · 관리자 ${ADMIN_S}초`);
console.log(` 호출당 소요시간    : ${CALL_MS}ms (왕복, 네트워크 포함)`);
console.log('--------------------------------------------------------------');
console.log(` 총 호출 수        : ${fmt(total)} 회 (폰 ${fmt(guestCalls)} · 스크린 ${fmt(screenCalls)} · 관리자 ${fmt(adminCalls)})`);
console.log(` 소모 실행시간      : ${fmt(runtimeMin)} 분 (${(runtimeS / 3600).toFixed(1)} 시간)`);
console.log(` 하루 한도 대비     : ${(ratio * 100).toFixed(0)}%`);
console.log('--------------------------------------------------------------');

const okQuota = ratio <= SAFE;
console.log(` 판정               : ${okQuota ? '✅ 통과 (한도의 ' + Math.round(ratio * 100) + '% — 70% 이내)' : '❌ 초과 — 행사 중반에 서버가 멈춥니다'}`);
if (!okQuota) {
  console.log(` 한도 소진 예상 시점 : 행사 시작 후 약 ${wallMinutesToExhaust.toFixed(0)}분`);
  console.log(' 해결 순서:');
  console.log('   1) 폴링 간격을 늘린다(아래 표 참고) — 가장 빠르고 확실한 방법');
  console.log('   2) 호출당 시간을 더 줄인다(백엔드 최적화) — 이미 최소치 근처');
  console.log('   3) 백엔드를 옮긴다(차단 우회 경로 — 현장 통신 리스크 있음)');
}
console.log('--------------------------------------------------------------');
console.log(' 폴링 간격별 소요 실행시간 (호출당 ' + CALL_MS + 'ms 기준)');
console.log('   폰간격  전체호출   실행시간   한도대비  판정');
for (const g of [3, 6, 10, 15, 20, 30, 60]) {
  const c = Math.floor(PHONES * sec / g) + screenCalls + adminCalls;
  const m = c * CALL_MS / 1000 / 60;
  const r = m / quotaMin;
  console.log(
    '   ' + String(g + '초').padStart(5) + '  ' + fmt(c).padStart(9) + '  ' +
    (m.toFixed(0) + '분').padStart(8) + '  ' +
    (Math.round(r * 100) + '%').padStart(7) + '  ' +
    (r <= SAFE ? '✅' : '❌')
  );
}
console.log('--------------------------------------------------------------');
console.log(' 속성 읽기(하루 50,000회/개인 · 500,000회/Workspace)');
const propReads = Math.ceil(INSTANCES * sec / VIEW_TTL);
const propWrites = Math.ceil(PHONES + PHONES + 40); // 투표 40 + 답 40 + 관리자 동작
console.log(`   읽기 예상 : ${fmt(propReads)} 회 (인스턴스 ${INSTANCES}개 × ${VIEW_TTL}초마다 1회) — 한도 대비 ${Math.round(propReads / PROP_LIMIT * 100)}% ${propReads < PROP_LIMIT ? '✅' : '❌'}`);
console.log(`   쓰기 예상 : ${fmt(propWrites)} 회 (투표·답·관리자 동작) — 한도 대비 ${Math.round(propWrites / PROP_LIMIT * 100)}% ${propWrites < PROP_LIMIT ? '✅' : '❌'}`);
console.log('   ※ v8-final 은 읽기 경로가 캐시만 써서(getState 1회당 속성 0회) 이 수치가 작습니다.');
console.log('--------------------------------------------------------------');
/* 구조적 가능성: 하루 실행시간 안에 40대가 4시간 버틸 수 있는 폴링 간격의 하한 */
const maxCalls = Math.floor(quotaMin * 60 / (CALL_MS / 1000));
const fixedCalls = screenCalls + adminCalls;
const phoneCalls = maxCalls - fixedCalls;
const maxInterval = phoneCalls > 0 ? (PHONES * sec / phoneCalls) : Infinity;
console.log(' 구조적 가능성 (실행시간 한도 안에서)');
console.log(`   하루 최대 호출 수 : ${fmt(maxCalls)} 회 (스크린+관리자 ${fmt(fixedCalls)} 회 남김 → 폰 ${fmt(phoneCalls)} 회)`);
if (phoneCalls <= 0) {
  console.log('   ❌ 스크린·관리자 폴링만으로 한도를 다 씁니다 — 전화 화면 구조로는 불가능');
} else if (maxInterval > 300) {
  console.log(`   ⚠️ 폰 폴링을 ${Math.round(maxInterval)}초 간격으로 늘려야 함 — 사실상 현장 운영 불가`);
  console.log('      → 반드시 Google Workspace 계정(6시간)으로 옮겨야 합니다 (개인 90분으로는 구조적으로 불가)');
} else {
  console.log(`   ✅ 폰 폴링 ${Math.round(maxInterval)}초까지는 한도 안에서 버팀 (권장 ${Math.min(30, Math.round(maxInterval))}초)`);
}
console.log('--------------------------------------------------------------');
console.log(' 참고: 스크린 1대 + 관리자 1대의 폴링은 건드리면 안 됩니다(화면 지연).');
console.log('       참가자 폰 폴링만 늘리는 것이 안전합니다(투표 마감 안내는 20초여도 충분).');
console.log('==============================================================');
process.exit(okQuota ? 0 : 1);
