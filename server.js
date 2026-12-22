// KPL直播墙 standalone server — no dependencies, Node >= 18. API logic in lib/api.js (shared with Vercel).
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { PLAYERS, originUrl, allStatuses, resolveStream } = require('./lib/api');
const PORT = process.env.PORT || 3000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function sendJson(res, obj, code = 200, cache = 'no-store') {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache });
  res.end(JSON.stringify(obj));
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/players') return sendJson(res, { players: PLAYERS.map(p => ({ name:p.name, team:p.team, role:p.role, platform:p.platform, room:p.room, key:p.key })) }, 200, 'public, s-maxage=3600, stale-while-revalidate=86400');
    if (u.pathname === '/api/status') return sendJson(res, await allStatuses(), 200, 'public, s-maxage=120, stale-while-revalidate=300');
    if (u.pathname === '/api/resolve') {
      const platform = u.searchParams.get('platform') || '', room = (u.searchParams.get('room') || '').slice(0, 80);
      if (!platform || !room) return sendJson(res, { live: false, streams: [], message: '暂未收录，该选手暂无直播间信息' });
      return sendJson(res, await resolveStream(platform, room, u.searchParams.get('fresh') === '1'));
    }
    if (u.pathname === '/healthz') return sendJson(res, { ok: true });
    const file = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    const fp = path.join(__dirname, 'public', path.normalize(file));
    if (!fp.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    const ext = path.extname(fp);
    const isVendor = u.pathname.startsWith('/vendor/');
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream',
      // vendor libs never change in place; index must always be fresh
      'Cache-Control': isVendor ? 'public, max-age=86400, stale-while-revalidate=604800' : 'no-cache' };
    const compressible = ['.html', '.js', '.css', '.json'].includes(ext);
    if (compressible && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      fs.createReadStream(fp).pipe(zlib.createGzip()).pipe(res);
    } else { res.writeHead(200, headers); fs.createReadStream(fp).pipe(res); }
  } catch (e) { sendJson(res, { error: String(e && e.message || e) }, 500); }
});
server.listen(PORT, () => console.log('KPL直播墙 listening on ' + PORT));
