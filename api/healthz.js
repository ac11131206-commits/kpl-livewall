const { PLAYERS, originUrl, allStatuses, resolveStream } = require('../lib/api');
module.exports = async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ ok: true }));
  } catch (e) { res.statusCode = 500; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify({ error: String(e && e.message || e) })); }
};
