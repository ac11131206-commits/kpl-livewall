// Shared API logic for Node server (Render) and Vercel serverless functions. No dependencies.
const crypto = require('crypto');
const vm = require('vm');

const _keySeen = new Map();
const PLAYERS = require('../players.json')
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

// Quality tiers shared with frontend: 0=流畅（最低） 1=高清 2=超清 3=原画/蓝光.
// Every resolver returns ALL offered tiers; frontend picks <= selected (default 0),
// failover never goes above the selected tier. Only-offered-tier rooms keep that tier.
function tierOfName(name){
  const n=String(name||'');
  if(/流畅|普清|标清/.test(n))return 0;
  if(/高清/.test(n))return 1;
  if(/超清/.test(n))return 2;
  if(/原画|蓝光/.test(n))return 3;
  return null;
}
const TIER_LABEL=['流畅','高清','超清','原画'];

// ---------- status ----------
async function statusOne(p) {
  const unknown = { status: 'unknown', title: '', anchor: '' };
  if (!p.recorded) return { status: 'none', title: '', anchor: '' }; // 暂未收录: skip
  try {
    if (p.platform === 'douyin' || p.platform === 'xiaohongshu') return unknown; // click-to-check only
    if (p.platform === 'douyu') {
      const j = await fetchJson('https://open.douyucdn.cn/api/RoomApi/room/' + p.room, {}, 4000);
      if (j.error !== 0 || !j.data) return unknown;
      return { status: j.data.room_status === '1' ? 'live' : 'offline', title: j.data.room_name || '', anchor: j.data.owner_name || '' };
    }
    if (p.platform === 'huya') {
      if (!/^\d+$/.test(p.room)) return unknown;
      const j = await fetchJson('https://mp.huya.com/cache.php?m=Live&do=profileRoom&roomid=' + p.room, {}, 4000);
      const d = j.data || {};
      return { status: d.liveStatus === 'ON' ? 'live' : 'offline', title: (d.liveData || {}).introduction || '', anchor: (d.liveData || {}).nick || '' };
    }
    if (p.platform === 'bilibili') {
      const j = await fetchJson('https://api.live.bilibili.com/room/v1/Room/get_info?room_id=' + p.room, { headers: { Referer: ORIGIN.bilibili } }, 6000);
      if (!j.data) return unknown;
      return { status: j.data.live_status === 1 ? 'live' : 'offline', title: j.data.title || '', anchor: '' };
    }
    if (p.platform === 'kuaishou') {
      const r = await resolveKuaishou(p.room,4000).catch(() => null);
      return r && r.live ? { status: 'live', title: r.title || '', anchor: '' } : { status: 'offline', title: '', anchor: '' };
    }
  } catch { return unknown; }
  return unknown;
}
let statusCache = { at: 0, data: null };
async function allStatuses(deadlineMs = 8000) {
  if (statusCache.data && Date.now() - statusCache.at < 120000) return statusCache.data;
  // Deadline-bounded sweep (Vercel Hobby timeout): unfinished rooms return unknown, never hang.
  const results = new Array(PLAYERS.length).fill(null); let i = 0;
  const workers = Promise.all(Array.from({ length: 30 }, async () => {
    while (i < PLAYERS.length) { const j = i++; try { results[j] = await statusOne(PLAYERS[j]); } catch { results[j] = null; } }
  }));
  await Promise.race([workers, new Promise(r => setTimeout(r, deadlineMs))]);
  const entries = {}; PLAYERS.forEach((p, idx) => entries[p.key] = results[idx] || { status: p.recorded ? 'unknown' : 'none', title: '', anchor: '' });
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
  const push = (d, label, bit) => streams.push({ url: d.rtmp_url + '/' + d.rtmp_live, type: 'flv', label, bitrate: bit || 0, tier: tierOfName(label) });
  if (rates.length > 1) {
    for (const r of rates) { // lightest first; each rate is its own signed session
      if (r.rate === 0) { push(first.data, r.name, r.bit); continue; }
      const j = await play(r.rate).catch(() => null);
      if (j && j.error === 0 && j.data && j.data.rtmp_live) push(j.data, r.name, r.bit);
    }
    streams.sort((a, b) => a.bitrate - b.bitrate);
  } else push(first.data, (rates[0] || {}).name || '原画', (rates[0] || {}).bit);
  // unknown tier names: rank by bitrate position; single-tier room keeps its real tier
  streams.forEach((st, i) => { if (st.tier == null) st.tier = streams.length === 1 ? 3 : Math.min(3, Math.round(i * 3 / (streams.length - 1))); });
  if (streams.length === 1) streams[0].onlyTier = true;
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
    const rates = (((d.stream || {}).flv || {}).rateArray || []).slice()
      .sort((a, b) => (a.iBitRate || 99999) - (b.iBitRate || 99999));
    const tiers = rates.length ? rates : [{ sDisplayName: '流畅', iBitRate: 500 }];
    const mk = (urlBase, suffix, anti) => (urlBase.replace(/^http:/, 'https:') + '/' + base.sStreamName + '.' + suffix + '?' + anti);
    for (const r of tiers) {
      const tier = tierOfName(r.sDisplayName) ?? (r.iBitRate === 0 ? 3 : r.iBitRate <= 600 ? 0 : r.iBitRate <= 1200 ? 1 : r.iBitRate <= 2500 ? 2 : 3);
      const label = lines[i] + ' ' + r.sDisplayName;
      streams.push({ url: mk(base.sHlsUrl, base.sHlsUrlSuffix || 'm3u8', base.sHlsAntiCode) + '&ratio=' + r.iBitRate, type: 'hls', label, bitrate: r.iBitRate || 8000, tier });
      streams.push({ url: mk(base.sFlvUrl, base.sFlvUrlSuffix || 'flv', base.sFlvAntiCode) + '&ratio=' + r.iBitRate, type: 'flv', label, bitrate: r.iBitRate || 8000, tier });
    }
  });
  // lightest tier first; within a tier iPhone native HLS first (AL→TX→HS), then FLV.
  // Frontend re-orders by selected quality; this order is the safe default.
  streams.sort((a, b) => a.tier - b.tier || (a.type === b.type ? lines.indexOf(a.label.slice(0, 2)) - lines.indexOf(b.label.slice(0, 2)) : a.type === 'hls' ? -1 : 1));
  if (new Set(streams.map(x => x.tier)).size === 1) streams.forEach(x => x.onlyTier = true);
  return { live, streams };
}

