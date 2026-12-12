// The series' own publishing status, kept separate from the user's personal
// status: finished vs releasing, chapter/episode counts, next episode.
//
// Comes from AniList in batches of 50 ids (titles that only have a MAL id are
// looked up by idMal). Results are cached per title in localStorage, so after
// the first load only new or stale titles are fetched: ongoing series refresh
// every 12 hours, finished ones weekly. Fails quietly when AniList is down.

import { MediaItem, typeGroupOf } from '../types';
import { anilistRequest } from './metadata';

export interface AiringInfo {
  status?: string;               // FINISHED | RELEASING | HIATUS | CANCELLED | NOT_YET_RELEASED
  episodes?: number | null;
  chapters?: number | null;
  volumes?: number | null;
  nextEpisode?: number | null;
  nextAiringAt?: number | null;  // epoch seconds
  endYear?: number | null;
  endMonth?: number | null;
}

const CACHE_KEY = 'cc-series-cache';
const ONGOING_TTL_MS = 12 * 60 * 60 * 1000;
const FINISHED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH = 50;
const GAP_MS = 1200; // stays well under AniList's rate limit

const FIELDS = `id idMal status episodes chapters volumes
  endDate { year month }
  nextAiringEpisode { episode airingAt }`;

const BY_ID = `query ($ids: [Int]) { Page(perPage: ${BATCH}) { media(id_in: $ids) { ${FIELDS} } } }`;
const BY_MAL = `query ($ids: [Int], $type: MediaType) { Page(perPage: ${BATCH}) { media(idMal_in: $ids, type: $type) { ${FIELDS} } } }`;

type Cache = Record<string, { at: number; info: AiringInfo }>;

// Which AniList entry an item points at: its AniList id, else its MAL id
// (MAL anime and manga ids are separate number spaces)
export function seriesKey(item: MediaItem): string | null {
  const group = typeGroupOf(item.mediaType);
  if (group !== 'comics' && group !== 'anime') return null;
  if (item.externalIds?.anilistId) return `a:${item.externalIds.anilistId}`;
  if (item.externalIds?.malId) return `m:${group === 'anime' ? 'anime' : 'manga'}:${item.externalIds.malId}`;
  return null;
}

export function infoFor(item: MediaItem, map: Record<string, AiringInfo>): AiringInfo | undefined {
  const key = seriesKey(item);
  return key ? map[key] : undefined;
}

function loadCache(): Cache {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { return {}; }
}

function saveCache(cache: Cache) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* best-effort */ }
}

function isFresh(entry: { at: number; info: AiringInfo } | undefined): boolean {
  if (!entry) return false;
  const done = entry.info.status === 'FINISHED' || entry.info.status === 'CANCELLED';
  return Date.now() - entry.at < (done ? FINISHED_TTL_MS : ONGOING_TTL_MS);
}

