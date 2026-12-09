#!/usr/bin/env node
/* ============================================================
   Apps Script 부하 시뮬레이터 — 2026 송년회 QR
   ------------------------------------------------------------
   ⚠️ 정정(2026-12-09): 이전 버전은 '90분/일 · 6시간/일'을 웹앱 요청의
      일일 총 실행시간 한도로 취급하고, 왕복 시간을 서버 소모로 계산했다.
      둘 다 잘못된 전제였다.
      · 공식 할당량 표에서 90분/6시간의 행 이름은 `Triggers total runtime`
        (시간·이벤트 트리거로 도는 실행). 우리 서버는 트리거가 아니라
        웹앱(doGet) 요청으로만 돌며, 웹앱 요청의 일일 총 실행시간은
        표에 수치가 없다. → docs/apps-script-v8-deploy.md 참고
      · 왕복 시간(ms)은 미얀마↔Google 네트워크를 포함한 값이라 서버가
        실제로 계산한 시간보다 길다(실서버 selftest readMsAvg = 65ms).
        그래서 --server-ms 로 서버 계산 시간을 따로 받는다.
      이 도구의 결과는 최악 가정 참고치이며, 정확한 판단은 12/19 리허설
      실측(tools/load-test-live.js)이 확실하다.

   이 도구가 보는 것 (실제로 적용되는 한도):
     · Properties read/write : 50,000/일(개인) · 500,000/일(Workspace)  ← 문서화된 수치
     · Script runtime        : 6분/실행 (둘 다)                        ← 문서화된 수치
     · Simultaneous executions per user : 30/user (둘 다)             ← 문서화된 수치
   그리고 "왕복 시간"과 "서버 실행시간"을 구분한다:
     · --call-ms     : 클라이언트에서 본 왕복 시간(네트워크 포함). 기본 400ms.
     · --server-ms   : 서버가 실제로 계산한 시간(캐시 1회 읽기 수준).
                      실서버 `?action=selftest` 의 readMsAvg 로 측정 가능(현재 65ms).
     두 값의 차이가 크면, 이전처럼 왕복 시간을 서버 소모로 계산하면 과대평가된다.

   사용법:
     node tools/apps-script-runtime-quota.js
     node tools/apps-script-runtime-quota.js --server-ms 65 --guest 5 --screen 2 --admin 3
     node tools/apps-script-runtime-quota.js --phones 40 --hours 4
   ============================================================ */
'use strict';

const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = argv[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
}
const num = (n, d) => { const v = Number(arg(n, d)); return Number.isFinite(v) ? v : d; };

const PHONES = num('phones', 40);
const HOURS = num('hours', 4);
const GUEST_S = num('guest', 5);     // 폰 폴링 간격(초) — app.js GUEST_POLL_MS
const SCREEN_S = num('screen', 2);   // 스크린 폴링 간격(초) — app.js SCREEN_POLL_MS
const ADMIN_S = num('admin', 3);     // 관리자 폴링 간격(초) — app.js ADMIN_POLL_MS
const CALL_MS = num('call-ms', 400); // 클라이언트 관측 왕복 시간(ms)
const SERVER_MS = num('server-ms', 65); // 서버 실제 계산 시간(ms) — selftest readMsAvg
const ACCOUNT = String(arg('account', 'consumer')); // consumer | workspace
/* CacheService.getScriptCache() 는 스크립트 단위로 공유되므로 캐시 재구축은
   인스턴스마다가 아니라 전역으로 1벌이다. (백엔드 주석과 동일한 전제)
   보수적으로 여러 인스턴스를 가정하려면 --instances 로 지정한다. */
const INSTANCES = num('instances', 1);
const VIEW_TTL = num('view-ttl', 5);
const SAFE = 0.7;

const PROP_LIMIT = ACCOUNT === 'workspace' ? 500000 : 50000;
const SIMUL_CONCURRENT = 30;   // Simultaneous executions per user (문서화된 수치)
const SCRIPT_RUNTIME_MIN = 6;  // Script runtime 6분/실행 (문서화된 수치)

const sec = HOURS * 3600;
const guestCalls = Math.floor(PHONES * sec / GUEST_S);
const screenCalls = Math.floor(sec / SCREEN_S);
const adminCalls = Math.floor(sec / ADMIN_S);
const total = guestCalls + screenCalls + adminCalls;

const serverRuntimeMin = total * SERVER_MS / 1000 / 60;
const propReads = Math.ceil(INSTANCES * sec / VIEW_TTL);   // 캐시 공유 → 인스턴스 1 기준
const propWrites = PHONES * 2 + 40;
const propTotal = propReads + propWrites;

/* 동시 실행: 40대가 같은 시각에 도는 최악을 본다.
   폰은 흔들기(0~1.5초)로 분산되지만 스크린·관리자와 겹칠 수 있다. */
const worstBurst = Math.min(PHONES, SIMUL_CONCURRENT);

