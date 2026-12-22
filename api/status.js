const { PLAYERS, originUrl, allStatuses, resolveStream } = require('../lib/api');
module.exports = async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    res.end(JSON.stringify(await allStatuses(8000)));
  } catch (e) { res.statusCode = 500; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify({ error: String(e && e.message || e) })); }
};
