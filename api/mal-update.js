// Vercel serverless function: updates one entry on the user's MyAnimeList.
//
// MAL's API doesn't allow browser requests (no CORS), so the app posts
// { kind: 'anime'|'manga', id, status, score } here with the user's own MAL
// token in the Authorization header, and this relays it as MAL's
// PATCH /v2/{kind}/{id}/my_list_status. Nothing is stored.

const STATUSES = {
  anime: ['watching', 'completed', 'on_hold', 'dropped', 'plan_to_watch'],
  manga: ['reading', 'completed', 'on_hold', 'dropped', 'plan_to_read'],
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Not connected to MyAnimeList' });
  }

  const { kind, id, status, score } = req.body || {};
  if (kind !== 'anime' && kind !== 'manga') return res.status(400).json({ error: 'kind must be anime or manga' });
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'id must be a positive integer' });
  if (!STATUSES[kind].includes(status)) return res.status(400).json({ error: 'invalid status' });

  const form = new URLSearchParams({ status });
  if (Number.isInteger(score) && score >= 0 && score <= 10) form.set('score', String(score));

  try {
    const r = await fetch(`https://api.myanimelist.net/v2/${kind}/${id}/my_list_status`, {
      method: 'PATCH',
      headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const text = await r.text();
    let json;
    try { json = JSON.parse(text); } catch { json = {}; }
    if (!r.ok) {
      const retryAfter = r.headers.get('retry-after');
      if (retryAfter) res.setHeader('Retry-After', retryAfter);
      return res.status(r.status).json({ error: json.message || json.error || `MyAnimeList responded with ${r.status}` });
    }
    return res.status(200).json(json);
  } catch (err) {
    return res.status(502).json({ error: `Could not reach MyAnimeList: ${err.message}` });
  }
}
