// Where the AniList / MyAnimeList connection tokens live.
//
// Each device keeps a copy in localStorage, and the signed-in account keeps
// one in Firestore (users/{uid}/settings/tokens, owner-only by the rules).
// The account copy is what makes a connection work everywhere: on iPhone, a
// home-screen app hands the sign-in off to Safari, whose storage it doesn't
// share, so the connection is finished in Safari (or on a computer) and the
// home-screen app picks it up from the account. The newest copy wins.

import { db, doc, getDoc, setDoc } from '../firebase';

export type TokenName = 'mal' | 'anilist';

const LOCAL_KEYS: Record<TokenName, string> = {
  mal: 'cc-mal-token',
  anilist: 'cc-anilist-token',
};
const savedAtKey = (name: TokenName) => `${LOCAL_KEYS[name]}-at`;

let currentUid: string | null = null;

const tokensDoc = (uid: string) => doc(db, 'users', uid, 'settings', 'tokens');

function remoteWrite(name: TokenName, value: string | null, savedAt: number) {
  if (!currentUid) return; // uploaded by syncTokens once signed in
  setDoc(tokensDoc(currentUid), { [name]: { value, savedAt } }, { merge: true })
    .catch(() => { /* next sync retries */ });
}

export function getToken(name: TokenName): string | null {
  try { return localStorage.getItem(LOCAL_KEYS[name]); } catch { return null; }
}

export function setToken(name: TokenName, value: string) {
  const at = Date.now();
  try {
    localStorage.setItem(LOCAL_KEYS[name], value);
    localStorage.setItem(savedAtKey(name), String(at));
  } catch { /* storage unavailable — the account copy still saves */ }
  remoteWrite(name, value, at);
}

export function clearToken(name: TokenName) {
  const at = Date.now();
  try {
    localStorage.removeItem(LOCAL_KEYS[name]);
    localStorage.setItem(savedAtKey(name), String(at));
  } catch { /* ignore */ }
  remoteWrite(name, null, at);
}

// Call once signed in: reconciles this device with the account, newest wins.
export async function syncTokens(uid: string): Promise<void> {
  currentUid = uid;
  let remote: Record<string, { value: string | null; savedAt: number } | undefined> = {};
  try {
    const snap = await getDoc(tokensDoc(uid));
    remote = (snap.exists() ? snap.data() : {}) as typeof remote;
  } catch {
    return; // offline — local copies keep working
  }
  for (const name of Object.keys(LOCAL_KEYS) as TokenName[]) {
    let localAt = 0;
    try { localAt = parseInt(localStorage.getItem(savedAtKey(name)) || '0', 10) || 0; } catch { /* ignore */ }
    const local = getToken(name);
    // A token saved before this sync existed has no timestamp: treat it as
    // older than anything on the account, but still upload it if the account has none
    const r = remote[name];
    if (r && r.savedAt > localAt) {
      try {
        if (r.value) localStorage.setItem(LOCAL_KEYS[name], r.value);
        else localStorage.removeItem(LOCAL_KEYS[name]);
        localStorage.setItem(savedAtKey(name), String(r.savedAt));
      } catch { /* ignore */ }
    } else if (local && (!r || localAt > r.savedAt)) {
      const at = localAt || Date.now();
      await setDoc(tokensDoc(uid), { [name]: { value: local, savedAt: at } }, { merge: true }).catch(() => undefined);
    }
  }
}
