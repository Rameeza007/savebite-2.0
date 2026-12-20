// Plain-Node stand-in for server.js (no npm packages): serves public/ and the same API routes.
// Used for browser testing when Express is not installed:  node tests/harness.js 3100
const http = require('http');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./helpers');

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const PUBLIC = path.join(__dirname, '..', 'public');

function start(port) {
  const env = makeEnv();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Request body is not valid JSON.' }));
      }
      const out = await env.dispatch(req.method, url.pathname, {
        headers: req.headers, body, query: Object.fromEntries(url.searchParams), ip: req.socket.remoteAddress,
      });
      res.writeHead(out.status, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out.body));
    }
    const rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(PUBLIC, path.normalize(rel));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(port, () => console.log('harness on http://localhost:' + port));
  return server;
}

if (require.main === module) start(Number(process.argv[2]) || 3100);
module.exports = { start };
