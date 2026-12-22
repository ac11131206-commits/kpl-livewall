// KPL直播墙 standalone server — no dependencies, Node >= 18 (global fetch).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const PORT = process.env.PORT || 3000;
const _keySeen = new Map();
const PLAYERS = JSON.parse(fs.readFileSync(path.join(__dirname, 'players.json'), 'utf8'))
  .map(([name, team, role, platform, room]) => {
    // entries without platform/room are 暂未收录 (non-playable); duplicate platform+room
    // entries (e.g. 落尘/清弦 sharing a Douyin id) get a name suffix so keys stay unique
    let key = platform && room ? platform + ':' + room : 'none:' + team + ':' + name;
    const n = (_keySeen.get(key) || 0) + 1; _keySeen.set(key, n);
    if (n > 1) key += '#' + name;
    return { name, team, role, platform, room, key, recorded: !!(platform && room) };
  });
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ORIGIN = { douyu: 'https://www.douyu.com/', huya: 'https://www.huya.com/', bilibili: 'https://live.bilibili.com/', douyin: 'https://live.douyin.com/', kuaishou: 'https://live.kuaishou.com/' };
function originUrl(p, room) {
  return { douyu: 'https://www.douyu.com/' + room, huya: 'https://www.huya.com/' + room, bilibili: 'https://live.bilibili.com/' + room,
    douyin: 'https://live.douyin.com/' + room, kuaishou: 'https://live.kuaishou.com/u/' + room, xiaohongshu: 'https://www.xiaohongshu.com/explore' }[p] || '';
}
async function fetchText(url, opts = {}, timeout = 9000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(url, { ...opts, signal: c.signal, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    return { status: r.status, text: await r.text() };
  } finally { clearTimeout(t); }
}
async function fetchJson(url, opts, timeout) { const r = await fetchText(url, opts, timeout); return JSON.parse(r.text); }
const md5 = s => crypto.createHash('md5').update(s).digest('hex');
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const j = i++; try { out[j] = await fn(items[j]); } catch { out[j] = null; } }
  }));
  return out;
}

// ---------- status ----------
async function statusOne(p) {
  const unknown = { status: 'unknown', title: '', anchor: '' };
  if (!p.recorded) return { status: 'none', title: '', anchor: '' }; // 暂未收录: skip
  try {
    if (p.platform === 'douyin' || p.platform === 'xiaohongshu') return unknown; // click-to-check only
    if (p.platform === 'douyu') {
      const j = await fetchJson('https://open.douyucdn.cn/api/RoomApi/room/' + p.room, {}, 6000);
      if (j.error !== 0 || !j.data) return unknown;
      return { status: j.data.room_status === '1' ? 'live' : 'offline', title: j.data.room_name || '', anchor: j.data.owner_name || '' };
    }
    if (p.platform === 'huya') {
      if (!/^\d+$/.test(p.room)) return unknown;
      const j = await fetchJson('https://mp.huya.com/cache.php?m=Live&do=profileRoom&roomid=' + p.room, {}, 6000);
      const d = j.data || {};
      return { status: d.liveStatus === 'ON' ? 'live' : 'offline', title: (d.liveData || {}).introduction || '', anchor: (d.liveData || {}).nick || '' };
    }
    if (p.platform === 'bilibili') {
      const j = await fetchJson('https://api.live.bilibili.com/room/v1/Room/get_info?room_id=' + p.room, { headers: { Referer: ORIGIN.bilibili } }, 6000);
      if (!j.data) return unknown;
      return { status: j.data.live_status === 1 ? 'live' : 'offline', title: j.data.title || '', anchor: '' };
    }
    if (p.platform === 'kuaishou') {
      const r = await resolveKuaishou(p.room,6000).catch(() => null);
      return r && r.live ? { status: 'live', title: r.title || '', anchor: '' } : { status: 'offline', title: '', anchor: '' };
    }
  } catch { return unknown; }
  return unknown;
}
let statusCache = { at: 0, data: null };
async function allStatuses() {
  if (statusCache.data && Date.now() - statusCache.at < 120000) return statusCache.data;
  const results = await pool(PLAYERS, 20, statusOne);
  const entries = {}; PLAYERS.forEach((p, i) => entries[p.key] = results[i] || { status: 'unknown', title: '', anchor: '' });
  statusCache = { at: Date.now(), data: { checkedAt: Date.now(), entries } };
  return statusCache.data;
}

