import { MediaItem, TypeGroup, statusLabelFor } from '../types';
import { STATUS_ORDER, toneFor } from '../lib/status';
import { cn } from '../lib/utils';

// What the shelf holds, in the words of the active type chip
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

function shelfLabel(status: string, group: TypeGroup | 'All'): string {
  const label = statusLabelFor(status, group);
  // Sentence case to match the tiles ("Plan to read", "On hold")
  return label.charAt(0) + label.slice(1).toLowerCase();
}

// The count tiles double as status filters: tap one to show only that
// status, tap it again (or the "All" tile) to clear.
export function StatsBar({
  items,
  typeFilter,
  statusFilter,
  onStatusFilter,
}: {
  items: MediaItem[];
  typeFilter: TypeGroup | 'All';
  statusFilter: string;
  onStatusFilter: (status: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const m of items) counts.set(m.status, (counts.get(m.status) || 0) + 1);
  const extra = [...counts.keys()].filter(s => !STATUS_ORDER.includes(s));
  const statuses = [...STATUS_ORDER, ...extra];

  return (
    <div className="flex flex-col gap-2">
      <span className="eyebrow">Tap a shelf to filter</span>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        <Tile
          count={items.length}
          label={`All ${groupNoun(typeFilter)}`}
          active={statusFilter === 'All'}
          onClick={() => onStatusFilter('All')}
        />
        {statuses.map(status => {
          const active = statusFilter === status;
          return (
            <Tile
              key={status}
              status={status}
              count={counts.get(status) || 0}
              label={shelfLabel(status, typeFilter)}
              active={active}
              onClick={() => onStatusFilter(active ? 'All' : status)}
            />
          );
        })}
      </div>
    </div>
  );
}

function Tile({ status, count, label, active, onClick }: { status?: string; count: number; label: string; active: boolean; onClick: () => void }) {
  const tone = status ? toneFor(status) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-16 rounded-[14px] flex flex-col items-start justify-center px-3 gap-0.5 text-left transition-colors',
        active
          ? cn('border-2', tone ? cn(tone.ring, tone.soft) : 'border-gold bg-goldsoft')
          : 'border border-shelfline bg-white hover:bg-stone-50'
      )}
    >
      <span className={cn('text-xl font-extrabold leading-none', tone ? tone.text : active ? 'text-gold' : 'text-walnut')}>{count}</span>
      <span className={cn('text-xs leading-tight truncate max-w-full', active ? cn('font-bold', tone ? tone.text : 'text-gold') : 'font-semibold text-stone-600')}>
        {label}
      </span>
    </button>
  );
}
