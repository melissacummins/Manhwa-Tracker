import { useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Link2, RefreshCw, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { User } from '../firebase';
import { anilistAuthUrl, getStoredToken, pushToAniList, PushProgress, PushResult } from '../lib/anilistPush';
import { syncLists, ListSyncResult } from '../lib/listSync';
import { disconnectMal, isMalConnected, pushToMal, startMalConnect } from '../lib/malPush';
import { MediaItem, UserConfig } from '../types';

export function SyncModal({
  user,
  items,
  settings,
  malConnectError,
  onClose,
}: {
  user: User;
  items: MediaItem[];
  settings: UserConfig | null;
  malConnectError?: string | null;
  onClose: () => void;
}) {
  // --- MAL + AniList pull state ---
  const [malUsername, setMalUsername] = useState(settings?.malUsername || '');
  const [anilistUsername, setAnilistUsername] = useState(settings?.anilistUsername || '');
  const [malBusy, setMalBusy] = useState(false);
  const [malResult, setMalResult] = useState<ListSyncResult | null>(null);
  const [malError, setMalError] = useState<string | null>(null);

  // --- Push state (AniList + MAL) ---
  const connected = !!getStoredToken();
  const authUrl = anilistAuthUrl();
  const [malConnected, setMalConnected] = useState(isMalConnected());
  // iPhone home-screen apps hand MAL's sign-in to a separate browser layer
  // that can't return to the app — connect from Safari instead
  const isHomeScreenApp = (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches;
  const [pushBusy, setPushBusy] = useState(false);
  const [pushProgress, setPushProgress] = useState<(PushProgress & { site: string }) | null>(null);
  const [pushResults, setPushResults] = useState<{ site: string; result: PushResult }[]>([]);
  const [pushError, setPushError] = useState<string | null>(malConnectError || null);
  const cancelled = useRef(false);

  const canPull = !!(malUsername.trim() || anilistUsername.trim());

  const runMalSync = async () => {
    if (!canPull) return;
    setMalBusy(true);
    setMalError(null);
    setMalResult(null);
    try {
      setMalResult(await syncLists(user.uid, { mal: malUsername, anilist: anilistUsername }, items));
    } catch (err) {
      setMalError(err instanceof Error ? err.message : String(err));
    } finally {
      setMalBusy(false);
    }
  };

  const runPush = async () => {
    setPushBusy(true);
    setPushError(null);
    setPushResults([]);
    cancelled.current = false;
    const errors: string[] = [];
    try {
      if (connected) {
        try {
          const result = await pushToAniList(items, p => setPushProgress({ ...p, site: 'AniList' }), () => cancelled.current);
          if (result) {
            setPushResults(r => [...r, { site: 'AniList', result }]);
            if (result.tokenExpired) errors.push('Your AniList connection expired — connect again, then push.');
          }
        } catch (err) {
          errors.push(`AniList: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (malConnected && !cancelled.current) {
        try {
          const result = await pushToMal(
            items,
            p => setPushProgress({ ...p, site: 'MyAnimeList' }),
            () => cancelled.current,
            settings?.malUsername || malUsername.trim() || undefined,
          );
          if (result) {
            setPushResults(r => [...r, { site: 'MyAnimeList', result }]);
            if (result.tokenExpired) {
              setMalConnected(false);
              errors.push('Your MyAnimeList connection expired — connect again, then push.');
            }
          }
        } catch (err) {
          errors.push(`MyAnimeList: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } finally {
      if (errors.length) setPushError(errors.join(' '));
      setPushBusy(false);
      setPushProgress(null);
    }
  };

  const busy = malBusy || pushBusy;
  const pct = pushProgress && pushProgress.total > 0
    ? Math.round((pushProgress.current / pushProgress.total) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={busy ? undefined : onClose}
        className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative bg-cream rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[90vh] overflow-y-auto"
      >
        <div className="p-6 border-b border-shelfline flex justify-between items-center">
          <h2 className="font-serif text-xl font-bold flex items-center gap-2">
            <Link2 className="w-5 h-5 text-gold" />
            Sync Connections
          </h2>
          {!busy && (
            <button onClick={onClose} className="p-2 hover:bg-stone-100 rounded-full">
              <XCircle className="w-6 h-6 text-stone-400" />
            </button>
          )}
        </div>

        {/* ---- MAL + AniList pull ---- */}
        <div className="p-6 space-y-3 border-b border-shelfline">
          <div className="flex items-center gap-2 font-bold text-stone-800">
            <ArrowDownToLine className="w-4 h-4 text-gold" />
            Pull from MyAnimeList &amp; AniList
          </div>
          <p className="text-sm text-stone-500">
            Brings in your anime and manga lists from both sites (fill in either or both). New
            titles are added once, even if they're on both; statuses and scores update every
            sync. If the two sites disagree, the most recent change wins — and a change you make
            here wins over anything older on either site. Favorites, tags, and notes here are
            never touched. Runs automatically about once a day after the first sync.
          </p>
          <div className="space-y-2">
            <input
              type="text"
              value={malUsername}
              onChange={(e) => setMalUsername(e.target.value)}
              placeholder="MyAnimeList username"
              className="w-full px-4 py-2.5 bg-stone-50 border border-stone-200 rounded-xl outline-none focus:ring-2 focus:ring-amber-500"
            />
            <input
              type="text"
              value={anilistUsername}
              onChange={(e) => setAnilistUsername(e.target.value)}
              placeholder="AniList username"
              className="w-full px-4 py-2.5 bg-stone-50 border border-stone-200 rounded-xl outline-none focus:ring-2 focus:ring-amber-500"
            />
            <button
              onClick={runMalSync}
              disabled={malBusy || !canPull}
              className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {malBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowDownToLine className="w-4 h-4" />}
              Sync now
            </button>
          </div>
          {settings?.lastMalSync && !malResult && !malError && (
            <p className="text-xs text-stone-400">Last synced {new Date(settings.lastMalSync).toLocaleString()}</p>
          )}
          {malResult && (
            <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl p-3 space-y-2">
              <p className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                {malResult.total} on your lists · {malResult.added} added · {malResult.updated} updated · {malResult.unchanged} already current
                {malResult.skippedNovels > 0 && ` · ${malResult.skippedNovels} novels skipped`}
              </p>
              {malResult.statusChanges.length > 0 && (
                <ul className="text-xs text-emerald-800 list-disc pl-5 max-h-40 overflow-y-auto">
                  {malResult.statusChanges.map(c => <li key={c}>{c}</li>)}
                </ul>
              )}
            </div>
          )}
          {malResult && malResult.warnings.length > 0 && (
            <p className="text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3">
              Partly synced — {malResult.warnings.join(' ')}
            </p>
          )}
          {malError && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl p-3">{malError}</p>
          )}
        </div>

        {/* ---- Push to AniList + MAL ---- */}
        <div className="p-6 space-y-3">
          <div className="flex items-center gap-2 font-bold text-stone-800">
            <ArrowUpFromLine className="w-4 h-4 text-gold" />
            Send to AniList &amp; MyAnimeList
          </div>
          <p className="text-sm text-stone-500">
            Sends your statuses and ratings out to whichever sites are connected — including
            titles you added here that aren't on them yet. Saving an edit sends that title right
            away; everything else goes out with the daily sync. A change made more recently on
            MyAnimeList is never overwritten. A connection made on one device works on all of
            them.
          </p>

          <div className="space-y-2">
            {/* AniList connection */}
            <div className="flex items-center justify-between gap-3 bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5">
              <span className="text-sm font-medium text-stone-700">AniList</span>
              {!authUrl ? (
                <span className="text-xs text-stone-400">
                  Needs <code>VITE_ANILIST_CLIENT_ID</code> in Vercel
                </span>
              ) : connected ? (
                <span className="text-xs text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                </span>
              ) : isHomeScreenApp ? (
                <span className="text-xs text-stone-500 text-right max-w-[60%]">
                  Connect from Safari or a computer — it'll then work here too
                </span>
              ) : (
                <a href={authUrl} className="text-sm font-bold text-gold hover:underline">Connect</a>
              )}
            </div>
            {/* MAL connection */}
            <div className="flex items-center justify-between gap-3 bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5">
              <span className="text-sm font-medium text-stone-700">MyAnimeList</span>
              {malConnected ? (
                <span className="text-xs text-emerald-700 flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                  {!pushBusy && (
                    <button
                      onClick={() => { disconnectMal(); setMalConnected(false); }}
                      className="text-stone-400 hover:text-red-500 underline"
                    >
                      disconnect
                    </button>
                  )}
                </span>
              ) : isHomeScreenApp ? (
                <span className="text-xs text-stone-500 text-right max-w-[60%]">
                  Connect from Safari or a computer — it'll then work here too
                </span>
              ) : (
                <button onClick={startMalConnect} className="text-sm font-bold text-gold hover:underline">
                  Connect
                </button>
              )}
            </div>
          </div>

          {(connected || malConnected) && (
            <button
              onClick={runPush}
              disabled={pushBusy}
              className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {pushBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowUpFromLine className="w-4 h-4" />}
              Push now
            </button>
          )}

          {pushBusy && pushProgress && (
            <div className="space-y-2">
              <div className="h-2.5 bg-stone-100 rounded-full overflow-hidden">
                <div className="h-full bg-gold rounded-full transition-all" style={{ width: `${pct}%` }} />
              </div>
              <div className="flex justify-between text-xs text-stone-400">
                <span className="truncate pr-3">{pushProgress.site}: {pushProgress.detail}</span>
                <span className="flex-shrink-0">{pushProgress.current}/{pushProgress.total}</span>
              </div>
              <button
                onClick={() => { cancelled.current = true; }}
                className="btn-secondary w-full py-2 text-sm"
              >
                Pause (resumes where it left off)
              </button>
            </div>
          )}

          {pushResults.filter(r => !r.result.tokenExpired).map(({ site, result }) => (
            <p key={site} className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl p-3">
              {site}: sent {result.pushed} · {result.skipped} already current
              {result.failed > 0 && ` · ${result.failed} couldn't be matched`}
            </p>
          ))}
          {pushError && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl p-3">{pushError}</p>
          )}
          <p className="text-xs text-stone-400">
            The first push to each site can take a while (they limit speed) — keep the tab open,
            or pause anytime. Later pushes only send what changed.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
