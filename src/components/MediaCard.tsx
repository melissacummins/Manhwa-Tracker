import { Star } from 'lucide-react';
import { MediaItem } from '../types';
import { AiringInfo } from '../lib/airing';
import { cn } from '../lib/utils';
import { Cover, RowCard, StatusPill, statusBorder } from './ui';

// Plain elements on purpose: with ~1,400 cards, per-card animation makes
// every keystroke re-animate the whole shelf, which crawls on phones.
export function MediaCard({
  item,
  view,
  airing,
  onOpen,
}: {
  item: MediaItem;
  view: 'list' | 'grid';
  airing?: AiringInfo; // the series' own publishing status (not the user's)
  onOpen: () => void;
}) {
  if (view === 'list') {
    return <RowCard item={item} airing={airing} onOpen={onOpen} />;
  }
  return (
    <button type="button" onClick={onOpen} className="text-left flex flex-col gap-1.5 min-w-0 group">
      <div className="relative">
        <Cover src={item.coverUrl} title={item.title} mediaType={item.mediaType} className={cn('w-full aspect-[2/3] rounded-xl group-hover:opacity-90 transition-opacity', statusBorder(item))} />
        <StatusPill item={item} className="absolute left-1.5 bottom-1.5 shadow-sm" />
        {item.isFavorite && (
          <span className="absolute right-1.5 top-1.5 bg-white/90 rounded-full p-1" title="Favorite">
            <Star className="w-3 h-3 text-amber-400 fill-amber-400" aria-label="Favorite" />
          </span>
        )}
      </div>
      <span className="text-xs font-bold leading-[1.3] line-clamp-2">{item.title}</span>
    </button>
  );
}
