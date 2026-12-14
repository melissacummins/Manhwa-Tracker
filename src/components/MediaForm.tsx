import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Image as ImageIcon, RefreshCw, RotateCcw, Search, Star, X, XCircle, Zap } from 'lucide-react';
import {
  collection,
  db,
  doc,
  handleFirestoreError,
  OperationType,
  serverTimestamp,
  setDoc,
  updateDoc,
  User,
} from '../firebase';
import { searchMetadata, MetadataError, MetadataResult } from '../lib/metadata';
import { pushOneToAniList } from '../lib/anilistPush';
import { pushOneToMal } from '../lib/malPush';
import { cn } from '../lib/utils';
import { MediaItem, MediaType, TYPE_GROUPS, typeGroupOf, displayStatus, typeLabel, UserConfig, normalizeTitle } from '../types';
import { toneFor } from '../lib/status';
import { Cover } from './ui';

export function MediaForm({
  user,
  existingItems,
  allTags,
  settings,
  editingItem,
  onClose,
}: {
  user: User;
  existingItems: MediaItem[];
  allTags: string[];
  settings: UserConfig | null;
  editingItem: MediaItem | null;
  onClose: () => void;
}) {
  const [mediaType, setMediaType] = useState<MediaType>(editingItem?.mediaType || 'manhwa');
  const [title, setTitle] = useState(editingItem?.title || '');
  const [author, setAuthor] = useState(editingItem?.author || '');
  const [altTitles, setAltTitles] = useState<string[]>(editingItem?.alternativeTitles || []);
  const [coverUrl, setCoverUrl] = useState<string | null>(editingItem?.coverUrl || null);
  const [year, setYear] = useState<number | null>(editingItem?.year ?? null);
  const [externalIds, setExternalIds] = useState<MediaItem['externalIds']>(editingItem?.externalIds || {});
  const [status, setStatus] = useState(editingItem?.status || 'Plan to Read');
  const [isFavorite, setIsFavorite] = useState(editingItem?.isFavorite || false);
  const [wouldRevisit, setWouldRevisit] = useState(editingItem?.wouldRevisit || false);
  const [isExcited, setIsExcited] = useState(editingItem?.isExcited || false);
  const [rating, setRating] = useState<number | null>(editingItem?.rating ?? null);
  const [tags, setTags] = useState<string[]>(editingItem?.tags || []);
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState(editingItem?.notes || '');
  const [duplicateFound, setDuplicateFound] = useState<MediaItem | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const tagSuggestions = useMemo(() => {
    const q = tagInput.trim().toLowerCase();
    return allTags
      .filter(t => !tags.includes(t) && (!q || t.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [allTags, tags, tagInput]);

  const addTag = (raw: string) => {
    const val = raw.trim().toLowerCase().replace(/\s+/g, '-');
    if (val && !tags.includes(val) && tags.length < 20) {
      setTags([...tags, val]);
    }
    setTagInput('');
  };

  // Adding uses the quick sheet (type, search, pick, status, done); editing
  // and "More details" show every field
  const quick = !editingItem;
  const [moreDetails, setMoreDetails] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<MetadataResult[] | null>(null);

  // Duplicate Check — compares both directions: the new entry's title AND
  // alt titles against every existing entry's title and alt titles, within
  // the same type group only (a novel and its manhwa adaptation share a
  // title without being duplicates). Skipped from the moment Add is pressed:
  // Firestore echoes the new doc into existingItems right away (before the
  // save promise resolves), and the form would flag itself as a duplicate
  // while the modal is closing.
  useEffect(() => {
    if (!title || saving || saved) {
      setDuplicateFound(null);
      return;
    }
    const ourNames = new Set([title, ...altTitles].map(normalizeTitle).filter(Boolean));
    const found = existingItems.find(m =>
      m.id !== editingItem?.id &&
      typeGroupOf(m.mediaType) === typeGroupOf(mediaType) &&
      [m.title, ...m.alternativeTitles].some(n => ourNames.has(normalizeTitle(n)))
    );
    setDuplicateFound(found || null);
  }, [title, altTitles, mediaType, existingItems, editingItem, saving, saved]);

  const handleSearch = () => runSearch(title);
  const runSearch = async (q: string) => {
    if (!q.trim()) return;
    setSearching(true);
    setSearchError(null);
    setResults(null);
    try {
      const found = await searchMetadata(q, mediaType);
      setResults(found);
      if (found.length === 0) setSearchError('No matches found — you can still add it manually.');
    } catch (err) {
      setSearchError(err instanceof MetadataError ? err.message : 'Search unavailable — add manually.');
    } finally {
      setSearching(false);
    }
  };

  // Quick add searches as you type (after a short pause)
  useEffect(() => {
    if (!quick) return;
    const q = query.trim();
    if (q.length < 2) { setResults(null); setSearchError(null); return; }
    const t = setTimeout(() => { void runSearch(q); }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, typeGroupOf(mediaType), quick]);

  // Which search results are already in the library — shown on the result
  // itself, so there's no surprise "duplicate" after picking one
  const onListFor = (r: MetadataResult): MediaItem | undefined => {
    const id = r.externalId;
    const group = typeGroupOf(r.suggestedMediaType);
    const names = new Set([r.title, ...r.alternativeTitles].map(normalizeTitle).filter(Boolean));
    return existingItems.find(m =>
      m.id !== editingItem?.id && (
        (r.source === 'anilist' && m.externalIds?.anilistId === id && typeGroupOf(m.mediaType) === group) ||
        (r.source === 'mal' && m.externalIds?.malId === id && typeGroupOf(m.mediaType) === group) ||
        (r.source === 'tmdb' && m.externalIds?.tmdbId === id && m.mediaType === r.suggestedMediaType) ||
        (r.source === 'googlebooks' && m.externalIds?.googleBooksId === id) ||
        (r.source === 'openlibrary' && m.externalIds?.openLibraryId === id) ||
        (typeGroupOf(m.mediaType) === group && [m.title, ...m.alternativeTitles].some(n => names.has(normalizeTitle(n))))
      )
    );
  };

  // Switching between manhwa / anime / movie / etc. means a different work on
  // the list sites — drop the site links (and a picked result) so an anime
  // never keeps the manhwa's AniList/MAL link, or the other way round
  const switchGroup = (next: MediaType) => {
    setMediaType(next);
    setExternalIds(ids => {
      const { anilistId: _a, malId: _m, tmdbId: _t, ...rest } = ids;
      return rest;
    });
    if (quick && selectedKey) {
      setSelectedKey(null);
      setTitle(query);
      setAltTitles([]); setCoverUrl(null); setYear(null); setAuthor('');
    }
  };

  const applyResult = (r: MetadataResult) => {
    setTitle(r.title);
    setAltTitles(Array.from(new Set([...r.alternativeTitles])));
    setCoverUrl(r.coverUrl);
    setYear(r.year);
    setAuthor(r.author || '');
    setExternalIds(
      r.source === 'anilist' ? { anilistId: r.externalId as number }
      : r.source === 'mal' ? { malId: r.externalId as number }
      : r.source === 'openlibrary' ? { openLibraryId: r.externalId as number }
      : r.source === 'googlebooks' ? { googleBooksId: r.externalId as string }
      : { tmdbId: r.externalId as number }
    );
    if (r.source === 'anilist' || r.source === 'mal') {
      if (mediaType !== 'anime' && mediaType !== 'webtoon') setMediaType(r.suggestedMediaType);
    }
    if (quick) setSelectedKey(`${r.source}-${r.externalId}`);
    else setResults(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !user || saving) return;
    // Set before writing — see the duplicate check above
    setSaving(true);
    setDuplicateFound(null);

    const statusChanged = !editingItem || editingItem.status !== status;
    const data = {
      mediaType,
      title,
      author: author.trim() || null,
      alternativeTitles: altTitles,
      coverUrl,
      year,
      externalIds,
      status,
      isFavorite,
      wouldRevisit,
      isExcited,
      rating,
      tags,
      notes,
      // Marks an in-app status edit so the daily list sync won't overwrite
      // it with an older status from MyAnimeList/AniList
      ...(statusChanged ? { statusChangedAt: Date.now() } : {}),
      updatedAt: serverTimestamp(),
    };

    try {
      const mediaCollection = collection(db, 'users', user.uid, 'media');
      let itemId: string;
      if (editingItem) {
        itemId = editingItem.id;
        await updateDoc(doc(mediaCollection, editingItem.id), data);
      } else {
        const newDocRef = doc(mediaCollection);
        itemId = newDocRef.id;
        await setDoc(newDocRef, { ...data, createdAt: serverTimestamp() });
      }
      // Send the status/rating out to connected list sites right away when
      // they changed (background — the daily push retries anything that fails)
      const listChanged = !editingItem || statusChanged || editingItem.rating !== rating;
      if (listChanged) {
        const pushed = { ...(editingItem || {}), ...data, id: itemId } as unknown as MediaItem;
        void pushOneToAniList(pushed).then(() => pushOneToMal(pushed));
      }
      setSaved(true);
      onClose();
    } catch (err) {
      setSaving(false);
      handleFirestoreError(err, editingItem ? OperationType.UPDATE : OperationType.CREATE, 'users/media');
    }
  };

  const group = typeGroupOf(mediaType);
  const watchKind = group === 'anime' || group === 'movie' || group === 'tv';
  const QUICK_STATUSES = ['Plan to Read', 'Reading', 'Completed'];
  const selected = results?.find(r => `${r.source}-${r.externalId}` === selectedKey) || null;

  if (quick && !moreDetails) {
    return (
      <form onSubmit={handleSubmit} className="flex flex-col h-full max-h-[92vh] sm:max-h-[90vh]">
        <div className="px-5 pt-2.5 pb-3 flex flex-col gap-4">
          <div className="w-10 h-[5px] rounded-full bg-stone-300 self-center sm:hidden" aria-hidden="true" />
          <div className="flex justify-between items-center">
            <h2 className="m-0 text-[22px] font-extrabold">Add to your list</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full bg-paper flex items-center justify-center hover:bg-stone-200">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex gap-2 flex-wrap" role="radiogroup" aria-label="Type">
            {(['comics', 'anime', 'books', 'movie', 'tv'] as const).map(v => TYPE_GROUPS.find(t => t.value === v)!).map(t => {
              const on = group === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => { if (!on) switchGroup(t.defaultType); }}
                  className={on ? 'chip-on !h-9 !text-[13px]' : 'chip !h-9 !text-[13px]'}
                >
                  {t.value === 'tv' ? 'TV' : t.label}
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2.5 bg-paper border-2 border-gold rounded-[14px] px-3.5 h-[50px]">
            {searching
              ? <RefreshCw className="w-[18px] h-[18px] text-gold animate-spin" aria-hidden="true" />
              : <Search className="w-[18px] h-[18px] text-gold" aria-hidden="true" />}
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedKey(null);
                // Typed title is the fallback when nothing is picked
                setTitle(e.target.value);
                setAltTitles([]); setCoverUrl(null); setYear(null); setAuthor(''); setExternalIds({});
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runSearch(query); } }}
              placeholder={`Search for a ${group === 'comics' ? 'manhwa' : group === 'books' ? 'book' : group === 'movie' ? 'movie' : group === 'tv' ? 'TV show' : 'anime'}`}
              aria-label="Title"
              className="border-0 outline-none bg-transparent text-base flex-1 min-w-0 placeholder:text-stone-500"
            />
            {query && (
              <button type="button" onClick={() => { setQuery(''); setTitle(''); setSelectedKey(null); setResults(null); }} aria-label="Clear" className="text-stone-400 hover:text-stone-600">
                <XCircle className="w-5 h-5" />
              </button>
            )}
          </label>
        </div>

        <div className="px-5 pb-4 flex flex-col gap-4 overflow-y-auto flex-1">
          {results && results.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="eyebrow">
                Results from {results[0].source === 'anilist' ? 'AniList' : results[0].source === 'mal' ? 'MyAnimeList' : results[0].source === 'tmdb' ? 'TMDB' : results[0].source === 'googlebooks' ? 'Google Books' : 'Open Library'}
              </span>
              {results.slice(0, 8).filter(r => !selectedKey || `${r.source}-${r.externalId}` === selectedKey).map(r => {
                const key = `${r.source}-${r.externalId}`;
                const on = selectedKey === key;
                const onList = onListFor(r);
                const meta = [typeLabel(r.suggestedMediaType), r.author, r.year, r.seriesStatus].filter(Boolean).join(' · ');
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyResult(r)}
                    aria-pressed={on}
                    className={cn(
                      'text-left rounded-2xl p-2.5 flex gap-3 items-center',
                      on ? 'bg-goldsoft border-2 border-gold' : 'bg-white border border-shelfline hover:bg-stone-50'
                    )}
                  >
                    <Cover src={r.coverUrl} title={r.title} mediaType={r.suggestedMediaType} className="w-[54px] h-[76px] rounded-lg flex-shrink-0" />
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <span className="text-[15px] font-bold leading-snug line-clamp-2">{r.title}</span>
                      <span className="text-[13px] text-stone-600 line-clamp-1">{meta}</span>
                      {onList && (
                        <span className="self-start text-[11px] font-bold text-gold bg-white border border-shelfline rounded-full px-2 py-0.5">
                          On your list · {displayStatus(onList.status, onList.mediaType)}
                        </span>
                      )}
                    </div>
                    {on && <Check className="w-[22px] h-[22px] text-gold flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />}
                  </button>
                );
              })}
              {selectedKey && results.length > 1 && (
                <button type="button" onClick={() => {
                  setSelectedKey(null);
                  setTitle(query); setAltTitles([]); setCoverUrl(null); setYear(null); setAuthor(''); setExternalIds({});
                }} className="self-start text-[13px] font-bold text-gold h-9">
                  Pick a different one
                </button>
              )}
            </div>
          )}
          {searchError && <p className="m-0 text-sm text-stone-500">{searchError}</p>}

          {title.trim() && (
            duplicateFound ? (
              <div className="flex gap-2.5 items-center bg-flagsoft rounded-[14px] px-3 py-2.5">
                <AlertCircle className="w-[18px] h-[18px] text-flag flex-shrink-0" aria-hidden="true" />
                <span className="text-[13px] text-flag font-semibold">
                  Already on your list: {duplicateFound.title} ({displayStatus(duplicateFound.status, duplicateFound.mediaType)})
                </span>
              </div>
            ) : (selected || (results && !searching)) ? (
              <div className="flex gap-2.5 items-center bg-flagsoft rounded-[14px] px-3 py-2.5">
                <AlertCircle className="w-[18px] h-[18px] text-flag flex-shrink-0" aria-hidden="true" />
                <span className="text-[13px] text-flag font-semibold">
                  {selected ? 'Not on your list yet' : 'Pick a result, or add it as typed'}
                </span>
              </div>
            ) : null
          )}

          <div className="flex flex-col gap-2">
            <span className="eyebrow">Status</span>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Status">
              {QUICK_STATUSES.map(st => {
                const on = status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setStatus(st)}
                    className={cn(
                      'h-11 rounded-xl text-[13px]',
                      on ? cn(toneFor(st).bg, 'text-paper font-bold') : 'border border-shelfline bg-white font-semibold'
                    )}
                  >
                    {st === 'Plan to Read' ? (watchKind ? 'Plan to watch' : 'Plan to read') : displayStatus(st, mediaType)}
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-stone-500">Rating, tags and notes can be added later from the title page.</span>
            <button type="button" onClick={() => setMoreDetails(true)} className="self-start text-[13px] font-bold text-gold flex items-center gap-1 h-9">
              More details <ChevronDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="px-5 pt-2 pb-5 sm:pb-5 pb-[max(20px,env(safe-area-inset-bottom))]">
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="w-full h-[54px] rounded-2xl bg-gold text-onaccent text-base font-extrabold disabled:opacity-50 truncate px-4"
          >
            {title.trim()
              ? `Add as ${status === 'Plan to Read' ? (watchKind ? 'Plan to watch' : 'Plan to read') : displayStatus(status, mediaType)}`
              : 'Add to your list'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col h-full max-h-[92vh] sm:max-h-[90vh]">
      <div className="px-5 pt-2.5 pb-4 border-b border-shelfline flex flex-col gap-3">
        <div className="w-10 h-[5px] rounded-full bg-stone-300 self-center sm:hidden" aria-hidden="true" />
        <div className="flex justify-between items-center">
          <h2 className="m-0 text-[22px] font-extrabold">{editingItem ? 'Edit details' : 'Add to your list'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full bg-paper flex items-center justify-center hover:bg-stone-200">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="p-5 space-y-6 overflow-y-auto flex-1">
        {/* Media Type */}
        <div className="space-y-2">
          <label className="text-sm font-bold text-stone-700">Type</label>
          <div className="flex flex-wrap gap-2">
            {TYPE_GROUPS.map(t => (
              <button
                key={t.value}
                type="button"
                onClick={() => {
                  if (typeGroupOf(mediaType) !== t.value) switchGroup(t.defaultType);
                }}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-bold border transition-all",
                  typeGroupOf(mediaType) === t.value
                    ? "bg-gold border-gold text-onaccent"
                    : "bg-white border-stone-200 text-stone-500 hover:border-amber-300"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Title + Search */}
        <div className="space-y-2">
          <label className="text-sm font-bold text-stone-700">Title</label>
          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <input
                autoFocus
                required
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !searching) {
                    e.preventDefault();
                    handleSearch();
                  }
                }}
                className={cn(
                  "w-full px-4 pr-10 py-3 bg-stone-50 border rounded-2xl outline-none transition-all",
                  duplicateFound ? "border-amber-400 ring-2 ring-amber-100" : "border-stone-200 focus:ring-2 focus:ring-amber-500"
                )}
                placeholder="Enter a title, then search..."
              />
              {title && (
                <button
                  type="button"
                  onClick={() => {
                    setTitle('');
                    setResults(null);
                    setSearchError(null);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                  title="Clear title and search again"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleSearch}
              disabled={searching || !title.trim()}
              className="btn-secondary flex-shrink-0 flex items-center gap-2 disabled:opacity-50"
              title="Search"
            >
              {searching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span className="hidden sm:inline">Search</span>
            </button>
          </div>
          {duplicateFound && (
            <div className="flex items-center gap-2 text-gold text-sm bg-amber-50 p-3 rounded-xl border border-amber-100">
              <AlertCircle className="w-4 h-4" />
              <span>Already on your list: <strong>{duplicateFound.title}</strong> ({displayStatus(duplicateFound.status, duplicateFound.mediaType)}).</span>
            </div>
          )}
          {searchError && (
            <div className="text-sm text-stone-500 bg-stone-50 p-3 rounded-xl border border-stone-200">{searchError}</div>
          )}
        </div>

        {/* Author (books only) */}
        {typeGroupOf(mediaType) === 'books' && (
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-700">Author</label>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500"
              placeholder="Filled in by search, or type it here"
            />
          </div>
        )}

        {/* Search Results Picker */}
        {results && results.length > 0 && (
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-700">
              Pick a match
              {results[0].source === 'mal' && (
                <span className="ml-2 font-medium normal-case text-xs text-stone-400">
                  via MyAnimeList — AniList wasn't reachable
                </span>
              )}
              {results[0].source === 'openlibrary' && (
                <span className="ml-2 font-medium normal-case text-xs text-stone-400">
                  via Open Library — Google Books had no matches
                </span>
              )}
            </label>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {results.map(r => {
                const onList = onListFor(r);
                return (
                <button
                  key={`${r.source}-${r.externalId}`}
                  type="button"
                  onClick={() => applyResult(r)}
                  className="flex-shrink-0 w-28 text-left group"
                >
                  {r.coverUrl ? (
                    <img
                      src={r.coverUrl}
                      alt={r.title}
                      className="w-28 h-40 object-cover rounded-xl border border-stone-200 group-hover:ring-2 group-hover:ring-amber-500 transition-all"
                    />
                  ) : (
                    <div className="w-28 h-40 bg-stone-100 rounded-xl border border-stone-200 flex items-center justify-center group-hover:ring-2 group-hover:ring-amber-500 transition-all">
                      <ImageIcon className="w-8 h-8 text-stone-300" />
                    </div>
                  )}
                  <div className="mt-1 text-xs font-medium text-stone-700 line-clamp-2">{r.title}</div>
                  {r.author && <div className="text-xs text-stone-400 line-clamp-1">{r.author}</div>}
                  {r.year && <div className="text-xs text-stone-400">{r.year}</div>}
                  {r.seriesStatus && <div className="text-xs text-stone-500 font-semibold">{r.seriesStatus}</div>}
                  {onList && (
                    <div className="mt-1 inline-block text-[10px] font-bold text-gold bg-amber-50 border border-amber-100 rounded-md px-1.5 py-0.5">
                      On your list · {displayStatus(onList.status, onList.mediaType)}
                    </div>
                  )}
                </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Cover preview */}
        {coverUrl && (
          <div className="flex items-center gap-3">
            <img src={coverUrl} alt={title} className="w-16 h-24 object-cover rounded-lg border border-stone-200" />
            <button
              type="button"
              onClick={() => setCoverUrl(null)}
              className="text-xs text-stone-400 hover:text-red-500"
            >
              Remove cover
            </button>
          </div>
        )}

        {/* Alternative Titles */}
        <div className="space-y-3">
          <label className="text-sm font-bold text-stone-700">Alternative Titles</label>
          <div className="flex flex-wrap gap-2 min-h-[40px] p-3 bg-stone-50 border border-stone-200 rounded-2xl">
            {altTitles.map((alt, i) => (
              <span key={i} className="px-3 py-1 bg-white border border-stone-200 rounded-full text-xs font-medium flex items-center gap-2">
                {alt}
                <button
                  type="button"
                  onClick={() => setAltTitles(altTitles.filter((_, idx) => idx !== i))}
                  className="text-stone-400 hover:text-red-500"
                >
                  <XCircle className="w-3 h-3" />
                </button>
              </span>
            ))}
            <input
              type="text"
              placeholder="Add name..."
              className="bg-transparent text-xs outline-none flex-1 min-w-[100px]"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const val = e.currentTarget.value.trim();
                  if (val && !altTitles.includes(val)) {
                    setAltTitles([...altTitles, val]);
                    e.currentTarget.value = '';
                  }
                }
              }}
            />
          </div>
        </div>

        {/* Status & Favorite */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-700">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500"
            >
              {settings && Object.keys(settings.statusConfig).map(s => (
                <option key={s} value={s}>{displayStatus(s, mediaType)}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-700">Favorite</label>
            <button
              type="button"
              onClick={() => setIsFavorite(!isFavorite)}
              className={cn(
                "w-full px-4 py-3 border rounded-2xl flex items-center justify-center gap-2 transition-all",
                isFavorite ? "bg-amber-50 border-amber-200 text-gold" : "bg-stone-50 border-stone-200 text-stone-400"
              )}
            >
              <Star className={cn("w-5 h-5", isFavorite && "fill-amber-500")} />
              {isFavorite ? 'Favorited' : 'Mark Favorite'}
            </button>
          </div>
        </div>

        {/* Rating & Would Revisit */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-700">Rating</label>
            <div className="flex items-center justify-center sm:justify-start gap-1 px-4 py-3 bg-stone-50 border border-stone-200 rounded-2xl">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(rating === n ? null : n)}
                  className="p-0.5"
                  title={`${n} star${n > 1 ? 's' : ''}`}
                >
                  <Star className={cn(
                    "w-6 h-6 transition-colors",
                    rating !== null && n <= rating ? "text-amber-400 fill-amber-400" : "text-stone-300"
                  )} />
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-bold text-stone-700">Would Revisit</label>
            <button
              type="button"
              onClick={() => setWouldRevisit(!wouldRevisit)}
              className={cn(
                "w-full px-4 py-3 border rounded-2xl flex items-center justify-center gap-2 transition-all",
                wouldRevisit ? "bg-amber-50 border-amber-200 text-gold" : "bg-stone-50 border-stone-200 text-stone-400"
              )}
            >
              <RotateCcw className="w-5 h-5" />
              {wouldRevisit ? "Would read/watch again" : "One and done"}
            </button>
          </div>
        </div>

        {/* Most Excited */}
        <button
          type="button"
          onClick={() => setIsExcited(!isExcited)}
          className={cn(
            "w-full px-4 py-3 border rounded-2xl flex items-center justify-center gap-2 transition-all",
            isExcited ? "bg-wine/10 border-wine/30 text-wine" : "bg-stone-50 border-stone-200 text-stone-400"
          )}
        >
          <Zap className={cn("w-5 h-5", isExcited && "fill-current")} />
          {isExcited ? "On the Most Excited shelf" : "Pin to Most Excited For"}
        </button>

        {/* Vibe Tags */}
        <div className="space-y-3">
          <label className="text-sm font-bold text-stone-700">Vibe Tags</label>
          <div className="flex flex-wrap gap-2 min-h-[40px] p-3 bg-stone-50 border border-stone-200 rounded-2xl">
            {tags.map(tag => (
              <span key={tag} className="px-3 py-1 bg-amber-50 border border-amber-100 text-gold rounded-full text-xs font-medium flex items-center gap-2">
                {tag}
                <button
                  type="button"
                  onClick={() => setTags(tags.filter(t => t !== tag))}
                  className="text-amber-300 hover:text-red-500"
                >
                  <XCircle className="w-3 h-3" />
                </button>
              </span>
            ))}
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="cozy, revenge-arc, cried..."
              className="bg-transparent text-xs outline-none flex-1 min-w-[100px]"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  addTag(tagInput);
                }
              }}
            />
          </div>
          {tagInput.trim() !== '' && tagSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {tagSuggestions.map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => addTag(t)}
                  className="px-3 py-1 bg-white border border-stone-200 rounded-full text-xs text-stone-500 hover:border-amber-300 hover:text-gold transition-all"
                >
                  + {t}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Notes */}
        <div className="space-y-2">
          <label className="text-sm font-bold text-stone-700">Notes</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500 min-h-[100px] resize-none"
            placeholder="Add your thoughts, review, or progress..."
          />
        </div>
      </div>

      <div className="px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] border-t border-shelfline flex gap-3">
        <button
          type="button"
          onClick={onClose}
          className="btn-secondary flex-1"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="btn-primary flex-1 disabled:opacity-50"
        >
          {editingItem ? 'Save changes' : 'Add to your list'}
        </button>
      </div>
    </form>
  );
}
