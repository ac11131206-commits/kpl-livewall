const { PLAYERS, originUrl, allStatuses, resolveStream } = require('../lib/api');
module.exports = async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.end(JSON.stringify({ players: PLAYERS.map(p => ({ ...p, originUrl: originUrl(p.platform, p.room) })) }));
  } catch (e) { res.statusCode = 500; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify({ error: String(e && e.message || e) })); }
};
