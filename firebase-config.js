/* ============================================================
   Firebase Realtime Database 설정 (송년회 QR 시스템)
   ------------------------------------------------------------
   사용법:
   1) docs/firebase-setup-guide.md 순서대로 Firebase 프로젝트 + RTDB 생성
   2) 아래 baseUrl / projectId 를 실제 값으로 교체
   3) config.js 의 BACKEND 를 'firebase' 로 변경
   ============================================================ */
window.SongNightConfig = {
  /* 백엔드 전환 스위치는 config.js 의 CONFIG.BACKEND 한 곳에서 한다.
     'firebase' 면 Firebase RTDB 모드, 그 외에는 기존 Apps Script 모드로 동작한다.
     ⚠️ 이 값이 'firebase'인 경우 아래 paths 는 규칙 파일(docs/firebase-rules.json)과
        정확히 일치해야 한다. 경로가 어긋나면 규칙이 적용되지 않은 경로로读写되어
        팀 목록이 비고 항상 '대기'로 보이는 증상이 난다. (tools/verify-firebase.js 가 이를 검사) */
  enabled: !!(window.CONFIG && window.CONFIG.BACKEND === 'firebase'),

  /* RTDB REST 엔드포인트.
     - 새 콘솔 기본값: https://<projectId>-default-rtdb.<region>.firebasedatabase.app
     - 구버전:            https://<projectId>.firebaseio.com
     - 로컬 에뮬레이터:    http://127.0.0.1:9000?ns=<projectId> */
  baseUrl: "https://songnyunhae2026-default-rtdb.asia-southeast1.firebasedatabase.app",

  /* Firebase 프로젝트 ID (콘솔 > 프로젝트 설정) */
  projectId: "songnyunhae2026",

  /* Web API 키 — RTDB REST 호출 시 ?auth= 또는 Authorization 헤더로 사용.
     보안 규칙이 권한을 관리하므로 키가 노출되어도 쓰기가 막힙니다.
     (비워두면 인증 없이 public 규칙으로 동작 — 규칙이 모든 접근을 막습니다) */
  apiKey: "",

  /* 해시 salt — 비밀번호를 평문으로 RTDB에 두지 않기 위한 값.
     서버(규칙)에서는 해시를 계산할 수 없으므로 "salt|문맥|비밀번호" 를
     SHA-256 으로 해시한 값을 규칙이 비교합니다. salt 는 공개 값이어도 됩니다.
     ⚠️ salt 를 바꾸면 기존 비밀번호 해시가 전부 무효가 되므로 행사 당일에는 바꾸지 마세요. */
  salt: "songnight-2026-mn",

  /* 요청 타임아웃 (ms) */
  timeoutMs: 8000,

  /* 저장소 경로 (rules/firebase-api.js 의 DEFAULT_PATHS 와 반드시 일치해야 한다) */
  paths: {
    statePub: "state/pub/data",  // 공개 상태 (모드/문제/팀/집계) — 읽기 공개
    stateAuth: "state/pub/auth",  // 관리자 인증 스탬프 (비공개·단회용)
    secrets: "secrets",           // 관리자 PIN 해시 / 테이블 비밀번호 (비공개)
    proof: "proof/tbl",           // 테이블 비밀번호 검증 스탬프 (비공개)
    votes: "votes",               // 투표 기록 (공개)
    quizans: "quizans",           // 퀴즈 답 기록 (공개)
    questions: "questions",       // 문제 bank — 정답 제외 (공개)
    qanswers: "qanswers"          // 문제 정답 (관리자 전용)
  }
};
