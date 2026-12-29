import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import { RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  auth,
  db,
  onAuthStateChanged,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  writeBatch,
  serverTimestamp,
  User,
  handleFirestoreError,
  OperationType
} from './firebase';
import { MediaItem, TypeGroup, typeGroupOf, UserConfig, DEFAULT_STATUSES, normalizeTitle } from './types';
import { ContinuePage } from './components/ContinuePage';
import { DetailModal } from './components/DetailModal';
import { DiscoverPage } from './components/DiscoverPage';
import { HubHome } from './components/HubHome';
import { ShelvesPage, SortKey } from './components/ShelvesPage';
import { BottomNav, DesktopNav, SectionPage } from './components/ui';
import { LoginScreen } from './components/LoginScreen';
import { MealsSection } from './components/MealsSection';
import { MediaForm } from './components/MediaForm';
import { GoodreadsModal } from './components/GoodreadsModal';
import { MigrationModal } from './components/MigrationModal';
import { NostalgiaModal } from './components/NostalgiaModal';
import { SettingsModal } from './components/SettingsModal';
import { SyncModal } from './components/SyncModal';
import { captureTokenFromHash, getStoredToken, pushToAniList } from './lib/anilistPush';
import { captureMalCode, isMalConnected, pushToMal } from './lib/malPush';
import { syncLists } from './lib/listSync';
import { repairMixedLinks } from './lib/idRepair';
import { syncTokens } from './lib/tokenStore';
import { saveMeals, watchMeals } from './lib/mealData';
import { Change, MealsData } from './lib/meals';
import { applyTheme } from './lib/theme';
import { AiringInfo, cachedSeriesInfo, fetchAiringInfo, infoFor, seriesKey } from './lib/airing';

// Restore browsing state after a reload — phone browsers discard background
// tabs, and without this the search and filters reset every time you return.
const UI_STATE_KEY = 'cc-ui-state';
function loadUiState(): Record<string, any> {
  try {
    return JSON.parse(sessionStorage.getItem(UI_STATE_KEY) || '{}');
  } catch {
    return {};
  }
}

const PAGE_SIZE = 120;

