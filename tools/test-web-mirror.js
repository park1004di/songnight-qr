#!/usr/bin/env node
// 미얀마용 화면 미러(Apps Script) 로직 검증 — Apps Script 서비스를 흉내내서 doGet 을 돌린다.
//   node tools/test-web-mirror.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.dirname(__dirname);
const GS = path.join(ROOT, 'docs', 'apps-script-web-mirror.gs');
const SINGLE = path.join(ROOT, 'dist', 'songnight-single.html');

let fails = 0;
function chk(cond, msg, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + msg + (cond || extra === undefined ? '' : ' — ' + JSON.stringify(extra)));
  if (!cond) fails++;
}

if (!fs.existsSync(SINGLE)) {
  console.error('dist/songnight-single.html 이 없습니다 — python3 tools/build-single-html.py 먼저');
  process.exit(1);
}

function makeSandbox(fetchImpl) {
  const out = {};
  const sandbox = {
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createHtmlOutput: (html) => ({
        _html: html,
        setTitle(t) { this._title = t; return this; },
        addMetaTag(k, v) { this._meta = (this._meta || '') + k + '=' + v; return this; },
        getContent() { return this._html; },
        getTitle() { return this._title; },
      }),
    },
    UrlFetchApp: { fetch: fetchImpl },
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(GS, 'utf8'), sandbox, { filename: GS });
  return { sandbox, out };
}

// 1) 정상 경로 — GitHub 원본을 앱 파일로 대신한다
{
  const { sandbox } = makeSandbox(() => ({
    getResponseCode: () => 200,
    getContentText: () => fs.readFileSync(SINGLE, 'utf8'),
  }));
  const html = sandbox.doGet({ parameter: { table: '1', pw: '8836' } }).getContent();
  chk(html.includes('window.SN_QS="?table=1&pw=8836"'), '쿼리 파라미터가 앱에 전달됨',
    (html.match(/window\.SN_QS="[^"]*"/) || [])[0]);
  chk(!html.includes('__SN_QS__'), '플레이스홀더가 모두 치환됨');
  chk(html.includes('한인회 송년의 밤'), '앱 본문이 들어 있음');
  chk(html.includes('data:image/jpeg;base64,'), '대기화면 포스터가 인라인됨');
  chk(html.length > 200000, 'HTML 크기가 충분함', html.length);

  // 2) 화면/관리자용 쿼리
  const h2 = sandbox.doGet({ parameter: { screen: 'auto' } }).getContent();
  chk(h2.includes('window.SN_QS="?screen=auto"'), '스크린 주소 전달', (h2.match(/window\.SN_QS="[^"]*"/) || [])[0]);
  const h3 = sandbox.doGet({ parameter: { admin: '1' } }).getContent();
  chk(h3.includes('window.SN_QS="?admin=1"'), '관리자 주소 전달');
  const h4 = sandbox.doGet({ parameter: {} }).getContent();
  chk(h4.includes('window.SN_QS=""'), '파라미터 없으면 빈 쿼리');
  const h5 = sandbox.doGet({ parameter: { table: '7', pw: '1', evil: 'x' } }).getContent();
  chk(h5.includes('?table=7&pw=1') && !h5.includes('evil'), '허용된 키만 전달', (h5.match(/window\.SN_QS="[^"]*"/) || [])[0]);
}

// 3) 원본을 못 가져온 경우 — 오류 안내 화면이 나와야 한다(빈 화면 금지)
{
  const { sandbox } = makeSandbox(() => ({ getResponseCode: () => 404, getContentText: () => '' }));
  const html = sandbox.doGet({ parameter: {} }).getContent();
  chk(html.includes('불러오지 못했습니다'), '실패해도 안내 화면이 나온다');
  chk(html.includes('action=version'), '안내 화면에 서버 확인 링크가 있다');
}

// 4) 첫 번째 주소가 막혀도 두 번째 주소로 넘어간다
{
  let call = 0;
  const { sandbox } = makeSandbox(() => {
    call++;
    if (call === 1) return { getResponseCode: () => 403, getContentText: () => '' };
    return { getResponseCode: () => 200, getContentText: () => fs.readFileSync(SINGLE, 'utf8') };
  });
  const html = sandbox.doGet({ parameter: { table: '3' } }).getContent();
  chk(html.includes('window.SN_QS="?table=3"') && call === 2, '두 번째 주소로 넘어가서 서빙', call);
}

console.log(fails ? 'FAIL ' + fails + '건' : '모두 통과');
process.exit(fails ? 1 : 0);
