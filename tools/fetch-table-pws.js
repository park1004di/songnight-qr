#!/usr/bin/env node
/* ============================================================
   기존(Apps Script) 백엔드에서 테이블 비밀번호를 그대로 가져온다.
   ------------------------------------------------------------
   이미 인쇄된 QR 스탠드에 적힌 비밀번호와 RTDB 값이 어긋나면
   투표가 전부 "비밀번호 오류"로 막히므로, 시드 생성 전에 반드시
   실제 값으로 맞춰야 한다. 콘솔에서 시트를 내보낼 필요 없이
   기존 백엔드의 listTablePws 액션으로 그대로 가져온다.

   사용법:
     node tools/fetch-table-pws.mjs [--out tools/table-pws.json]
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = argv[i + 1];
  return (!v || v.startsWith('--')) ? true : v;
}

const API_URL = arg('api', (() => {
  const m = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').match(/API_URL:\s*"([^"]+)"/);
  return m ? m[1] : '';
})());
const PIN = String(arg('pin', '1226'));
const OUT = path.resolve(ROOT, arg('out', 'tools/table-pws.json'));

if (!API_URL || API_URL === true) {
  console.error('config.js 에서 API_URL 을 찾지 못했습니다.');
  process.exit(1);
}

(async () => {
  const url = `${API_URL}?action=listTablePws&pin=${encodeURIComponent(PIN)}`;
  const r = await fetch(url);
  if (!r.ok) { console.error('HTTP ' + r.status); process.exit(1); }
  const j = await r.json();
  if (!j.ok || !Array.isArray(j.pws)) { console.error('응답 이상: ' + JSON.stringify(j).slice(0, 200)); process.exit(1); }

  const pws = {};
  j.pws.forEach((row) => {
    const t = Number(row[0]);
    if (!Number.isFinite(t) || t < 1 || t > 40) return;   // 0번 테스트 행 등 제외
    pws[String(t)] = String(row[1]);
  });

  const count = Object.keys(pws).length;
  fs.writeFileSync(OUT, JSON.stringify(pws, null, 2), 'utf8');
  console.log('✅ 테이블 비밀번호 ' + count + '개 확보 → ' + path.relative(ROOT, OUT));
  if (count !== 40) console.warn('⚠️ 40개가 아닙니다(현재 ' + count + '). 시드 생성 전에 확인하세요.');
  console.log('   1번 → ' + pws['1'] + ' … 40번 → ' + pws['40']);
})();
