// Discover for movies, TV and books. Same idea as the manhwa/anime picks:
// start from what you favorited or rated 4–5 stars and gather what those
// titles point at. Movies/TV use TMDB's own "recommendations"; books use the
// Open Library subjects your favorites share, ranked by reader ratings.
// No AI — just the sites' data, scored by how many favorites agree.

import { MediaItem, normalizeTitle, typeGroupOf } from '../types';
import { cleanDescription, findInLibrary, Recommendation } from './details';
import { DiscoverPick, loadDismissed, pickKey } from './discover';

interface Raw { rec: Recommendation; because: string[]; score: number; description: string | null }

const TTL = 24 * 60 * 60 * 1000;
const SEED_LIMIT = 20;

const json = (url: string) => fetch(url, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);

function seedsFor(items: MediaItem[], test: (m: MediaItem) => boolean): MediaItem[] {
  return items
    .filter(m => test(m) && (m.isFavorite || (m.rating ?? 0) >= 4) && m.status !== 'Dropped')
    .sort((a, b) => ((b.isFavorite ? 10 : 0) + (b.rating ?? 0)) - ((a.isFavorite ? 10 : 0) + (a.rating ?? 0)))
    .slice(0, SEED_LIMIT);
}

function readCache(key: string, signature: string): Raw[] | null {
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    if (c && c.signature === signature && Date.now() - c.at < TTL) return c.data;
  } catch { /* rebuild */ }
  return null;
}
function writeCache(key: string, signature: string, data: Raw[]) {
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), signature, data })); } catch { /* best-effort */ }
}

function add(byKey: Map<string, Raw>, rec: Recommendation, because: string, weight: number, description: string | null) {
  const key = pickKey(rec);
  const existing = byKey.get(key);
  if (existing) {
    existing.score += weight;
    if (because && !existing.because.includes(because)) existing.because.push(because);
    if (!existing.description && description) existing.description = description;
    return;
  }
  byKey.set(key, { rec, because: because ? [because] : [], score: weight, description });
}

// ---- Movies & TV (TMDB) ----

async function tmdbCandidates(seeds: MediaItem[], kind: 'movie' | 'tv'): Promise<Raw[]> {
  const apiKey = import.meta.env.VITE_TMDB_API_KEY;
  if (!apiKey) throw new Error('Movie and TV recommendations need the TMDB key, which isn’t set up.');
  const cacheKey = `cc-discover-${kind}`;
  const signature = seeds.map(s => s.externalIds.tmdbId).sort().join(',');
  const cached = readCache(cacheKey, signature);
  if (cached) return cached;

  const key = encodeURIComponent(apiKey);
  const seedIds = new Set(seeds.map(s => s.externalIds.tmdbId));
  const byKey = new Map<string, Raw>();
  for (let i = 0; i < seeds.length; i += 5) {
    const batch = seeds.slice(i, i + 5);
    const pages = await Promise.all(batch.map(s => json(`https://api.themoviedb.org/3/${kind}/${s.externalIds.tmdbId}/recommendations?api_key=${key}`)));
    pages.forEach((page, j) => {
      const results: any[] = page?.results || [];
      results.forEach((r, rank) => {
        if (!r?.id || seedIds.has(r.id)) return;
        const title: string = kind === 'tv' ? r.name : r.title;
        if (!title) return;
        const original: string = kind === 'tv' ? r.original_name : r.original_title;
        const date: string = (kind === 'tv' ? r.first_air_date : r.release_date) || '';
        add(byKey, {
          source: 'tmdb',
          id: r.id,
          title,
          alternativeTitles: original && original !== title ? [original] : [],
          coverUrl: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : null,
          year: date ? parseInt(date.slice(0, 4), 10) || null : null,
          mediaType: kind,
          seriesStatus: null,
        }, batch[j].title, 10 + Math.max(0, 20 - rank) * 0.5, r.overview || null);
      });
    });
  }
  if (byKey.size === 0) throw new Error('TMDB didn’t answer — try again in a few minutes.');
  const data = [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, 150);
  writeCache(cacheKey, signature, data);
  return data;
}

// ---- Books (Open Library subjects) ----

// Subjects too broad (or not really subjects) to say anything about taste
const GENERIC = /^(fiction|general|novel|novels|literature|english|american|large type|accessible book|protected daisy|in library|lending library|open[_ ]?library|nyt:|new york times|reading level|long now|award|series:|translations|juvenile|young adult fiction$|fiction, general|textual|history and criticism|children)/i;

function olId(key: string | undefined): number | null {
  const n = key?.match(/OL(\d+)W/)?.[1];
  return n ? Number(n) : null;
}

async function seedSubjects(seed: MediaItem): Promise<{ id: number | null; subjects: string[] }> {
  if (seed.externalIds.openLibraryId) {
    const work = await json(`https://openlibrary.org/works/OL${seed.externalIds.openLibraryId}W.json`);
    return { id: seed.externalIds.openLibraryId, subjects: work?.subjects || [] };
  }
  const q = `https://openlibrary.org/search.json?title=${encodeURIComponent(seed.title)}${seed.author ? `&author=${encodeURIComponent(seed.author)}` : ''}&limit=1&fields=key,subject`;
  const found = await json(q);
  const doc = found?.docs?.[0];
  return { id: olId(doc?.key), subjects: doc?.subject || [] };
}

