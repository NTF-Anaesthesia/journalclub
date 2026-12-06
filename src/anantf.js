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
export async function tryAnantf({ silent = false, available, fetchFn, signIn, store, timeoutMs = 0 }) {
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
  try { await signIn(body.token); } catch { return { error: 'error' }; }
  return { ok: true };
}

// What the signed-out page says after a try that did not sign the person in (empty: nothing to say).
export function anantfMessage(error) {
  if (error === 'no-tag') return 'Your anantf account has no Journal club access yet. Ask an admin to add the Journal club tag on the anantf People page, or open your invite link and sign in with Google.';
  if (error === 'offline') return 'You are offline. Try again when you are back online.';
  if (!error || error === 'off' || error === 'signed-out') return '';
  if (error === 'timeout') return 'The anantf sign-in is slow right now. Try Sign in with anantf again, or use Sign in with Google.';
  return 'The anantf sign-in is not working right now. Use Sign in with Google instead.';
}