function toInfo(m: any): AiringInfo {
  return {
    status: m.status,
    episodes: m.episodes ?? null,
    chapters: m.chapters ?? null,
    volumes: m.volumes ?? null,
    nextEpisode: m.nextAiringEpisode?.episode ?? null,
    nextAiringAt: m.nextAiringEpisode?.airingAt ?? null,
    endYear: m.endDate?.year ?? null,
    endMonth: m.endDate?.month ?? null,
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Cached info right away (no network) — for a first paint before the fetch
export function cachedSeriesInfo(items: MediaItem[]): Record<string, AiringInfo> {
  const cache = loadCache();
  const out: Record<string, AiringInfo> = {};
  for (const item of items) {
    const key = seriesKey(item);
    if (key && cache[key]) out[key] = cache[key].info;
  }
  return out;
}

// Fetches whatever is missing or stale, calling onUpdate after each batch so
// badges appear as they arrive. Resolves with everything known.
export async function fetchAiringInfo(
  items: MediaItem[],
  onUpdate?: (map: Record<string, AiringInfo>) => void,
  isCancelled: () => boolean = () => false,
): Promise<Record<string, AiringInfo>> {
  const cache = loadCache();
  const byId = new Set<number>();
  const byMal = { anime: new Set<number>(), manga: new Set<number>() };
  for (const item of items) {
    const key = seriesKey(item);
    if (!key || isFresh(cache[key])) continue;
    const [kind, a, b] = key.split(':');
    if (kind === 'a') byId.add(Number(a));
    else byMal[a as 'anime' | 'manga'].add(Number(b));
  }

  const jobs: { query: string; ids: number[]; type?: 'ANIME' | 'MANGA'; mal?: 'anime' | 'manga' }[] = [];
  const ids = [...byId];
  for (let i = 0; i < ids.length; i += BATCH) jobs.push({ query: BY_ID, ids: ids.slice(i, i + BATCH) });
  for (const kind of ['anime', 'manga'] as const) {
    const mal = [...byMal[kind]];
    for (let i = 0; i < mal.length; i += BATCH) {
      jobs.push({ query: BY_MAL, ids: mal.slice(i, i + BATCH), type: kind === 'anime' ? 'ANIME' : 'MANGA', mal: kind });
    }
  }

  const snapshot = () => cachedSeriesInfo(items);
  for (let j = 0; j < jobs.length; j++) {
    if (isCancelled()) break;
    if (j > 0) await sleep(GAP_MS);
    const job = jobs[j];
    try {
      const res = await anilistRequest({ query: job.query, variables: { ids: job.ids, ...(job.type ? { type: job.type } : {}) } });
      if (!res.ok) break; // rate-limited or down — keep what we have, retry next visit
      const json = await res.json();
      const now = Date.now();
      for (const m of json?.data?.Page?.media || []) {
        const info = toInfo(m);
        cache[`a:${m.id}`] = { at: now, info };
        if (job.mal && m.idMal) cache[`m:${job.mal}:${m.idMal}`] = { at: now, info };
      }
      saveCache(cache);
      onUpdate?.(snapshot());
    } catch {
      break;
    }
  }
  return snapshot();
}

// Short badge for covers: only states worth flagging at a glance
export function seriesBadge(info?: AiringInfo): string | null {
  if (!info) return null;
  if (info.status === 'FINISHED') return 'Finished';
  if (info.status === 'HIATUS') return 'Hiatus';
  if (info.status === 'CANCELLED') return 'Cancelled';
  return null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "Finished · 64 chapters" / "Ongoing" / "Airing · Ep 5 out, Ep 6 in 3d"
export function seriesSummary(item: MediaItem, info?: AiringInfo): { line: string; detail: string | null } | null {
  if (!info?.status) return null;
  const anime = item.mediaType === 'anime';
  const count = anime
    ? (info.episodes ? `${info.episodes} episodes` : null)
    : (info.chapters ? `${info.chapters} chapters` : info.volumes ? `${info.volumes} volumes` : null);
  const ended = info.endYear
    ? `Ended ${info.endMonth ? `${MONTHS[info.endMonth - 1]} ` : ''}${info.endYear}.`
    : null;

  switch (info.status) {
    case 'FINISHED':
      return { line: count ? `Finished · ${count}` : 'Finished', detail: ended };
    case 'CANCELLED':
      return { line: count ? `Cancelled · ${count}` : 'Cancelled', detail: ended };
    case 'HIATUS':
      return { line: count ? `On hiatus · ${count} so far` : 'On hiatus', detail: null };
    case 'NOT_YET_RELEASED':
      return { line: 'Not released yet', detail: null };
    case 'RELEASING': {
      if (anime) {
        return { line: airingLabel(item, info) || 'Airing', detail: info.episodes ? `${info.episodes} episodes planned.` : null };
      }
      return { line: count ? `Ongoing · ${count} so far` : 'Ongoing', detail: null };
    }
    default:
      return null;
  }
}

// One-line freshness label for the Continue cards, or null when there's
// nothing useful to say
export function airingLabel(item: MediaItem, info?: AiringInfo): string | null {
  if (!info) return null;
  const isAnime = item.mediaType === 'anime';

  if (isAnime) {
    if (info.nextEpisode && info.nextAiringAt) {
      const out = info.nextEpisode - 1;
      const secs = info.nextAiringAt - Math.floor(Date.now() / 1000);
      const days = Math.ceil(secs / 86400);
      const when = secs <= 0 ? 'soon' : days <= 1 ? 'tomorrow' : `in ${days}d`;
      return out > 0 ? `Ep ${out} out · Ep ${info.nextEpisode} ${when}` : `Ep 1 ${when}`;
    }
    if (info.status === 'FINISHED') return info.episodes ? `Finished · ${info.episodes} eps` : 'Finished';
    if (info.status === 'RELEASING') return 'Airing';
    return null;
  }

  if (info.status === 'FINISHED') return info.chapters ? `Finished · ${info.chapters} ch` : 'Finished';
  if (info.status === 'RELEASING') return info.chapters ? `Ongoing · ${info.chapters} ch` : 'Ongoing';
  if (info.status === 'HIATUS') return 'On hiatus';
  if (info.status === 'CANCELLED') return 'Cancelled';
  return null;
}

// TV shows live on TMDB, not AniList — one lookup when the title page opens
export async function fetchTvSeriesSummary(tmdbId: number): Promise<{ line: string; detail: string | null } | null> {
  const apiKey = import.meta.env.VITE_TMDB_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}?api_key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return null;
    const tv = await res.json();
    const seasons = tv.number_of_seasons ? `${tv.number_of_seasons} season${tv.number_of_seasons === 1 ? '' : 's'}` : null;
    const fmt = (d?: string) => {
      if (!d) return null;
      const [y, m] = d.split('-').map(Number);
      return m ? `${MONTHS[m - 1]} ${y}` : String(y);
    };
    if (tv.status === 'Ended' || tv.status === 'Canceled') {
      const word = tv.status === 'Ended' ? 'Finished' : 'Cancelled';
      const last = fmt(tv.last_air_date);
      return { line: seasons ? `${word} · ${seasons}` : word, detail: last ? `Last aired ${last}.` : null };
    }
    if (tv.status === 'Returning Series') {
      const next = tv.next_episode_to_air;
      const nextLine = next?.air_date
        ? `Next: season ${next.season_number}, episode ${next.episode_number} on ${new Date(next.air_date + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}.`
        : 'Renewed or still airing — no next episode date yet.';
      return { line: seasons ? `Ongoing · ${seasons} so far` : 'Ongoing', detail: nextLine };
    }
    if (tv.status) return { line: tv.status, detail: null };
    return null;
  } catch {
    return null;
  }
}
