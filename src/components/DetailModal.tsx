// The title page: a full screen on phones (a centered panel on desktop).
// Cover band on top, then your status and rating (tap to change — they go
// out to AniList / MAL), the series' own status, About, your notes, and
// "More like this".

import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ExternalLink, Pencil, RotateCcw, Star, Trash2, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { MediaItem, UserConfig, displayStatus, typeGroupOf, typeLabel } from '../types';
import { cn } from '../lib/utils';
import { AiringInfo, fetchTvSeriesSummary, seriesSummary } from '../lib/airing';
import { Recommendation, SeriesDetails, addRecommendation, fetchSeriesDetails, findInLibrary, isPreview, previewRec, recToPreview } from '../lib/details';
import { dismissPick, loadDismissed, pickKey } from '../lib/discover';
import { STATUS_ORDER, niceStatus, toneFor, updateItem } from '../lib/status';
import { getStoredToken } from '../lib/anilistPush';
import { isMalConnected } from '../lib/malPush';
import { Cover } from './ui';

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Tap to copy"
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
      className="text-left border-b border-dashed border-stone-300 hover:border-gold hover:text-gold transition-colors"
    >
      {copied ? <span className="text-st-completed">Copied!</span> : text}
    </button>
  );
}

export function DetailModal({
  item,
  airing,
  uid,
  library,
  onOpenItem,
  onClose,
  onEdit,
  onDelete,
}: {
  item: MediaItem;
  settings: UserConfig | null;
  airing?: AiringInfo; // the series' own publishing status
  uid: string;
  library: MediaItem[];
  onOpenItem: (item: MediaItem, replace?: boolean) => void;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const anilistUrl = item.externalIds?.anilistId
    ? `https://anilist.co/${item.mediaType === 'anime' ? 'anime' : 'manga'}/${item.externalIds.anilistId}`
    : null;
  const malUrl = item.externalIds?.malId
    ? `https://myanimelist.net/${item.mediaType === 'anime' ? 'anime' : 'manga'}/${item.externalIds.malId}`
    : null;
  const tmdbUrl = item.externalIds?.tmdbId
    ? `https://www.themoviedb.org/${item.mediaType === 'tv' ? 'tv' : 'movie'}/${item.externalIds.tmdbId}`
    : null;
  const goodreadsUrl = item.externalIds?.goodreadsId ? `https://www.goodreads.com/book/show/${item.externalIds.goodreadsId}` : null;
  const openLibraryUrl = item.externalIds?.openLibraryId ? `https://openlibrary.org/works/OL${item.externalIds.openLibraryId}W` : null;
  const googleBooksUrl = item.externalIds?.googleBooksId ? `https://books.google.com/books?id=${item.externalIds.googleBooksId}` : null;
  const links = ([
    ['AniList', anilistUrl], ['MyAnimeList', malUrl], ['TMDB', tmdbUrl],
    ['Goodreads', goodreadsUrl], ['Open Library', openLibraryUrl], ['Google Books', googleBooksUrl],
  ] as [string, string | null][]).filter((l): l is [string, string] => !!l[1]);

  // The series' real publishing status, kept apart from the user's own
  const [tvSeries, setTvSeries] = useState<{ line: string; detail: string | null } | null>(null);
  const tvId = item.mediaType === 'tv' ? item.externalIds?.tmdbId : undefined;
  useEffect(() => {
    setTvSeries(null);
    if (!tvId) return;
    let alive = true;
    fetchTvSeriesSummary(tvId).then(s => { if (alive) setTvSeries(s); });
    return () => { alive = false; };
  }, [tvId]);
  const series = tvId ? tvSeries : seriesSummary(item, airing);
  const seriesSource = tvId ? 'TMDB' : 'AniList';
  const seriesEnded = !tvId && (airing?.status === 'FINISHED' || airing?.status === 'CANCELLED');

  // Description, genres and "More like this" (AniList / TMDB)
  const [details, setDetails] = useState<SeriesDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [showFullDesc, setShowFullDesc] = useState(false);
  useEffect(() => {
    setDetails(null);
    setShowFullDesc(false);
    let alive = true;
    setLoadingDetails(true);
    fetchSeriesDetails(item, d => { if (alive) setDetails(d); }).then(d => {
      if (alive) { setDetails(d); setLoadingDetails(false); }
    });
    return () => { alive = false; };
  }, [item.id, item.externalIds?.anilistId, item.externalIds?.malId, item.externalIds?.tmdbId]);

  // Skip anything already completed, dropped or favorited; flag the rest
  // that are already on the list
  // "Not interested" — shared with Discover's "Not for me"
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissed());
  const notInterested = (rec: Recommendation) => {
    dismissPick(pickKey(rec));
    setDismissed(d => new Set(d).add(pickKey(rec)));
  };
  const recs = useMemo(() => {
    if (!details) return [];
    return details.recommendations
      .filter(rec => !dismissed.has(pickKey(rec)))
      .map(rec => ({ rec, onList: findInLibrary(rec, library) }))
      .filter(({ onList }) => !onList || (!onList.isFavorite && onList.status !== 'Completed' && onList.status !== 'Dropped'))
      .filter(({ onList }) => onList?.id !== item.id)
      .slice(0, 10);
  }, [details, library, item.id, dismissed]);
  const [adding, setAdding] = useState<Record<string, 'busy' | 'done' | 'error'>>({});
  const addRec = async (rec: Recommendation) => {
    const key = `${rec.source}-${rec.id}`;
    setAdding(a => ({ ...a, [key]: 'busy' }));
    try {
      await addRecommendation(uid, rec);
      setAdding(a => ({ ...a, [key]: 'done' }));
    } catch {
      setAdding(a => ({ ...a, [key]: 'error' }));
    }
  };

  // AniList / MAL only track manhwa, manga and anime — movies, TV and books stay in the app
  const group = typeGroupOf(item.mediaType);
  const syncable = group === 'comics' || group === 'anime';
  const synced = syncable ? [getStoredToken() ? 'AniList' : null, isMalConnected() ? 'MAL' : null].filter(Boolean).join(' + ') : '';

  // A recommendation opened before it's on the list: picking a status adds it
  const preview = isPreview(item);
  const [addingAs, setAddingAs] = useState<string | null>(null);
  const [addError, setAddError] = useState(false);
  const addPreviewAs = async (status: string) => {
    const rec = previewRec(item);
    if (!rec || addingAs) return;
    setAddingAs(status);
    setAddError(false);
    try {
      const id = await addRecommendation(uid, rec, status);
      onOpenItem({ ...item, id, status, statusChangedAt: Date.now() }, true);
    } catch {
      setAddError(true);
    } finally {
      setAddingAs(null);
    }
  };
  const kicker = [typeLabel(item.mediaType), item.year].filter(Boolean).join(' · ');

  // Scroll back to the top when hopping to another title from "More like this"
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  useEffect(() => { scroller?.scrollTo({ top: 0 }); }, [item.id, scroller]);

  return (
    <div className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-sm hidden sm:block"
      />
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.2 }}
        ref={setScroller}
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
        className="relative bg-paper w-full sm:max-w-lg sm:rounded-3xl sm:shadow-2xl overflow-y-auto sm:max-h-[92vh]"
      >
        {/* Cover band */}
        <div className="relative bg-walnut overflow-hidden">
          {item.coverUrl && (
            <img src={item.coverUrl} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover scale-150 blur-2xl saturate-150" />
          )}
          <div className="absolute inset-0 bg-black/20" />
          <div className="relative px-5 pt-5 pb-0 flex flex-col gap-4">
            <div className="flex justify-between">
              <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full bg-[#fff]/20 text-[#fff] flex items-center justify-center hover:bg-[#fff]/30">
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
              {!preview && <button type="button" onClick={onEdit} aria-label="Edit details" className="w-11 h-11 rounded-full bg-[#fff]/20 text-[#fff] flex items-center justify-center hover:bg-[#fff]/30">
                <Pencil className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>}
            </div>
            <div className="flex gap-4 items-end translate-y-7">
              <Cover
                src={item.coverUrl}
                title={item.title}
                mediaType={item.mediaType}
                className="w-28 h-40 rounded-[14px] border-[3px] border-[#fff] flex-shrink-0 shadow-[0_8px_20px_rgba(0,0,0,0.25)]"
              />
              <div className="flex flex-col gap-1.5 pb-[34px] text-[#fff] min-w-0">
                <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#fff]/80">{kicker}</span>
                <h1 className="m-0 text-[26px] font-extrabold leading-[1.15] break-words">{item.title}</h1>
                {item.author && <span className="text-sm text-[#fff]/85">by {item.author}</span>}
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 pt-11 pb-8 flex flex-col gap-3.5">
          {/* Not on the list yet: pick a status to add it */}
          {preview && (
            <div className="bg-white border border-shelfline rounded-[18px] p-3.5 flex flex-col gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="eyebrow">Not on your list yet</span>
                <span className="text-[13px] text-stone-500">Tap a status to add it.</span>
              </div>
              <div className="flex gap-2 flex-wrap">
                {STATUS_ORDER.map(s => (
                  <button
                    key={s}
                    type="button"
                    disabled={!!addingAs}
                    onClick={() => void addPreviewAs(s)}
                    className="h-[38px] px-3 rounded-[10px] text-[13px] border border-shelfline bg-white font-semibold hover:bg-stone-50 disabled:opacity-60"
                  >
                    {addingAs === s ? 'Adding…' : niceStatus(s, displayStatus('Reading', item.mediaType) === 'Watching')}
                  </button>
                ))}
              </div>
              {addError && <span className="text-[13px] text-st-dropped">Couldn't add it — check your connection and try again.</span>}
              {previewRec(item) && (
                dismissed.has(pickKey(previewRec(item)!)) ? (
                  <span className="text-[13px] font-semibold text-stone-500">Hidden — it won't be recommended again.</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => notInterested(previewRec(item)!)}
                    className="self-start h-9 text-[13px] font-semibold text-stone-500 hover:text-st-dropped"
                  >
                    Not interested — don't recommend this
                  </button>
                )
              )}
            </div>
          )}

          {/* Your status */}
          {!preview && <div className="bg-white border border-shelfline rounded-[18px] p-3.5 flex flex-col gap-3">
            <div className="flex justify-between items-center gap-2">
              <span className="eyebrow">Your status</span>
              {synced && <span className="text-xs text-stone-500">Synced to {synced}</span>}
            </div>
            <div className="flex gap-2 flex-wrap">
              {STATUS_ORDER.map(s => {
                const active = item.status === s;
                const tone = toneFor(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { if (!active) void updateItem(uid, item, { status: s }); }}
                    className={cn(
                      'h-[38px] px-3 rounded-[10px] text-[13px]',
                      active ? cn(tone.bg, 'text-paper font-bold') : 'border border-shelfline bg-white font-semibold hover:bg-stone-50'
                    )}
                  >
                    {niceStatus(s, displayStatus('Reading', item.mediaType) === 'Watching')}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-1 items-center">
              {[1, 2, 3, 4, 5].map(n => {
                const on = item.rating != null && n <= item.rating;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => void updateItem(uid, item, { rating: item.rating === n ? null : n })}
                    aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                    className="p-0.5"
                  >
                    <Star className={cn('w-[22px] h-[22px]', on ? 'fill-amber-400 text-amber-600' : 'text-stone-400')} strokeWidth={on ? 1.2 : 1.5} />
                  </button>
                );
              })}
              <span className="text-[13px] text-stone-500 ml-1.5">{item.rating ? 'Your rating' : 'Tap to rate'}</span>
            </div>
            <div className="flex gap-2 flex-wrap">
              {([
                ['isFavorite', 'Favorite', Star],
                ['wouldRevisit', 'Would revisit', RotateCcw],
                ['isExcited', 'Most excited for', Zap],
              ] as const).map(([key, label, Icon]) => {
                const on = !!item[key];
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => void updateItem(uid, item, { [key]: !on })}
                    className={cn(
                      'h-9 px-3 rounded-full text-xs flex items-center gap-1.5 border',
                      on ? 'bg-goldsoft border-gold text-gold font-bold' : 'bg-white border-shelfline text-stone-600 font-semibold'
                    )}
                  >
                    <Icon className={cn('w-3.5 h-3.5', on && key !== 'wouldRevisit' && 'fill-current')} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>}

          {/* The series' own status */}
          {series && (
            <div className={cn('rounded-[18px] p-3.5 flex gap-3 items-start', seriesEnded ? 'bg-flagsoft' : 'bg-white border border-shelfline')}>
              <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0', seriesEnded ? 'bg-white' : 'bg-goldsoft')}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={seriesEnded ? 'text-flag' : 'text-gold'}>
                  <path d="M4 22V4a1 1 0 0 1 1-1h11l-2 4 2 4H5" />
                </svg>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className={cn('text-xs font-bold uppercase tracking-[0.08em]', seriesEnded ? 'text-flag' : 'text-stone-500')}>The series on {seriesSource}</span>
                <span className={cn('text-base font-extrabold', seriesEnded ? 'text-flagdeep' : 'text-walnut')}>{series.line}</span>
                {series.detail && <span className={cn('text-[13px]', seriesEnded ? 'text-flag' : 'text-stone-500')}>{series.detail}</span>}
              </div>
            </div>
          )}

          {/* What the sites rate it */}
          {details?.ratings && details.ratings.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {details.ratings.map(r => (
                <a
                  key={r.site}
                  href={r.url}
                  target="_blank"
                  rel="noreferrer"
                  className="bg-white border border-shelfline rounded-[14px] px-3 py-2 flex flex-col min-w-[92px] hover:shadow-sm"
                >
                  <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-stone-500">{r.site}</span>
                  <span className="text-[17px] font-extrabold leading-tight">{r.value}</span>
                  {r.votes ? <span className="text-[11px] text-stone-500">{r.votes.toLocaleString()} ratings</span> : null}
                </a>
              ))}
            </div>
          )}

          {/* About */}
          {(details?.description || (details && details.genres.length > 0)) && (
            <div className="flex flex-col gap-2">
              <h2 className="m-0 text-[17px] font-extrabold">About</h2>
              {details?.description && (<>
                <p className={cn('m-0 text-sm leading-[1.55] text-stone-700 whitespace-pre-line', !showFullDesc && 'line-clamp-3')}>
                  {details.description}
                </p>
                {details.description.length > 180 && (
                  <button type="button" onClick={() => setShowFullDesc(v => !v)} className="self-start text-[13px] font-bold text-gold hover:underline">
                    {showFullDesc ? 'Show less' : 'Read more'}
                  </button>
                )}
              </>)}
              {details && details.genres.length > 0 && (
                <div className="flex gap-1.5 flex-wrap">
                  {details.genres.map(g => (
                    <span key={g} className="text-xs font-semibold bg-stone-200 text-stone-700 px-2.5 py-1 rounded-full">{g}</span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Notes & tags */}
          {!preview && <div className="flex flex-col gap-2">
            <h2 className="m-0 text-[17px] font-extrabold">Your notes &amp; tags</h2>
            <button
              type="button"
              onClick={onEdit}
              className="text-left bg-white border border-shelfline rounded-[14px] p-3 text-sm hover:shadow-sm flex flex-col gap-2"
            >
              {item.notes || item.tags.length > 0 ? (<>
                {item.notes && <span className="text-stone-700 whitespace-pre-line">{item.notes}</span>}
                {item.tags.length > 0 && (
                  <span className="flex gap-1.5 flex-wrap">
                    {item.tags.map(t => (
                      <span key={t} className="text-xs font-semibold bg-goldsoft text-gold px-2.5 py-1 rounded-full">{t}</span>
                    ))}
                  </span>
                )}
              </>) : (
                <span className="text-stone-500">Tap to add notes or vibe tags</span>
              )}
            </button>
          </div>}

          {/* More like this */}
          {item.mediaType !== 'book' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex justify-between items-baseline gap-2">
                <h2 className="m-0 text-[17px] font-extrabold">More like this</h2>
                <span className="text-xs text-stone-500 text-right">Tap × to hide one for good</span>
              </div>
              {loadingDetails && recs.length === 0 ? (
                <p className="text-sm text-stone-500 m-0">Finding recommendations…</p>
              ) : recs.length === 0 ? (
                <p className="text-sm text-stone-500 m-0">
                  {details
                    ? 'No new recommendations for this one — everything similar is already on your list, or fans haven\'t suggested any yet.'
                    : `Couldn't find this title on ${item.mediaType === 'tv' || item.mediaType === 'movie' ? 'TMDB' : 'AniList'} right now.`}
                </p>
              ) : (
                <div className="flex gap-2.5 overflow-x-auto -mx-5 px-5 pb-1 [scrollbar-width:none]">
                  {recs.map(({ rec, onList }) => {
                    const key = `${rec.source}-${rec.id}`;
                    const state = adding[key];
                    const planWord = rec.mediaType === 'anime' || rec.mediaType === 'tv' || rec.mediaType === 'movie' ? 'watch' : 'read';
                    const onPlan = onList?.status === 'Plan to Read';
                    return (
                      <div key={key} className="flex-shrink-0 w-[calc((100%-20px)/3)] min-w-[100px] flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenItem(onList || recToPreview(rec))}
                          className="relative block text-left"
                          title={rec.title}
                        >
                          <Cover src={rec.coverUrl} title={rec.title} mediaType={rec.mediaType} className="w-full h-[132px] rounded-xl" />
                          {!onList && (
                            <span
                              role="button"
                              tabIndex={0}
                              aria-label={`Not interested in ${rec.title}`}
                              title="Not interested"
                              onClick={e => { e.stopPropagation(); notInterested(rec); }}
                              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); notInterested(rec); } }}
                              className="absolute right-1 top-1 w-8 h-8 rounded-full bg-black/55 text-[#fff] flex items-center justify-center text-base leading-none"
                            >
                              ×
                            </span>
                          )}
                          {onList && (
                            <span className="absolute left-1.5 top-1.5 text-[11px] font-bold bg-white text-gold px-[7px] py-0.5 rounded-full">
                              {onPlan ? 'On your plan' : displayStatus(onList.status, onList.mediaType)}
                            </span>
                          )}
                        </button>
                        <span className="text-xs font-bold leading-[1.3] line-clamp-2">{rec.title}</span>
                        {!onList && (
                          state === 'done' ? (
                            <span className="text-[11px] font-bold text-st-completed">Added ✓</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addRec(rec)}
                              disabled={state === 'busy'}
                              className="self-start text-[11px] font-bold text-gold bg-goldsoft rounded-full px-2 py-1 disabled:opacity-50"
                            >
                              {state === 'busy' ? 'Adding…' : state === 'error' ? 'Retry' : `+ Plan to ${planWord}`}
                            </button>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Also known as + links */}
          {(item.alternativeTitles.length > 0 || links.length > 0) && (
            <div className="flex flex-col gap-2 pt-1">
              {item.alternativeTitles.length > 0 && (
                <p className="m-0 text-[13px] text-stone-600 leading-relaxed">
                  <span className="font-bold">Also known as: </span>
                  {item.alternativeTitles.map((alt, i) => (
                    <span key={i}>
                      <CopyText text={alt} />
                      {i < item.alternativeTitles.length - 1 && ' · '}
                    </span>
                  ))}
                </p>
              )}
              {links.length > 0 && (
                <div className="flex gap-3 flex-wrap">
                  {links.map(([label, url]) => (
                    <a key={label} href={url} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-gold flex items-center gap-1 hover:underline">
                      {label} <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {!preview && <button
            type="button"
            onClick={onDelete}
            className="self-start mt-2 h-11 flex items-center gap-1.5 text-sm font-semibold text-stone-500 hover:text-st-dropped"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Remove from your list
          </button>}
        </div>
      </motion.div>
    </div>
  );
}
