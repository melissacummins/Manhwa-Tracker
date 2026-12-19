// Title-page extras: the series description, genres, and "More like this"
// recommendations. Manhwa/anime come from AniList (fans' recommendation
// votes); movies/TV from TMDB. Fetched when a title page opens and cached
// for the session. No AI involved — these are the sites' own data.

import {
  collection,
  db,
  doc,
  serverTimestamp,
  setDoc,
} from '../firebase';
import { MediaItem, MediaType, normalizeTitle, typeGroupOf } from '../types';
import { anilistRequest, comicTypeFromCountry } from './metadata';
import { pushOneToAniList } from './anilistPush';
import { pushOneToMal } from './malPush';

export interface Recommendation {
  source: 'anilist' | 'tmdb' | 'openlibrary';
  author?: string | null;
  id: number;
  malId?: number;
  title: string;
  alternativeTitles: string[];
  coverUrl: string | null;
  year: number | null;
  mediaType: MediaType;
  seriesStatus: string | null;
}

export interface SiteRating {
  site: string;   // "AniList", "MyAnimeList", "TMDB", "Open Library", "Google Books"
  value: string;  // already formatted, e.g. "84%", "8.61", "4.3 ★"
  votes?: number;
  url?: string;
}

export interface SeriesDetails {
  description: string | null;
  genres: string[];
  recommendations: Recommendation[];
  ratings?: SiteRating[];
}

// MyAnimeList's score, via Jikan (MAL's free public API) — best-effort
async function malRating(malId: number | null | undefined, anime: boolean): Promise<SiteRating | null> {
  if (!malId) return null;
  try {
    const res = await fetch(`https://api.jikan.moe/v4/${anime ? 'anime' : 'manga'}/${malId}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const d = (await res.json())?.data;
    if (!d?.score) return null;
    return { site: 'MyAnimeList', value: Number(d.score).toFixed(2), votes: d.scored_by || undefined, url: `https://myanimelist.net/${anime ? 'anime' : 'manga'}/${malId}` };
  } catch {
    return null;
  }
}

const CACHE_KEY = 'cc-details-cache2';

const ANILIST_FIELDS = `
  id idMal type averageScore popularity
  description(asHtml: false)
  genres
  recommendations(sort: RATING_DESC, perPage: 15) {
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

const BY_ID = `query ($id: Int) { Media(id: $id) { ${ANILIST_FIELDS} } }`;
const BY_MAL = `query ($id: Int, $type: MediaType) { Media(idMal: $id, type: $type) { ${ANILIST_FIELDS} } }`;
// Entries added by hand have no ids — fall back to AniList's best title match
const BY_SEARCH = `query ($search: String, $type: MediaType) { Media(search: $search, type: $type, format_not: NOVEL) { ${ANILIST_FIELDS} } }`;

// AniList descriptions carry <br>, <i> and the odd "(Source: …)" line
export function cleanDescription(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text || null;
}

function statusLabel(status: string | null, count: number | null, unit: string): string | null {
  const n = count ? ` · ${count} ${unit}` : '';
  if (status === 'FINISHED') return `Finished${n}`;
  if (status === 'RELEASING') return `Ongoing${n}`;
  if (status === 'HIATUS') return 'On hiatus';
  if (status === 'CANCELLED') return 'Cancelled';
  if (status === 'NOT_YET_RELEASED') return 'Not released yet';
  return null;
}

function cacheKey(item: MediaItem): string | null {
  const ids = item.externalIds || {};
  if (item.mediaType === 'book') {
    if (ids.openLibraryId) return `ol:${ids.openLibraryId}`;
    if (ids.googleBooksId) return `gb:${ids.googleBooksId}`;
    const name = normalizeTitle(item.title);
    return name ? `bs:${name}` : null;
  }
  const group = typeGroupOf(item.mediaType);
  if ((group === 'comics' || group === 'anime') && ids.anilistId) return `a:${ids.anilistId}`;
  if ((group === 'comics' || group === 'anime') && ids.malId) return `m:${group}:${ids.malId}`;
  if ((item.mediaType === 'tv' || item.mediaType === 'movie') && ids.tmdbId) return `t:${item.mediaType}:${ids.tmdbId}`;
  const name = normalizeTitle(item.title);
  if (!name) return null;
  if (group === 'comics' || group === 'anime') return `as:${group}:${name}`;
  if (item.mediaType === 'tv' || item.mediaType === 'movie') return `t:${item.mediaType}:s:${name}`;
  return null;
}

function readCache(): Record<string, SeriesDetails> {
  try { return JSON.parse(sessionStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { return {}; }
}

async function fromAniList(item: MediaItem): Promise<(SeriesDetails & { lateMal?: Promise<SiteRating | null> }) | null> {
  const ids = item.externalIds || {};
  const anime = item.mediaType === 'anime';
  const type = anime ? 'ANIME' : 'MANGA';
  const res = await anilistRequest(ids.anilistId
    ? { query: BY_ID, variables: { id: ids.anilistId } }
    : ids.malId
      ? { query: BY_MAL, variables: { id: ids.malId, type } }
      : { query: BY_SEARCH, variables: { search: item.title, type } });
  if (!res.ok) return null;
  const m = (await res.json())?.data?.Media;
  if (!m) return null;
  const recommendations: Recommendation[] = [];
  for (const node of m.recommendations?.nodes || []) {
    const r = node?.mediaRecommendation;
    if (!r || (node.rating ?? 0) <= 0 || r.format === 'NOVEL') continue;
    const title: string = r.title?.english || r.title?.romaji || r.title?.native || '';
    if (!title) continue;
    const isAnime = r.type === 'ANIME';
    recommendations.push({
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
      mediaType: isAnime ? 'anime' : comicTypeFromCountry(r.countryOfOrigin),
      seriesStatus: statusLabel(r.status, isAnime ? r.episodes : r.chapters, isAnime ? 'ep' : 'ch'),
    });
  }
  const ratings: SiteRating[] = [];
  if (m.averageScore) ratings.push({ site: 'AniList', value: `${m.averageScore}%`, url: `https://anilist.co/${m.type === 'ANIME' ? 'anime' : 'manga'}/${m.id}` });
  // MAL's score comes from Jikan, which is often slow — don't hold the page for it
  const lateMal = malRating(m.idMal || ids.malId, m.type === 'ANIME');
  return { description: cleanDescription(m.description), genres: m.genres || [], recommendations, ratings, lateMal };
}

