const { PLAYERS, originUrl, allStatuses, resolveStream } = require('../lib/api');
module.exports = async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const platform = u.searchParams.get('platform') || '', room = (u.searchParams.get('room') || '').slice(0, 80);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify((!platform || !room) ? { live: false, streams: [], message: '暂未收录，该选手暂无直播间信息' } : await resolveStream(platform, room, u.searchParams.get('fresh') === '1')));
  } catch (e) { res.statusCode = 500; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify({ error: String(e && e.message || e) })); }
};
