#!/usr/bin/env node
/* ============================================================
   Firebase RTDB 1차 설정 자동화 (사람 손 0분)
   ------------------------------------------------------------
   서비스 계정 키(JSON) 하나만 있으면 콘솔을 전혀 만지지 않고
   아래를 전부 끝냅니다.

     1) 액세스 토큰 발급 (JWT → oauth2.googleapis.com)
     2) RTDB 인스턴스 주소 자동 탐색
     3) 보안 규칙 적용 (PUT /.settings/rules.json)
     4) 시드 데이터 적재 (PUT /.json — 콘솔 Import JSON 과 동일 효과)
     5) firebase-config.js 에 baseUrl 반영
     6) 실서버 검증 실행 (verify-firebase.js 42항목 + verify-acceptance.js 67항목)
     7) 기본값은 유지(Apps Script). 현장 통신 확인 후 전환이 필요할 때만
        --switch-firebase 를 붙이면 config.js 의 BACKEND=firebase 로 바뀐다 + 커밋

   사용법:
     node tools/setup-rtdb.mjs --key /path/to/service-account.json [--pin 1226]
                            [--db <DB URL>] [--no-verify] [--no-commit] [--dry-run]
                            [--switch-firebase]

   주의: 키는 절대 저장소에 커밋하지 않는다(.gitignore 대상).
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = argv[i + 1];
  return (!v || v.startsWith('--')) ? true : v;
}
const flag = (n) => argv.includes('--' + n);

const KEY_PATH = arg('key', null);
const PIN = String(arg('pin', '1226'));
const DB_OVERRIDE = arg('db', null);
const DRY = flag('--dry-run');
const NO_VERIFY = flag('--no-verify');
const NO_COMMIT = flag('--no-commit');
const SWITCH = flag('--switch-firebase');
const LOCATION = String(arg('location', 'asia-southeast1'));

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function makeJwt(sa, scope) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  };
  const input = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(claims));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(input);
  signer.end();
  return input + '.' + b64url(signer.sign(sa.private_key));
}

async function accessToken(sa) {
  /* RTDB 는 이 스코프 조합의 토큰만 관리자(규칙 우회)로 인정한다.
     (firebase.database 단독이나 ?auth= 쿼리 방식은 'Unauthorized request.' 로 막힌다) */
  const scope = [
    'email', 'openid',
    'https://www.googleapis.com/auth/cloudplatformprojects.readonly',
    'https://www.googleapis.com/auth/firebase',
    'https://www.googleapis.com/auth/cloud-platform'
  ].join(' ');
  const assertion = makeJwt(sa, scope);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });
  if (!r.ok) throw new Error('토큰 발급 실패 HTTP ' + r.status + ' :: ' + (await r.text()).slice(0, 300));
  return (await r.json()).access_token;
}

async function createInstance(token, projectId, location) {
  const dbId = projectId + '-default-rtdb';
  const dbUrl = `https://${dbId}.${location}.firebasedatabase.app`;
  const r = await fetch(
    `https://firebasedatabase.googleapis.com/v1beta/projects/${projectId}/locations/${location}/instances?databaseId=${encodeURIComponent(dbId)}`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'DEFAULT_DATABASE', databaseUrl: dbUrl })
    }
  );
  const text = await r.text();
  if (!r.ok) {
    throw new Error('RTDB 인스턴스 생성 실패 HTTP ' + r.status + ' :: ' + text.slice(0, 300) +
      '\n  → 콘솔에서 빌드 > Realtime Database > 데이터베이스 만들기를 직접 해주셔도 됩니다.');
  }
  return { url: dbUrl, source: '인스턴스 자동 생성(' + location + ')' };
}

