export type MediaType = 'manhwa' | 'manhua' | 'manga' | 'webtoon' | 'book' | 'anime' | 'movie' | 'tv';

// Comic formats are stored granularly (AniList tells us manhwa vs manga vs
// manhua) but browsed as ONE bucket — the owner never filters them apart.
export const COMIC_TYPES: MediaType[] = ['manhwa', 'manhua', 'manga', 'webtoon'];

export type TypeGroup = 'comics' | 'books' | 'anime' | 'movie' | 'tv';

export const TYPE_GROUPS: { value: TypeGroup; label: string; defaultType: MediaType }[] = [
  { value: 'comics', label: 'Manhwa', defaultType: 'manhwa' },
  { value: 'books', label: 'Book', defaultType: 'book' },
  { value: 'anime', label: 'Anime', defaultType: 'anime' },
  { value: 'movie', label: 'Movie', defaultType: 'movie' },
  { value: 'tv', label: 'TV Show', defaultType: 'tv' },
];

export function typeGroupOf(t: MediaType): TypeGroup {
  if (COMIC_TYPES.includes(t)) return 'comics';
  if (t === 'book') return 'books';
  return t as TypeGroup;
}

export function typeLabel(t: MediaType): string {
  if (COMIC_TYPES.includes(t)) return 'Manhwa';
  if (t === 'book') return 'Book';
  if (t === 'anime') return 'Anime';
  if (t === 'movie') return 'Movie';
  return 'TV Show';
}

// Statuses are stored under one set of names ("Reading", "Plan to Read") so
// filters, stats, and sync stay simple — but watchable types display them
// in watching terms.
const WATCH_GROUPS: TypeGroup[] = ['anime', 'movie', 'tv'];

export function displayStatus(status: string, mediaType: MediaType): string {
  if (!WATCH_GROUPS.includes(typeGroupOf(mediaType))) return status;
  if (status === 'Reading') return 'Watching';
  if (status === 'Plan to Read') return 'Plan to Watch';
  return status;
}

export function isWatchGroup(group: TypeGroup | 'All'): boolean {
  return group === 'anime' || group === 'movie' || group === 'tv';
}

// Label for aggregate contexts (stats tiles, the status filter dropdown),
// which depend on the active type filter rather than a single item.
export function statusLabelFor(status: string, group: TypeGroup | 'All'): string {
  if (status === 'Reading') {
    if (group === 'All') return 'Reading / Watching';
    return isWatchGroup(group) ? 'Watching' : 'Reading';
  }
  if (status === 'Plan to Read') {
    if (group === 'All') return 'To Read / Watch';
    return isWatchGroup(group) ? 'Plan to Watch' : 'Plan to Read';
  }
  return status;
}

export interface MediaItem {
  id: string;
  mediaType: MediaType;
  title: string;
  author?: string | null;   // books only — who wrote it
  alternativeTitles: string[];
  coverUrl: string | null;
  status: string;
  isFavorite: boolean;
  wouldRevisit: boolean;
  isExcited?: boolean;   // pinned to the "Most Excited For" shelf
  rating: number | null;
  tags: string[];
  year: number | null;
  externalIds: { anilistId?: number; tmdbId?: number; malId?: number; openLibraryId?: number; googleBooksId?: string; goodreadsId?: number };
  notes: string;
  // epoch millis of the last status change (in-app edit, or the list-site
  // edit a sync copied in). Lets a newer edit anywhere win over an older one.
  statusChangedAt?: number;
  createdAt: any;
  updatedAt: any;
}

export interface UserConfig {
  statusConfig: Record<string, string>;
  malUsername?: string;
  anilistUsername?: string;
  lastMalSync?: number; // epoch millis of the last successful MAL/AniList pull
  theme?: string;   // 'library' | 'daylight' | 'midnight'
  accent?: string;  // accent color name (see lib/theme.ts)
}

export const DEFAULT_STATUSES = {
  'Reading': '#3b82f6', // Blue
  'Completed': '#10b981', // Emerald
  'On Hold': '#f59e0b', // Amber
  'Dropped': '#ef4444', // Red
  'Plan to Read': '#6366f1', // Indigo
};

// Normalize a title for duplicate comparison: lowercase, Unicode-normalize,
// strip punctuation, collapse whitespace.
export function normalizeTitle(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