async function bookCandidates(seeds: MediaItem[]): Promise<Raw[]> {
  const cacheKey = 'cc-discover-book';
  const signature = seeds.map(s => normalizeTitle(s.title)).sort().join('|');
  const cached = readCache(cacheKey, signature);
  if (cached) return cached;

  // Which subjects do your favorites share?
  const tally = new Map<string, { label: string; seeds: string[] }>();
  const seedWorkIds = new Set<number>();
  for (let i = 0; i < seeds.length; i += 4) {
    const batch = seeds.slice(i, i + 4);
    const found = await Promise.all(batch.map(seedSubjects));
    found.forEach(({ id, subjects }, j) => {
      if (id) seedWorkIds.add(id);
      for (const raw of subjects.slice(0, 25)) {
        const label = raw.trim();
        if (!label || label.length > 40 || GENERIC.test(label)) continue;
        const k = label.toLowerCase();
        const t = tally.get(k) || { label, seeds: [] };
        if (!t.seeds.includes(batch[j].title)) t.seeds.push(batch[j].title);
        tally.set(k, t);
      }
    });
  }
  const top = [...tally.values()]
    .sort((a, b) => b.seeds.length - a.seeds.length)
    .slice(0, 8);
  if (top.length === 0) throw new Error('Open Library didn’t know enough about your favorite books — try again later, or rate a few more.');

  const byKey = new Map<string, Raw>();
  for (let i = 0; i < top.length; i += 4) {
    const batch = top.slice(i, i + 4);
    const pages = await Promise.all(batch.map(t => json(
      `https://openlibrary.org/search.json?subject=${encodeURIComponent(t.label)}&sort=rating&limit=25&fields=key,title,author_name,first_publish_year,cover_i,ratings_average,ratings_count`
    )));
    pages.forEach((page, j) => {
      const subject = batch[j];
      for (const d of page?.docs || []) {
        const id = olId(d.key);
        if (!id || seedWorkIds.has(id) || !d.title || (d.ratings_count ?? 0) < 10) continue;
        const rec: Recommendation = {
          source: 'openlibrary',
          id,
          title: d.title,
          author: d.author_name?.[0] || null,
          alternativeTitles: [],
          coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
          year: d.first_publish_year ?? null,
          mediaType: 'book',
          seriesStatus: null,
        };
        // Shared by more of your favorites → stronger; well-rated → a bit stronger
        const weight = 8 * subject.seeds.length + (d.ratings_average ?? 0);
        for (const b of subject.seeds) add(byKey, rec, b, weight / subject.seeds.length, null);
      }
    });
  }
  if (byKey.size === 0) throw new Error('Open Library didn’t answer — try again in a few minutes.');
  const data = [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, 150);
  writeCache(cacheKey, signature, data);
  return data;
}

// Book descriptions only for what's shown (one small request each)
async function fillBookDescriptions(picks: DiscoverPick[]) {
  const missing = picks.filter(p => !p.description && p.rec.source === 'openlibrary');
  for (let i = 0; i < missing.length; i += 6) {
    await Promise.all(missing.slice(i, i + 6).map(async p => {
      const work = await json(`https://openlibrary.org/works/OL${p.rec.id}W.json`);
      const d = work?.description;
      p.description = cleanDescription(typeof d === 'string' ? d : d?.value);
    }));
  }
}

// ---- Shared ----

function finalize(raw: Raw[], items: MediaItem[], limit: number): DiscoverPick[] {
  const dismissed = loadDismissed();
  const seen = new Set<string>();
  const picks: DiscoverPick[] = [];
  for (const r of raw) {
    if (dismissed.has(pickKey(r.rec))) continue;
    const dedupe = `${typeGroupOf(r.rec.mediaType)}:${normalizeTitle(r.rec.title)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const onList = findInLibrary(r.rec, items);
    if (onList && (onList.status !== 'Plan to Read' || onList.isFavorite)) continue;
    picks.push({ rec: r.rec, because: r.because, score: r.score, description: r.description, onList });
    if (picks.length >= limit) break;
  }
  return picks;
}

export type MoreKind = 'movie' | 'tv' | 'book';

export async function buildMoreDiscover(kind: MoreKind, items: MediaItem[], limit = 25): Promise<{ picks: DiscoverPick[]; seeds: MediaItem[] }> {
  if (kind === 'book') {
    const seeds = seedsFor(items, m => m.mediaType === 'book');
    if (seeds.length === 0) return { picks: [], seeds };
    const picks = finalize(await bookCandidates(seeds), items, limit);
    await fillBookDescriptions(picks).catch(() => undefined);
    return { picks, seeds };
  }
  const seeds = seedsFor(items, m => m.mediaType === kind && !!m.externalIds?.tmdbId);
  if (seeds.length === 0) return { picks: [], seeds };
  return { picks: finalize(await tmdbCandidates(seeds, kind), items, limit), seeds };
}
