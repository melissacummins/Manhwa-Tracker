// Building blocks shared by the redesigned screens: covers, the row card,
// the "Finished" flag, round icon buttons and the section navigation.

import { ReactNode } from 'react';
import { BookOpen, ChevronLeft, Clapperboard, Compass, Home, Library, Plus, Settings, Tv } from 'lucide-react';
import { MediaItem, MediaType, displayStatus, typeLabel } from '../types';
import { AiringInfo, airingLabel } from '../lib/airing';
import { cn } from '../lib/utils';
import { niceStatus, toneFor } from '../lib/status';

export type SectionPage = 'continue' | 'shelves' | 'discover';

function TypeIcon({ mediaType, className }: { mediaType: MediaType; className?: string }) {
  if (mediaType === 'movie') return <Clapperboard className={className} />;
  if (mediaType === 'tv' || mediaType === 'anime') return <Tv className={className} />;
  return <BookOpen className={className} />;
}

export function Cover({ src, title, mediaType, className }: { src: string | null; title: string; mediaType?: MediaType; className: string }) {
  if (src) return <img src={src} alt={title} loading="lazy" className={cn(className, 'object-cover bg-stone-200')} />;
  return (
    <div className={cn(className, 'bg-stone-200 flex items-center justify-center')} aria-hidden="true">
      <TypeIcon mediaType={mediaType || 'manhwa'} className="w-6 h-6 text-stone-400" />
    </div>
  );
}

// Your own status on a cover: a colored border, plus a small label
export const statusBorder = (item: MediaItem) => cn('border-[3px]', toneFor(item.status).ring);
const watchesFor = (item: MediaItem) => displayStatus('Reading', item.mediaType) === 'Watching';
export function StatusPill({ item, className }: { item: MediaItem; className?: string }) {
  const tone = toneFor(item.status);
  return (
    <span className={cn('inline-block text-[11px] font-bold px-[7px] py-0.5 rounded-full whitespace-nowrap text-paper', tone.bg, className)}>
      {niceStatus(item.status, watchesFor(item))}
    </span>
  );
}

// Orange pill for a series that has ended (or another state worth flagging)
export function Flag({ children, tone = 'flag', className }: { children: ReactNode; tone?: 'flag' | 'done'; className?: string }) {
  return (
    <span className={cn(
      'inline-block text-xs font-bold px-2 py-[3px] rounded-full whitespace-nowrap',
      tone === 'done' ? 'bg-st-completedsoft text-st-completed' : 'bg-flagsoft text-flag',
      className,
    )}>
      {children}
    </span>
  );
}

// The series line under a title: "Finished · 64 ch" as a flag, anything else
// as plain text next to the type ("Manhwa · Ongoing on AniList")
export function SeriesLine({ item, airing }: { item: MediaItem; airing?: AiringInfo }) {
  const label = airingLabel(item, airing);
  const kind = typeLabel(item.mediaType);
  const ended = airing?.status === 'FINISHED' || airing?.status === 'CANCELLED';
  if (label && ended) {
    return (
      <div className="flex gap-1.5 items-center flex-wrap">
        <Flag>{label}</Flag>
        <span className="text-[13px] text-stone-500">{kind}</span>
      </div>
    );
  }
  const source = item.mediaType === 'tv' || item.mediaType === 'movie' ? '' : ' on AniList';
  return (
    <span className="text-[13px] text-stone-500">
      {kind}{label ? ` · ${label}${source}` : item.author ? ` · ${item.author}` : ''}
    </span>
  );
}

// Cover + title + series line, used on Now, search results and the hub
export function RowCard({ item, airing, onOpen, extra }: { item: MediaItem; airing?: AiringInfo; onOpen: () => void; extra?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full text-left bg-white border border-shelfline rounded-2xl p-2.5 flex gap-3 items-center hover:shadow-sm transition-shadow"
    >
      <Cover src={item.coverUrl} title={item.title} mediaType={item.mediaType} className={cn('w-[54px] h-[76px] rounded-lg flex-shrink-0', statusBorder(item))} />
      <div className="flex-1 min-w-0 flex flex-col gap-[5px]">
        <span className="text-[15px] font-bold leading-snug line-clamp-2">{item.title}</span>
        <div className="flex gap-1.5 items-center flex-wrap">
          <StatusPill item={item} />
          <span className="text-[13px] text-stone-500">{typeLabel(item.mediaType)}{item.author ? ` · ${item.author}` : ''}</span>
        </div>
        {extra}
      </div>
    </button>
  );
}

