// Account-wide recommendations for the Discover page, built from AniList's
// fan-voted recommendations for the titles you favorited or rated 4–5 stars.
// No AI: each candidate is scored by how many of your favorites point at it
// and how strongly fans voted. Anything you completed, dropped, favorited or
// are already reading is left out; Plan-list titles are surfaced separately.

import { MediaItem, MediaType, normalizeTitle, typeGroupOf } from '../types';
import { anilistRequest, comicTypeFromCountry } from './metadata';
import { cleanDescription, findInLibrary, Recommendation } from './details';

export interface DiscoverPick {
  rec: Recommendation;
  description: string | null;
  because: string[];        // titles of your favorites that led here
  score: number;
  onList?: MediaItem;       // set when it's already on your Plan list
}

const CACHE_KEY = 'cc-discover-cache';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DISMISS_KEY = 'cc-discover-dismissed';
const SEED_LIMIT = 40;
const SEED_BATCH = 10; // small pages keep AniList's query-complexity limit happy
const GAP_MS = 1200;

const REC_FIELDS = `
  id
  title { romaji english native }
  recommendations(sort: RATING_DESC, perPage: 8) {
    nodes {
      rating
      mediaRecommendation {
        id idMal type format countryOfOrigin status chapters episodes
        title { romaji english native }
        synonyms
        coverImage { large }
        startDate { year }
      }
    }
  }`;

const SEEDS_BY_ID = `query ($ids: [Int]) { Page(perPage: ${SEED_BATCH}) { media(id_in: $ids) { ${REC_FIELDS} } } }`;
const DESCRIPTIONS = `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id description(asHtml: false) } } }`;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function statusLabel(status: string | null, count: number | null, unit: string): string | null {
  const n = count ? ` · ${count} ${unit}` : '';
  if (status === 'FINISHED') return `Finished${n}`;
  if (status === 'RELEASING') return `Ongoing${n}`;
  if (status === 'HIATUS') return 'On hiatus';
  if (status === 'CANCELLED') return 'Cancelled';
  if (status === 'NOT_YET_RELEASED') return 'Not released yet';
  return null;
}

// Favorites first, then 5★, then 4★ — the strongest signals of taste
export function pickSeeds(items: MediaItem[]): MediaItem[] {
  return items
    .filter(m => {
      const g = typeGroupOf(m.mediaType);
      return (g === 'comics' || g === 'anime') && m.externalIds?.anilistId &&
        (m.isFavorite || (m.rating ?? 0) >= 4) && m.status !== 'Dropped';
    })
    .sort((a, b) => {
      const w = (m: MediaItem) => (m.isFavorite ? 10 : 0) + (m.rating ?? 0);
      return w(b) - w(a);
    })
    .slice(0, SEED_LIMIT);
}

export function loadDismissed(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]')); } catch { return new Set(); }
}

export function dismissPick(key: string) {
  const set = loadDismissed();
  set.add(key);
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify([...set].slice(-2000))); } catch { /* best-effort */ }
}

export const pickKey = (rec: Recommendation) => `${rec.source}-${rec.id}`;

interface Raw {
  rec: Recommendation;
  because: string[];
  score: number;
  description: string | null;
}

// Fetches (or serves from a day-old cache) the raw candidates for these
// seeds; library filtering happens afterwards so it always reflects the
// current list.
async function fetchCandidates(seeds: MediaItem[]): Promise<Raw[]> {
  const signature = seeds.map(s => s.externalIds!.anilistId).sort().join(',');
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && cached.signature === signature && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;
  } catch { /* rebuild */ }

  const seedTitle = new Map<number, string>(seeds.map(s => [s.externalIds!.anilistId!, s.title]));
  const seedIds = new Set(seedTitle.keys());
  const byId = new Map<number, Raw>();
  const ids = [...seedIds];

  for (let i = 0; i < ids.length; i += SEED_BATCH) {
    if (i > 0) await sleep(GAP_MS);
    const res = await anilistRequest({ query: SEEDS_BY_ID, variables: { ids: ids.slice(i, i + SEED_BATCH) } });
    if (!res.ok) {
      if (byId.size === 0) throw new Error(`AniList didn't answer (${res.status}) — try again in a few minutes.`);
      break;
    }
    const json = await res.json();
    for (const seed of json?.data?.Page?.media || []) {
      const because = seedTitle.get(seed.id) || seed.title?.english || seed.title?.romaji || '';
      for (const node of seed.recommendations?.nodes || []) {
        const r = node?.mediaRecommendation;
        const votes = node?.rating ?? 0;
        if (!r || votes <= 0 || r.format === 'NOVEL' || seedIds.has(r.id)) continue;
        const title: string = r.title?.english || r.title?.romaji || r.title?.native || '';
        if (!title) continue;
        const existing = byId.get(r.id);
        // A title several favorites point at beats one with a single big vote
        const weight = 10 + Math.log2(1 + votes) * 4;
        if (existing) {
          existing.score += weight;
          if (because && !existing.because.includes(because)) existing.because.push(because);
          continue;
        }
        const isAnime = r.type === 'ANIME';
        const mediaType: MediaType = isAnime ? 'anime' : comicTypeFromCountry(r.countryOfOrigin);
        byId.set(r.id, {
          rec: {
            source: 'anilist',
            id: r.id,
            malId: r.idMal || undefined,
            title,
            alternativeTitles: Array.from(new Set(
              [r.title?.english, r.title?.romaji, r.title?.native, ...(r.synonyms || [])]
                .filter((t: unknown): t is string => !!t && t !== title)
            )),
            coverUrl: r.coverImage?.large || null,
            year: r.startDate?.year ?? null,
            mediaType,
            seriesStatus: statusLabel(r.status, isAnime ? r.episodes : r.chapters, isAnime ? 'ep' : 'ch'),
          },
          because: because ? [because] : [],
          score: weight,
          description: null,
        });
      }
    }
  }

  const data = [...byId.values()].sort((a, b) => b.score - a.score).slice(0, 150);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), signature, data })); } catch { /* best-effort */ }
  return data;
}

