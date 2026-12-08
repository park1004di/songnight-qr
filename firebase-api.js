/* ============================================================
   Firebase Realtime Database REST 어댑터
   ------------------------------------------------------------
   기존 Apps Script 의 14개 액션 계약을 그대로 유지하면서
   내부 전송 계층만 Firebase RTDB REST 로 교체합니다.

     getState / vote / quizAnswer / adminLogin / setMode /
     nextQuestion / askQuestion / listQuestions / listTablePws /
     tableLogin / highlight / setTeams / seedDemo / version

   브라우저(window.FBApi) 와 Node(테스트 스크립트) 양쪽에서
   쓸 수 있게 팩토리로 만들었습니다.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) {
    /* 브라우저에서는 window.SongNightAPI 로 노출한다.
       app.js 의 call()/post() 가 이 객체를 통해 14개 액션을 그대로 호출한다. */
    var cfg = global.SongNightConfig || {};
    var client = null;
    function getClient() {
      if (!client) client = api.create(global.SongNightConfig || {});
      return client;
    }
    global.SongNightAPI = {
      enabled: !!cfg.enabled,
      call: function (action, data) { return getClient().call(action, data); },
      rest: function () { return getClient().rest.apply(null, arguments); },
      patchRoot: function () { return getClient().patchRoot.apply(null, arguments); },
      config: cfg
    };
    global.FBApi = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_PATHS = {
    statePub: 'state/pub/data',
    stateAuth: 'state/pub/auth',
    secrets: 'secrets',
    proof: 'proof/tbl',
    votes: 'votes',
    quizans: 'quizans',
    questions: 'questions',
    qanswers: 'qanswers'
  };

  /* ---------- 공통 유틸 ---------- */

  function toHex(buf) {
    var bytes = new Uint8Array(buf), out = '';
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  async function sha256Hex(text) {
    var subtle = (globalThis && globalThis.crypto && globalThis.crypto.subtle)
      || (typeof crypto !== 'undefined' ? crypto.subtle : null);
    if (!subtle) throw new Error('crypto.subtle unavailable (https 필요)');
    var enc = new TextEncoder();
    return toHex(await subtle.digest('SHA-256', enc.encode(text)));
  }

  /* 비밀번호 → SHA-256(salt|문맥|비밀번호)
     규칙은 해시를 계산할 수 없으므로 "무엇을 넣을지"만 비교합니다. */
  async function hashSecret(cfg, ctx, secret) {
    return sha256Hex(String(cfg.salt || '') + '|' + ctx + '|' + String(secret));
  }

  /* REST PATCH 본문은 { "<경로>": 값 } 형태 — 키가 곧 경로다.
     예) { "state/__auth": {...}, "state/pub/mode": "vote" }
     경로 키는 "/" 로 경로 표현이므로 루트 PATCH 한 번으로 원자 쓰기가 된다. */
  function patchBody(entries) {
    var body = {};
    entries.forEach(function (e) { body[e.path] = e.value; });
    return body;
  }

  /* 한 번의 투표 시도 식별용 임의 id (멱등 판정용) */
  function voteId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- 클라이언트 ---------- */

  function create(config) {
    var cfg = Object.assign({}, globalThis && globalThis.FB ? globalThis.FB : {}, config || {});
    var P = Object.assign({}, DEFAULT_PATHS, cfg.paths || {});
    var rawBase = String(cfg.baseUrl || '').replace(/\/+$/, '');
    /* 로컬 에뮬레이터는 "http://127.0.0.1:9000?ns=project" 형태라 질의를 분리 */
    var qIdx = rawBase.indexOf('?');
    var baseQuery = qIdx >= 0 ? rawBase.slice(qIdx) : '';
    var base = qIdx >= 0 ? rawBase.slice(0, qIdx) : rawBase;
    var timeoutMs = cfg.timeoutMs || 8000;
    var session = { pin: null, h: null };

    if (!base) throw new Error('firebase baseUrl 이 설정되지 않았습니다');

    function url(path, query) {
      var p = String(path || '').replace(/^\/+|\/+$/g, '');
      return base + '/' + p + '.json' + baseQuery + (query || '');
    }

    async function rest(method, path, body, opts) {
      opts = opts || {};
      var attempt = 0, res;
      /* 네트워크 흔들림(연회장 와이파이) 대비 1회 재시도 */
      while (attempt < 2) {
        res = await restOnce(method, path, body, opts);
        if (res.ok || !res.network || attempt === 1) return res;
        attempt++;
        await new Promise(function (r) { setTimeout(r, 250); });
      }
      return res;
    }

    async function restOnce(method, path, body, opts) {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
      try {
        var init = { method: method, signal: ctrl.signal, headers: {} };
        if (body !== undefined) {
          init.headers['Content-Type'] = 'application/json';
          init.body = JSON.stringify(body);
        }
        if (cfg.apiKey) init.headers['Authorization'] = 'Bearer ' + cfg.apiKey;
        var r = await fetch(url(path, opts.query), init);
        var text = await r.text();
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!r.ok) {
          return { ok: false, status: r.status, denied: r.status === 401 || r.status === 403, data: data, raw: text };
        }
        return { ok: true, status: r.status, data: data };
      } catch (e) {
        var isTimeout = e && e.name === 'AbortError';
        return { ok: false, status: 0, network: true, error: isTimeout ? 'timeout' : 'network' };
      } finally {
        clearTimeout(timer);
      }
    }

    /* 다중 경로 원자 쓰기 (루트 PATCH) */
    async function patchRoot(body) {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
      try {
        var init = {
          method: 'PATCH', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        };
        if (cfg.apiKey) init.headers['Authorization'] = 'Bearer ' + cfg.apiKey;
        var r = await fetch(base + '/.json' + baseQuery, init);
        var text = await r.text();
        if (!r.ok) {
          return { ok: false, status: r.status, denied: r.status === 401 || r.status === 403, raw: text };
        }
        return { ok: true, status: r.status };
      } catch (e) {
        var isTimeout = e && e.name === 'AbortError';
        return { ok: false, status: 0, network: true, error: isTimeout ? 'timeout' : 'network' };
      } finally {
        clearTimeout(timer);
      }
    }

    /* 화면이 저장해 둔 테이블 비밀번호를 찾는다.
       (화면마다 sessionStorage / localStorage 를 다르게 쓴다 — 둘 다 확인) */
    function storedTablePw(table) {
      var key = 'sn_tpw_' + table;
      try {
        if (typeof localStorage !== 'undefined') {
          var v = localStorage.getItem(key);
          if (v) return v;
        }
      } catch (e) { /* private mode 등 */ }
      try {
        if (typeof sessionStorage !== 'undefined') return sessionStorage.getItem(key);
      } catch (e) { /* private mode 등 */ }
      return null;
    }

    /* ---------- 관리자 인증 ---------- */

    /* 관리자 스탬프: state/pub/auth 에 해시를 남긴다.
       상태 쓰기 규칙은 "이번 쓰기에 포함된 스탬프"만 인정하므로
       스탬프를 먼저 만들고(쓰기 후 삭제), 상태 변경은
       스탬프+데이터를 한 번의 원자 PATCH 로 보낸다. */
    async function stampWrite(h) {
      await rest('DELETE', P.stateAuth);
      var r = await rest('PUT', P.stateAuth, { h: h, ts: { '.sv': 'timestamp' } });
      return r;
    }
    async function stampClear() {
      await rest('DELETE', P.stateAuth);
    }

    async function adminHash(pin) {
      return hashSecret(cfg, 'admin', pin);
    }

    /* 관리자 쓰기: 스탬프(단회용) 생성 → 데이터 쓰기 → 스탬프 폐기.
       스탬프는 직전 요청에서 만들어졌으므로 규칙 평가 시점에 항상 존재하고,
       쓰기가 끝나면 즉시 지워 다른 클라이언트가 재사용할 수 없게 한다. */
    async function adminWrite(pin, entries) {
      var h = await adminHash(pin);
      await rest('DELETE', P.stateAuth);
      var stamp = await rest('PUT', P.stateAuth, { h: h, ts: { '.sv': 'timestamp' } });
      if (!stamp.ok) return stamp;
      var r = await patchRoot(patchBody(entries));
      await rest('DELETE', P.stateAuth);
      return r;
    }

    /* 공개 상태를 1회 읽는다 (투표/퀴즈 사전 확인용) */
    async function readPubState() {
      var st = await rest('GET', P.statePub);
      if (!st.ok) return null;
      return st.data || {};
    }

    /* 정답은 관리자만 읽을 수 있는 경로(qanswers)에 있다.
       퀴즈를 마감할 때만 공개 상태(revealed)에 복사해 스크린에 띄운다.
       마감 전에는 참가자에게 정답이 노출되지 않는다. */
    async function readAnswerWithStamp(pin) {
      var h = await adminHash(pin);
      await rest('DELETE', P.stateAuth);
      var stamp = await rest('PUT', P.stateAuth, { h: h, ts: { '.sv': 'timestamp' } });
      if (!stamp.ok) return null;
      var pub = await readPubState();
      var qid = pub && pub.question ? String(pub.question.id) : '';
      var ans = qid ? await rest('GET', P.qanswers + '/' + qid) : { ok: false };
      await rest('DELETE', P.stateAuth);
      if (!ans.ok || !ans.data) return null;
      return {
        answer: ans.data.answer !== undefined ? ans.data.answer : null,
        answerText: String(ans.data.answerText || ans.data.answer || '')
      };
    }

    /* ---------- 액션 구현 ---------- */
    var actions = {

      /* 공개 상태 1회 조회 */
      async getState() {
        var res = await Promise.all([
          rest('GET', P.statePub),
          rest('GET', P.votes),
          rest('GET', P.quizans)
        ]);
        var pub = res[0].ok ? (res[0].data || {}) : {};
        var votesRaw = res[1].ok ? (res[1].data || {}) : {};
        var ansRaw = res[2].ok ? (res[2].data || {}) : {};
        if (!res[0].ok) return { ok: false, error: res[0].network ? res[0].error : 'server' };

        var teams = Array.isArray(pub.teams) ? pub.teams : [];
        var counts = teams.map(function () { return 0; });
        var voteCount = 0;
        Object.keys(votesRaw).forEach(function (k) {
          var rec = votesRaw[k];
          /* 숫자 키 노드는 RTDB 가 배열로 돌려주므로 빈 슬롯(null) 을 건너뛴다 */
          if (!rec || typeof rec !== 'object') return;
          voteCount++;
          var idx = Number(rec.team);
          if (idx >= 0 && idx < counts.length) counts[idx]++;
        });

        var q = null;
        if (pub.question && pub.question.id) {
          q = {
            id: pub.question.id,
            idx: pub.question.idx,
            type: pub.question.type,
            text: pub.question.text,
            options: Array.isArray(pub.question.options) ? pub.question.options : [],
            closed: !!pub.closed,
            answer: (pub.revealed && pub.revealed.answer !== undefined) ? pub.revealed.answer : null,
            answerText: (pub.revealed && pub.revealed.answerText) ? pub.revealed.answerText : ''
          };
        }

        /* 빠른 정답 순위: 서버 타임스탬프(ts) 기준 오름차순 = 제출순 */
        var answerOrder = [];
        if (q) {
          var rows = [];
          var forQ = ansRaw[q.id] || {};
          Object.keys(forQ).forEach(function (k) {
            var rec = forQ[k];
            if (!rec || typeof rec !== 'object') return;
            if (rec.qid != null && String(rec.qid) !== String(q.id)) return;
            rows.push({ t: Number(k), ts: Number(rec.ts) || 0 });
          });
          /* 빠른 정답 순위 = 서버 타임스탬프 오름차순(= 제출순), 동시 제출은 테이블 번호로 구분 */
          rows.sort(function (a, b) { return (a.ts - b.ts) || (a.t - b.t); });
          answerOrder = rows.map(function (r) { return r.t; });
        }

        return {
          ok: true,
          mode: pub.mode || 'idle',
          closed: !!pub.closed,
          question: q,
          teams: teams,
          votes: counts,
          voteCount: voteCount,
          answerOrder: answerOrder,
          highlightTeam: pub.highlightTeam || '',
          sheetNote: 'Firebase RTDB'
        };
      },

/* 투표: 비밀번호 검증 스탬프 + 투표 기록을 한 번에 원자 쓰기
         규칙이 거부할 이유(마감/중복)를 먼저 확인해 정확한 사유를 돌려준다.
         사유 문자열은 Apps Script 백엔드와 동일하게 맞춘다:
           'closed' · 'already voted' · 'auth'(비밀번호 불일치) */
      async vote(data) {
        var table = String(data.table);
        var pw = data.pw || storedTablePw(table);
        if (!pw) return { ok: false, error: 'auth' };

        /* 사전 확인 1: 투표가 열려 있는가 */
        var pub = await readPubState();
        if (!pub) return { ok: false, error: 'server' };
        if (String(pub.mode || 'idle') !== 'vote') return { ok: false, error: 'closed' };
        if (pub.closed === true) return { ok: false, error: 'closed' };

        /* 사전 확인 2: 이미 투표했는가 */
        var exist = await rest('GET', P.votes + '/' + table);
        if (exist.ok && exist.data) return { ok: false, error: 'already voted' };

        var h = await hashSecret(cfg, 'tbl:' + table, pw);

        await rest('DELETE', P.proof + '/' + table);
        var stamp = await rest('PUT', P.proof + '/' + table, { h: h, ts: { '.sv': 'timestamp' } });
        if (!stamp.ok) { await rest('DELETE', P.proof + '/' + table); return { ok: false, error: 'auth' }; }
        var myId = voteId();
        var r = await patchRoot(patchBody([
          { path: P.votes + '/' + table, value: { team: Number(data.team), ts: { '.sv': 'timestamp' }, id: myId } }
        ]));
        await rest('DELETE', P.proof + '/' + table);
        if (r.ok) return { ok: true };

        if (r.denied || r.network) {
          /* 응답이 유실됐을 수 있으므로 실제 기록을 확인한다.
             id 가 같으면 "내 표가 이미 기록된 것" → 성공 처리(멱등) */
          var dup = await rest('GET', P.votes + '/' + table);
          if (dup.ok && dup.data) {
            if (dup.data.id === myId) return { ok: true };
            return { ok: false, error: 'already voted' };
          }
          /* 기록이 없는데 규칙이 거부했다면 비밀번호 불일치 */
          if (r.denied) return { ok: false, error: 'auth' };
        }
        return { ok: false, error: r.network ? (r.error || 'network') : 'server' };
      },

/* 퀴즈 답: 같은 방식, qid 는 규칙이 현재 문제와 대조한다
         사유 문자열은 Apps Script 백엔드와 동일:
           'closed' · 'stale question' · 'already' · 'auth'(비밀번호 불일치) */
      async quizAnswer(data) {
        var table = String(data.table);
        var pw = data.pw || storedTablePw(table);
        if (!pw) return { ok: false, error: 'auth' };

        /* 사전 확인 1: 퀴즈가 열려 있고 지금 출제된 문제인가 */
        var pub = await readPubState();
        if (!pub) return { ok: false, error: 'server' };
        if (String(pub.mode || 'idle') !== 'quiz') return { ok: false, error: 'closed' };
        if (pub.closed === true) return { ok: false, error: 'closed' };
        var curQ = pub.question || null;
        if (!curQ || String(curQ.id) !== String(data.qid)) return { ok: false, error: 'stale question' };

        /* 사전 확인 2: 이미 답했는가 */
        var exist = await rest('GET', P.quizans + '/' + String(data.qid) + '/' + table);
        if (exist.ok && exist.data) return { ok: false, error: 'already' };

        var h = await hashSecret(cfg, 'tbl:' + table, pw);

        await rest('DELETE', P.proof + '/' + table);
        var stamp = await rest('PUT', P.proof + '/' + table, { h: h, ts: { '.sv': 'timestamp' } });
        if (!stamp.ok) { await rest('DELETE', P.proof + '/' + table); return { ok: false, error: 'auth' }; }
        var myId = voteId();
        var r = await patchRoot(patchBody([
          { path: P.quizans + '/' + String(data.qid) + '/' + table, value: {
            qid: String(data.qid),
            answer: data.answer,
            ts: { '.sv': 'timestamp' },
            id: myId
          } }
        ]));
        await rest('DELETE', P.proof + '/' + table);
        if (r.ok) return { ok: true };

        if (r.denied || r.network) {
          var dup = await rest('GET', P.quizans + '/' + String(data.qid) + '/' + table);
          if (dup.ok && dup.data) {
            if (dup.data.id === myId) return { ok: true };
            return { ok: false, error: 'already' };
          }
          /* 기록이 없는데 규칙이 거부했다면 비밀번호 불일치 */
          if (r.denied) return { ok: false, error: 'auth' };
        }
        return { ok: false, error: r.network ? (r.error || 'network') : 'server' };
      },

      /* 관리자 로그인: 스탬프 쓰기 성공 여부 = PIN 정답 여부.
         확인이 끝나면 스탬프는 즉시 폐기한다(스탬프는 각 관리 동작마다 다시 만든다). */
      async adminLogin(data) {
        var pin = String(data.pin || '');
        if (!pin) return { ok: false, error: 'auth' };
        var h = await adminHash(pin);
        var r = await stampWrite(h);
        if (r.ok) {
          await stampClear();
          session.pin = pin;
          session.h = h;
          return { ok: true };
        }
        return { ok: false, error: r.network ? (r.error || 'network') : 'auth' };
      },

      /* 모드 전환 (모드/마감 플래그 동시 갱신) */
      async setMode(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };
        var open = (data.open === true || data.open === 'true' || data.open === 1 || data.open === '1');
        var mode = String(data.mode || 'idle');
        var entries = [
          { path: P.statePub + '/mode', value: mode },
          { path: P.statePub + '/closed', value: !open }
        ];
        /* 퀴즈를 마감하면 정답을 공개한다 (스크린이 "정답: ..." 을 띄운다) */
        if (!open && mode === 'quiz') {
          var revealed = await readAnswerWithStamp(pin);
          if (revealed) entries.push({ path: P.statePub + '/revealed', value: revealed });
        }
        var r = await adminWrite(pin, entries);
        if (r.ok) return { ok: true, mode: mode + (open ? '_open' : '_closed') };
        return { ok: false, error: r.network ? (r.error || 'network') : 'auth' };
      },

      /* 다음 문제 출제 */
      async nextQuestion(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };
        var res = await Promise.all([rest('GET', P.questions), rest('GET', P.statePub)]);
        if (!res[0].ok) return { ok: false, error: 'server' };
        var list = Object.keys(res[0].data || {}).map(function (k) {
          var q = res[0].data[k] || {};
          q.id = q.id || k;
          return q;
        }).sort(function (a, b) { return Number(a.idx) - Number(b.idx); });
        var pub = res[1].ok ? (res[1].data || {}) : {};
        var seq = Number(pub.qSeq || 0);
        var q = list[seq];
        if (!q) return { ok: false, error: 'no more questions' };

        var r = await adminWrite(pin, [
          { path: P.statePub + '/question', value: { id: q.id, idx: q.idx, type: q.type, text: q.text, options: q.options || [] } },
          { path: P.statePub + '/mode', value: 'quiz' },
          { path: P.statePub + '/closed', value: false },
          { path: P.statePub + '/revealed', value: null },
          { path: P.statePub + '/qSeq', value: seq + 1 }
        ]);
        if (!r.ok) return { ok: false, error: 'auth' };
        return { ok: true, question: q };
      },

      /* 지정 문제 출제 */
      async askQuestion(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };
        var qid = String(data.qid);
        var res = await rest('GET', P.questions + '/' + qid);
        if (!res.ok || !res.data) return { ok: false, error: 'no question' };
        var q = res.data;
        q.id = q.id || qid;
        var r = await adminWrite(pin, [
          { path: P.statePub + '/question', value: { id: q.id, idx: q.idx, type: q.type, text: q.text, options: q.options || [] } },
          { path: P.statePub + '/mode', value: 'quiz' },
          { path: P.statePub + '/closed', value: false },
          { path: P.statePub + '/revealed', value: null }
        ]);
        if (!r.ok) return { ok: false, error: 'auth' };
        return { ok: true, question: q };
      },

      /* 문제 목록 (정답은 관리자 인증 상태에서만 함께 반환) */
      async listQuestions(data) {
        var pin = data.pin || session.pin;
        var res = await rest('GET', P.questions);
        if (!res.ok) return { ok: false, error: 'server' };
        var list = Object.keys(res.data || {}).map(function (k) {
          var q = res.data[k] || {};
          q.id = q.id || k;
          return q;
        }).sort(function (a, b) { return Number(a.idx) - Number(b.idx); });

        if (pin) {
          var h = await adminHash(pin);
          await stampWrite(h);
          var ans = await rest('GET', P.qanswers);
          await stampClear();
          if (ans.ok && ans.data) {
            list.forEach(function (q) {
              var a = ans.data[q.id];
              if (a) { q.answer = a.answer; q.answerText = a.answerText; }
            });
          }
        }
        return { ok: true, questions: list };
      },

      /* 테이블 비밀번호 목록 (관리자 전용) */
      async listTablePws(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };
        var h = await adminHash(pin);
        await stampWrite(h);
        var res = await rest('GET', P.secrets + '/tablePws');
        await stampClear();
        if (!res.ok) return { ok: false, error: res.denied ? 'auth' : 'server' };
        var pws = Object.keys(res.data || {}).map(function (k) {
          var node = res.data[k];
          if (!node || typeof node !== 'object') return null;   /* 배열 빈 슬롯 제외 */
          return [Number(k), String(node.pw || '')];
        }).filter(Boolean).sort(function (a, b) { return a[0] - b[0]; });
        return { ok: true, pws: pws };
      },

      /* 테이블 비밀번호 검증 (스탬프 쓰기 성공 = 비밀번호 일치) */
      async tableLogin(data) {
        var table = String(data.table);
        var pw = String(data.pw || '');
        if (!pw) return { ok: false, error: 'invalid' };
        var h = await hashSecret(cfg, 'tbl:' + table, pw);
        await rest('DELETE', P.proof + '/' + table);
        var r = await rest('PUT', P.proof + '/' + table, { h: h, ts: { '.sv': 'timestamp' } });
        if (r.ok) {
          await rest('DELETE', P.proof + '/' + table);
          return { ok: true };
        }
        return { ok: false, error: r.network ? (r.error || 'network') : 'invalid' };
      },

      /* 팀 강조 */
      async highlight(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };
        var r = await adminWrite(pin, [
          { path: P.statePub + '/highlightTeam', value: String(data.team || '') }
        ]);
        if (!r.ok) return { ok: false, error: 'auth' };
        return { ok: true, team: String(data.team || '') };
      },

      /* 팀 목록 교체 */
      async setTeams(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };
        var names = data.teams;
        var songs = data.songs;
        if (typeof names === 'string') names = names.split('|');
        if (typeof songs === 'string') songs = songs.split('|');
        names = Array.isArray(names) ? names : [];
        songs = Array.isArray(songs) ? songs : [];
        var teams = names.map(function (n, i) {
          return { name: String(n), song: String(songs[i] || '') };
        });
        var r = await adminWrite(pin, [{ path: P.statePub + '/teams', value: teams }]);
        if (!r.ok) return { ok: false, error: 'auth' };
        return { ok: true };
      },

      /* 데모 데이터 시드 + 투표/답 초기화 */
      async seedDemo(data) {
        var pin = data.pin || session.pin;
        if (!pin) return { ok: false, error: 'auth' };

        var demoTeams = [
          { name: '김철수(솔로몬 상점가)', song: '내 사랑 내 고향' },
          { name: '박미영(양곤 한인교회 찬양팀)', song: '하늘을 달리다' },
          { name: '이동현(플렉스패스 듀오)', song: '아로요' },
          { name: '최수진(한글학교 엄마합창단)', song: '그리움의 약속' },
          { name: '정대호(해병전우회 김영웅)', song: '아 버지' }
        ];
        var demoQ = [
          ['q1', 1, 'mc', '미얀마의 옛 수도가 아닌 것은?', ['양곤', '만달레이', '바간', '네피도'], 3, '정답은 "양곤" — 옛 수도였던 양곤을 묻는 함정 문제였습니다.'],
          ['q2', 2, 'mc', '한국의 설날에 먹는 대표 음식은?', ['떡국', '김치찌개', '삼계탕', '팥죽'], 0, '떡국 — 한 그릇 먹으면 나이 한 살 더 먹는다고 하죠!'],
          ['q3', 3, 'dt', '미얀마의 공용어로 "감사합니다"를 무엇이라고 하나요?', [], 0, '체주팅바데 — 다 같이 한번 불러봅시다!'],
          ['q4', 4, 'mc', '미얀마 전통 인사 "밍갈라바"의 뜻은?', ['안녕하세요', '감사합니다', '죄송합니다', '잘자요'], 0, '안녕하세요 — 아침·점심·저녁 모두 같은 말로 인사합니다.'],
          ['q5', 5, 'dt', '이번 송년회 노래자랑 대상 상품은 무엇인가요? (힌트: 새하얀 날개)', [], 0, '대한항공 왕복 항공권 — 여러분의 표가 이 상품을 바꿉니다!'],
          ['q6', 6, 'dt', '한국과 미얀마의 시차는 몇 시간인가요? (미얀마가 늦음)', [], 0, '2시간 30분 — 한국이 2시간 30분 더 빠릅니다.'],
          ['q7', 7, 'mc', '한인회 송년회가 열리는 호텔 이름은?', ['세던나', '롯데호텔', '챠트리움', '인야호텔'], 1, '롯데호텔 양곤 크리스탈볼룸입니다!']
        ];

        var h = await adminHash(pin);
        await rest('DELETE', P.stateAuth);
        var stamp = await rest('PUT', P.stateAuth, { h: h, ts: { '.sv': 'timestamp' } });
        if (!stamp.ok) return { ok: false, error: 'auth' };

        var entries = [
        { path: P.statePub + '/teams', value: demoTeams },
        { path: P.statePub + '/mode', value: 'idle' },
        { path: P.statePub + '/closed', value: true },
        { path: P.statePub + '/question', value: null },
        { path: P.statePub + '/revealed', value: null },
        { path: P.statePub + '/highlightTeam', value: '' },
        { path: P.statePub + '/qSeq', value: 0 }];
        demoQ.forEach(function (q) {
          entries.push({ path: P.questions + '/' + q[0], value: { id: q[0], idx: q[1], type: q[2], text: q[3], options: q[4] } });
          entries.push({ path: P.qanswers + '/' + q[0], value: { answer: q[5], answerText: q[6] } });
        });

        /* 투표/답 초기화 — 존재하는 경로만 null 로 지운다 */
        var [votesRaw, ansRaw] = await Promise.all([rest('GET', P.votes), rest('GET', P.quizans)]);
        if (votesRaw.ok && votesRaw.data) {
          Object.keys(votesRaw.data).forEach(function (k) { entries.push({ path: P.votes + '/' + k, value: null }); });
        }
        if (ansRaw.ok && ansRaw.data) {
          Object.keys(ansRaw.data).forEach(function (qid) {
            Object.keys(ansRaw.data[qid] || {}).forEach(function (k) {
              entries.push({ path: P.quizans + '/' + qid + '/' + k, value: null });
            });
          });
        }

        var r = await patchRoot(patchBody(entries));
        await rest('DELETE', P.stateAuth);
        if (!r.ok) return { ok: false, error: 'auth' };
        return { ok: true, quizCount: demoQ.length };
      },

      /* 버전 */
      async version() {
        return { ok: true, version: 'rtdb-v1' };
      }
    };

    return {
      call: async function (action, data) {
        data = data || {};
        var fn = actions[action];
        if (!fn) return { ok: false, error: 'unknown action' };
        try {
          return await fn(data);
        } catch (e) {
          return { ok: false, error: (e && e.message) || 'error' };
        }
      },
      rest: rest,
      patchRoot: patchRoot,
      config: cfg
    };
  }

  return {
    create: create,
    sha256Hex: sha256Hex,
    hashSecret: hashSecret,
    DEFAULT_PATHS: DEFAULT_PATHS
  };
});
