// Netlify Function (Node.js runtime): serves /api/players|status|resolve
// via the redirect in netlify.toml. Shares lib/api.js with Vercel/Render.
const { PLAYERS, allStatuses, resolveStream } = require('../../lib/api');

const json = (obj, cache = 'no-store') => ({
  statusCode: 200,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache },
  body: JSON.stringify(obj),
});

exports.handler = async (event) => {
  try {
    const path = (event.path || '').replace(/.*\/api\//, '');
    const q = event.queryStringParameters || {};
    if (path === 'players')
      return json({ players: PLAYERS.map(p => ({ name: p.name, team: p.team, role: p.role, platform: p.platform, room: p.room, key: p.key })) },
        'public, s-maxage=3600, stale-while-revalidate=86400');
    if (path === 'status')
      return json(await allStatuses(8000), 'public, s-maxage=120, stale-while-revalidate=300');
    if (path === 'resolve') {
      const platform = q.platform || '', room = (q.room || '').slice(0, 80);
      if (!platform || !room) return json({ live: false, streams: [], message: '暂未收录，该选手暂无直播间信息' });
      return json(await resolveStream(platform, room, q.fresh === '1'));
    }
    if (path === 'healthz') return json({ ok: true });
    return { statusCode: 404, body: 'not found' };
  } catch (e) {
    return { statusCode: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: String(e && e.message || e) }) };
  }
};