// Descriptions only for what's actually shown — a separate, small query
async function fillDescriptions(picks: DiscoverPick[]): Promise<void> {
  const missing = picks.filter(p => p.description == null).map(p => p.rec.id);
  for (let i = 0; i < missing.length; i += 50) {
    if (i > 0) await sleep(GAP_MS);
    const res = await anilistRequest({ query: DESCRIPTIONS, variables: { ids: missing.slice(i, i + 50) } });
    if (!res.ok) return;
    const json = await res.json();
    const byId = new Map<number, string | null>();
    for (const m of json?.data?.Page?.media || []) byId.set(m.id, cleanDescription(m.description));
    for (const p of picks) if (byId.has(p.rec.id)) p.description = byId.get(p.rec.id) ?? null;
  }
  // Keep fetched descriptions in the cache so the next visit is instant
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached?.data) {
      const desc = new Map(picks.map(p => [p.rec.id, p.description]));
      for (const raw of cached.data as Raw[]) if (desc.has(raw.rec.id)) raw.description = desc.get(raw.rec.id) ?? null;
      localStorage.setItem(CACHE_KEY, JSON.stringify(cached));
    }
  } catch { /* best-effort */ }
}

// `limit` is per section (manhwa vs anime) so one can't crowd out the other
export async function buildDiscover(items: MediaItem[], limit = 25): Promise<{ picks: DiscoverPick[]; seeds: MediaItem[] }> {
  const seeds = pickSeeds(items);
  if (seeds.length === 0) return { picks: [], seeds };
  const raw = await fetchCandidates(seeds);
  const dismissed = loadDismissed();
  const seen = new Set<string>();

  const picks: DiscoverPick[] = [];
  const perGroup: Record<string, number> = {};
  for (const r of raw) {
    if (dismissed.has(pickKey(r.rec))) continue;
    const dedupe = `${typeGroupOf(r.rec.mediaType)}:${normalizeTitle(r.rec.title)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const onList = findInLibrary(r.rec, items);
    // Only Plan-list titles may show; everything else on the list is
    // already read, being read, dropped, or favorited
    if (onList && (onList.status !== 'Plan to Read' || onList.isFavorite)) continue;
    const group = typeGroupOf(r.rec.mediaType);
    if ((perGroup[group] ?? 0) >= limit) continue;
    perGroup[group] = (perGroup[group] ?? 0) + 1;
    picks.push({ rec: r.rec, because: r.because, score: r.score, description: r.description, onList });
  }
  await fillDescriptions(picks).catch(() => undefined);
  return { picks, seeds };
}

// A few picks for the Now screen, straight from the cache Discover already
// built — no network. Empty until Discover has been opened once.
export function cachedPicks(items: MediaItem[], limit = 3): DiscoverPick[] {
  let data: Raw[] = [];
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (Array.isArray(cached?.data)) data = cached.data;
  } catch { return []; }
  const dismissed = loadDismissed();
  const picks: DiscoverPick[] = [];
  for (const r of data) {
    if (dismissed.has(pickKey(r.rec))) continue;
    const onList = findInLibrary(r.rec, items);
    if (onList) continue; // "Picked for you" shows only titles new to you
    picks.push({ rec: r.rec, because: r.because, score: r.score, description: r.description });
    if (picks.length >= limit) break;
  }
  return picks;
}
