// The Life Hub front door: one tile per section. Reading & Watching is the
// first, then Recipes & Meals; Gift ideas and Medicines mark where future sections will go.

import { useMemo, useState } from 'react';
import { BookOpenText, CookingPot, Gift, Pill, Plus, Search, Settings, XCircle } from 'lucide-react';
import { MediaItem, UserConfig, normalizeTitle, typeGroupOf } from '../types';
import { AiringInfo, infoFor } from '../lib/airing';
import { MealsData, ago, checkInDue, dateStr, lastHad, mealName } from '../lib/meals';
import { cn } from '../lib/utils';
import { RecipePhoto } from './MealSheets';
import { Cover, RoundButton, RowCard, statusBorder } from './ui';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function syncedLabel(ms?: number): string | null {
  if (!ms) return null;
  const mins = Math.floor((Date.now() - ms) / 60000);
  if (mins < 60) return mins <= 1 ? 'Synced just now' : `Synced ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Synced ${days}d ago`;
}

const updatedMs = (m: MediaItem) => m.updatedAt?.toMillis?.() ?? 0;

export function HubHome({
  items,
  settings,
  airing,
  meals,
  onOpenMeals,
  onOpenSection,
  onOpenItem,
  onSettings,
}: {
  items: MediaItem[];
  settings: UserConfig | null;
  airing: Record<string, AiringInfo>;
  meals: MealsData | null; // null until loaded
  onOpenMeals: (recipeId?: string) => void;
  onOpenSection: () => void;
  onOpenItem: (item: MediaItem) => void;
  onSettings: () => void;
}) {
  const [query, setQuery] = useState('');

  const inProgress = useMemo(() => items.filter(m => m.status === 'Reading'), [items]);
  const reading = inProgress.filter(m => ['comics', 'books'].includes(typeGroupOf(m.mediaType))).length;
  const watching = inProgress.length - reading;
  // Titles you're still on whose series has ended — worth catching up on
  const nowFinished = inProgress.filter(m => infoFor(m, airing)?.status === 'FINISHED').length;
  const recent = useMemo(() => [...inProgress].sort((a, b) => updatedMs(b) - updatedMs(a)).slice(0, 3), [inProgress]);

  const results = useMemo(() => {
    const q = normalizeTitle(query);
    if (!q) return [];
    return items
      .filter(m => [m.title, ...m.alternativeTitles, m.author || ''].some(n => normalizeTitle(n).includes(q)))
      .slice(0, 8);
  }, [items, query]);

  const recipeResults = useMemo(() => {
    const q = normalizeTitle(query);
    return q ? Object.values(meals?.recipes ?? {}).filter(r => normalizeTitle(r.name).includes(q)).slice(0, 4) : [];
  }, [meals, query]);

  const today = dateStr(new Date());
  const planned = meals?.plan[today];
  const plannedRecipe = planned && !planned.had ? meals?.recipes[planned.recipeId] : undefined;
  // Something you've had before, but not for the longest time
  const forgotten = Object.values(meals?.recipes ?? {})
    .map(r => ({ name: r.name, last: lastHad(r) }))
    .filter(r => r.last !== null)
    .sort((a, b) => a.last!.localeCompare(b.last!))[0];

  const synced = syncedLabel(settings?.lastMalSync);

  return (
    <div className="max-w-xl mx-auto px-5 pt-7 pb-10 flex flex-col gap-5">
      <div className="flex justify-between items-center">
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] text-stone-500 font-medium">{greeting()}</span>
          <h1 className="m-0 text-[30px] font-extrabold tracking-[-0.02em]">Life Hub</h1>
        </div>
        <RoundButton label="Settings and themes" onClick={onSettings}>
          <Settings className="w-5 h-5" aria-hidden="true" />
        </RoundButton>
      </div>

      <label className="flex items-center gap-2.5 bg-white border border-shelfline rounded-[14px] px-3.5 h-12 focus-within:border-gold">
        <Search className="w-[18px] h-[18px] text-stone-500" aria-hidden="true" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search everything in the hub"
          aria-label="Search everything in the hub"
          className="border-0 outline-none bg-transparent text-[15px] flex-1 min-w-0 placeholder:text-stone-500"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="text-stone-400 hover:text-stone-600">
            <XCircle className="w-5 h-5" />
          </button>
        )}
      </label>

      {query.trim() ? (
        <div className="flex flex-col gap-2.5">
          {recipeResults.map(r => (
            <button key={r.id} type="button" onClick={() => onOpenMeals(r.id)} className="w-full text-left bg-white border border-shelfline rounded-2xl p-2.5 flex gap-3 items-center hover:shadow-sm transition-shadow">
              <RecipePhoto src={r.photoUrl} className="w-[54px] h-[54px] rounded-lg flex-shrink-0" />
              <span><span className="block text-[15px] font-bold">{r.name}</span><span className="text-[13px] text-stone-500">Recipe · {ago(lastHad(r), today)}</span></span>
            </button>
          ))}
          {results.length === 0 ? recipeResults.length === 0 && (
            <p className="text-sm text-stone-500 text-center py-6">Nothing in the hub matches “{query.trim()}”.</p>
          ) : results.map(m => (
            <RowCard key={m.id} item={m} airing={infoFor(m, airing)} onOpen={() => onOpenItem(m)} />
          ))}
        </div>
      ) : (<>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenSection}
            className="col-span-2 text-left bg-gold text-onaccent rounded-[20px] p-[18px] flex flex-col gap-3.5 hover:opacity-95 transition-opacity"
          >
            <div className="flex justify-between items-start w-full">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
                <BookOpenText className="w-[22px] h-[22px]" aria-hidden="true" />
              </div>
              {synced && <span className="text-xs font-semibold bg-white/20 px-2.5 py-1 rounded-full">{synced}</span>}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xl font-extrabold">Reading &amp; Watching</span>
              <span className="text-sm opacity-85">Manhwa, anime, books, movies and TV</span>
            </div>
            <div className="flex gap-2 flex-wrap">
              <span className="text-[13px] font-semibold bg-white text-gold px-3 py-1.5 rounded-full">{reading} reading</span>
              <span className="text-[13px] font-semibold bg-white text-gold px-3 py-1.5 rounded-full">{watching} watching</span>
              {nowFinished > 0 && (
                <span className="text-[13px] font-semibold bg-flagsoft text-flag px-3 py-1.5 rounded-full">{nowFinished} now finished</span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenMeals()}
            className="col-span-2 text-left bg-white border border-shelfline rounded-[20px] p-[18px] flex flex-col gap-3.5 hover:shadow-sm transition-shadow"
          >
            <div className="flex justify-between items-start w-full">
              <div className="w-11 h-11 rounded-xl bg-flagsoft flex items-center justify-center">
                <CookingPot className="w-[22px] h-[22px] text-flag" aria-hidden="true" />
              </div>
              {meals && checkInDue(meals, today) && (
                <span className="text-xs font-semibold bg-flagsoft text-flag px-2.5 py-1 rounded-full">What did you use this week?</span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xl font-extrabold">Recipes &amp; Meals</span>
              <span className="text-sm text-stone-500">
                {plannedRecipe && planned ? `Tonight: ${mealName(plannedRecipe, planned.picks)}`
                  : forgotten ? `${forgotten.name} was ${ago(forgotten.last, today).toLowerCase()}`
                    : 'What to make, and when you last had it'}
              </span>
            </div>
          </button>

          <div className="bg-white border border-shelfline rounded-[20px] p-4 flex flex-col gap-2.5 min-h-[132px]">
            <div className="w-10 h-10 rounded-xl bg-flagsoft flex items-center justify-center">
              <Gift className="w-5 h-5 text-flag" aria-hidden="true" />
            </div>
            <span className="text-base font-bold">Gift ideas</span>
            <span className="text-xs font-semibold text-stone-500">Coming later</span>
          </div>

          <div className="bg-white border border-shelfline rounded-[20px] p-4 flex flex-col gap-2.5 min-h-[132px]">
            <div className="w-10 h-10 rounded-xl bg-st-completedsoft flex items-center justify-center">
              <Pill className="w-5 h-5 text-st-completed" aria-hidden="true" />
            </div>
            <span className="text-base font-bold">Medicines</span>
            <span className="text-xs font-semibold text-stone-500">Coming later</span>
          </div>

          <div
            aria-disabled="true"
            className="col-span-2 h-14 rounded-[20px] border-[1.5px] border-dashed border-stone-300 text-stone-500 text-[15px] font-semibold flex items-center justify-center gap-2"
          >
            <Plus className="w-[18px] h-[18px]" aria-hidden="true" />
            Add a section
            <span className="text-xs font-semibold text-stone-400">· coming later</span>
          </div>
        </div>

        {recent.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <div className="flex justify-between items-baseline">
              <h2 className="m-0 text-[17px] font-extrabold">Pick up where you left off</h2>
              <button type="button" onClick={onOpenSection} className="text-[13px] font-semibold text-gold hover:underline">See all</button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {recent.map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenItem(m)}
                  className="text-left bg-white border border-shelfline rounded-[14px] p-2 flex flex-col gap-1.5 hover:shadow-sm transition-shadow"
                >
                  <Cover src={m.coverUrl} title={m.title} mediaType={m.mediaType} className={cn('w-full h-[92px] rounded-[9px]', statusBorder(m))} />
                  <span className="text-xs font-bold leading-tight line-clamp-2">{m.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </>)}
    </div>
  );
}
