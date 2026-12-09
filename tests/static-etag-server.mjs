// GitHub Pages 흉내내는 로컬 정적 서버 — ETag/Last-Modified 를 내려주고 HEAD 를 받는다.
// 대기화면 GIF 교체 감지(apps-script의 waitRefresh) 동작을 로컬에서 확인하기 위한 것.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.argv[2] || '.';
const PORT = +(process.argv[3] || 8788);
const TYPES = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.gif':'image/gif','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4','.svg':'image/svg+xml'};

http.createServer((req,res)=>{
  const u = new URL(req.url, 'http://x');
  const rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
  const file = path.resolve(ROOT, '.' + rel);
  if(!file.startsWith(path.resolve(ROOT)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()){
    res.writeHead(404, {'content-type':'text/plain'}); res.end('404'); return;
  }
  const st = fs.statSync(file);
  const hash = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').slice(0,12);
  const etag = '"' + hash + '-' + st.size.toString(16) + '"';
  const head = {
    'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
    'etag': etag,
    'last-modified': st.mtime.toUTCString(),
    'content-length': st.size,
    'cache-control': 'max-age=600',
    'access-control-allow-origin': '*'
  };
  if(req.method === 'HEAD'){ res.writeHead(200, head); res.end(); return; }
  res.writeHead(200, head);
  fs.createReadStream(file).pipe(res);
}).listen(PORT, ()=>console.log('static(etag) on', PORT, 'root', path.resolve(ROOT)));
