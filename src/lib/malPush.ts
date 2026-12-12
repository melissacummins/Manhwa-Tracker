// One-way push: library → the user's MyAnimeList account.
//
// MAL needs a real OAuth login (PKCE). Its endpoints block browser requests,
// so /api/mal-auth does the consent redirect + token exchange and
// /api/mal-update relays each list update. Tokens live on the device and
// the account (tokenStore; access ~31 days, refreshed automatically). Like the AniList push, entries
// are skipped when they haven't changed since the last successful push.

import { MediaItem, typeGroupOf } from '../types';
import { anilistRequest } from './metadata';
import { PUSH_MARGIN_MS, PushProgress, PushResult } from './anilistPush';
import { clearToken, getToken, setToken } from './tokenStore';

const PUSHED_KEY = 'cc-mal-pushed'; // itemId -> updatedAt millis at last push
const PKCE_KEY = 'cc-mal-pkce';

const ANIME_STATUS: Record<string, string> = {
  'Reading': 'watching',
  'Completed': 'completed',
  'On Hold': 'on_hold',
  'Dropped': 'dropped',
  'Plan to Read': 'plan_to_watch',
};
const MANGA_STATUS: Record<string, string> = {
  'Reading': 'reading',
  'Completed': 'completed',
  'On Hold': 'on_hold',
  'Dropped': 'dropped',
  'Plan to Read': 'plan_to_read',
};

interface MalToken {
  access_token: string;
  refresh_token: string;
  expiresAt: number; // epoch millis
}

const redirectUri = () => `${window.location.origin}/`;

function loadToken(): MalToken | null {
  try {
    const t = JSON.parse(getToken('mal') || 'null');
    return t?.access_token ? t : null;
  } catch {
    return null;
  }
}

function saveToken(json: { access_token: string; refresh_token: string; expires_in?: number }) {
  const token: MalToken = {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in ?? 2_592_000) * 1000,
  };
  setToken('mal', JSON.stringify(token));
}

export function isMalConnected(): boolean {
  return !!loadToken();
}

export function disconnectMal() {
  clearToken('mal');
}

function randomString(len: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, b => chars[b % chars.length]).join('');
}

// Starts the MAL login: remembers a PKCE verifier, then leaves for MAL's
// consent screen (via the relay, which adds the client id).
export function startMalConnect() {
  const verifier = randomString(96);
  const state = randomString(24);
  localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state }));
  const params = new URLSearchParams({
    action: 'authorize',
    challenge: verifier, // MAL only supports the "plain" method
    state,
    redirect_uri: redirectUri(),
  });
  window.location.href = `/api/mal-auth?${params}`;
}

// Call on app load: if MAL just redirected back with ?code=..., exchange it
// for tokens and clean the URL. Resolves true when a connection was made,
// throws with a readable message when MAL refused.
export async function captureMalCode(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  if (!state || (!code && !error)) return false;

  let pkce: { verifier: string; state: string } | null = null;
  try { pkce = JSON.parse(localStorage.getItem(PKCE_KEY) || 'null'); } catch { /* ignore */ }
  history.replaceState(null, '', window.location.pathname + window.location.hash);
  if (error) {
    localStorage.removeItem(PKCE_KEY);
    throw new Error(params.get('message') || `MyAnimeList didn't connect (${error}).`);
  }
  if (!pkce || pkce.state !== state) {
    // Started somewhere whose storage this browser can't see — typically the
    // iPhone home-screen app, which hands sign-in to Safari
    throw new Error(
      "MyAnimeList sign-in finished in a different browser than it started in. Open the tracker in Safari (not the home-screen icon) or on a computer, tap Connect there, and the home-screen app will pick up the connection.",
    );
  }
  localStorage.removeItem(PKCE_KEY);

  const res = await fetch('/api/mal-auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code: code!,
      code_verifier: pkce.verifier,
      redirect_uri: redirectUri(),
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw new Error(json.error || `MyAnimeList connection failed (${res.status})`);
  }
  saveToken(json);
  return true;
}

async function refreshToken(token: MalToken): Promise<MalToken | null> {
  const res = await fetch('/api/mal-auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: token.refresh_token }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) return null;
  saveToken(json);
  return loadToken();
}

// A valid access token, refreshing it when it's within a day of expiring
async function getAccessToken(): Promise<string> {
  let token = loadToken();
  if (!token) throw new Error('TOKEN_EXPIRED');
  if (token.expiresAt - Date.now() < 24 * 60 * 60 * 1000) {
    token = await refreshToken(token);
    if (!token) { disconnectMal(); throw new Error('TOKEN_EXPIRED'); }
  }
  return token.access_token;
}

function loadPushed(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(PUSHED_KEY) || '{}');
  } catch {
    return {};
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let lastRequestAt = 0;
async function throttle(gapMs: number) {
  const wait = lastRequestAt + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

// AniList-only items: look up the matching MAL id through AniList
async function resolveMalId(item: MediaItem): Promise<number | undefined> {
  if (item.externalIds?.malId) return item.externalIds.malId;
  if (!item.externalIds?.anilistId) return undefined;
  await throttle(2500);
  const res = await anilistRequest({
    query: 'query ($id: Int) { Media(id: $id) { idMal } }',
    variables: { id: item.externalIds.anilistId },
  });
  if (!res.ok) throw new Error(`AniList lookup failed (${res.status})`);
  const json = await res.json();
  return json?.data?.Media?.idMal || undefined;
}

// Sends one item. Returns false when it has no MAL match.
async function sendItem(item: MediaItem): Promise<boolean> {
  const kind = typeGroupOf(item.mediaType) === 'anime' ? 'anime' : 'manga';
  const status = (kind === 'anime' ? ANIME_STATUS : MANGA_STATUS)[item.status];
  if (!status) return false;
  const malId = await resolveMalId(item);
  if (!malId) return false;

  const body: Record<string, unknown> = { kind, id: malId, status };
  if (item.rating != null) body.score = item.rating * 2; // 1–5 stars -> 10-point

  for (let attempt = 0; attempt < 4; attempt++) {
    const access = await getAccessToken();
    await throttle(1000);
    const res = await fetch('/api/mal-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
      body: JSON.stringify(body),
    });
    if (res.ok) return true;
    if (res.status === 401) {
      // Token revoked or expired early: one refresh attempt, then give up
      const token = loadToken();
      if (attempt === 0 && token && await refreshToken(token)) continue;
      disconnectMal();
      throw new Error('TOKEN_EXPIRED');
    }
    if (res.status === 404) return false;
    if (res.status === 429 || res.status >= 500) {
      const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10);
      await sleep(Math.max(retryAfter * 1000, 2000 * 2 ** attempt));
      continue;
    }
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || `MyAnimeList error ${res.status}`);
  }
  throw new Error('MyAnimeList is busy — try again later.');
}

