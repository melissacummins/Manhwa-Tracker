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
  source: 'anilist' | 'tmdb';
  id: number;
  malId?: number;
  title: string;
  alternativeTitles: string[];
  coverUrl: string | null;
  year: number | null;
  mediaType: MediaType;
  seriesStatus: string | null;
}

export interface SeriesDetails {
  description: string | null;
  genres: string[];
  recommendations: Recommendation[];
}

const CACHE_KEY = 'cc-details-cache';

const ANILIST_FIELDS = `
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

async function fromAniList(item: MediaItem): Promise<SeriesDetails | null> {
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
  return { description: cleanDescription(m.description), genres: m.genres || [], recommendations };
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
    const found = await fetch(q).then(r => (r.ok ? r.json() : null)).catch(() => null);
    id = found?.results?.[0]?.id;
    if (!id) return null;
  }
  const [infoRes, recRes] = await Promise.all([
    fetch(`https://api.themoviedb.org/3/${kind}/${id}?api_key=${key}`),
    fetch(`https://api.themoviedb.org/3/${kind}/${id}/recommendations?api_key=${key}`),
  ]);
  if (!infoRes.ok) return null;
  const info = await infoRes.json();
  const recs = recRes.ok ? (await recRes.json())?.results || [] : [];
  return {
    description: info.overview || null,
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

export async function fetchSeriesDetails(item: MediaItem): Promise<SeriesDetails | null> {
  const key = cacheKey(item);
  if (!key) return null;
  const cache = readCache();
  if (cache[key]) return cache[key];
  try {
    const details = key.startsWith('t:') ? await fromTmdb(item) : await fromAniList(item);
    if (details) {
      cache[key] = details;
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* best-effort */ }
    }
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
    author: null,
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
    author: null,
    alternativeTitles: rec.alternativeTitles,
    coverUrl: rec.coverUrl,
    year: rec.year,
    externalIds: rec.source === 'anilist'
      ? { anilistId: rec.id, ...(rec.malId ? { malId: rec.malId } : {}) }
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
