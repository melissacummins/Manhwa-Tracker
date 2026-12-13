import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { collection, db, doc, serverTimestamp, updateDoc } from '../firebase';
import { MediaItem, typeGroupOf } from '../types';
import { cn } from '../lib/utils';
import { addRecommendation } from '../lib/details';
import { buildDiscover, DiscoverPick, dismissPick, pickKey } from '../lib/discover';
import { pushOneToAniList } from '../lib/anilistPush';
import { pushOneToMal } from '../lib/malPush';
import { Cover, Flag, RoundButton } from './ui';

type Filter = 'all' | 'new' | 'plan' | 'finished';

type Section = 'comics' | 'anime';
const SECTIONS: [Section, string][] = [['comics', 'Manhwa'], ['anime', 'Anime']];
const SECTION_KEY = 'cc-discover-tab';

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

  const finished = !!rec.seriesStatus?.startsWith('Finished');
  return (
    <article className="bg-white border border-shelfline rounded-[18px] p-3 flex flex-col gap-3">
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => onList && onOpen(onList)}
          disabled={!onList}
          className="flex-shrink-0 disabled:cursor-default"
          aria-label={onList ? `Open ${rec.title}` : undefined}
        >
          <Cover src={rec.coverUrl} title={rec.title} mediaType={rec.mediaType} className="w-[92px] h-[132px] rounded-[10px]" />
        </button>
        <div className="flex flex-col gap-1.5 min-w-0">
          <span className={cn('text-xs font-bold', onList ? 'text-st-plan' : 'text-gold')}>
            {onList ? 'Already on your plan list' : 'New to you'} · {kindLabel}
          </span>
          <h2 className="m-0 text-[17px] font-extrabold leading-[1.25]">{rec.title}</h2>
          {rec.seriesStatus && <Flag tone={finished ? 'done' : 'flag'} className="self-start">{rec.seriesStatus}</Flag>}
          {pick.description && (
            <p
              onClick={() => setExpanded(v => !v)}
              className={cn('m-0 text-[13px] leading-[1.45] text-stone-700 whitespace-pre-line cursor-pointer', !expanded && 'line-clamp-3')}
              title={expanded ? 'Show less' : 'Show more'}
            >
              {pick.description}
            </p>
          )}
        </div>
      </div>
      {pick.because.length > 0 && <span className="text-xs text-stone-500">{becauseLine(pick.because)}</span>}
      {state === 'done' ? (
        <span className="h-11 flex items-center text-sm font-bold text-st-completed">
          {onList ? (watch ? 'Moved to Watching ✓' : 'Moved to Reading ✓') : `Added to Plan to ${watch ? 'watch' : 'read'} ✓`}
        </span>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onList ? start : add}
            disabled={state === 'busy'}
            className={cn(
              'flex-1 h-11 rounded-xl text-sm font-bold disabled:opacity-50',
              onList ? 'bg-st-reading text-paper' : 'bg-gold text-onaccent'
            )}
          >
            {state === 'busy' ? 'Saving…'
              : state === 'error' ? 'Try again'
              : onList ? (watch ? 'Start watching' : 'Start reading')
              : `Add to Plan to ${watch ? 'watch' : 'read'}`}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="h-11 px-3.5 rounded-xl border border-shelfline bg-white text-sm font-semibold hover:bg-stone-50"
          >
            {onList ? 'Later' : 'Not for me'}
          </button>
        </div>
      )}
    </article>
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
  const [section, setSection] = useState<Section>(() => {
    try { return sessionStorage.getItem(SECTION_KEY) === 'anime' ? 'anime' : 'comics'; } catch { return 'comics'; }
  });
  const pickSection = (s: Section) => {
    setSection(s);
    try { sessionStorage.setItem(SECTION_KEY, s); } catch { /* best-effort */ }
  };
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

  const sectionCounts = useMemo(() => {
    const c: Record<Section, number> = { comics: 0, anime: 0 };
    for (const p of picks || []) if (!hidden.has(pickKey(p.rec))) c[typeGroupOf(p.rec.mediaType) === 'anime' ? 'anime' : 'comics']++;
    return c;
  }, [picks, hidden]);

  const visible = useMemo(() => (picks || []).filter(p => {
    if (hidden.has(pickKey(p.rec))) return false;
    if ((typeGroupOf(p.rec.mediaType) === 'anime' ? 'anime' : 'comics') !== section) return false;
    if (filter === 'new') return !p.onList;
    if (filter === 'plan') return !!p.onList;
    if (filter === 'finished') return !!p.rec.seriesStatus?.startsWith('Finished');
    return true;
  }), [picks, hidden, filter, section]);

  const intro = seeds.length === 0 ? ''
    : seeds.length === 1 ? `Because you loved ${seeds[0].title}.`
    : seeds.length === 2 ? `Because you loved ${seeds[0].title} and ${seeds[1].title}.`
    : `Because you loved ${seeds[0].title}, ${seeds[1].title} and ${seeds.length - 2} other favorites.`;

  const hide = (p: DiscoverPick) => {
    if (!p.onList) dismissPick(pickKey(p.rec)); // "Not for me" sticks; "Later" is just for now
    setHidden(h => new Set(h).add(pickKey(p.rec)));
  };

  return (
    <div className="max-w-xl lg:max-w-3xl mx-auto">
      <div className="px-5 pt-5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-2xl font-extrabold">Discover</h1>
          <RoundButton label="Refresh picks" onClick={() => { setPicks(null); setHidden(new Set()); setReloadKey(k => k + 1); }}>
            <RefreshCw className="w-[18px] h-[18px]" aria-hidden="true" />
          </RoundButton>
        </div>
        <p className="m-0 text-sm text-stone-500 leading-[1.45]">
          {intro} Nothing you've completed, dropped or favorited shows up here.
        </p>
      </div>

      <div className="px-5 pt-3.5">
        <div role="tablist" aria-label="Recommendation type" className="flex bg-stone-200 rounded-full p-[3px]">
          {SECTIONS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={section === value}
              onClick={() => pickSection(value)}
              className={cn(
                'flex-1 h-10 rounded-full text-sm',
                section === value ? 'bg-white text-walnut font-bold shadow-sm' : 'text-stone-600 font-semibold'
              )}
            >
              {label}{picks ? ` ${sectionCounts[value]}` : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 pt-3 flex gap-1.5 flex-wrap" role="radiogroup" aria-label="Show">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={filter === value}
            onClick={() => setFilter(value)}
            className={cn(filter === value ? 'chip-on' : 'chip', '!text-[13px]')}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="px-5 pt-4">
        {error ? (
          <div className="text-sm text-stone-600 bg-white border border-shelfline rounded-2xl p-5">{error}</div>
        ) : picks === null ? (
          <div className="text-sm text-stone-500 flex items-center gap-2 py-10">
            <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" /> Finding things you'll like…
          </div>
        ) : seeds.length === 0 ? (
          <div className="text-center py-14 bg-white rounded-2xl border border-dashed border-stone-300 text-sm text-stone-500 px-6">
            Favorite a few manhwa or anime (or rate them 4–5 stars) and recommendations will show up here.
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-14 bg-white rounded-2xl border border-dashed border-stone-300 text-sm text-stone-500 px-6">
            {sectionCounts[section] === 0
              ? `No ${section === 'anime' ? 'anime' : 'manhwa'} picks right now — favorite or rate a few ${section === 'anime' ? 'anime' : 'manhwa'} 4–5 stars, then refresh.`
              : 'Nothing left in this view — try another filter or refresh.'}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {visible.map(p => (
              <PickCard key={pickKey(p.rec)} pick={p} uid={uid} onOpen={onOpen} onDismiss={() => hide(p)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
