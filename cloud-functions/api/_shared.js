// EdgeOne Makers Cloud Functions (Node.js runtime) shared handler.
// Node runtime => lib/api.js (crypto + vm Douyu signing) works unchanged.
// lib/ and players.json are bundled via edgeone.json includeFiles.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PLAYERS, allStatuses, resolveStream } = require('../../lib/api.js');

const json = (obj, cache = 'no-store') => new Response(JSON.stringify(obj), {
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache },
});

export async function handle(name, context) {
  try {
    const u = new URL(context.request.url);
    if (name === 'players')
      return json({ players: PLAYERS.map(p => ({ name: p.name, team: p.team, role: p.role, platform: p.platform, room: p.room, key: p.key })) },
        'public, s-maxage=3600, stale-while-revalidate=86400');
    if (name === 'status')
      return json(await allStatuses(8000), 'public, s-maxage=120, stale-while-revalidate=300');
    if (name === 'resolve') {
      const platform = u.searchParams.get('platform') || '', room = (u.searchParams.get('room') || '').slice(0, 80);
      if (!platform || !room) return json({ live: false, streams: [], message: '暂未收录，该选手暂无直播间信息' });
      return json(await resolveStream(platform, room, u.searchParams.get('fresh') === '1'));
    }
    return json({ ok: true });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e && e.message || e) }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }
}
