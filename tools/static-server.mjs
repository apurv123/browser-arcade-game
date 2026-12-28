// Minimal fallback static server used only if tools/TirriServer.exe is
// missing and Python is not installed. Loopback only.
// Usage: node tools/static-server.mjs <port> <web-root>
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, normalize, resolve, sep } from 'node:path';

const port = Number(process.argv[2]);
const root = resolve(process.argv[3] || '.');
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
};

if (!Number.isInteger(port) || port < 1 || port > 65535 || !existsSync(root)) {
  console.error('Usage: node static-server.mjs <port> <web-root>');
  process.exit(2);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed\n');
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
  catch { res.writeHead(400); res.end('Bad Request\n'); return; }
  if (pathname === '/') pathname = '/index.html';
  const file = resolve(root, '.' + sep + normalize(pathname).replace(/^([/\\])+/, ''));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); res.end('Forbidden\n'); return; }
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found\n');
    return;
  }
  const stat = statSync(file);
  const type = mime[extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  let start = 0;
  let end = stat.size - 1;
  let status = 200;
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [a, b] = range.slice(6).split('-');
    if (a === '') { start = Math.max(0, stat.size - Number(b)); }
    else { start = Number(a); if (b !== '') end = Math.min(Number(b), stat.size - 1); }
    if (start >= stat.size || end < start) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || stat.size === 0) res.end();
  else createReadStream(file, { start, end }).pipe(res);
});

server.on('error', (err) => { console.error(err.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => {
  // Ready. Keep quiet; the launcher polls the HTTP port.
});
