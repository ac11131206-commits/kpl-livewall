const { PLAYERS, originUrl, allStatuses, resolveStream } = require('../lib/api');
module.exports = async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.end(JSON.stringify({ players: PLAYERS.map(p => ({ name:p.name, team:p.team, role:p.role, platform:p.platform, room:p.room, key:p.key })) }));
  } catch (e) { res.statusCode = 500; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify({ error: String(e && e.message || e) })); }
};