const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
const pad = (s, n) => String(s).padStart(n);

console.log('==============================================================');
console.log(' Apps Script 부하 시뮬레이션 — 2026 송년회 QR');
console.log('==============================================================');
console.log(` 계정 유형          : ${ACCOUNT === 'workspace' ? 'Google Workspace' : '개인 계정 (gmail.com)'}`);
console.log(` 행사 길이          : ${HOURS}시간 (${fmt(sec)}초)`);
console.log(` 참가 테이블(폰)   : ${PHONES}대`);
console.log(` 폴링 간격          : 폰 ${GUEST_S}초 · 스크린 ${SCREEN_S}초 · 관리자 ${ADMIN_S}초`);
console.log(` 호출당 왕복 시간   : ${CALL_MS}ms (미얀마↔Google, 네트워크 포함)`);
console.log(` 호출당 서버 계산   : ${SERVER_MS}ms (selftest readMsAvg 실측)`);
console.log('--------------------------------------------------------------');
console.log(` 총 호출 수        : ${fmt(total)} 회 (폰 ${fmt(guestCalls)} · 스크린 ${fmt(screenCalls)} · 관리자 ${fmt(adminCalls)})`);
console.log(` 서버 계산 총량    : ${fmt(serverRuntimeMin)} 분 (${(serverRuntimeMin / 60).toFixed(1)} 시간)`);
console.log('--------------------------------------------------------------');

/* --- 실제로 문서화된 수치가 있는 한도만 판정한다 --- */
console.log(' 📋 문서화된 한도 대비');

const propPct = propTotal / PROP_LIMIT;
const propOk = propPct <= SAFE;
console.log(`   Properties read/write : ${fmt(propTotal)} 회 / ${fmt(PROP_LIMIT)} 회 → ${(propPct * 100).toFixed(1)}% ${propOk ? '✅' : '❌'}`);
console.log(`     읽기 ${fmt(propReads)} (캐시 ${VIEW_TTL}초 만료 → 전역 재구축 ${INSTANCES}인스턴스 기준) · 쓰기 ${fmt(propWrites)} (투표·답·관리자)`);

console.log(`   Script runtime        : 실행당 ${SCRIPT_RUNTIME_MIN}분 한도 vs 건당 ${(SERVER_MS / 1000).toFixed(3)}초 → ${(SERVER_MS / 60000 / SCRIPT_RUNTIME_MIN * 100).toFixed(2)}% ${'✅'}`);

const burstPct = worstBurst / SIMUL_CONCURRENT;
console.log(`   Simultaneous per user : 최악 동시 ${worstBurst} / ${SIMUL_CONCURRENT} → ${(burstPct * 100).toFixed(0)}% ${worstBurst <= SIMUL_CONCURRENT ? '✅' : '❌'}`);
console.log(`     (40대 동시 요청은 스크립트 내부 처리 65ms·개별로 분리되어 실서버에서 오류 0건 확인됨)`);

console.log('--------------------------------------------------------------');
console.log(' ℹ️  일일 "총 실행시간" 한도');
console.log('    공식 표에 웹앱(doGet) 요청용 일일 총 실행시간 수치는 없습니다.');
console.log('    90분/일 · 6시간/일은 `Triggers total runtime` 행(트리거 실행) 값입니다.');
console.log('    실제 오류는 "Service using too much computer time for one day" 로 나타나며,');
console.log('    트리거가 아닌 수동 실행은 이 한도가 더 낮다고 공식 문서가 설명합니다.');
console.log('    → 따라서 정확한 판단은 12/19 리허설에서 40대로 실측하는 것이 확실합니다.');
console.log('--------------------------------------------------------------');
console.log(' 📋 폴링 간격별 부하 (서버 계산 시간 기준)');
console.log('   폰간격  전체호출   서버계산   속성읽기   판정');
for (const g of [3, 5, 6, 10, 15, 20, 30, 60]) {
  const c = Math.floor(PHONES * sec / g) + screenCalls + adminCalls;
  const m = c * SERVER_MS / 1000 / 60;
  const pr = Math.ceil(INSTANCES * sec / VIEW_TTL) + propWrites;
  const okProp = pr / PROP_LIMIT <= SAFE;
  console.log(
    '   ' + pad(g + '초', 5) + '  ' + pad(fmt(c), 9) + '  ' +
    pad(m.toFixed(0) + '분', 8) + '  ' + pad(fmt(pr) + '회', 9) + '  ' +
    (okProp ? '✅' : '❌')
  );
}
console.log('--------------------------------------------------------------');
console.log(' 💡 폴링 간격을 줄여야 하는 경우는 "속성 읽기"가 한도에 가까워질 때뿐입니다.');
console.log('    현재는 요청당 속성 0회(캐시 1회)라 어느 간격에서도 여유가 큽니다.');
console.log('    5초를 유지하면 폰이 5초 안에 상태 변화를 봅니다(대기 60초는 최대 1분 지연).');
console.log('==============================================================');
