// Shelves: the whole collection. Type chips on top, tappable count tiles,
// then a tight cover grid. Search, letters, vibes and list view live under
// "Filters" so the screen stays as clean as the mockup.

import { useState } from 'react';
import { ArrowDownUp, Search, SlidersHorizontal, Sparkles, XCircle } from 'lucide-react';
import { MediaItem, TYPE_GROUPS, TypeGroup, statusLabelFor } from '../types';
import { AiringInfo, infoFor } from '../lib/airing';
import { cn } from '../lib/utils';
import { MediaCard } from './MediaCard';
import { StatsBar, groupNoun } from './StatsBar';
import { AddButton, RoundButton } from './ui';

export type SortKey = 'title-asc' | 'title-desc' | 'updated' | 'added' | 'year';

const SORTS: [SortKey, string][] = [
  ['updated', 'Recently updated'],
  ['added', 'Recently added'],
  ['title-asc', 'A → Z'],
  ['title-desc', 'Z → A'],
  ['year', 'By year'],
];

const CHIP_LABEL: Record<TypeGroup, string> = { comics: 'Manhwa', anime: 'Anime', books: 'Books', movie: 'Movies', tv: 'TV' };
const CHIP_ORDER: TypeGroup[] = ['comics', 'anime', 'books', 'movie', 'tv'];

