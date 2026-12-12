import { X } from 'lucide-react';
import { MediaItem, TypeGroup, UserConfig, isWatchGroup, statusLabelFor, typeGroupOf } from '../types';
import { cn } from '../lib/utils';

// What the shelf holds, in the words of the active type tab
export function groupNoun(group: TypeGroup | 'All'): string {
  switch (group) {
    case 'comics': return 'manhwa';
    case 'books': return 'books';
    case 'anime': return 'anime';
    case 'movie': return 'movies';
    case 'tv': return 'TV shows';
    default: return 'titles';
  }
}

// The count tiles double as status filters: tap one to show only that
// status, tap it again (or the "All" tile) to clear.
export function StatsBar({
  items,
  settings,
  typeFilter,
  statusFilter,
  onStatusFilter,
}: {
  items: MediaItem[];
  settings: UserConfig | null;
  typeFilter: TypeGroup | 'All';
  statusFilter: string;
  onStatusFilter: (status: string) => void;
}) {
  const tile = (active: boolean) => cn(
    "glass-card p-4 text-center transition-all cursor-pointer hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
    active ? "ring-2 ring-gold shadow-md" : "hover:-translate-y-0.5"
  );
  return (
    <div className="mb-8">
      <div className="text-xs text-stone-400 font-semibold mb-2">Tap a shelf to filter</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
        <button
          type="button"
          onClick={() => onStatusFilter('All')}
          className={tile(statusFilter === 'All')}
          aria-pressed={statusFilter === 'All'}
        >
          <div className="text-2xl font-bold text-gold">{items.length}</div>
          <div className="text-xs text-stone-500 uppercase tracking-wider font-semibold">All {groupNoun(typeFilter)}</div>
        </button>
        {settings && Object.keys(settings.statusConfig).map(status => {
          const matching = items.filter(m => m.status === status);
          // On the All view, "Reading" spans two worlds — show the split
          const showSplit = typeFilter === 'All' && (status === 'Reading' || status === 'Plan to Read');
          const readCount = showSplit ? matching.filter(m => !isWatchGroup(typeGroupOf(m.mediaType))).length : 0;
          const watchCount = showSplit ? matching.length - readCount : 0;
          const active = statusFilter === status;
          return (
            <button
              type="button"
              key={status}
              onClick={() => onStatusFilter(active ? 'All' : status)}
              className={tile(active)}
              aria-pressed={active}
            >
              <div className="text-2xl font-bold" style={{ color: settings.statusConfig[status] }}>
                {matching.length}
              </div>
              <div className="text-xs text-stone-500 uppercase tracking-wider font-semibold">
                {statusLabelFor(status, typeFilter)}
              </div>
              {showSplit && matching.length > 0 && (
                <div className="text-[10px] text-stone-400 mt-0.5">
                  {status === 'Reading'
                    ? `${readCount} reading · ${watchCount} watching`
                    : `${readCount} to read · ${watchCount} to watch`}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// "12 manhwa · Reading" above the list while a shelf is selected
export function ShelfHeading({
  count,
  typeFilter,
  statusFilter,
  onClear,
}: {
  count: number;
  typeFilter: TypeGroup | 'All';
  statusFilter: string;
  onClear: () => void;
}) {
  if (statusFilter === 'All') return null;
  return (
    <div className="flex items-center gap-3 -mt-4 mb-5">
      <h2 className="font-serif text-lg font-semibold">
        {count} {groupNoun(typeFilter)} · {statusLabelFor(statusFilter, typeFilter)}
      </h2>
      <button
        type="button"
        onClick={onClear}
        className="flex items-center gap-1 text-xs font-bold text-stone-500 hover:text-stone-800 bg-white border border-stone-200 rounded-full px-2.5 py-1"
      >
        <X className="w-3 h-3" /> Show all
      </button>
    </div>
  );
}
