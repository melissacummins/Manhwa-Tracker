// One-time cleanup: an earlier quick-add bug could save an anime carrying
// the manhwa's AniList/MAL link (or the other way round) when the type was
// switched after picking a search result. That made the other version look
// like it was already on the list. This checks each AniList link's type once
// and re-links mismatched entries by title.

import { collection, db, doc, updateDoc } from '../firebase';
import { MediaItem, typeGroupOf } from '../types';
import { anilistRequest } from './metadata';

const DONE_KEY = 'cc-idrepair-v1';
const PAGE = 50;

export async function repairMixedLinks(uid: string, items: MediaItem[]): Promise<number> {
  try { if (localStorage.getItem(`${DONE_KEY}:${uid}`)) return 0; } catch { /* keep going */ }

  const linked = items.filter(m => {
    const g = typeGroupOf(m.mediaType);
    return (g === 'anime' || g === 'comics') && m.externalIds?.anilistId;
  });
  const typeById = new Map<number, string>();
  for (let i = 0; i < linked.length; i += PAGE) {
    const ids = linked.slice(i, i + PAGE).map(m => m.externalIds!.anilistId!);
    const res = await anilistRequest({
      query: 'query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id type } } }',
      variables: { ids },
    });
    if (!res.ok) return 0; // try again next session
    for (const m of (await res.json())?.data?.Page?.media || []) typeById.set(m.id, m.type);
  }

  let fixed = 0;
  for (const item of linked) {
    const actual = typeById.get(item.externalIds!.anilistId!);
    const wanted = item.mediaType === 'anime' ? 'ANIME' : 'MANGA';
    if (!actual || actual === wanted) continue;
    // Find the right-type entry by title; if none, just drop the wrong links
    let anilistId: number | null = null;
    let malId: number | null = null;
    try {
      const res = await anilistRequest({
        query: 'query ($s: String, $t: MediaType) { Media(search: $s, type: $t, format_not: NOVEL) { id idMal } }',
        variables: { s: item.title, t: wanted },
      });
      const m = res.ok ? (await res.json())?.data?.Media : null;
      if (m?.id) { anilistId = m.id; malId = m.idMal || null; }
    } catch { /* drop the links */ }
    const { anilistId: _a, malId: _m, ...rest } = item.externalIds;
    await updateDoc(doc(collection(db, 'users', uid, 'media'), item.id), {
      externalIds: { ...rest, ...(anilistId ? { anilistId } : {}), ...(malId ? { malId } : {}) },
    });
    fixed++;
  }
  try { localStorage.setItem(`${DONE_KEY}:${uid}`, String(Date.now())); } catch { /* best-effort */ }
  return fixed;
}
