// Status colors from the redesign, plus one helper for the quick edits the
// title page makes (status, rating, favorite…) so each one also goes out to
// AniList / MyAnimeList right away.

import { collection, db, doc, handleFirestoreError, OperationType, serverTimestamp, updateDoc } from '../firebase';
import { MediaItem } from '../types';
import { pushOneToAniList } from './anilistPush';
import { pushOneToMal } from './malPush';

export const STATUS_ORDER = ['Reading', 'Completed', 'Plan to Read', 'On Hold', 'Dropped'];

// "Plan to read", "On hold" — sentence case, in reading or watching words
export function niceStatus(status: string, watch: boolean): string {
  const s = watch ? status.replace('Reading', 'Watching').replace('Plan to Read', 'Plan to Watch') : status;
  return s.charAt(0) + s.slice(1).toLowerCase();
}

// Tailwind classes per status, all theme-aware (see --color-st-* in index.css)
export const STATUS_TONE: Record<string, { text: string; bg: string; soft: string; ring: string }> = {
  'Reading': { text: 'text-st-reading', bg: 'bg-st-reading', soft: 'bg-st-readingsoft', ring: 'border-st-reading' },
  'Completed': { text: 'text-st-completed', bg: 'bg-st-completed', soft: 'bg-st-completedsoft', ring: 'border-st-completed' },
  'On Hold': { text: 'text-st-hold', bg: 'bg-st-hold', soft: 'bg-st-holdsoft', ring: 'border-st-hold' },
  'Dropped': { text: 'text-st-dropped', bg: 'bg-st-dropped', soft: 'bg-st-droppedsoft', ring: 'border-st-dropped' },
  'Plan to Read': { text: 'text-st-plan', bg: 'bg-st-plan', soft: 'bg-st-plansoft', ring: 'border-st-plan' },
};

export function toneFor(status: string) {
  return STATUS_TONE[status] || { text: 'text-stone-600', bg: 'bg-stone-500', soft: 'bg-stone-100', ring: 'border-stone-400' };
}

export async function updateItem(
  uid: string,
  item: MediaItem,
  changes: Partial<Pick<MediaItem, 'status' | 'rating' | 'isFavorite' | 'wouldRevisit' | 'isExcited'>>
): Promise<void> {
  const statusChanged = changes.status !== undefined && changes.status !== item.status;
  const data: Record<string, unknown> = {
    ...changes,
    ...(statusChanged ? { statusChangedAt: Date.now() } : {}),
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(doc(collection(db, 'users', uid, 'media'), item.id), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'users/media');
    return;
  }
  // Status and rating are what the list sites track
  if (statusChanged || (changes.rating !== undefined && changes.rating !== item.rating)) {
    const pushed = { ...item, ...data } as unknown as MediaItem;
    void pushOneToAniList(pushed).then(() => pushOneToMal(pushed)).catch(() => undefined);
  }
}
