// Theme + accent color. Stored on the account (settings/config) so every
// device matches, and mirrored to localStorage so the page paints in the
// right colors before Firestore answers (see the inline script in
// index.html).

export type ThemeName = 'library' | 'daylight' | 'midnight';
export type AccentName = 'gold' | 'indigo' | 'orange' | 'rose' | 'teal' | 'plum';

export const THEMES: { value: ThemeName; label: string; blurb: string; accent: AccentName; swatch: [string, string, string]; dots: string[] }[] = [
  { value: 'daylight', label: 'Daylight', blurb: 'Cool and bright.', accent: 'indigo', swatch: ['#f3f4f8', '#171a2c', '#4f46e5'], dots: ['#4f46e5', '#c2410c', '#171a2c'] },
  { value: 'midnight', label: 'Midnight', blurb: 'Dark, easy on the eyes for late-night reading.', accent: 'indigo', swatch: ['#11131c', '#e8e9f0', '#a5b4fc'], dots: ['#11131c', '#a5b4fc', '#fb923c'] },
  { value: 'library', label: 'Library', blurb: 'The original warm cream and walnut look.', accent: 'gold', swatch: ['#faf7f2', '#33281f', '#9c6b2f'], dots: ['#33281f', '#9c6b2f', '#7c3644'] },
];

export const ACCENTS: { value: AccentName; label: string; light: string; dark: string }[] = [
  { value: 'gold', label: 'Gold', light: '#9c6b2f', dark: '#e0b46e' },
  { value: 'indigo', label: 'Indigo', light: '#4f46e5', dark: '#a5b4fc' },
  { value: 'orange', label: 'Orange', light: '#c2410c', dark: '#fdba74' },
  { value: 'rose', label: 'Rose', light: '#be185d', dark: '#f9a8d4' },
  { value: 'teal', label: 'Teal', light: '#0f766e', dark: '#5eead4' },
  { value: 'plum', label: 'Plum', light: '#7c3aed', dark: '#c4b5fd' },
];

const KEY = 'cc-theme';

// The redesign's look; Library (the original cream) stays one tap away
export const DEFAULT_THEME: ThemeName = 'daylight';

export function isTheme(v: unknown): v is ThemeName {
  return THEMES.some(t => t.value === v);
}
export function isAccent(v: unknown): v is AccentName {
  return ACCENTS.some(a => a.value === v);
}

export function applyTheme(theme?: string | null, accent?: string | null) {
  const t: ThemeName = isTheme(theme) ? theme : DEFAULT_THEME;
  const a: AccentName = isAccent(accent) ? accent : THEMES.find(x => x.value === t)!.accent;
  const root = document.documentElement;
  root.dataset.theme = t;
  root.dataset.accent = a;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'midnight' ? '#11131c' : t === 'daylight' ? '#f3f4f8' : '#faf7f2');
  try { localStorage.setItem(KEY, JSON.stringify({ theme: t, accent: a })); } catch { /* best-effort */ }
}