async function resolveBilibili(room) {
  const info = await fetchJson('https://api.live.bilibili.com/room/v1/Room/get_info?room_id=' + room, { headers: { Referer: ORIGIN.bilibili } });
  if (!info.data || info.data.live_status !== 1) return { live: false, streams: [] };
  const realId = info.data.room_id;
  const QN = { 80: 0, 150: 1, 250: 2, 400: 3, 10000: 3 }; // 流畅/高清/超清/蓝光/原画
  const playInfo = qn => fetchJson('https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=' + realId +
    '&protocol=0,1&format=0,1,2&codec=0&qn=' + qn + '&platform=web&ptype=8', { headers: { Referer: ORIGIN.bilibili } }).catch(() => null);
  const first = await playInfo(80);
  const codecsOf = j => { const out = []; const pu = ((((j || {}).data || {}).playurl_info || {}).playurl) || {};
    for (const s of pu.stream || []) for (const f of s.format || []) for (const c of f.codec || []) out.push({ f, c }); return out; };
  const offered = [...new Set(codecsOf(first).flatMap(({ c }) => c.accept_qn || []))].filter(q => q in QN).sort((a, b) => a - b);
  const qns = offered.length ? offered : [80];
  const streams = []; const seen = new Set();
  for (const qn of qns) {
    const j = qn === 80 ? first : await playInfo(qn);
    let perTier = 0;
    for (const { f, c } of codecsOf(j)) {
      if ((c.current_qn || qn) !== qn && qns.length > 1) continue;
      for (const u of c.url_info || []) {
        const url = u.host + c.base_url + u.extra;
        if (seen.has(url) || perTier >= 4) continue; seen.add(url); perTier++;
        streams.push({ url, type: f.format_name === 'ts' ? 'hls' : 'flv',
          label: TIER_LABEL[QN[qn]], bitrate: 0, tier: QN[qn] });
      }
    }
  }
  streams.sort((a, b) => a.tier - b.tier || (a.type === b.type ? 0 : a.type === 'hls' ? -1 : 1)); // HLS first (iOS native)
  if (new Set(streams.map(x => x.tier)).size === 1) streams.forEach(x => x.onlyTier = true);
  return { live: streams.length > 0, streams };
}

function findUrls(text, re) { return [...new Set((text.match(re) || []).map(s => s.replace(/\\u0026/g, '&').replace(/\\\//g, '/')))]; }
// Douyin/Kuaishou page-scraped variants carry quality markers in the URL
// (_ld/_sd = low, _md, _hd, _uhd/or4 = original). Unknown = 流畅 (safe default).
function variantTier(url) {
  const u = url.toLowerCase();
  if (/(_uhd|_or4|_origin|full_hd|_1080)/.test(u)) return 3;
  if (/(_hd|_720)/.test(u)) return 2;
  if (/(_md|_480)/.test(u)) return 1;
  return 0;
}
function scrapedStreams(text) {
  const flv = findUrls(text, /https?:[^"'\s]+?\.flv[^"'\s]*/g);
  const hls = findUrls(text, /https?:[^"'\s]+?\.m3u8[^"'\s]*/g);
  const mk = (u, type) => { const tier = variantTier(u); return { url: u, type, label: TIER_LABEL[tier], bitrate: 0, tier }; };
  const streams = [...hls.slice(0, 6).map(u => mk(u, 'hls')), ...flv.slice(0, 6).map(u => mk(u, 'flv'))];
  streams.sort((a, b) => a.tier - b.tier || (a.type === b.type ? 0 : a.type === 'hls' ? -1 : 1));
  if (streams.length && new Set(streams.map(x => x.tier)).size === 1) streams.forEach(x => x.onlyTier = true);
  return streams;
}
async function resolveDouyin(room) {
  const r = await fetchText('https://live.douyin.com/' + encodeURIComponent(room), { headers: { Referer: ORIGIN.douyin } }, 12000);
  const streams = scrapedStreams(r.text);
  return { live: streams.length > 0, streams, message: streams.length ? '' : '未检测到直播（可能未开播或抖音拦截解析）' };
}
async function resolveKuaishou(room, timeout=12000) {
  const r = await fetchText('https://live.kuaishou.com/u/' + encodeURIComponent(room), { headers: { Referer: ORIGIN.kuaishou } }, timeout);
  const streams = scrapedStreams(r.text);
  return { live: streams.length > 0, streams, message: streams.length ? '' : '未检测到直播（可能未开播或快手拦截解析）' };
}

const resolveCache = new Map();
async function resolveStream(platform, room, fresh) {
  const key = platform + ':' + room;
  // Signed stream URLs (Douyu wsAuth / Huya antiCode) may be time/IP-bound:
  // cache only briefly in-instance, never at edge; fresh=1 bypasses entirely
  // so a reconnect never gets back the same URLs that just failed.
  const hit = resolveCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 20000) return hit.data;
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


module.exports = { PLAYERS, originUrl, allStatuses, resolveStream };
