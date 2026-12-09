# Apps Script v10-final — 배포 · 검증 · 롤백 · 할당량 런북

> 2026 송년회 QR 투표/퀴즈 · 행사 12/26 · 리허설 12/19
> 백엔드: `docs/apps-script-backend.js` (v10-final) · 롤백본: `docs/apps-script-backend-v7.js` · `docs/apps-script-backend-v8fast.js`

---

## 1. 이번에 고친 것 (왜 이게 행사 안전판인가)

| 문제 | 증상 | 고친 것 |
|---|---|---|
| **상태 반영이 최대 60초 지연** | 관리자가 "투표 열기" 를 눌렀는데 폰 화면이 1분 뒤에 뜬다. Apps Script 는 요청마다 인스턴스가 따로라 캐시가 각자다(`VIEW_TTL=60`). | `VIEW_TTL` 60초 → **5초** (참석자 폴링 6초 주기와 맞물림). 할당량 계산: 재구축(속성 1회)이 인스턴스당 시간당 720회 → 8인스턴스 기준 4시간 행사 23,040회 < 50,000회 ✓ |
| **인스턴스 간 중복 투표 가능성** | 인스턴스마다 캐시·속성 반영 시점이 달라, 다른 기기가 방금 받은 표를 못 보고 같은 표를 또 받을 수 있음 | 투표 시 **시트 원장(votes 시트)을 락 안에서 직접 확인** → "1표만" 규칙의 마지막 방어선. 행사 전체 40회 읽기(할당량 무관) |
| **원장 기록이 락 밖** | 표가 집계에는 반영됐는데 시트 기록이 늦어질 수 있었음 | 시트 기록도 락 안에서 처리 → 다음 요청이 원장을 볼 때 확실히 반영 |
| **배포 반영 여부를 확인하기 어려움** | 이전 버전과 버전 문자열이 겹침 | `?action=version` → **`v10-final`** 로 구분. 최초 호출 시 `SN_DEPLOYED_AT` 기록 |
| **배포 직후 서버가 살아 있는지 확인하려면 사람이 여러 군데를 봐야 함** | — | `?action=selftest` 한 번으로 9개 항목 점검(데이터 무변경) |

**변하지 않은 것**: 응답 계약(14개 액션·오류 문자열), `config.js` 의 `BACKEND=appsscript`(Firebase 코드는 꺼진 채로 보존), 앱(app.js)은 그대로 동작.

---

## 2. 대표님 작업 (붙여넣기 1회)

1. Apps Script 편집기 열기 (현재 = v7 배포본)
2. **`docs/apps-script-backend.js` 전체를 복사** → 편집기 전체를 지우고 붙여넣기
3. 저장 (Ctrl+S)
4. **배포관리 → 연필(새 버전) → 버전 설명 "v10-final" → 배포**
   - 배포 대상: **익명(anyone) 허용** 유지 (기존과 동일) · URL 불변
5. (권장) 롤백용으로 `docs/apps-script-backend-v7.js` 를 로컬에 한 벌 저장

### 배포 직후 확인 — 주소 한 번만 열면 됩니다

```
https://script.google.com/macros/s/<기존 URL>/exec?action=version
→ {"ok":true,"version":"v10-final", ...}          ← 새 버전 반영 확인

https://script.google.com/macros/s/<기존 URL>/exec?action=selftest
→ {"ok":true,"passed":9,"total":9,"readMsAvg":12, ...}   ← 서버 상태 점검
```

`selftest` 가 확인하는 것(데이터는 바꾸지 않음): 시트 4종 읽기 · 상태(모드) · 팀 목록 ·
득표 집계 일치(미러↔시트) · 테이블 비밀번호 · 문제 목록 · 관리자 PIN · 캐시 왕복 · 락 왕복 · 읽기 속도.

속도 측정(읽기 전용): `node tools/apps-script-latency.js --n 20`
→ 기준 **평균 < 1000ms · 최대 < 3000ms** (배포 전 실측: 평균 2618ms · 최대 2853ms)

---

## 3. ★ 할당량 — 폴링 구조 자체가 위험 요소

