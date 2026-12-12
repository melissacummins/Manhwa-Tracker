// Vercel serverless function: MyAnimeList OAuth for pushing list updates.
//
// MAL's OAuth endpoints don't allow browser requests (no CORS), and the
// token exchange needs the client id (and the secret, for "web" type MAL
// apps), so this relay does both steps server-side:
//   GET  ?action=authorize&challenge=...&state=...&redirect_uri=...
//        → redirects to MAL's consent screen (PKCE, "plain" method — the
//          only one MAL supports)
//   POST { grant_type: 'authorization_code', code, code_verifier, redirect_uri }
//   POST { grant_type: 'refresh_token', refresh_token }
//        → returns MAL's token JSON
// Uses MAL_CLIENT_ID (already set for the list relay) and, if the MAL app
// is the "web" type, MAL_CLIENT_SECRET. Nothing is stored server-side.

export default async function handler(req, res) {
  const clientId = process.env.MAL_CLIENT_ID;
  const clientSecret = process.env.MAL_CLIENT_SECRET;
  res.setHeader('Cache-Control', 'no-store');

  if (!clientId) {
    return res.status(500).json({
      error: 'MAL_CLIENT_ID is not configured. Add it in Vercel → Settings → Environment Variables, then redeploy.',
    });
  }

  if (req.method === 'GET') {
    const { action, challenge, state, redirect_uri: redirectUri } = req.query;
    if (action !== 'authorize' || typeof challenge !== 'string' || typeof state !== 'string' || typeof redirectUri !== 'string') {
      return res.status(400).json({ error: 'authorize needs challenge, state, and redirect_uri' });
    }
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      code_challenge: challenge,
      code_challenge_method: 'plain',
      state,
      redirect_uri: redirectUri,
    });
    res.statusCode = 302;
    res.setHeader('Location', `https://myanimelist.net/v1/oauth2/authorize?${params}`);
    return res.end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'GET or POST only' });
  }

  const body = req.body || {};
  const form = new URLSearchParams({ client_id: clientId });
  if (clientSecret) form.set('client_secret', clientSecret);

  if (body.grant_type === 'authorization_code') {
    if (!body.code || !body.code_verifier || !body.redirect_uri) {
      return res.status(400).json({ error: 'code, code_verifier, and redirect_uri are required' });
    }
    form.set('grant_type', 'authorization_code');
    form.set('code', String(body.code));
    form.set('code_verifier', String(body.code_verifier));
    form.set('redirect_uri', String(body.redirect_uri));
  } else if (body.grant_type === 'refresh_token') {
    if (!body.refresh_token) return res.status(400).json({ error: 'refresh_token is required' });
    form.set('grant_type', 'refresh_token');
    form.set('refresh_token', String(body.refresh_token));
  } else {
    return res.status(400).json({ error: 'unsupported grant_type' });
  }

  try {
    const r = await fetch('https://myanimelist.net/v1/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const text = await r.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { error: text.slice(0, 200) }; }
    if (!r.ok) {
      return res.status(r.status).json({
        error: json.message || json.hint || json.error || `MyAnimeList responded with ${r.status}`,
      });
    }
    return res.status(200).json(json);
  } catch (err) {
    return res.status(502).json({ error: `Could not reach MyAnimeList: ${err.message}` });
  }
}