export function RoundButton({ label, onClick, children, className }: { label: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn('w-11 h-11 rounded-full bg-white border border-shelfline flex items-center justify-center text-walnut flex-shrink-0 hover:bg-stone-100 transition-colors', className)}
    >
      {children}
    </button>
  );
}

export function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-11 px-4 rounded-full bg-gold text-onaccent text-[15px] font-bold flex items-center gap-1.5 flex-shrink-0 hover:opacity-90 transition-opacity"
    >
      <Plus className="w-[18px] h-[18px]" strokeWidth={2.5} aria-hidden="true" />
      Add
    </button>
  );
}

export function BackButton({ onClick, label = 'Back to hub' }: { onClick: () => void; label?: string }) {
  return (
    <RoundButton label={label} onClick={onClick}>
      <ChevronLeft className="w-5 h-5" aria-hidden="true" />
    </RoundButton>
  );
}

const NAV: { page: SectionPage; label: string; Icon: typeof Home }[] = [
  { page: 'continue', label: 'Now', Icon: Home },
  { page: 'shelves', label: 'Shelves', Icon: Library },
  { page: 'discover', label: 'Discover', Icon: Compass },
];

// Phone: the bottom bar from the mockups
export function BottomNav({ active, onNavigate }: { active: SectionPage; onNavigate: (p: SectionPage) => void }) {
  return (
    <nav
      aria-label="Reading and Watching sections"
      className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white border-t border-shelfline flex justify-around items-center h-[68px] pb-[env(safe-area-inset-bottom)] box-content"
    >
      {NAV.map(({ page, label, Icon }) => (
        <button
          key={page}
          type="button"
          onClick={() => onNavigate(page)}
          aria-current={active === page ? 'page' : undefined}
          className={cn(
            'flex flex-col items-center gap-[3px] min-w-16 min-h-11 justify-center text-xs',
            active === page ? 'text-gold font-bold' : 'text-stone-600 font-semibold'
          )}
        >
          <Icon className="w-[22px] h-[22px]" aria-hidden="true" />
          {label}
        </button>
      ))}
    </nav>
  );
}

// Desktop: the same three places as a slim top bar, with the way home
export function DesktopNav({
  active,
  onNavigate,
  onHub,
  onAdd,
  onSettings,
}: {
  active: SectionPage;
  onNavigate: (p: SectionPage) => void;
  onHub: () => void;
  onAdd: () => void;
  onSettings: () => void;
}) {
  return (
    <header className="hidden lg:block bg-white border-b border-shelfline sticky top-0 z-30">
      <div className="max-w-6xl mx-auto px-8 h-16 flex items-center gap-6">
        <button type="button" onClick={onHub} className="flex items-center gap-2 text-sm font-bold text-stone-600 hover:text-walnut">
          <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Life Hub
        </button>
        <span className="h-6 w-px bg-shelfline" />
        <span className="font-extrabold text-lg">Reading &amp; Watching</span>
        <nav className="flex items-center gap-1 ml-4" aria-label="Reading and Watching sections">
          {NAV.map(({ page, label, Icon }) => (
            <button
              key={page}
              type="button"
              onClick={() => onNavigate(page)}
              aria-current={active === page ? 'page' : undefined}
              className={cn(
                'h-10 px-3.5 rounded-full text-sm flex items-center gap-2',
                active === page ? 'bg-goldsoft text-gold font-bold' : 'text-stone-600 font-semibold hover:bg-stone-100'
              )}
            >
              <Icon className="w-4 h-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <AddButton onClick={onAdd} />
          <RoundButton label="Settings" onClick={onSettings}>
            <Settings className="w-5 h-5" aria-hidden="true" />
          </RoundButton>
        </div>
      </div>
    </header>
  );
}
