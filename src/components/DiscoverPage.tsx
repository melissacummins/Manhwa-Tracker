import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { collection, db, doc, serverTimestamp, updateDoc } from '../firebase';
import { MediaItem } from '../types';
import { cn } from '../lib/utils';
import { addRecommendation } from '../lib/details';
import { buildDiscover, DiscoverPick, dismissPick, pickKey } from '../lib/discover';
import { pushOneToAniList } from '../lib/anilistPush';
import { pushOneToMal } from '../lib/malPush';

type Filter = 'all' | 'new' | 'plan' | 'finished';

const FILTERS: [Filter, string][] = [
  ['all', 'Everything'],
  ['new', 'New to you'],
  ['plan', 'From your plan list'],
  ['finished', 'Finished series only'],
];

function becauseLine(because: string[]): string {
  if (because.length === 0) return '';
  if (because.length === 1) return `Recommended by fans of ${because[0]}`;
  if (because.length === 2) return `Recommended by fans of ${because[0]} and ${because[1]}`;
  return `Recommended by fans of ${because[0]}, ${because[1]} and ${because.length - 2} more`;
}

function PickCard({
  pick,
  uid,
  onOpen,
  onDismiss,
}: {
  pick: DiscoverPick;
  uid: string;
  onOpen: (item: MediaItem) => void;
  onDismiss: () => void;
}) {
  const { rec, onList } = pick;
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [expanded, setExpanded] = useState(false);
  const watch = rec.mediaType === 'anime';
  const kindLabel = watch ? 'Anime' : 'Manhwa';

  const add = async () => {
    setState('busy');
    try {
      await addRecommendation(uid, rec);
      setState('done');
    } catch {
      setState('error');
    }
  };

  // Plan-list title: move it to Reading/Watching
  const start = async () => {
    if (!onList) return;
    setState('busy');
    try {
      const changes = { status: 'Reading', statusChangedAt: Date.now(), updatedAt: serverTimestamp() };
      await updateDoc(doc(collection(db, 'users', uid, 'media'), onList.id), changes);
      const pushed = { ...onList, ...changes } as unknown as MediaItem;
      void pushOneToAniList(pushed).then(() => pushOneToMal(pushed));
      setState('done');
    } catch {
      setState('error');
    }
  };

  return (
    <div className="glass-card p-3 sm:p-4 flex gap-3 sm:gap-4">
      <button
        type="button"
        onClick={() => onList && onOpen(onList)}
        disabled={!onList}
        className="flex-shrink-0 disabled:cursor-default"
      >
        {rec.coverUrl ? (
          <img src={rec.coverUrl} alt={rec.title} loading="lazy" className="w-20 sm:w-24 aspect-[2/3] object-cover rounded-lg border border-shelfline shadow-sm" />
        ) : (
          <div className="w-20 sm:w-24 aspect-[2/3] bg-stone-100 rounded-lg border border-shelfline flex items-center justify-center">
            <ImageIcon className="w-6 h-6 text-stone-300" />
          </div>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className={cn("text-[10px] uppercase tracking-wider font-bold", onList ? "text-gold" : "text-stone-400")}>
          {onList ? 'Already on your plan list' : 'New to you'} · {kindLabel}
        </div>
        <h3 className="font-serif font-semibold text-base leading-snug mt-0.5">{rec.title}</h3>
        {rec.seriesStatus && <div className="text-xs text-stone-500 font-semibold">{rec.seriesStatus}</div>}
        {pick.description && (
          <p
            onClick={() => setExpanded(v => !v)}
            className={cn("text-xs text-stone-600 leading-relaxed mt-1.5 whitespace-pre-line cursor-pointer", !expanded && "line-clamp-3")}
            title={expanded ? 'Show less' : 'Show more'}
          >
            {pick.description}
          </p>
        )}
        {pick.because.length > 0 && (
          <div className="text-[11px] text-stone-400 italic mt-1.5">{becauseLine(pick.because)}</div>
        )}
        <div className="flex flex-wrap gap-2 mt-2.5">
          {state === 'done' ? (
            <span className="text-xs font-bold text-emerald-700 py-1.5">
              {onList ? (watch ? 'Moved to Watching ✓' : 'Moved to Reading ✓') : `Added to Plan to ${watch ? 'watch' : 'read'} ✓`}
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={onList ? start : add}
                disabled={state === 'busy'}
                className="btn-primary text-xs px-3 py-1.5 disabled:opacity-50"
              >
                {state === 'busy' ? 'Saving…'
                  : state === 'error' ? 'Try again'
                  : onList ? (watch ? 'Start watching' : 'Start reading')
                  : `Add to Plan to ${watch ? 'watch' : 'read'}`}
              </button>
              <button
                type="button"
                onClick={onDismiss}
                className="text-xs font-semibold text-stone-500 hover:text-stone-800 bg-white border border-stone-200 rounded-xl px-3 py-1.5"
              >
                {onList ? 'Later' : 'Not for me'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function DiscoverPage({
  items,
  uid,
  onOpen,
}: {
  items: MediaItem[];
  uid: string;
  onOpen: (item: MediaItem) => void;
}) {
  const [picks, setPicks] = useState<DiscoverPick[] | null>(null);
  const [seeds, setSeeds] = useState<MediaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [reloadKey, setReloadKey] = useState(0);

  // Build once per visit (and on refresh) — not on every library edit, so
  // adding a pick doesn't reshuffle the list under your thumb
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const ready = items.length > 0;
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    setError(null);
    buildDiscover(itemsRef.current)
      .then(r => { if (alive) { setPicks(r.picks); setSeeds(r.seeds); } })
      .catch(err => { if (alive) setError(err instanceof Error ? err.message : 'Recommendations unavailable right now.'); });
    return () => { alive = false; };
  }, [ready, reloadKey]);

  const visible = useMemo(() => (picks || []).filter(p => {
    if (hidden.has(pickKey(p.rec))) return false;
    if (filter === 'new') return !p.onList;
    if (filter === 'plan') return !!p.onList;
    if (filter === 'finished') return !!p.rec.seriesStatus?.startsWith('Finished');
    return true;
  }), [picks, hidden, filter]);

  const intro = seeds.length > 0
    ? `Because you loved ${seeds[0].title}${seeds.length > 1 ? ` and ${seeds.length - 1} other favorites and top-rated titles` : ''}.`
    : '';

  const hide = (p: DiscoverPick) => {
    if (!p.onList) dismissPick(pickKey(p.rec)); // "Not for me" sticks; "Later" is just for now
    setHidden(h => new Set(h).add(pickKey(p.rec)));
  };

  return (
    <div className="max-w-3xl">
      <div className="flex items-start justify-between gap-3 mb-2">
        <h1 className="font-serif text-2xl font-semibold flex items-center gap-2">
          <Compass className="w-6 h-6 text-gold" /> Discover
        </h1>
        <button
          type="button"
          onClick={() => { setPicks(null); setHidden(new Set()); setReloadKey(k => k + 1); }}
          className="p-2 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-xl"
          title="Refresh"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>
      <p className="text-sm text-stone-500 mb-4">
        {intro} Nothing you've completed, dropped or favorited shows up here. Picks come from AniList fans' recommendations.
      </p>

      <div className="flex flex-wrap gap-2 mb-5">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            onClick={() => setFilter(value)}
            className={cn(
              "px-3 py-1 rounded-full text-xs font-bold border transition-all",
              filter === value
                ? "bg-goldsoft border-shelf text-gold"
                : "bg-white border-stone-200 text-stone-500 hover:border-amber-300"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="text-sm text-stone-600 bg-white border border-stone-200 rounded-2xl p-5">{error}</div>
      ) : picks === null ? (
        <div className="text-sm text-stone-500 flex items-center gap-2 py-10">
          <RefreshCw className="w-4 h-4 animate-spin" /> Finding things you'll like…
        </div>
      ) : seeds.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-stone-300 text-stone-500 px-6">
          Favorite a few manhwa or anime (or rate them 4–5 stars) and recommendations will show up here.
        </div>
      ) : visible.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-stone-300 text-stone-500 px-6">
          Nothing left in this view — try another filter or refresh.
        </div>
      ) : (
        <div className="grid gap-3">
          {visible.map(p => (
            <PickCard
              key={pickKey(p.rec)}
              pick={p}
              uid={uid}
              onOpen={onOpen}
              onDismiss={() => hide(p)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