// Books: Open Library (description, subjects, reader ratings) and Google
// Books (its average rating), whichever ids the entry has
async function fromBooks(item: MediaItem): Promise<SeriesDetails | null> {
  const ids = item.externalIds || {};
  let olId = ids.openLibraryId;
  if (!olId && !ids.googleBooksId) {
    const q = `https://openlibrary.org/search.json?title=${encodeURIComponent(item.title)}${item.author ? `&author=${encodeURIComponent(item.author)}` : ''}&limit=1&fields=key`;
    const found = await fetch(q, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const key: string | undefined = found?.docs?.[0]?.key;
    const n = key?.match(/OL(\d+)W/)?.[1];
    if (n) olId = Number(n);
  }
  let description: string | null = null;
  let genres: string[] = [];
  const ratings: SiteRating[] = [];
  if (olId) {
    const [work, rating] = await Promise.all([
      fetch(`https://openlibrary.org/works/OL${olId}W.json`, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`https://openlibrary.org/works/OL${olId}W/ratings.json`, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const d = work?.description;
    description = cleanDescription(typeof d === 'string' ? d : d?.value);
    genres = (work?.subjects || []).filter((x: string) => x.length < 30).slice(0, 6);
    if (rating?.summary?.average && rating.summary.count) {
      ratings.push({ site: 'Open Library', value: `${Number(rating.summary.average).toFixed(1)} ★`, votes: rating.summary.count, url: `https://openlibrary.org/works/OL${olId}W` });
    }
  }
  if (ids.googleBooksId) {
    const v = await fetch(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(ids.googleBooksId)}`, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const info = v?.volumeInfo;
    if (info?.averageRating && info.ratingsCount) ratings.push({ site: 'Google Books', value: `${Number(info.averageRating).toFixed(1)} ★`, votes: info.ratingsCount, url: `https://books.google.com/books?id=${ids.googleBooksId}` });
    if (!description) description = cleanDescription(info?.description);
    if (genres.length === 0) genres = (info?.categories || []).slice(0, 6);
  }
  if (!description && genres.length === 0 && ratings.length === 0) return null;
  return { description, genres, recommendations: [], ratings };
}

async function fromTmdb(item: MediaItem): Promise<SeriesDetails | null> {
  const apiKey = import.meta.env.VITE_TMDB_API_KEY;
  const kind = item.mediaType === 'tv' ? 'tv' : 'movie';
  if (!apiKey) return null;
  const key = encodeURIComponent(apiKey);
  let id = item.externalIds?.tmdbId;
  if (!id) {
    // Entries added by hand have no TMDB id — use TMDB's best title match
    const q = `https://api.themoviedb.org/3/search/${kind}?api_key=${key}&query=${encodeURIComponent(item.title)}${item.year ? `&${kind === 'tv' ? 'first_air_date_year' : 'year'}=${item.year}` : ''}`;
    const found = await fetch(q, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    id = found?.results?.[0]?.id;
    if (!id) return null;
  }
  const [infoRes, recRes] = await Promise.all([
    fetch(`https://api.themoviedb.org/3/${kind}/${id}?api_key=${key}`, { signal: AbortSignal.timeout(8000) }),
    fetch(`https://api.themoviedb.org/3/${kind}/${id}/recommendations?api_key=${key}`, { signal: AbortSignal.timeout(8000) }),
  ]);
  if (!infoRes.ok) return null;
  const info = await infoRes.json();
  const recs = recRes.ok ? (await recRes.json())?.results || [] : [];
  return {
    description: info.overview || null,
    ratings: info.vote_average && info.vote_count
      ? [{ site: 'TMDB', value: `${Number(info.vote_average).toFixed(1)} / 10`, votes: info.vote_count, url: `https://www.themoviedb.org/${kind}/${id}` }]
      : [],
    genres: (info.genres || []).map((g: { name: string }) => g.name),
    recommendations: recs.slice(0, 15).map((r: any): Recommendation => {
      const title: string = kind === 'tv' ? r.name : r.title;
      const original: string = kind === 'tv' ? r.original_name : r.original_title;
      const date: string = (kind === 'tv' ? r.first_air_date : r.release_date) || '';
      return {
        source: 'tmdb',
        id: r.id,
        title,
        alternativeTitles: original && original !== title ? [original] : [],
        coverUrl: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : null,
        year: date ? parseInt(date.slice(0, 4), 10) || null : null,
        mediaType: kind,
        seriesStatus: null,
      };
    }).filter((r: Recommendation) => r.title),
  };
}

// onLate gets the details again once a slow extra (the MAL score) arrives
export async function fetchSeriesDetails(item: MediaItem, onLate?: (d: SeriesDetails) => void): Promise<SeriesDetails | null> {
  const key = cacheKey(item);
  if (!key) return null;
  const cache = readCache();
  if (cache[key]) return cache[key];
  try {
    const found = key.startsWith('t:') ? await fromTmdb(item)
      : item.mediaType === 'book' ? await fromBooks(item)
      : await fromAniList(item);
    if (!found) return null;
    const { lateMal, ...details } = found as SeriesDetails & { lateMal?: Promise<SiteRating | null> };
    const save = (d: SeriesDetails) => {
      const c = readCache();
      c[key] = d;
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* best-effort */ }
    };
    save(details);
    lateMal?.then(mal => {
      if (!mal) return;
      const full = { ...details, ratings: [...(details.ratings || []), mal] };
      save(full);
      onLate?.(full);
    });
    return details;
  } catch {
    return null;
  }
}

// Which library entry a recommendation already is, if any
export function findInLibrary(rec: Recommendation, items: MediaItem[]): MediaItem | undefined {
  const group = typeGroupOf(rec.mediaType);
  const names = new Set([rec.title, ...rec.alternativeTitles].map(normalizeTitle).filter(Boolean));
  return items.find(m => {
    if (rec.source === 'anilist' && m.externalIds?.anilistId === rec.id && typeGroupOf(m.mediaType) === group) return true;
    if (rec.source === 'anilist' && rec.malId && m.externalIds?.malId === rec.malId && typeGroupOf(m.mediaType) === group) return true;
    if (rec.source === 'tmdb' && m.externalIds?.tmdbId === rec.id && m.mediaType === rec.mediaType) return true;
    if (rec.source === 'openlibrary' && m.externalIds?.openLibraryId === rec.id) return true;
    return typeGroupOf(m.mediaType) === group && [m.title, ...m.alternativeTitles].some(n => names.has(normalizeTitle(n)));
  });
}

// A recommendation opened as a title page before it's on the list
const PREVIEW_PREFIX = 'preview:';
const previewRecs = new Map<string, Recommendation>();
export const isPreview = (item: MediaItem) => item.id.startsWith(PREVIEW_PREFIX);
export const previewRec = (item: MediaItem) => previewRecs.get(item.id);
export function recToPreview(rec: Recommendation): MediaItem {
  const id = `${PREVIEW_PREFIX}${rec.source}-${rec.mediaType}-${rec.id}`;
  previewRecs.set(id, rec);
  return {
    id,
    mediaType: rec.mediaType,
    title: rec.title,
    author: rec.author ?? null,
    alternativeTitles: rec.alternativeTitles,
    coverUrl: rec.coverUrl,
    status: '',
    isFavorite: false,
    wouldRevisit: false,
    isExcited: false,
    rating: null,
    tags: [],
    year: rec.year,
    externalIds: rec.source === 'anilist'
      ? { anilistId: rec.id, ...(rec.malId ? { malId: rec.malId } : {}) }
      : rec.source === 'openlibrary' ? { openLibraryId: rec.id }
      : { tmdbId: rec.id },
    notes: '',
    createdAt: null,
    updatedAt: null,
  };
}

// Add a recommendation to the list (Plan to Read/Watch unless told otherwise)
export async function addRecommendation(uid: string, rec: Recommendation, status = 'Plan to Read'): Promise<string> {
  const ref = doc(collection(db, 'users', uid, 'media'));
  const data = {
    mediaType: rec.mediaType,
    title: rec.title,
    author: rec.author ?? null,
    alternativeTitles: rec.alternativeTitles,
    coverUrl: rec.coverUrl,
    year: rec.year,
    externalIds: rec.source === 'anilist'
      ? { anilistId: rec.id, ...(rec.malId ? { malId: rec.malId } : {}) }
      : rec.source === 'openlibrary' ? { openLibraryId: rec.id }
      : { tmdbId: rec.id },
    status,
    isFavorite: false,
    wouldRevisit: false,
    isExcited: false,
    rating: null,
    tags: [],
    notes: '',
    statusChangedAt: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, data);
  const pushed = { ...data, id: ref.id } as unknown as MediaItem;
  void pushOneToAniList(pushed).then(() => pushOneToMal(pushed));
  return ref.id;
}