async function waitReady(dbUrl, token, tries = 20) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${dbUrl}/.json?shallow=true`, { headers: { Authorization: 'Bearer ' + token } });
      if (r.ok) return true;
    } catch (e) { /* 아직 준비 안 됨 */ }
    await new Promise(res => setTimeout(res, 3000));
  }
  return false;
}

async function discoverDbUrl(token, projectId) {
  // 1) Database API로 인스턴스 목록 조회
  try {
    const r = await fetch(`https://firebasedatabase.googleapis.com/v1beta/projects/${projectId}/locations/-/instances`, {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (r.ok) {
      const j = await r.json();
      const inst = (j.instances || []).find(i => i.type !== 'USER_SANDBOX' || true);
      if (inst && inst.databaseUrl) return { url: inst.databaseUrl, source: 'Database API' };
    }
  } catch (e) { /* 폴백 */ }

  // 2) 후보 주소 직접 확인
  const candidates = [
    `https://${projectId}-default-rtdb.firebaseio.com`,
    `https://${projectId}.firebaseio.com`,
    `https://${projectId}-default-rtdb.us-central1.firebasedatabase.app`,
    `https://${projectId}-default-rtdb.asia-northeast-2.firebasedatabase.app`,
    `https://${projectId}-default-rtdb.asia-southeast1.firebasedatabase.app`,
    `https://${projectId}-default-rtdb.asia-southeast1.firebasedatabase.app`,
    `https://${projectId}-default-rtdb.asia-northeast2.firebasedatabase.app`,
    `https://${projectId}-default-rtdb.europe-west1.firebasedatabase.app`
  ];
  for (const c of candidates) {
    try {
      const r = await fetch(`${c}/.json?shallow=true`, { headers: { Authorization: 'Bearer ' + token } });
      if (r.ok) return { url: c, source: '후보 주소 확인' };
    } catch (e) { /* 다음 후보 */ }
  }
  throw new Error(
    'RTDB 인스턴스를 찾지 못했습니다.\n' +
    '  → 이 프로젝트에 아직 Realtime Database 인스턴스가 없습니다.\n' +
    '  → Firebase 콘솔 > 빌드 > Realtime Database > "데이터베이스 만들기" 로 직접 만들어주세요.\n' +
    '    (만들면 이 스크립트가 나머지 전부 자동 처리합니다)\n' +
    '  → 이미 만들었는데 이 메시지가 나오면 --db "https://<주소>" 로 직접 지정하세요.'
  );
}

async function putJson(base, token, pathname, body) {
  const url = `${base}/${pathname}.json`;
  const r = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
  const text = await r.text();
  if (!r.ok) throw new Error('PUT ' + pathname + ' 실패 HTTP ' + r.status + ' :: ' + text.slice(0, 300));
  return text;
}

