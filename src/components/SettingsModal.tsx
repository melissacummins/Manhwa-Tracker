import React from 'react';
import { BookOpen, Database, Download, Link2, Upload, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { db, doc, updateDoc, User } from '../firebase';
import { UserConfig } from '../types';
import { ACCENTS, THEMES, applyTheme, isAccent, isTheme } from '../lib/theme';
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
  const theme = isTheme(settings?.theme) ? settings!.theme! : 'library';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="p-6 border-b border-stone-100 flex justify-between items-center">
          <h2 className="font-serif text-xl font-bold">Settings</h2>
          <button onClick={onClose} className="p-2 hover:bg-stone-100 rounded-full">
            <XCircle className="w-6 h-6 text-stone-400" />
          </button>
        </div>
        <div className="p-6 space-y-6 overflow-y-auto">
          <div>
            <h3 className="text-sm font-bold text-stone-500 uppercase tracking-wider mb-1">Theme</h3>
            <p className="text-xs text-stone-400 mb-3">Saved to your account, so every device matches.</p>
            <div className="space-y-2">
              {THEMES.map(t => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => saveLook({ theme: t.value })}
                  className={cn(
                    "w-full flex items-center gap-3 p-2.5 rounded-2xl border text-left transition-all",
                    theme === t.value ? "border-gold ring-2 ring-gold/30" : "border-stone-200 hover:border-stone-300"
                  )}
                  aria-pressed={theme === t.value}
                >
                  <span className="flex-shrink-0 w-14 h-10 rounded-lg border border-stone-200 overflow-hidden flex flex-col" style={{ backgroundColor: t.swatch[0] }}>
                    <span className="mx-1.5 mt-1.5 h-1.5 rounded-full" style={{ backgroundColor: t.swatch[1], opacity: 0.8 }} />
                    <span className="mx-1.5 mt-1 h-1.5 w-6 rounded-full" style={{ backgroundColor: t.swatch[2] }} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{t.label}</span>
                    <span className="block text-xs text-stone-500">{t.blurb}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-4">
              <div className="text-xs font-bold text-stone-500 mb-2">Accent color</div>
              <div className="flex flex-wrap gap-2.5">
                {ACCENTS.map(a => (
                  <button
                    key={a.value}
                    type="button"
                    onClick={() => saveLook({ accent: a.value })}
                    title={a.label}
                    aria-label={`${a.label} accent`}
                    aria-pressed={accent === a.value}
                    className={cn(
                      "w-8 h-8 rounded-full border-2 transition-all",
                      accent === a.value ? "border-walnut scale-110" : "border-transparent hover:scale-105"
                    )}
                    style={{ backgroundColor: dark ? a.dark : a.light }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-stone-100">
            <h3 className="text-sm font-bold text-stone-500 uppercase tracking-wider mb-4">Status Colors</h3>
            <div className="space-y-3">
              {settings && Object.entries(settings.statusConfig).map(([status, color]) => (
                <div key={status} className="flex items-center justify-between">
                  <span className="text-sm font-medium">{status}</span>
                  <input
                    type="color"
                    value={color}
                    onChange={async (e) => {
                      const newConfig = { ...settings.statusConfig, [status]: e.target.value };
                      await updateDoc(doc(db, 'users', user.uid, 'settings', 'config'), { statusConfig: newConfig });
                    }}
                    className="w-8 h-8 rounded cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="pt-6 border-t border-stone-100">
            <h3 className="text-sm font-bold text-stone-500 uppercase tracking-wider mb-4">Data Management</h3>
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
        </div>
      </motion.div>
    </div>
  );
}
