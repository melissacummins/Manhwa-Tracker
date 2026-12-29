// Vercel serverless relay: read a recipe page and return its name, photo and
// ingredient lines.
//
// Recipe sites publish these as schema.org JSON-LD for search engines, so
// nothing is guessed: a page without it gets a clear "type it in" answer.
// Nothing is stored, and the page itself is never passed back.

import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';

const MAX_BYTES = 4_000_000;

// The address comes from outside, so it must not reach anything internal
const internal = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) internal.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) internal.addSubnet(net, bits, 'ipv6');

export async function assertPublic(url) {
  if (!/^https?:$/.test(url.protocol) || url.port || url.username) throw new Error('not a normal web link');
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (addresses.some(a => internal.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) throw new Error('not a public site');
}

async function fetchPage(address) {
  let url = new URL(address);
  const signal = AbortSignal.timeout(9000);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url);
    const r = await fetch(url, {
      signal,
      redirect: 'manual', // each hop is checked before it is followed
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RecipeImport/1.0)', 'Accept': 'text/html,application/xhtml+xml' },
    });
    const next = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (next) { url = new URL(next, url); continue; }
    if (!r.ok) throw new Error(`the site responded with ${r.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of r.body) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error('the page is too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new Error('too many redirects');
}

const NAMED = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', rsquo: '’', ndash: '–' };
const clean = s => String(s)
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]{1,5}|#\d{1,6}|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  })
  .replace(/\s+/g, ' ').trim();

const list = v => (Array.isArray(v) ? v : v ? [v] : []);

export function parseRecipe(html) {
  for (const [, json] of html.matchAll(/<script[^>]+type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(json); } catch { continue; }
    const nodes = list(data).flatMap(n => [n, ...list(n?.['@graph']), ...list(n?.mainEntity)]);
    const recipe = nodes.find(n => list(n?.['@type']).includes('Recipe'));
    if (!recipe) continue;
    const ingredients = list(recipe.recipeIngredient ?? recipe.ingredients).map(clean).filter(Boolean).slice(0, 60);
    const image = list(recipe.image)[0];
    const photoUrl = typeof image === 'string' ? image : image?.url;
    if (!recipe.name || !ingredients.length) continue;
    return {
      name: clean(recipe.name).slice(0, 120),
      photoUrl: typeof photoUrl === 'string' && /^https?:\/\//.test(photoUrl) ? photoUrl.replace(/^http:/, 'https:') : null,
      ingredients,
    };
  }
  return null;
}

export default async function handler(req, res) {
  const address = (req.query.url || '').toString();
  if (!/^https?:\/\//i.test(address) || !URL.canParse(address)) {
    return res.status(400).json({ error: 'Paste the full link to a recipe, starting with https://' });
  }
  try {
    const recipe = parseRecipe(await fetchPage(address));
    if (!recipe) return res.status(422).json({ error: 'No recipe was found on that page. You can still type it in.' });
    return res.status(200).json(recipe);
  } catch (err) {
    console.log(`recipe-import: ${err.message}`);
    return res.status(502).json({ error: 'That site would not let the recipe be read. You can still type it in.' });
  }
}