function updateConfig(dbUrl, enable) {
  const p = path.join(ROOT, 'firebase-config.js');
  let s = fs.readFileSync(p, 'utf8');
  s = s.replace(/(baseUrl:\s*")[^"]*(")/, '$1' + dbUrl + '$2');
  fs.writeFileSync(p, s, 'utf8');

  /* 백엔드 전환 스위치는 config.js 의 CONFIG.BACKEND 한 곳에서 한다.
     ('firebase' 면 Firebase RTDB 모드, 아니면 기존 Apps Script 모드)
     enable === null 이면 스위치는 건드리지 않는다(기본값 유지). */
  const c = path.join(ROOT, 'config.js');
  if (fs.existsSync(c) && enable !== null) {
    let cs = fs.readFileSync(c, 'utf8');
    cs = cs.replace(/(BACKEND:\s*")[^"]*(")/, '$1' + (enable ? 'firebase' : 'appsscript') + '$2');
    fs.writeFileSync(c, cs, 'utf8');
  }
}

if (require.main !== module) {
  module.exports = { makeJwt, b64url, accessToken, discoverDbUrl, createInstance };
  return;
}

(async () => {
  if (!KEY_PATH || KEY_PATH === true) {
    console.error('사용법: node tools/setup-rtdb.mjs --key <service-account.json>');
    process.exit(1);
  }
  const sa = JSON.parse(fs.readFileSync(String(KEY_PATH), 'utf8'));
  const projectId = sa.project_id;
  console.log('▶ 프로젝트: ' + projectId + ' / 계정: ' + sa.client_email);
  if (DRY) { console.log('(--dry-run: 실제 변경 없음)'); return; }

  console.log('▶ 액세스 토큰 발급');
  const token = await accessToken(sa);

  console.log('▶ RTDB 주소 탐색');
  let db;
  try {
    db = DB_OVERRIDE ? { url: String(DB_OVERRIDE), source: '명시 지정' } : await discoverDbUrl(token, projectId);
  } catch (e) {
    console.log('  기존 인스턴스가 없어 직접 만듭니다 (' + LOCATION + ')');
    db = await createInstance(token, projectId, LOCATION);
  }
  console.log('  ' + db.url + ' (' + db.source + ')');
  if (!DB_OVERRIDE) {
    console.log('▶ 인스턴스 준비 대기');
    const okReady = await waitReady(db.url, token);
    if (!okReady) console.warn('  ⚠️ 아직 응답이 없습니다. 잠시 뒤 다시 실행해도 됩니다.');
  }

  console.log('▶ 보안 규칙 적용');
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/firebase-rules.json'), 'utf8'));
  await putJson(db.url, token, '.settings/rules', rules);
  console.log('  완료');

  console.log('▶ 시드 데이터 적재');
  const seedPath = path.join(ROOT, 'docs/firebase-seed.json');
  if (!fs.existsSync(seedPath)) {
    console.error('  ⚠️ ' + path.relative(ROOT, seedPath) + ' 가 없습니다.');
    console.error('     node tools/fetch-table-pws.mjs && node tools/make-seed.js --pws tools/table-pws.json');
    process.exit(1);
  }
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  await putJson(db.url, token, '', seed);
  console.log('  완료 (팀 ' + (seed.state?.pub?.data?.teams || []).length + '개, 문제 ' + Object.keys(seed.questions || {}).length + '개, 비밀번호 ' + Object.keys(seed.secrets?.tablePws || {}).length + '개)');

  console.log('▶ firebase-config.js 에 baseUrl 반영');
  updateConfig(db.url, false);
  console.log('  ' + db.url);

  if (!NO_VERIFY) {
    console.log('▶ 실서버 검증 (verify-firebase.js 42항목 + verify-acceptance.js 67항목)');
    ['tools/verify-firebase.js', 'tools/verify-acceptance.js'].forEach((f) => {
      const out = execFileSync('node', [path.join(ROOT, f), '--url', db.url, '--pin', PIN, '--no-seed'], {
        cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
      });
      console.log(out.split('\n').map(l => '  ' + l).join('\n'));
    });
    if (SWITCH) {
      console.log('▶ 검증 통과 — config.js 의 BACKEND 를 firebase 로 전환');
      updateConfig(db.url, true);
    } else {
      console.log('▶ 검증 통과 — 기본값 유지(Apps Script). 현장 통신 확인 뒤 --switch-firebase 로 전환');
      updateConfig(db.url, null);
    }
  }

  if (!NO_COMMIT) {
    console.log('▶ 커밋');
    execFileSync('git', ['add', 'firebase-config.js', 'config.js'], { cwd: ROOT });
    execFileSync('git', ['commit', '-m', SWITCH
      ? 'feat: Firebase RTDB 실서버 연결(baseUrl 반영, Firebase 모드 ON)'
      : 'feat: Firebase RTDB 실서버 연결(baseUrl 반영, 기본값 Apps Script 유지)'], { cwd: ROOT, stdio: 'inherit' });
    console.log('  로컬 커밋 완료. push 는 GitHub 연결 상태에 따라 진행합니다.');
  }

  console.log('\n✅ 설정 완료 — DB: ' + db.url);
})().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
