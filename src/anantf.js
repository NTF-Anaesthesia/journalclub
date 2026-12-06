// The anantf sign-in (id.anantf.com, shared by the anantf apps). A member signed in there who holds the Journal club tag
// gets a one-hour Firebase custom token from this site's Worker (GET /ntf/firebase-token, worker/ntf.js) for their
// existing Firebase user (found by their email), so their member row, library and history stay theirs and the rules
// see the same person as with the Google button. The page tries it once on load when nobody is signed in; the Google
// button stays as it was. After a sign-out here the silent try is skipped on this device until a sign-in button is used
// (a flag in localStorage, no token).
export const ANANTF_ID = 'https://id.anantf.com';
export const OFF_KEY = 'jc.anantf-off';
export const TOKEN_URL = '/ntf/firebase-token';

// Only on the real anantf hosts: never on localhost, the emulator or a preview address.
export const anantfHost = (hostname) => /(^|\.)anantf\.com$/.test(hostname);

// id.anantf.com signs the person in with Google and sends them back here, to the same page.
export const signInUrl = (loc) => `${ANANTF_ID}/signin?return=${encodeURIComponent(`${loc.origin}/${loc.hash || ''}`)}`;

// -> { ok: true } | { error: 'off' | 'signed-out' | 'no-tag' | 'offline' | 'not-configured' | 'firebase-unavailable' | 'error' }
// silent: the try on page load (skipped after a sign-out here); otherwise a tap on the button, which clears the flag.
// timeoutMs: the quiet try holds "Loading…" on screen, so it gives up after a few seconds (the buttons still work).
// signedIn: whether someone is signed in on this device right now (Firebase auth is shared between tabs).
export async function tryAnantf({ silent = false, available, fetchFn, signIn, store, timeoutMs = 0, signedIn = () => false }) {
  if (!available) return { error: 'off' };
  if (silent && store.get(OFF_KEY)) return { error: 'off' };
  if (!silent) store.set(OFF_KEY, null);
  const signal = timeoutMs && typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  let res;
  try { res = await fetchFn(TOKEN_URL, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal }); }
  catch (e) { return { error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'offline' }; }
  let body = null;
  try { body = await res.json(); } catch { /* not JSON: an error page */ }
  if (!body || typeof body.token !== 'string' || !body.token) return { error: typeof body?.error === 'string' ? body.error : 'error' };
  // The quiet try never replaces a person who signed in meanwhile (here or in another tab); a tap on the button does.
  if (silent && signedIn()) return { error: 'signed-in' };
  try { await signIn(body.token); } catch { return { error: 'error' }; }
  return { ok: true };
}

// A person who came in through anantf (Firebase provider 'custom') is signed out here too, on the next page load, when
// the anantf sign-in on this browser no longer stands for them: 'signed-out' when anantf clearly says signed out (or
// they were removed); 'other' when anantf now answers for someone else (a token for another Firebase user); 'no-tag'
// for an account without the Journal club tag (or the tag was taken). Offline, slow, ntf-id down or odd answers keep them signed in. Google
// sign-ins and every other provider are never touched. uid: the Firebase user signed in here now.
// -> 'signed-out' | 'other' | 'no-tag' | 'keep'
export async function followAnantf({ available, provider, uid, fetchFn, timeoutMs = 0 }) {
  if (!available || provider !== 'custom') return 'keep';
  const signal = timeoutMs && typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  let res;
  try { res = await fetchFn(TOKEN_URL, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal }); }
  catch { return 'keep'; }
  let body = null;
  try { body = await res.json(); } catch { return 'keep'; }
  if (!body) return 'keep';
  if (res.status === 401) return body.error === 'signed-out' ? 'signed-out' : 'keep';
  if (res.status === 403) return body.error === 'no-tag' ? 'no-tag' : 'keep';
  if (res.status === 200 && uid && typeof body.token === 'string') {
    const other = tokenUid(body.token);
    return other && other !== uid ? 'other' : 'keep';
  }
  return 'keep';
}

// The uid a Firebase custom token is for (its payload says so; the token is checked by Firebase, not here).
export function tokenUid(token) {
  try {
    const p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const uid = JSON.parse(atob(p + '='.repeat((4 - (p.length % 4)) % 4))).uid;
    return typeof uid === 'string' ? uid : null;
  } catch { return null; }
}

// What the signed-out page says after the follow step signed someone out (so it is never a silent sign-out).
export function followMessage(r) {
  if (r === 'signed-out') return 'You signed out of anantf.com, so Journal club signed you out too.';
  if (r === 'other') return 'The anantf.com sign-in on this browser is now a different account, so Journal club signed you out. Tap Sign in with anantf to go on as that account, or use Sign in with Google.';
  if (r === 'no-tag') return 'The anantf.com account signed in on this browser has no Journal club access now, so Journal club signed you out. If another anantf account of yours has access, open id.anantf.com, sign out there and sign in with that one; otherwise ask an admin to add the Journal club tag on the anantf People page, or use Sign in with Google.';
  return '';
}

// What the signed-out page says after a try that did not sign the person in (empty: nothing to say).
export function anantfMessage(error) {
  if (error === 'no-tag') return 'Your anantf account has no Journal club access yet. Ask an admin to add the Journal club tag on the anantf People page, or open your invite link and sign in with Google.';
  if (error === 'offline') return 'You are offline. Try again when you are back online.';
  if (!error || error === 'off' || error === 'signed-out') return '';
  if (error === 'timeout') return 'The anantf sign-in is slow right now. Try Sign in with anantf again, or use Sign in with Google.';
  return 'The anantf sign-in is not working right now. Use Sign in with Google instead.';
}