export default function App() {
  const savedUi = useMemo(loadUiState, []);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [settings, setSettings] = useState<UserConfig | null>(null);
  const [meals, setMeals] = useState<MealsData | null>(null);
  const [mealsError, setMealsError] = useState<string | null>(null);
  const [openRecipeId, setOpenRecipeId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>(savedUi.searchQuery || '');
  const [statusFilter, setStatusFilter] = useState<string>(savedUi.statusFilter || 'All');
  const [typeFilter, setTypeFilter] = useState<TypeGroup | 'All'>(() => {
    // Older saved values were granular ('manga', 'webtoon', ...) — map them
    const saved = savedUi.typeFilter;
    if (['manhwa', 'manhua', 'manga', 'webtoon'].includes(saved)) return 'comics';
    if (['comics', 'books', 'anime', 'movie', 'tv'].includes(saved)) return saved;
    return 'All';
  });
  const [tagFilter, setTagFilter] = useState<string[]>(Array.isArray(savedUi.tagFilter) ? savedUi.tagFilter : []);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isNostalgiaOpen, setIsNostalgiaOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMigrationOpen, setIsMigrationOpen] = useState(false);
  const [isGoodreadsOpen, setIsGoodreadsOpen] = useState(false);
  // Open the sync panel when returning from AniList's authorize screen
  const [isSyncOpen, setIsSyncOpen] = useState(() => captureTokenFromHash());
  // ...and when returning from MyAnimeList's authorize screen
  const [malConnectError, setMalConnectError] = useState<string | null>(null);
  useEffect(() => {
    captureMalCode()
      .then(connected => { if (connected) setIsSyncOpen(true); })
      .catch(err => {
        setMalConnectError(err instanceof Error ? err.message : String(err));
        setIsSyncOpen(true);
      });
  }, []);
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [detailItem, setDetailItem] = useState<MediaItem | null>(null);
  // Titles opened from inside a title page (More like this), so Back
  // returns to the one you came from instead of the list
  const [detailTrail, setDetailTrail] = useState<MediaItem[]>([]);
  const openDetail = (item: MediaItem) => { setDetailTrail([]); setDetailItem(item); };
  const openFromDetail = (item: MediaItem, replace?: boolean) => {
    if (!replace && detailItem) setDetailTrail(t => [...t, detailItem]);
    setDetailItem(item);
  };
  const detailBack = useRef<() => boolean>(() => false);
  detailBack.current = (): boolean => {
    const prev = detailTrail[detailTrail.length - 1];
    setDetailTrail(detailTrail.slice(0, -1));
    setDetailItem(prev || null);
    return !!prev;
  };
  // One history entry while a title page is open, so the phone's Back
  // gesture steps back through it too instead of leaving the app
  const detailOpen = detailItem !== null;
  useEffect(() => {
    if (!detailOpen) return;
    history.pushState({ ccDetail: true }, '');
    const onPop = () => { if (detailBack.current()) history.pushState({ ccDetail: true }, ''); };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.ccDetail) history.back();
    };
  }, [detailOpen]);
  const [sortBy, setSortBy] = useState<SortKey>(savedUi.sortBy || 'title-asc');
  const [letterFilter, setLetterFilter] = useState<string>(savedUi.letterFilter || 'All');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  // The hub is the front door; Now / Shelves / Discover are the Reading &
  // Watching section
  const [page, setPage] = useState<'hub' | 'meals' | SectionPage>(
    savedUi.page === 'shelves' || savedUi.page === 'discover' || savedUi.page === 'continue' || savedUi.page === 'meals' ? savedUi.page
      : savedUi.page === 'excited' ? 'continue' : 'hub'
  );
  // Each screen starts at the top
  useEffect(() => { window.scrollTo(0, 0); }, [page]);

  // Filtering waits for a typing pause instead of running on every keystroke
  const deferredQuery = useDeferredValue(searchQuery);

  // Persist browsing state so a tab reload puts you back where you were
  useEffect(() => {
    try {
      sessionStorage.setItem(UI_STATE_KEY, JSON.stringify({
        searchQuery, statusFilter, typeFilter, tagFilter, sortBy, letterFilter, page,
      }));
    } catch { /* storage full or unavailable — browsing still works */ }
  }, [searchQuery, statusFilter, typeFilter, tagFilter, sortBy, letterFilter, page]);
  // Covers by default, as in the redesign (new key so the old list-view
  // preference doesn't carry over)
  const [view, setView] = useState<'list' | 'grid'>(() => {
    try { return localStorage.getItem('cc-view2') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  });

  const setViewPersisted = (v: 'list' | 'grid') => {
    setView(v);
    try { localStorage.setItem('cc-view2', v); } catch { /* fine */ }
  };

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  // Theme follows the account setting (every device matches)
  useEffect(() => {
    if (settings) applyTheme(settings.theme, settings.accent);
  }, [settings?.theme, settings?.accent]);

  // Data Listeners
  useEffect(() => {
    if (!user) {
      setItems([]);
      setSettings(null);
      setMeals(null);
      return;
    }

    // Settings Listener
    const settingsRef = doc(db, 'users', user.uid, 'settings', 'config');
    const unsubscribeSettings = onSnapshot(settingsRef, (snap) => {
      if (snap.exists()) {
        setSettings(snap.data() as UserConfig);
      } else {
        const initialSettings: UserConfig = { statusConfig: DEFAULT_STATUSES };
        setDoc(settingsRef, initialSettings).catch(e => handleFirestoreError(e, OperationType.WRITE, 'users/settings'));
      }
    }, (e) => handleFirestoreError(e, OperationType.GET, 'users/settings'));

    // Media Listener
    const mediaRef = collection(db, 'users', user.uid, 'media');
    const q = query(mediaRef, orderBy('title', 'asc'));
    const unsubscribeMedia = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MediaItem));
      setItems(data);
    }, (e) => handleFirestoreError(e, OperationType.GET, 'users/media'));

    const unsubscribeMeals = watchMeals(user.uid, setMeals, () => setMealsError('Your recipes could not be loaded. Close the app and open it again.'));

    return () => {
      unsubscribeMeals();
      unsubscribeSettings();
      unsubscribeMedia();
    };
  }, [user]);

  // One-time fix for anime/manhwa entries carrying each other's AniList link
  const repairTried = useRef(false);
  useEffect(() => {
    if (!user || items.length === 0 || repairTried.current) return;
    repairTried.current = true;
    void repairMixedLinks(user.uid, items).catch(() => undefined);
  }, [user, items]);

  // Daily auto-sync, once per session: pull MAL + AniList (anime + manga
  // lists), then push deltas out to AniList and MAL where connected. Silent —
  // failures wait for tomorrow.
  // Pull AniList/MAL connections saved on the account (e.g. connected in
  // Safari) onto this device before anything pushes
  const [tokensReady, setTokensReady] = useState(false);
  useEffect(() => {
    if (!user) { setTokensReady(false); return; }
    syncTokens(user.uid).finally(() => setTokensReady(true));
  }, [user]);

  const autoSyncAttempted = useRef(false);
  // Latest library snapshot — the push must see what the pull just wrote
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // The series' own publishing status (finished / ongoing / counts) for every
  // manhwa and anime, from cache first and then AniList for anything stale.
  // Re-runs only when the set of linked titles changes, not on every edit.
  const [airing, setAiring] = useState<Record<string, AiringInfo>>({});
  const seriesKeys = useMemo(
    () => Array.from(new Set(items.map(seriesKey).filter(Boolean))).sort().join(','),
    [items]
  );
  useEffect(() => {
    if (!seriesKeys) return;
    let cancelled = false;
    const current = itemsRef.current;
    setAiring(cachedSeriesInfo(current));
    fetchAiringInfo(current, map => { if (!cancelled) setAiring(map); }, () => cancelled)
      .then(map => { if (!cancelled) setAiring(map); });
    return () => { cancelled = true; };
  }, [seriesKeys]);

  useEffect(() => {
    if (autoSyncAttempted.current || !user || !tokensReady || items.length === 0) return;
    if (!settings?.malUsername && !settings?.anilistUsername) return;
    const dayMs = 24 * 60 * 60 * 1000;
    if (Date.now() - (settings.lastMalSync ?? 0) < dayMs) return;
    autoSyncAttempted.current = true;
    syncLists(user.uid, { mal: settings.malUsername, anilist: settings.anilistUsername }, items)
      .then(async () => {
        // Push only after pulling, so a newer edit on either site is in the
        // library before anything is sent back out
        await new Promise(r => setTimeout(r, 1500)); // let the pull's writes reach itemsRef
        if (getStoredToken()) await pushToAniList(itemsRef.current, () => {}, () => false).catch(() => undefined);
        if (isMalConnected()) await pushToMal(itemsRef.current, () => {}, () => false, settings.malUsername).catch(() => undefined);
      })
      .catch(() => { /* retry next visit */ });
  }, [user, settings, items, tokensReady]);

  // Filtering and Sorting
  const typeFiltered = useMemo(
    () => typeFilter === 'All' ? items : items.filter(m => typeGroupOf(m.mediaType) === typeFilter),
    [items, typeFilter]
  );

  const allTags = useMemo(
    () => Array.from(new Set(items.flatMap(m => m.tags || []))).sort(),
    [items]
  );

  const nostalgiaPool = useMemo(
    () => items.filter(m => m.isFavorite || m.wouldRevisit),
    [items]
  );

  const firstLetterOf = (title: string): string => {
    const c = normalizeTitle(title).charAt(0);
    return /[a-z]/.test(c) ? c.toUpperCase() : '#';
  };

  const availableLetters = useMemo(
    () => new Set(typeFiltered.map(m => firstLetterOf(m.title))),
    [typeFiltered]
  );

  // Precomputed lowercase haystack per item — rebuilt only when data changes,
  // so keystrokes don't pay the toLowerCase cost across 5,000+ alt titles.
  const searchIndex = useMemo(() => {
    const index = new Map<string, string>();
    for (const m of items) {
      index.set(m.id, [m.title, m.author || '', ...m.alternativeTitles].join('\n').toLowerCase());
    }
    return index;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const result = typeFiltered.filter(m =>
      (!q || (searchIndex.get(m.id) || '').includes(q)) &&
      (statusFilter === 'All' || m.status === statusFilter) &&
      (letterFilter === 'All' || firstLetterOf(m.title) === letterFilter) &&
      tagFilter.every(t => (m.tags || []).includes(t))
    );

    // Base order from Firestore is title A→Z
    switch (sortBy) {
      case 'title-desc': return [...result].reverse();
      case 'updated': return [...result].sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
      case 'added': return [...result].sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      case 'year': return [...result].sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity));
      default: return result;
    }
  }, [typeFiltered, deferredQuery, searchIndex, statusFilter, letterFilter, tagFilter, sortBy]);

  // Show results in pages — rendering all ~1,400 cards at once is what made
  // browsing feel slow, especially on phones.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [deferredQuery, statusFilter, typeFilter, letterFilter, tagFilter, sortBy]);
  const visibleItems = useMemo(() => filteredItems.slice(0, visibleCount), [filteredItems, visibleCount]);

  // Actions
  const openAdd = () => { setEditingItem(null); setIsAddModalOpen(true); };

  const handleDelete = async (id: string) => {
    if (!user || !confirm('Are you sure you want to delete this entry?')) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'media', id));
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, 'users/media');
    }
  };

  const handleSaveMeals = (changes: Change[]) => {
    setMealsError(null);
    saveMeals(user!.uid, changes).catch(() => setMealsError('That change did not save. Please try it again.'));
  };

  const handleExport = () => {
    const dataStr = JSON.stringify(items, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
    const date = new Date().toISOString().slice(0, 10);
    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', `command-center-backup-${date}.json`);
    linkElement.click();
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const importedData = JSON.parse(event.target?.result as string) as Partial<MediaItem>[];
        if (!Array.isArray(importedData)) throw new Error('Not an array');

        // Dedupe against existing items by normalized title (both directions)
        const existing = new Set<string>();
        for (const m of items) {
          existing.add(normalizeTitle(m.title));
          m.alternativeTitles.forEach(a => existing.add(normalizeTitle(a)));
        }

        const mediaRef = collection(db, 'users', user.uid, 'media');
        let imported = 0;
        let skipped = 0;
        let batch = writeBatch(db);
        let batchCount = 0;

        for (const item of importedData) {
          if (!item.title || typeof item.title !== 'string') { skipped++; continue; }
          const names = [item.title, ...(item.alternativeTitles || [])].map(normalizeTitle);
          if (names.some(n => existing.has(n))) { skipped++; continue; }
          names.forEach(n => existing.add(n));

          const { id, createdAt, updatedAt, ...rest } = item;
          batch.set(doc(mediaRef), {
            mediaType: item.mediaType || 'manhwa',
            alternativeTitles: [],
            coverUrl: null,
            isFavorite: false,
            wouldRevisit: false,
            rating: null,
            tags: [],
            year: null,
            externalIds: {},
            notes: '',
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          imported++;
          batchCount++;
          if (batchCount >= 450) {
            await batch.commit();
            batch = writeBatch(db);
            batchCount = 0;
          }
        }
        if (batchCount > 0) await batch.commit();
        alert(`Import complete: ${imported} added, ${skipped} skipped (duplicates or invalid).`);
      } catch (err) {
        alert('Failed to import data. Please check the file format.');
      }
    };
    reader.readAsText(file);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        >
          <RefreshCw className="w-8 h-8 text-gold" />
        </motion.div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen bg-paper">
      {page === 'hub' ? (
        <HubHome
          items={items}
          settings={settings}
          airing={airing}
          meals={meals}
          onOpenMeals={id => { setOpenRecipeId(id ?? null); setPage('meals'); }}
          onOpenSection={() => setPage('continue')}
          onOpenItem={openDetail}
          onSettings={() => setIsSettingsOpen(true)}
        />
      ) : page === 'meals' ? (
        meals ? (
          <MealsSection data={meals} saveError={mealsError} onSave={handleSaveMeals} openRecipeId={openRecipeId} onHub={() => { setOpenRecipeId(null); setPage('hub'); }} />
        ) : (
          <div className="max-w-xl mx-auto px-5 pt-7 flex flex-col gap-4">
            <button type="button" onClick={() => setPage('hub')} className="btn-secondary self-start">Back to hub</button>
            <p role="status" className="text-stone-500">{mealsError ?? 'Loading your recipes…'}</p>
          </div>
        )
      ) : (<>
        <DesktopNav
          active={page}
          onNavigate={setPage}
          onHub={() => setPage('hub')}
          onAdd={openAdd}
          onSettings={() => setIsSettingsOpen(true)}
        />
        <main className="pb-28 lg:pb-12 lg:pt-4">
          {page === 'continue' ? (
            <ContinuePage
              items={items}
              airing={airing}
              onOpen={openDetail}
              onHub={() => setPage('hub')}
              onAdd={openAdd}
              onDiscover={() => setPage('discover')}
              onSeeAll={(kind, q) => {
                // Narrow to one type when everything in progress is one type
                const inProgress = items.filter(m => m.status === 'Reading' &&
                  (kind === 'read') === ['comics', 'books'].includes(typeGroupOf(m.mediaType)));
                const groups = new Set(inProgress.map(m => typeGroupOf(m.mediaType)));
                setTypeFilter(groups.size === 1 ? [...groups][0] : 'All');
                setStatusFilter(q ? 'All' : 'Reading');
                setLetterFilter('All');
                setTagFilter([]);
                setSearchQuery(q || '');
                setPage('shelves');
              }}
            />
          ) : page === 'discover' ? (
            <DiscoverPage items={items} uid={user.uid} onOpen={openDetail} />
          ) : (
            <ShelvesPage
              typeFiltered={typeFiltered}
              filteredItems={filteredItems}
              visibleItems={visibleItems}
              airing={airing}
              typeFilter={typeFilter}
              setTypeFilter={setTypeFilter}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              sortBy={sortBy}
              setSortBy={setSortBy}
              letterFilter={letterFilter}
              setLetterFilter={setLetterFilter}
              availableLetters={availableLetters}
              allTags={allTags}
              tagFilter={tagFilter}
              setTagFilter={setTagFilter}
              view={view}
              setView={setViewPersisted}
              canPickForMe={nostalgiaPool.length > 0}
              onPickForMe={() => setIsNostalgiaOpen(true)}
              onShowMore={() => setVisibleCount(c => c + PAGE_SIZE * 2)}
              onOpen={openDetail}
              onAdd={openAdd}
            />
          )}
        </main>
        <BottomNav active={page} onNavigate={setPage} />
      </>)}

      {/* Add/Edit Modal */}
      <AnimatePresence>
        {isAddModalOpen && (
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setIsAddModalOpen(false);
                setEditingItem(null);
              }}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 40 }}
              transition={{ duration: 0.2 }}
              className="relative bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full sm:max-w-xl overflow-hidden"
            >
              <MediaForm
                user={user}
                existingItems={items}
                allTags={allTags}
                settings={settings}
                editingItem={editingItem}
                onClose={() => {
                  setIsAddModalOpen(false);
                  setEditingItem(null);
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Detail Modal */}
      <AnimatePresence>
        {detailItem && (
          <DetailModal
            item={items.find(m => m.id === detailItem.id) || detailItem}
            settings={settings}
            airing={infoFor(items.find(m => m.id === detailItem.id) || detailItem, airing)}
            uid={user.uid}
            library={items}
            onOpenItem={openFromDetail}
            onClose={() => detailBack.current()}
            onEdit={() => {
              setEditingItem(items.find(m => m.id === detailItem.id) || detailItem);
              setDetailItem(null);
              setIsAddModalOpen(true);
            }}
            onDelete={() => {
              setDetailItem(null);
              handleDelete(detailItem.id);
            }}
          />
        )}
      </AnimatePresence>

      {/* Nostalgia Modal */}
      <AnimatePresence>
        {isNostalgiaOpen && (
          <NostalgiaModal pool={nostalgiaPool} onClose={() => setIsNostalgiaOpen(false)} />
        )}
      </AnimatePresence>

      {/* Settings Modal */}
      <AnimatePresence>
        {isSettingsOpen && (
          <SettingsModal
            user={user}
            settings={settings}
            onClose={() => setIsSettingsOpen(false)}
            onExport={handleExport}
            onImport={handleImport}
            onMigrate={() => {
              setIsSettingsOpen(false);
              setIsMigrationOpen(true);
            }}
            onGoodreads={() => {
              setIsSettingsOpen(false);
              setIsGoodreadsOpen(true);
            }}
            onSync={() => {
              setIsSettingsOpen(false);
              setIsSyncOpen(true);
            }}
          />
        )}
      </AnimatePresence>

      {/* Sync Modal */}
      <AnimatePresence>
        {isSyncOpen && (
          <SyncModal
            user={user}
            items={items}
            settings={settings}
            malConnectError={malConnectError}
            onClose={() => { setIsSyncOpen(false); setMalConnectError(null); }}
          />
        )}
      </AnimatePresence>

      {/* Migration Modal */}
      <AnimatePresence>
        {isMigrationOpen && (
          <MigrationModal user={user} onClose={() => setIsMigrationOpen(false)} />
        )}
      </AnimatePresence>

      {/* Goodreads Import Modal */}
      <AnimatePresence>
        {isGoodreadsOpen && (
          <GoodreadsModal user={user} existingItems={items} onClose={() => setIsGoodreadsOpen(false)} />
        )}
      </AnimatePresence>
    </div>
  );
}
