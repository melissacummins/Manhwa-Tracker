// One-way sync: MyAnimeList + AniList → library. Pulls up to four lists:
//   - MAL anime + manga lists (via /api/mal-list, a Vercel relay, since MAL
//     blocks browser requests)
//   - AniList anime + manga lists (public GraphQL, by username)
//
// Then, for every entry on either site:
//   - adds titles that aren't in the library yet (matched by MAL id, AniList
//     id, then normalized title against titles + alt titles — always within
//     the same kind). A title on both sites is added once.
//   - updates status/rating on entries whose list side changed. When the two
//     sites disagree, whichever was edited MOST RECENTLY wins, and an edit
//     made in this app wins over anything older on either site.
//   - NEVER touches app-owned fields: favorites, tags, notes, wouldRevisit,
//     isExcited, and never deletes anything.

import {
  collection,
  db,
  doc,
  serverTimestamp,
  writeBatch,
} from '../firebase';
import { MediaItem, MediaType, normalizeTitle, typeGroupOf } from '../types';
import { anilistRequest, comicTypeFromCountry } from './metadata';

type Kind = 'anime' | 'manga';

// MAL statuses (anime and manga variants) → the library's status names
const MAL_STATUS: Record<string, string> = {
  watching: 'Reading',
  reading: 'Reading',
  completed: 'Completed',
  on_hold: 'On Hold',
  dropped: 'Dropped',
  plan_to_watch: 'Plan to Read',
  plan_to_read: 'Plan to Read',
};

const ANILIST_STATUS: Record<string, string> = {
  CURRENT: 'Reading',
  REPEATING: 'Reading',
  COMPLETED: 'Completed',
  PAUSED: 'On Hold',
  DROPPED: 'Dropped',
  PLANNING: 'Plan to Read',
};

// MAL manga media_type → library mediaType (novels are skipped entirely)
const MAL_MANGA_TYPE: Record<string, MediaType> = {
  manhwa: 'manhwa',
  manhua: 'manhua',
  manga: 'manga',
  one_shot: 'manga',
  doujinshi: 'manga',
  oel: 'webtoon',
};

// One list entry from either site, in a common shape
interface ListEntry {
  source: 'MAL' | 'AniList';
  kind: Kind;
  malId?: number;
  anilistId?: number;
  title: string;
  names: string[];        // title first, then alternates
  coverUrl: string | null;
  year: number | null;
  mediaType: MediaType;
  status: string;
  rating: number | null;
  changedAt: number;      // epoch millis the entry was last edited on its site (0 = unknown)
}

export interface ListSyncResult {
  total: number;
  added: number;
  updated: number;
  unchanged: number;
  skippedNovels: number;
  statusChanges: string[]; // "Title: Reading → Dropped (AniList)"
  warnings: string[];      // a source that failed while the other succeeded
}

function scoreToRating(score: number): number | null {
  if (!score || score < 1) return null;
  return Math.max(1, Math.min(5, Math.ceil(score / 2)));
}

// ---------------------------------------------------------------- MAL

interface MalEntry {
  node: {
    id: number;
    title: string;
    main_picture?: { medium?: string; large?: string };
    alternative_titles?: { en?: string; ja?: string; synonyms?: string[] };
    start_season?: { year?: number };
    start_date?: string;
    media_type?: string;
  };
  list_status: { status: string; score: number; updated_at?: string };
}