function isEligible(m: MediaItem): boolean {
  const group = typeGroupOf(m.mediaType);
  return !!ANIME_STATUS[m.status] &&
    (group === 'anime' || group === 'comics') &&
    !!(m.externalIds?.malId || m.externalIds?.anilistId);
}

// Push a single just-edited item right away (fire-and-forget from the edit form)
export async function pushOneToMal(item: MediaItem): Promise<void> {
  if (!isMalConnected() || !isEligible(item)) return;
  try {
    if (await sendItem(item)) {
      const pushedMap = loadPushed();
      pushedMap[item.id] = Date.now() + PUSH_MARGIN_MS;
      try { localStorage.setItem(PUSHED_KEY, JSON.stringify(pushedMap)); } catch { /* non-fatal */ }
    }
  } catch {
    // The daily push retries it
  }
}

interface MalListState { status: string; score: number; updatedAt: number }

// The user's current MAL lists, keyed "anime:123" / "manga:456", so the push
// can skip entries MAL already matches and never overwrite a newer MAL edit.
async function fetchMalState(username: string): Promise<Map<string, MalListState>> {
  const state = new Map<string, MalListState>();
  for (const kind of ['anime', 'manga'] as const) {
    const res = await fetch(`/api/mal-list?username=${encodeURIComponent(username)}&list=${kind}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Couldn't read your MyAnimeList (${res.status})`);
    for (const e of json.data || []) {
      const ls = e.list_status || {};
      state.set(`${kind}:${e.node.id}`, {
        status: ls.status,
        score: ls.score || 0,
        updatedAt: ls.updated_at ? Date.parse(ls.updated_at) || 0 : 0,
      });
    }
  }
  return state;
}

export async function pushToMal(
  items: MediaItem[],
  onProgress: (p: PushProgress) => void,
  isCancelled: () => boolean,
  malUsername?: string,
): Promise<PushResult | null> {
  if (!isMalConnected()) throw new Error('Not connected to MyAnimeList yet.');

  const malState = malUsername ? await fetchMalState(malUsername) : null;
  const pushedMap = loadPushed();
  const savePushed = () => {
    try { localStorage.setItem(PUSHED_KEY, JSON.stringify(pushedMap)); } catch { /* non-fatal */ }
  };

  const eligible = items.filter(isEligible);
  const result: PushResult = { pushed: 0, skipped: 0, failed: 0, failures: [], tokenExpired: false };

  for (let i = 0; i < eligible.length; i++) {
    if (isCancelled()) { savePushed(); return null; }
    const item = eligible[i];
    const changedAt = item.updatedAt?.toMillis?.() ?? 0;

    if (pushedMap[item.id] && pushedMap[item.id] >= changedAt) {
      result.skipped++;
      continue;
    }

    // Compare with what MAL has now (items it knows by MAL id)
    if (malState && item.externalIds?.malId) {
      const kind = typeGroupOf(item.mediaType) === 'anime' ? 'anime' : 'manga';
      const onMal = malState.get(`${kind}:${item.externalIds.malId}`);
      if (onMal) {
        const wanted = (kind === 'anime' ? ANIME_STATUS : MANGA_STATUS)[item.status];
        const wantedScore = item.rating != null ? item.rating * 2 : onMal.score;
        const sameScore = item.rating == null || Math.ceil(onMal.score / 2) === item.rating;
        // MAL edited after the library's last status change: the next pull
        // brings that in — don't overwrite it with an older value
        const malIsNewer = onMal.updatedAt > (item.statusChangedAt ?? 0) && onMal.status !== wanted;
        if ((onMal.status === wanted && (sameScore || onMal.score === wantedScore)) || malIsNewer) {
          pushedMap[item.id] = changedAt || Date.now();
          result.skipped++;
          continue;
        }
      }
    }

    onProgress({
      current: i + 1,
      total: eligible.length,
      pushed: result.pushed,
      skipped: result.skipped,
      failed: result.failed,
      detail: item.title,
    });

    try {
      if (!await sendItem(item)) {
        result.failed++;
        result.failures.push(`${item.title} — no MyAnimeList match`);
        continue;
      }
      pushedMap[item.id] = changedAt || Date.now();
      result.pushed++;
      if (result.pushed % 20 === 0) savePushed();
    } catch (err) {
      if (err instanceof Error && err.message === 'TOKEN_EXPIRED') {
        result.tokenExpired = true;
        savePushed();
        return result;
      }
      result.failed++;
      result.failures.push(`${item.title} — ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  savePushed();
  return result;
}