export function ShelvesPage(props: {
  typeFiltered: MediaItem[];
  filteredItems: MediaItem[];
  visibleItems: MediaItem[];
  airing: Record<string, AiringInfo>;
  typeFilter: TypeGroup | 'All';
  setTypeFilter: (t: TypeGroup | 'All') => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  sortBy: SortKey;
  setSortBy: (s: SortKey) => void;
  letterFilter: string;
  setLetterFilter: (l: string) => void;
  availableLetters: Set<string>;
  allTags: string[];
  tagFilter: string[];
  setTagFilter: (fn: (prev: string[]) => string[]) => void;
  view: 'list' | 'grid';
  setView: (v: 'list' | 'grid') => void;
  canPickForMe: boolean;
  onPickForMe: () => void;
  onShowMore: () => void;
  onOpen: (item: MediaItem) => void;
  onAdd: () => void;
}) {
  const {
    typeFiltered, filteredItems, visibleItems, airing, typeFilter, setTypeFilter, statusFilter, setStatusFilter,
    searchQuery, setSearchQuery, sortBy, setSortBy, letterFilter, setLetterFilter, availableLetters,
    allTags, tagFilter, setTagFilter, view, setView, onOpen, onAdd,
  } = props;
  const [showSearch, setShowSearch] = useState(!!searchQuery);
  const [showFilters, setShowFilters] = useState(letterFilter !== 'All' || tagFilter.length > 0);
  const activeExtras = (letterFilter !== 'All' ? 1 : 0) + tagFilter.length + (view === 'list' ? 1 : 0);

  const heading = statusFilter === 'All'
    ? `${filteredItems.length} ${groupNoun(typeFilter)}`
    : `${filteredItems.length} ${groupNoun(typeFilter)} · ${statusLabelFor(statusFilter, typeFilter)}`;

  return (
    <div className="max-w-xl lg:max-w-6xl mx-auto px-5 pt-5 flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <h1 className="m-0 text-2xl font-extrabold flex-1">Shelves</h1>
        <RoundButton label="Search your shelves" onClick={() => { setShowSearch(v => !v); if (showSearch) setSearchQuery(''); }} className={showSearch ? '!bg-goldsoft !text-gold !border-gold' : ''}>
          <Search className="w-5 h-5" aria-hidden="true" />
        </RoundButton>
        <span className="lg:hidden"><AddButton onClick={onAdd} /></span>
      </div>

      {showSearch && (
        <label className="flex items-center gap-2.5 bg-white border border-shelfline rounded-[14px] px-3.5 h-[46px] focus-within:border-gold">
          <Search className="w-[18px] h-[18px] text-stone-500" aria-hidden="true" />
          <input
            autoFocus
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by title or alternative name"
            aria-label="Search your shelves"
            className="border-0 outline-none bg-transparent text-[15px] flex-1 min-w-0 placeholder:text-stone-500"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search" className="text-stone-400 hover:text-stone-600">
              <XCircle className="w-5 h-5" />
            </button>
          )}
        </label>
      )}

      <div role="tablist" aria-label="Type" className="flex gap-1.5 overflow-x-auto -mx-5 px-5 pb-0.5 [scrollbar-width:none]">
        <button type="button" role="tab" aria-selected={typeFilter === 'All'} onClick={() => setTypeFilter('All')} className={typeFilter === 'All' ? 'chip-on' : 'chip'}>
          All
        </button>
        {CHIP_ORDER.filter(g => TYPE_GROUPS.some(t => t.value === g)).map(g => (
          <button key={g} type="button" role="tab" aria-selected={typeFilter === g} onClick={() => setTypeFilter(g)} className={typeFilter === g ? 'chip-on' : 'chip'}>
            {CHIP_LABEL[g]}
          </button>
        ))}
      </div>

      <StatsBar items={typeFiltered} typeFilter={typeFilter} statusFilter={statusFilter} onStatusFilter={setStatusFilter} />

      <div className="flex justify-between items-center gap-2">
        <span className="text-sm font-bold min-w-0 truncate">{heading}</span>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <label className="relative h-9 pl-2.5 pr-2 rounded-[10px] border border-shelfline bg-white text-[13px] font-semibold flex items-center gap-1.5 focus-within:border-gold">
            <ArrowDownUp className="w-4 h-4" aria-hidden="true" />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortKey)}
              aria-label="Sort"
              className="appearance-none bg-transparent outline-none pr-0.5 cursor-pointer"
            >
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setShowFilters(v => !v)}
            aria-expanded={showFilters}
            aria-label={`More filters${activeExtras ? ` (${activeExtras} on)` : ''}`}
            title="Letters, vibes, list view"
            className={cn(
              'relative w-9 h-9 rounded-[10px] border flex items-center justify-center',
              showFilters || activeExtras ? 'border-gold bg-goldsoft text-gold' : 'border-shelfline bg-white'
            )}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            {activeExtras > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gold text-onaccent text-[10px] font-bold flex items-center justify-center">{activeExtras}</span>
            )}
          </button>
        </div>
      </div>

      {showFilters && (
        <div className="bg-white border border-shelfline rounded-2xl p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex bg-stone-200 rounded-full p-[3px]" role="radiogroup" aria-label="Layout">
              {(['grid', 'list'] as const).map(v => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={view === v}
                  onClick={() => setView(v)}
                  className={cn('h-8 px-3 rounded-full text-[13px]', view === v ? 'bg-white font-bold shadow-sm' : 'text-stone-600 font-semibold')}
                >
                  {v === 'grid' ? 'Covers' : 'List'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={props.onPickForMe}
              disabled={!props.canPickForMe}
              className="h-9 px-3 rounded-[10px] bg-flagsoft text-flag text-[13px] font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" /> Pick something nostalgic
            </button>
          </div>

          <div>
            <span className="eyebrow">Starts with</span>
            <div className="flex flex-wrap gap-1 mt-1.5">
              {['All', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLetterFilter(l === 'All' || letterFilter === l ? 'All' : l)}
                  disabled={l !== 'All' && !availableLetters.has(l)}
                  className={cn(
                    'min-w-8 h-8 px-1.5 rounded-lg text-xs font-bold',
                    letterFilter === l ? 'bg-walnut text-paper'
                      : l === 'All' || availableLetters.has(l) ? 'text-gold hover:bg-goldsoft' : 'text-stone-300 cursor-default'
                  )}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          {allTags.length > 0 && (
            <div>
              <span className="eyebrow">Vibes</span>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {allTags.map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTagFilter(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t])}
                    className={cn(
                      'h-8 px-2.5 rounded-full text-xs font-semibold border',
                      tagFilter.includes(t) ? 'bg-goldsoft border-gold text-gold' : 'bg-white border-shelfline text-stone-600'
                    )}
                  >
                    {t}
                  </button>
                ))}
                {tagFilter.length > 0 && (
                  <button type="button" onClick={() => setTagFilter(() => [])} className="text-xs font-semibold text-stone-500 underline px-1">clear</button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className={cn(
        view === 'grid'
          ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3'
          : 'grid grid-cols-1 lg:grid-cols-2 gap-2.5'
      )}>
        {visibleItems.map(item => (
          <MediaCard key={item.id} item={item} view={view} airing={infoFor(item, airing)} onOpen={() => onOpen(item)} />
        ))}
      </div>

      {filteredItems.length > visibleItems.length && (
        <button type="button" onClick={props.onShowMore} className="h-11 rounded-[14px] border border-shelfline bg-white text-sm font-bold hover:bg-stone-100">
          Show more ({filteredItems.length - visibleItems.length} left)
        </button>
      )}

      {filteredItems.length === 0 && (
        <div className="text-center py-14 bg-white rounded-2xl border border-dashed border-stone-300 px-6">
          <h3 className="text-base font-bold">Nothing here yet</h3>
          <p className="text-sm text-stone-500">Try another shelf or filter, or add something new.</p>
        </div>
      )}
    </div>
  );
}