// ---------- resolvers: return {live, streams:[{url,type:'flv'|'hls',label,bitrate}]} lightest first ----------
async function resolveDouyu(room) {
  const enc = await fetchJson('https://www.douyu.com/swf_api/homeH5Enc?rids=' + room, { headers: { Referer: ORIGIN.douyu } });
  const code = enc.data && enc.data['room' + room];
  if (!code) throw new Error('douyu enc failed');
  const ctx = { CryptoJS: { MD5: md5 } }; vm.createContext(ctx); vm.runInContext(code, ctx, { timeout: 2000 });
  const did = md5(Math.random().toString() + Date.now());
  const tt = Math.floor(Date.now() / 1000);
  const params = ctx.ub98484234(room, did, tt);
  const streams = [];
  // multirates unknown until first call; call rate=-1.. probe via one call then lighter rates
  async function play(rate) {
    const body = new URLSearchParams(params + '&cdn=&rate=' + rate + '&ver=Douyu_223061205&iar=1&ive=1&hevc=0&fa=0');
    const j = await fetchJson('https://www.douyu.com/lapi/live/getH5Play/' + room,
      { method: 'POST', headers: { Referer: ORIGIN.douyu + room, 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    return j;
  }
  const first = await play(0);
  if (first.error !== 0 || !first.data || !first.data.rtmp_live) return { live: false, streams: [] };
  const rates = (first.data.multirates || []).slice().sort((a, b) => (a.bit || 0) - (b.bit || 0));
  const push = (d, label, bit) => streams.push({ url: d.rtmp_url + '/' + d.rtmp_live, type: 'flv', label, bitrate: bit || 0 });
  if (rates.length > 1) {
    for (const r of rates) { // lightest first; each rate is its own signed session
      if (r.rate === 0) { push(first.data, r.name, r.bit); continue; }
      const j = await play(r.rate).catch(() => null);
      if (j && j.error === 0 && j.data && j.data.rtmp_live) push(j.data, r.name, r.bit);
    }
    streams.sort((a, b) => a.bitrate - b.bitrate);
  } else push(first.data, (rates[0] || {}).name || '原画', (rates[0] || {}).bit);
  return { live: true, streams };
}

async function huyaProfile(room) {
  const j = await fetchJson('https://mp.huya.com/cache.php?m=Live&do=profileRoom&roomid=' + room, { headers: { Referer: ORIGIN.huya } });
  return j.data || {};
}
async function resolveHuya(room) {
  if (!/^\d+$/.test(room)) return { live: false, streams: [], message: '虎牙账号名房间暂无法解析，请用原站打开' };
  // Independent session per CDN line: one fresh profile fetch per line, no shared-token probing.
  const lines = ['AL', 'TX', 'HS'];
  const profiles = await Promise.all(lines.map(() => huyaProfile(room).catch(() => null)));
  const streams = []; let live = false;
  profiles.forEach((d, i) => {
    if (!d || d.liveStatus !== 'ON') return; live = true;
    const base = ((d.stream || {}).baseSteamInfoList || []).find(x => x.sCdnType === lines[i]);
    if (!base) return;
    const rates = (((d.stream || {}).flv || {}).rateArray || []).filter(r => r.iBitRate > 0).sort((a, b) => a.iBitRate - b.iBitRate);
    const light = rates[0] || { sDisplayName: '流畅', iBitRate: 500 };
    const mk = (urlBase, suffix, anti) => (urlBase.replace(/^http:/, 'https:') + '/' + base.sStreamName + '.' + suffix + '?' + anti);
    // lightest tier only for auto-failover set; ratio pins the tier
    streams.push({ url: mk(base.sHlsUrl, base.sHlsUrlSuffix || 'm3u8', base.sHlsAntiCode) + '&ratio=' + light.iBitRate, type: 'hls', label: lines[i] + ' ' + light.sDisplayName, bitrate: light.iBitRate });
    streams.push({ url: mk(base.sFlvUrl, base.sFlvUrlSuffix || 'flv', base.sFlvAntiCode) + '&ratio=' + light.iBitRate, type: 'flv', label: lines[i] + ' ' + light.sDisplayName, bitrate: light.iBitRate });
  });
  // iPhone native HLS first (AL→TX→HS), then FLV lines; all same lightest tier
  streams.sort((a, b) => (a.type === b.type ? lines.indexOf(a.label.slice(0, 2)) - lines.indexOf(b.label.slice(0, 2)) : a.type === 'hls' ? -1 : 1));
  return { live, streams };
}

async function resolveBilibili(room) {
  const info = await fetchJson('https://api.live.bilibili.com/room/v1/Room/get_info?room_id=' + room, { headers: { Referer: ORIGIN.bilibili } });
  if (!info.data || info.data.live_status !== 1) return { live: false, streams: [] };
  const realId = info.data.room_id;
  const j = await fetchJson('https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=' + realId +
    '&protocol=0,1&format=0,1,2&codec=0&qn=80&platform=web&ptype=8', { headers: { Referer: ORIGIN.bilibili } });
  const streams = [];
  const playurl = (((j.data || {}).playurl_info || {}).playurl) || {};
  for (const s of playurl.stream || []) for (const f of s.format || []) for (const c of f.codec || []) {
    const qn = Math.min(...(c.accept_qn || [80])); // lightest
    for (const u of c.url_info || []) streams.push({
      url: u.host + c.base_url + u.extra, type: f.format_name === 'ts' ? 'hls' : 'flv',
      label: '流畅', bitrate: qn });
  }
  streams.sort((a, b) => (a.type === 'hls' ? -1 : 1) - (b.type === 'hls' ? -1 : 1));
  return { live: streams.length > 0, streams: streams.slice(0, 6) };
}

function findUrls(text, re) { return [...new Set((text.match(re) || []).map(s => s.replace(/\\u0026/g, '&').replace(/\\\//g, '/')))]; }
async function resolveDouyin(room) {
  const r = await fetchText('https://live.douyin.com/' + encodeURIComponent(room), { headers: { Referer: ORIGIN.douyin } }, 12000);
  const flv = findUrls(r.text, /https?:[^"'\s]+?\.flv[^"'\s]*/g);
  const hls = findUrls(r.text, /https?:[^"'\s]+?\.m3u8[^"'\s]*/g);
  const streams = [
    ...hls.slice(0, 3).map(u => ({ url: u, type: 'hls', label: '流畅', bitrate: 0 })),
    ...flv.slice(0, 3).map(u => ({ url: u, type: 'flv', label: '流畅', bitrate: 0 }))];
  return { live: streams.length > 0, streams, message: streams.length ? '' : '未检测到直播（可能未开播或抖音拦截解析）' };
}
async function resolveKuaishou(room, timeout=12000) {
  const r = await fetchText('https://live.kuaishou.com/u/' + encodeURIComponent(room), { headers: { Referer: ORIGIN.kuaishou } }, timeout);
  const flv = findUrls(r.text, /https?:[^"'\s]+?\.flv[^"'\s]*/g);
  const hls = findUrls(r.text, /https?:[^"'\s]+?\.m3u8[^"'\s]*/g);
  const streams = [
    ...hls.slice(0, 3).map(u => ({ url: u, type: 'hls', label: '流畅', bitrate: 0 })),
    ...flv.slice(0, 3).map(u => ({ url: u, type: 'flv', label: '流畅', bitrate: 0 }))];
  return { live: streams.length > 0, streams, message: streams.length ? '' : '未检测到直播（可能未开播或快手拦截解析）' };
}

const resolveCache = new Map();
async function resolveStream(platform, room) {
  const key = platform + ':' + room;
  const hit = resolveCache.get(key);
  if (hit && Date.now() - hit.at < 45000) return hit.data;
  let data;
  if (!platform || !room) data = { live: false, streams: [], message: '暂未收录，该选手暂无直播间信息' };
  else if (platform === 'xiaohongshu') data = { live: false, streams: [], message: '小红书暂时解析不出画面，请去原站观看' };
  else if (platform === 'douyu') data = await resolveDouyu(room);
  else if (platform === 'huya') data = await resolveHuya(room);
  else if (platform === 'bilibili') data = await resolveBilibili(room);
  else if (platform === 'douyin') data = await resolveDouyin(room);
  else if (platform === 'kuaishou') data = await resolveKuaishou(room);
  else data = { live: false, streams: [], message: '不支持的平台' };
  data.originUrl = originUrl(platform, room);
  if (data.live) resolveCache.set(key, { at: Date.now(), data });
  return data;
}

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function sendJson(res, obj, code = 200) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/players') return sendJson(res, { players: PLAYERS.map(p => ({ ...p, originUrl: originUrl(p.platform, p.room) })) });
    if (u.pathname === '/api/status') return sendJson(res, await allStatuses());
    if (u.pathname === '/api/resolve') {
      const platform = u.searchParams.get('platform') || '', room = (u.searchParams.get('room') || '').slice(0, 80);
      if (!platform || !room) return sendJson(res, { live: false, streams: [], message: '暂未收录，该选手暂无直播间信息' });
      return sendJson(res, await resolveStream(platform, room));
    }
    if (u.pathname === '/healthz') return sendJson(res, { ok: true });
    const file = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    const fp = path.join(__dirname, 'public', path.normalize(file));
    if (!fp.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  } catch (e) { sendJson(res, { error: String(e && e.message || e) }, 500); }
});
server.listen(PORT, () => console.log('KPL直播墙 listening on ' + PORT));
