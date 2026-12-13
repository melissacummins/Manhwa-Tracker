import React from 'react';
import { BookOpen, Check, Database, Download, Link2, LogOut, Upload, X } from 'lucide-react';
import { motion } from 'motion/react';
import { db, doc, logout, updateDoc, User } from '../firebase';
import { UserConfig } from '../types';
import { ACCENTS, DEFAULT_THEME, THEMES, applyTheme, isAccent, isTheme } from '../lib/theme';
import { cn } from '../lib/utils';

export function SettingsModal({
  user,
  settings,
  onClose,
  onExport,
  onImport,
  onMigrate,
  onSync,
  onGoodreads,
}: {
  user: User;
  settings: UserConfig | null;
  onClose: () => void;
  onExport: () => void;
  onImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onMigrate: () => void;
  onSync: () => void;
  onGoodreads: () => void;
}) {
  const theme = isTheme(settings?.theme) ? settings!.theme! : DEFAULT_THEME;
  const accent = isAccent(settings?.accent) ? settings!.accent! : THEMES.find(t => t.value === theme)!.accent;
  const dark = theme === 'midnight';
  const saveLook = async (next: { theme?: string; accent?: string }) => {
    const t = next.theme ?? theme;
    // Switching theme resets the accent to that theme's own default
    const a = next.accent ?? (next.theme ? THEMES.find(x => x.value === next.theme)!.accent : accent);
    applyTheme(t, a); // instant, before Firestore round-trips
    await updateDoc(doc(db, 'users', user.uid, 'settings', 'config'), { theme: t, accent: a });
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ duration: 0.2 }}
        className="relative bg-paper rounded-t-3xl sm:rounded-3xl shadow-2xl w-full sm:max-w-md overflow-hidden max-h-[92vh] sm:max-h-[90vh] flex flex-col"
      >
        <div className="px-5 pt-2.5 pb-3 flex flex-col gap-3">
          <div className="w-10 h-[5px] rounded-full bg-stone-300 self-center sm:hidden" aria-hidden="true" />
          <div className="flex justify-between items-center">
            <h2 className="m-0 text-[22px] font-extrabold">Settings</h2>
            <button onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full bg-white border border-shelfline flex items-center justify-center hover:bg-stone-100">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="px-5 pb-[max(24px,env(safe-area-inset-bottom))] space-y-6 overflow-y-auto">
          <div className="flex flex-col gap-3">
            <div>
              <h3 className="m-0 text-lg font-extrabold">Theme</h3>
              <p className="m-0 text-sm text-stone-500 leading-snug">Applies to every section of the hub, on every device. You can switch anytime.</p>
            </div>
            <div role="radiogroup" aria-label="Theme" className="flex flex-col gap-3">
              {THEMES.map(t => {
                const on = theme === t.value;
                const [bg, ink, acc] = t.swatch;
                const card = t.value === 'midnight' ? '#1f2233' : t.value === 'library' ? '#fffdf9' : '#ffffff';
                const flag = t.value === 'midnight' ? '#fb923c' : t.value === 'library' ? '#9c6b2f' : '#fff1e8';
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => saveLook({ theme: t.value })}
                    className={cn(
                      'text-left bg-white rounded-[18px] p-3 flex gap-3.5 items-center',
                      on ? 'border-2 border-gold' : 'border border-shelfline hover:bg-stone-50'
                    )}
                  >
                    <span className="w-[84px] h-28 rounded-xl p-2 flex flex-col gap-1.5 flex-shrink-0 border border-black/10" style={{ background: bg }} aria-hidden="true">
                      <span className="h-[30px] rounded-md" style={{ background: t.value === 'library' ? ink : acc }} />
                      <span className="h-4 rounded" style={{ background: card }} />
                      <span className="h-4 rounded" style={{ background: card }} />
                      <span className="h-3 w-1/2 rounded" style={{ background: flag }} />
                    </span>
                    <span className="flex-1 flex flex-col gap-1.5 min-w-0">
                      <span className="text-base font-extrabold">{t.label}</span>
                      <span className="text-[13px] text-stone-500">{t.blurb}</span>
                      <span className="flex gap-1.5" aria-hidden="true">
                        {t.dots.map((c, i) => (
                          <span key={i} className="w-[22px] h-[22px] rounded-full border border-black/10" style={{ background: c }} />
                        ))}
                      </span>
                    </span>
                    {on && <Check className="w-[22px] h-[22px] text-gold flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <div className="bg-white border border-shelfline rounded-[18px] p-3.5 flex flex-col gap-2.5">
              <span className="eyebrow">Accent color</span>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Accent color">
                {ACCENTS.map(a => {
                  const c = dark ? a.dark : a.light;
                  const on = accent === a.value;
                  return (
                    <button
                      key={a.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => saveLook({ accent: a.value })}
                      title={a.label}
                      aria-label={a.label}
                      className="w-10 h-10 rounded-full transition-transform hover:scale-105"
                      style={{ background: c, border: on ? '3px solid var(--color-white)' : 0, boxShadow: on ? `0 0 0 2px ${c}` : undefined }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-shelfline">
            <h3 className="m-0 mb-3 text-lg font-extrabold">Lists &amp; data</h3>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={onExport}
                className="btn-secondary flex items-center justify-center gap-2 py-3"
              >
                <Download className="w-4 h-4" />
                Export JSON
              </button>
              <label className="btn-secondary flex items-center justify-center gap-2 py-3 cursor-pointer">
                <Upload className="w-4 h-4" />
                Import JSON
                <input type="file" accept=".json" onChange={onImport} className="hidden" />
              </label>
            </div>
            <button
              onClick={onSync}
              className="btn-secondary w-full mt-3 flex items-center justify-center gap-2 py-3"
            >
              <Link2 className="w-4 h-4" />
              Sync with MyAnimeList &amp; AniList
            </button>
            <button
              onClick={onGoodreads}
              className="btn-secondary w-full mt-3 flex items-center justify-center gap-2 py-3"
            >
              <BookOpen className="w-4 h-4" />
              Import from Goodreads
            </button>
            <button
              onClick={onMigrate}
              className="btn-secondary w-full mt-3 flex items-center justify-center gap-2 py-3"
            >
              <Database className="w-4 h-4" />
              Migrate legacy manhwa data
            </button>
          </div>

          <div className="pt-6 border-t border-shelfline flex items-center justify-between gap-3">
            <span className="text-sm text-stone-500 truncate">Signed in as {user.displayName || 'you'}</span>
            <button onClick={logout} className="h-11 px-4 rounded-xl border border-shelfline bg-white text-sm font-semibold flex items-center gap-2 hover:text-st-dropped flex-shrink-0">
              <LogOut className="w-4 h-4" aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