Apps Script 공식 한도: **총 실행시간 90분/일(개인) · 6시간/일(Workspace)** ·
**속성 읽기/쓰기 50,000/일(개인) · 500,000/일(Workspace)** · CacheService 는 일일 한도 없음.

| 항목 | 값 |
|---|---|
| 행사 길이 / 참가 테이블 | 4시간 / 40대 |
| 4시간 총 호출(폰 6초·스크린 2초·관리자 3초) | 약 108,000회 |
| v7 배포본 실측(2.6초/호출) | 실행시간 **78시간** → 행사 시작 5분 만에 한도 소진 |
| v10-final(목표 0.4초/호출) | 실행시간 **12시간** → Workspace 6시간도 초과 |

**→ 속도만으로는 부족합니다. 참가자 폰 폴링을 20~30초로 늘려야 합니다.**

- 투표·퀴즈 **제출은 폴링과 무관**(누르면 바로 서버로, 응답이 옵니다). 폴링은 "마감 안내·새 문제 표시" 용도입니다.
- 스크린(2초)·관리자(3초)는 화면 지연이 보이므로 건드리지 않습니다.
- 확인 도구:
  - `node tools/poll-quota-check.js` (속성/캐시 읽기 — app.js 폴링 상수를 자동 판독)
  - `node tools/apps-script-runtime-quota.js --call-ms 400 --account workspace` (총 실행시간 + 구조적 가능성)
- **★ 계정 유형을 반드시 확인하세요.**
  - Google Workspace(6시간): 폰 폴링 14초까지 한도 안 → 20~30초 권장 ✅
  - 개인 gmail(90분): 스크린·관리자만으로 12,000회 사용 → 폰엔 1,500회만 남음(6.4분에 1회)
    → **이 구조로는 불가능. 시트·스크립트를 Workspace 계정으로 옮겨야 합니다.** 행사 전 필수 확인.

---

## 4. 12/19 리허설 체크리스트

- [ ] `?action=version` → `v10-final`
- [ ] `?action=selftest` → `ok:true`, `passed === total`
- [ ] `node tools/apps-script-latency.js --n 20` → 평균 1초 미만
- [ ] 모바일 데이터(VPN 꺼고) 폰 1대 → 투표 → "투표 완료"
- [ ] 폰 40대 동시 투표 → 관리자 집계 정확히 40 (5초 안에 반영)
- [ ] 같은 표 재투표 → "이미 투표했습니다"
- [ ] 관리자: 투표 열기 → 마감 → 정답 공개 → 준비영상 → 최종결과 (화면 전환이 폰에 ≤10초 반영)
- [ ] 스크린(`?screen=auto`) 2초 갱신 정상
- [ ] 롤백 예행(v7 붙여넣기 → 배포 → 투표/화면 정상) — 5분이면 되므로 미리
- [ ] 폴링 간격 조정 적용 여부 + 계정 유형(개인/Workspace) 확인

---

## 5. 롤백

1. `docs/apps-script-backend-v7.js` 붙여넣기 → 저장 → 배포관리 → 연필 → 새 버전 → 배포
2. v10-final 은 v7 상태 키(`SN_STATE`)를 건드리지 않으므로 팀명·득표는 그대로 남습니다
3. 부분 롤백이 필요하면 `docs/apps-script-backend-v8fast.js` 도 보존되어 있습니다

---

## 6. 로컬 검증 (배포 전)

```bash
node tools/apps-script-harness.js                                  # 35/35 (14액션·40표·할당량 예측)
node tools/test-v9-concurrency.js docs/apps-script-backend.js      # 13/13 (동시 wave·중복·모드 경합·표 비밀번호)
node tools/apps-script-runtime-quota.js --account workspace        # 실행시간/할당량
node tools/apps-script-latency.js --n 20                           # 실서버 왕복 지연

# 프론트 계약까지 확인(모의 서버가 아니라 실제 백엔드 상대로)
node tools/apps-script-backend-server.js . 8787 &
python3 tests/ui_flow_test.py                                      # 39항목 (관리자 3탭·스크린·투표·퀴즈·복귀)
```
