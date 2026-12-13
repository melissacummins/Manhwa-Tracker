// "Now" — the Reading & Watching home: search, what you're in the middle of
// (Reading / Watching tabs, four at a time), a few picks, and the ⚡ list.

import { useMemo, useState } from 'react';
import { Search, XCircle, Zap } from 'lucide-react';
import { MediaItem, normalizeTitle, typeGroupOf } from '../types';
import { AiringInfo, infoFor } from '../lib/airing';
import { cachedPicks } from '../lib/discover';
import { cn } from '../lib/utils';
import { AddButton, BackButton, Cover, RowCard } from './ui';

const SHOWN = 4;
const updatedMs = (m: MediaItem) => m.updatedAt?.toMillis?.() ?? 0;
const isReadKind = (m: MediaItem) => ['comics', 'books'].includes(typeGroupOf(m.mediaType));

export function ContinuePage({
  items,
  airing,
  onOpen,
  onHub,
  onAdd,
  onSeeAll,
  onDiscover,
}: {
  items: MediaItem[];
  airing: Record<string, AiringInfo>;
  onOpen: (item: MediaItem) => void;
  onHub: () => void;
  onAdd: () => void;
  onSeeAll: (kind: 'read' | 'watch', query?: string) => void;
  onDiscover: () => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'read' | 'watch'>(() => {
    try { return sessionStorage.getItem('cc-now-tab') === 'watch' ? 'watch' : 'read'; } catch { return 'read'; }
  });
  const pickTab = (t: 'read' | 'watch') => {
    setTab(t);
    try { sessionStorage.setItem('cc-now-tab', t); } catch { /* fine */ }
  };

  const inProgress = useMemo(
    () => items.filter(m => m.status === 'Reading').sort((a, b) => updatedMs(b) - updatedMs(a)),
    [items]
  );
  const reading = useMemo(() => inProgress.filter(isReadKind), [inProgress]);
  const watching = useMemo(() => inProgress.filter(m => !isReadKind(m)), [inProgress]);
  const list = tab === 'read' ? reading : watching;

  const excited = useMemo(() => items.filter(m => m.isExcited).sort((a, b) => updatedMs(b) - updatedMs(a)), [items]);
  const picks = useMemo(() => cachedPicks(items, 3), [items]);

  const results = useMemo(() => {
    const q = normalizeTitle(query);
    if (!q) return [];
    return items.filter(m => [m.title, ...m.alternativeTitles, m.author || ''].some(n => normalizeTitle(n).includes(q)));
  }, [items, query]);

  return (
    <div className="max-w-xl lg:max-w-3xl mx-auto">
      <div className="px-5 pt-5 flex flex-col gap-3.5">
        <div className="flex items-center gap-2.5 lg:hidden">
          <BackButton onClick={onHub} />
          <h1 className="m-0 text-[22px] font-extrabold flex-1 leading-tight">Reading &amp; Watching</h1>
          <AddButton onClick={onAdd} />
        </div>
        <label className="flex items-center gap-2.5 bg-white border border-shelfline rounded-[14px] px-3.5 h-[46px] focus-within:border-gold">
          <Search className="w-[18px] h-[18px] text-stone-500" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Find a title on your list"
            aria-label="Find a title on your list"
            className="border-0 outline-none bg-transparent text-[15px] flex-1 min-w-0 placeholder:text-stone-500"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="text-stone-400 hover:text-stone-600">
              <XCircle className="w-5 h-5" />
            </button>
          )}
        </label>
      </div>

      {query.trim() ? (
        <div className="px-5 pt-4 flex flex-col gap-2.5">
          <span className="eyebrow">{results.length} on your list</span>
          {results.slice(0, 30).map(m => (
            <RowCard key={m.id} item={m} airing={infoFor(m, airing)} onOpen={() => onOpen(m)} />
          ))}
          {results.length > 30 && (
            <button type="button" onClick={() => onSeeAll(tab, query)} className="h-11 rounded-[14px] border border-shelfline bg-white text-sm font-bold">
              See all {results.length} in Shelves
            </button>
          )}
          {results.length === 0 && (
            <p className="text-sm text-stone-500 text-center py-6">Nothing on your list matches “{query.trim()}”.</p>
          )}
        </div>
      ) : (<>
        <section className="px-5 pt-[18px] flex flex-col gap-3">
          <div className="flex justify-between items-center gap-3">
            <h2 className="m-0 text-lg font-extrabold">Continue</h2>
            <div role="tablist" aria-label="Continue list" className="flex bg-stone-200 rounded-full p-[3px]">
              {([['read', 'Reading', reading.length], ['watch', 'Watching', watching.length]] as const).map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  onClick={() => pickTab(value)}
                  className={cn(
                    'h-9 px-3.5 rounded-full text-[13px]',
                    tab === value ? 'bg-white text-walnut font-bold shadow-sm' : 'text-stone-600 font-semibold'
                  )}
                >
                  {label} {count}
                </button>
              ))}
            </div>
          </div>

          {list.length === 0 ? (
            <div className="bg-white border border-dashed border-stone-300 rounded-2xl p-6 text-center text-sm text-stone-500">
              Nothing in progress — mark something as {tab === 'read' ? 'Reading' : 'Watching'} and it'll show up here.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {list.slice(0, SHOWN).map(m => (
                <RowCard key={m.id} item={m} airing={infoFor(m, airing)} onOpen={() => onOpen(m)} />
              ))}
            </div>
          )}
          {list.length > SHOWN && (
            <button
              type="button"
              onClick={() => onSeeAll(tab)}
              className="h-11 rounded-[14px] border border-shelfline bg-white text-sm font-bold text-gold hover:bg-stone-100 transition-colors"
            >
              See all {list.length} you're {tab === 'read' ? 'reading' : 'watching'}
            </button>
          )}
        </section>

        <section className="px-5 pt-5 flex flex-col gap-3">
          <div className="flex justify-between items-baseline">
            <h2 className="m-0 text-lg font-extrabold">Picked for you</h2>
            <button type="button" onClick={onDiscover} className="text-[13px] font-semibold text-gold hover:underline">Discover</button>
          </div>
          {picks.length > 0 ? (
            <div className="grid grid-cols-3 gap-2.5">
              {picks.map(p => (
                <button key={`${p.rec.source}-${p.rec.id}`} type="button" onClick={onDiscover} className="text-left flex flex-col gap-1.5">
                  <Cover src={p.rec.coverUrl} title={p.rec.title} mediaType={p.rec.mediaType} className="w-full h-32 rounded-xl" />
                  <span className="text-xs font-bold leading-tight line-clamp-2">{p.rec.title}</span>
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={onDiscover}
              className="bg-white border border-shelfline rounded-2xl p-4 text-left text-sm text-stone-600 hover:shadow-sm"
            >
              Open <b className="text-gold">Discover</b> to get picks based on your favorites — they'll show up here too.
            </button>
          )}
        </section>

        {excited.length > 0 && (
          <section className="px-5 pt-5 flex flex-col gap-3">
            <h2 className="m-0 text-lg font-extrabold flex items-center gap-1.5">
              Most excited for <Zap className="w-4 h-4 text-flag fill-current" aria-hidden="true" />
            </h2>
            <div className="flex flex-col gap-2.5">
              {excited.map(m => (
                <RowCard key={m.id} item={m} airing={infoFor(m, airing)} onOpen={() => onOpen(m)} />
              ))}
            </div>
          </section>
        )}
      </>)}
    </div>
  );
}