async function fetchMal(username: string, kind: Kind, result: ListSyncResult): Promise<ListEntry[]> {
  const res = await fetch(`/api/mal-list?username=${encodeURIComponent(username)}&list=${kind}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `MyAnimeList sync failed (${res.status})`);
  const out: ListEntry[] = [];
  for (const e of (json.data || []) as MalEntry[]) {
    const node = e.node;
    if (kind === 'manga' && node.media_type && !(node.media_type in MAL_MANGA_TYPE)) {
      result.skippedNovels++;
      continue;
    }
    const changed = e.list_status?.updated_at ? Date.parse(e.list_status.updated_at) : NaN;
    out.push({
      source: 'MAL',
      kind,
      malId: node.id,
      title: node.title,
      names: [
        node.title,
        node.alternative_titles?.en,
        node.alternative_titles?.ja,
        ...(node.alternative_titles?.synonyms || []),
      ].filter((t): t is string => !!t),
      coverUrl: node.main_picture?.large || node.main_picture?.medium || null,
      year: kind === 'anime'
        ? node.start_season?.year ?? null
        : (node.start_date ? parseInt(node.start_date.slice(0, 4), 10) || null : null),
      mediaType: kind === 'anime' ? 'anime' : MAL_MANGA_TYPE[node.media_type || 'manga'] || 'manga',
      status: MAL_STATUS[e.list_status?.status] || 'Plan to Read',
      rating: scoreToRating(e.list_status?.score || 0),
      changedAt: Number.isFinite(changed) ? changed : 0,
    });
  }
  return out;
}

// ---------------------------------------------------------------- AniList

const ANILIST_LIST_QUERY = `
query ($userName: String, $type: MediaType) {
  MediaListCollection(userName: $userName, type: $type) {
    lists {
      isCustomList
      entries {
        status
        score(format: POINT_10)
        updatedAt
        media {
          id
          idMal
          format
          countryOfOrigin
          title { romaji english native }
          synonyms
          coverImage { large }
          startDate { year }
        }
      }
    }
  }
}`;

async function fetchAniList(username: string, kind: Kind, result: ListSyncResult): Promise<ListEntry[]> {
  const res = await anilistRequest({
    query: ANILIST_LIST_QUERY,
    variables: { userName: username, type: kind === 'anime' ? 'ANIME' : 'MANGA' },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.errors?.length) {
    const msg = json.errors?.[0]?.message;
    if (res.status === 404 || /not found/i.test(msg || '')) {
      throw new Error(`AniList couldn't find user "${username}" — check the username, and that the list isn't private.`);
    }
    throw new Error(msg ? `AniList: ${msg}` : `AniList sync failed (${res.status}) — try again in a few minutes.`);
  }

  const out: ListEntry[] = [];
  const seen = new Set<number>();
  // Custom lists repeat entries from the main lists — skip them
  for (const list of json.data?.MediaListCollection?.lists || []) {
    if (list.isCustomList) continue;
    for (const e of list.entries || []) {
      const m = e.media;
      if (!m || seen.has(m.id)) continue;
      seen.add(m.id);
      if (kind === 'manga' && m.format === 'NOVEL') {
        result.skippedNovels++;
        continue;
      }
      const title: string = m.title?.english || m.title?.romaji || m.title?.native || '';
      if (!title) continue;
      out.push({
        source: 'AniList',
        kind,
        anilistId: m.id,
        malId: m.idMal || undefined,
        title,
        names: [title, m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms || [])]
          .filter((t: unknown): t is string => typeof t === 'string' && !!t),
        coverUrl: m.coverImage?.large || null,
        year: m.startDate?.year ?? null,
        mediaType: kind === 'anime' ? 'anime' : comicTypeFromCountry(m.countryOfOrigin),
        status: ANILIST_STATUS[e.status] || 'Plan to Read',
        rating: scoreToRating(e.score || 0),
        changedAt: e.updatedAt ? e.updatedAt * 1000 : 0,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- sync

export async function syncLists(
  uid: string,
  usernames: { mal?: string; anilist?: string },
  existingItems: MediaItem[],
): Promise<ListSyncResult> {
  const mal = usernames.mal?.trim();
  const ani = usernames.anilist?.trim();
  if (!mal && !ani) throw new Error('Add a MyAnimeList or AniList username first.');

  const result: ListSyncResult = {
    total: 0, added: 0, updated: 0, unchanged: 0, skippedNovels: 0, statusChanges: [], warnings: [],
  };

  // Fetch every list; one site failing doesn't block the other
  const jobs: { label: string; run: () => Promise<ListEntry[]> }[] = [];
  if (mal) {
    jobs.push({ label: 'MyAnimeList', run: () => fetchMal(mal, 'anime', result) });
    jobs.push({ label: 'MyAnimeList', run: () => fetchMal(mal, 'manga', result) });
  }
  if (ani) {
    // Sequential within AniList to stay gentle on its rate limit
    jobs.push({
      label: 'AniList',
      run: async () => [...await fetchAniList(ani, 'anime', result), ...await fetchAniList(ani, 'manga', result)],
    });
  }
  const settled = await Promise.allSettled(jobs.map(j => j.run()));
  const entries: ListEntry[] = [];
  const errors: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') entries.push(...s.value);
    else errors.push(s.reason instanceof Error ? s.reason.message : `${jobs[i].label} failed`);
  });
  const uniqueErrors = [...new Set(errors)];
  if (entries.length === 0 && uniqueErrors.length > 0) throw new Error(uniqueErrors.join(' '));
  result.warnings = uniqueErrors;

  // Library lookup maps, per kind (MAL anime ids and manga ids are separate
  // number spaces, and so on).
  interface Maps { byMal: Map<number, MediaItem>; byAni: Map<number, MediaItem>; byName: Map<string, MediaItem> }
  const buildMaps = (items: MediaItem[]): Maps => {
    const maps: Maps = { byMal: new Map(), byAni: new Map(), byName: new Map() };
    for (const item of items) {
      if (item.externalIds?.malId) maps.byMal.set(item.externalIds.malId, item);
      if (item.externalIds?.anilistId) maps.byAni.set(item.externalIds.anilistId, item);
      for (const name of [item.title, ...(item.alternativeTitles || [])]) {
        const n = normalizeTitle(name);
        if (n && !maps.byName.has(n)) maps.byName.set(n, item);
      }
    }
    return maps;
  };
  const mapsByKind: Record<Kind, Maps> = {
    anime: buildMaps(existingItems.filter(m => m.mediaType === 'anime')),
    manga: buildMaps(existingItems.filter(m => typeGroupOf(m.mediaType) === 'comics')),
  };

  // Group entries that are the same title (same site ids, or AniList's idMal
  // pointing at a MAL entry, or a shared name) into one target: either an
  // existing library item, or a single new item.
  interface Group { item: MediaItem | null; entries: ListEntry[] }
  const groups: Group[] = [];
  const groupForItem = new Map<string, Group>();
  // For entries that don't match the library, a scratch index per kind
  const pendingIndex: Record<Kind, { byMal: Map<number, Group>; byAni: Map<number, Group>; byName: Map<string, Group> }> = {
    anime: { byMal: new Map(), byAni: new Map(), byName: new Map() },
    manga: { byMal: new Map(), byAni: new Map(), byName: new Map() },
  };

  // MAL entries first, so a new title prefers MAL's canonical name + cover
  entries.sort((a, b) => (a.source === b.source ? 0 : a.source === 'MAL' ? -1 : 1));

  for (const entry of entries) {
    const maps = mapsByKind[entry.kind];
    let item: MediaItem | undefined =
      (entry.malId ? maps.byMal.get(entry.malId) : undefined) ||
      (entry.anilistId ? maps.byAni.get(entry.anilistId) : undefined);
    if (!item) {
      for (const name of entry.names) {
        item = maps.byName.get(normalizeTitle(name));
        if (item) break;
      }
    }

    if (item) {
      let g = groupForItem.get(item.id);
      if (!g) { g = { item, entries: [] }; groupForItem.set(item.id, g); groups.push(g); }
      g.entries.push(entry);
      continue;
    }

    const idx = pendingIndex[entry.kind];
    let g: Group | undefined =
      (entry.malId ? idx.byMal.get(entry.malId) : undefined) ||
      (entry.anilistId ? idx.byAni.get(entry.anilistId) : undefined);
    if (!g) {
      for (const name of entry.names) {
        g = idx.byName.get(normalizeTitle(name));
        if (g) break;
      }
    }
    if (!g) { g = { item: null, entries: [] }; groups.push(g); }
    g.entries.push(entry);
    if (entry.malId) idx.byMal.set(entry.malId, g);
    if (entry.anilistId) idx.byAni.set(entry.anilistId, g);
    for (const name of entry.names) {
      const n = normalizeTitle(name);
      if (n && !idx.byName.has(n)) idx.byName.set(n, g);
    }
  }

  result.total = groups.length;

  const mediaRef = collection(db, 'users', uid, 'media');
  let batch = writeBatch(db);
  let pending = 0;
  const flush = async () => {
    if (pending > 0) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  };

  for (const g of groups) {
    // The most recently edited entry across both sites is the truth
    const newest = g.entries.reduce((a, b) => (b.changedAt > a.changedAt ? b : a));
    const first = g.entries[0];
    const malId = g.entries.find(e => e.malId)?.malId;
    const anilistId = g.entries.find(e => e.anilistId)?.anilistId;
    const cover = g.entries.find(e => e.coverUrl)?.coverUrl || null;
    const year = g.entries.find(e => e.year)?.year ?? null;
    const rating = newest.rating ?? g.entries.find(e => e.rating !== null)?.rating ?? null;

    if (!g.item) {
      const alts = new Map<string, string>();
      const mainNorm = normalizeTitle(first.title);
      for (const e of g.entries) {
        for (const a of e.names) {
          const n = normalizeTitle(a);
          if (n && n !== mainNorm && !alts.has(n)) alts.set(n, a);
        }
      }
      const externalIds: MediaItem['externalIds'] = {};
      if (malId) externalIds.malId = malId;
      if (anilistId) externalIds.anilistId = anilistId;
      batch.set(doc(mediaRef), {
        mediaType: first.mediaType,
        title: first.title,
        alternativeTitles: [...alts.values()].slice(0, 25),
        coverUrl: cover,
        status: newest.status,
        statusChangedAt: newest.changedAt || Date.now(),
        isFavorite: false,
        wouldRevisit: false,
        isExcited: false,
        rating,
        tags: [],
        year,
        externalIds,
        notes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      pending++;
      result.added++;
    } else {
      const item = g.item;
      const updates: Record<string, unknown> = {};
      // An in-app edit newer than the site's last edit stays put. Items
      // never edited in-app since this was added (no statusChangedAt) take
      // the site's value, as before.
      const appChangedAt = item.statusChangedAt ?? 0;
      const siteIsNewer = !newest.changedAt || newest.changedAt > appChangedAt;
      if (siteIsNewer) {
        if (item.status !== newest.status) {
          updates.status = newest.status;
          updates.statusChangedAt = newest.changedAt || Date.now();
          result.statusChanges.push(`${item.title}: ${item.status} → ${newest.status} (${newest.source})`);
        }
        if (newest.rating !== null && item.rating !== newest.rating) updates.rating = newest.rating;
      }
      if (malId && !item.externalIds?.malId) updates['externalIds.malId'] = malId;
      if (anilistId && !item.externalIds?.anilistId) updates['externalIds.anilistId'] = anilistId;
      if (!item.coverUrl && cover) updates.coverUrl = cover;
      if (!item.year && year) updates.year = year;

      if (Object.keys(updates).length > 0) {
        updates.updatedAt = serverTimestamp();
        batch.update(doc(mediaRef, item.id), updates);
        pending++;
        result.updated++;
      } else {
        result.unchanged++;
      }
    }

    if (pending >= 400) await flush();
  }
  await flush();

  // Remember the sync time so the app can auto-refresh daily
  const settingsBatch = writeBatch(db);
  settingsBatch.set(
    doc(db, 'users', uid, 'settings', 'config'),
    {
      malUsername: mal || '',
      anilistUsername: ani || '',
      lastMalSync: Date.now(),
    },
    { merge: true },
  );
  await settingsBatch.commit();

  return result;
}
