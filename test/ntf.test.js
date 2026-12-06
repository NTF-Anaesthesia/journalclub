// The anantf sign-in: worker/ntf.js through the Worker's fetch (a stand-in for the ntf-id service binding), and the
// page's silent try and button (src/anantf.js) with a stand-in fetch and Firebase sign-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { tryAnantf, followAnantf, followMessage, tokenUid, anantfHost, signInUrl, anantfMessage, OFF_KEY } from '../src/anantf.js';

const URL_ = 'https://journalclub.anantf.com/ntf/firebase-token';
const SID = '__Secure-ntf_sid=abc123';
const assets = { fetch: async () => new Response('shell', { status: 200 }) };

function idWith(answer) {
  const calls = [];
  return { calls, firebaseToken: async (cookie, app) => { calls.push({ cookie, app }); return typeof answer === 'function' ? answer() : answer; } };
}
const ask = (env, { method = 'GET', headers = { 'Sec-Fetch-Site': 'same-origin', Cookie: SID } } = {}) =>
  worker.fetch(new Request(URL_, { method, headers }), { ASSETS: assets, ...env });

test('a Journal club member gets the token, only the token, never cached', async () => {
  const ID = idWith({ token: 'tok.en.sig', uid: 'u1', email: 'a@example.com', expiresIn: 3600, setCookie: null });
  const r = await ask({ ID });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { token: 'tok.en.sig' });
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.equal(r.headers.get('Set-Cookie'), null);
  assert.deepEqual(ID.calls, [{ cookie: SID, app: 'journalclub' }]);
});

test('a renewed session cookie from ntf-id is passed on', async () => {
  const set = '__Secure-ntf_sid=new; Domain=anantf.com; Path=/; HttpOnly; Secure; SameSite=Lax';
  const r = await ask({ ID: idWith({ token: 't', setCookie: set }) });
  assert.equal(r.headers.get('Set-Cookie'), set);
  const r2 = await ask({ ID: idWith({ error: 'no-tag', setCookie: set }) });
  assert.equal(r2.status, 403);
  assert.equal(r2.headers.get('Set-Cookie'), set);
});

test('only the anantf session cookie is passed to ntf-id', async () => {
  const ID = idWith({ token: 't' });
  await ask({ ID }, { headers: { 'Sec-Fetch-Site': 'same-origin', Cookie: 'a=1; ' + SID + '; b=2' } });
  assert.deepEqual(ID.calls, [{ cookie: SID, app: 'journalclub' }]);
});

test('no anantf cookie: signed out at once, ntf-id not called', async () => {
  const ID = idWith({ token: 't' });
  const r = await ask({ ID }, { headers: { 'Sec-Fetch-Site': 'same-origin', Cookie: 'other=1' } });
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { error: 'signed-out' });
  assert.equal(ID.calls.length, 0);
  assert.equal((await ask({ ID }, { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status, 401);
});

test('ntf-id refusals keep their reason (tag removed = no-tag); unknown answers become firebase-unavailable', async () => {
  for (const [error, status] of [['signed-out', 401], ['no-tag', 403], ['not-configured', 503], ['firebase-unavailable', 503]]) {
    const r = await ask({ ID: idWith({ error }) });
    assert.equal(r.status, status, error);
    assert.deepEqual(await r.json(), { error });
  }
  for (const error of ['<script>', 'constructor', 'toString', '__proto__']) {
    const odd = await ask({ ID: idWith({ error }) });
    assert.equal(odd.status, 503, error);
    assert.deepEqual(await odd.json(), { error: 'firebase-unavailable' });
  }
  assert.equal((await ask({ ID: idWith(null) })).status, 503);
});

test('ntf-id down or not bound: 503, never a throw', async () => {
  const r = await ask({ ID: idWith(() => { throw new Error('boom'); }) });
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'firebase-unavailable' });
  const none = await ask({});
  assert.equal(none.status, 503);
  assert.deepEqual(await none.json(), { error: 'not-configured' });
});

test('only this site may ask: cross-site and foreign Origin refused, other methods 405', async () => {
  const ID = idWith({ token: 't' });
  assert.equal((await ask({ ID }, { headers: { 'Sec-Fetch-Site': 'cross-site', Cookie: SID } })).status, 403);
  assert.equal((await ask({ ID }, { headers: { 'Sec-Fetch-Site': 'same-site', Cookie: SID } })).status, 403);
  assert.equal((await ask({ ID }, { headers: { Origin: 'https://evil.example', Cookie: SID } })).status, 403);
  assert.equal((await ask({ ID }, { headers: { Origin: 'https://journalclub.anantf.com', Cookie: SID } })).status, 200);
  assert.equal(ID.calls.length, 1);
  const post = await ask({ ID }, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET');
});

test('the rest of the site is unchanged: pages from the assets, the API still needs a member token', async () => {
  const page = await worker.fetch(new Request('https://journalclub.anantf.com/'), { ASSETS: assets });
  assert.equal(await page.text(), 'shell');
  assert.equal(page.headers.get('X-Frame-Options'), 'DENY');
  const api = await worker.fetch(new Request('https://journalclub.anantf.com/api/lookup?id=1'), { ASSETS: assets, ID: idWith({ token: 't' }) });
  assert.equal(api.status, 401);
});

// ---- the page side ----
function memStore(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => { if (v == null) m.delete(k); else m.set(k, v); } };
}
const answer = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('page: a token is swapped for a Firebase sign-in', async () => {
  const signed = [];
  const fetched = [];
  const r = await tryAnantf({ silent: true, available: true, store: memStore(),
    fetchFn: async (u, o) => { fetched.push([u, o.credentials, o.cache]); return answer(200, { token: 'tok' })(); },
    signIn: async (t) => { signed.push(t); } });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(signed, ['tok']);
  assert.deepEqual(fetched, [['/ntf/firebase-token', 'same-origin', 'no-store']]);
});

test('page: refusals are passed back and nothing signs in', async () => {
  for (const [status, body, error] of [[401, { error: 'signed-out' }, 'signed-out'], [403, { error: 'no-tag' }, 'no-tag'],
    [503, { error: 'firebase-unavailable' }, 'firebase-unavailable'], [502, '<html>bad gateway</html>', 'error'], [200, {}, 'error']]) {
    let signed = false;
    const r = await tryAnantf({ available: true, store: memStore(), fetchFn: answer(status, body), signIn: async () => { signed = true; } });
    assert.deepEqual(r, { error }, String(status));
    assert.equal(signed, false);
  }
  const off = await tryAnantf({ available: true, store: memStore(), fetchFn: async () => { throw new TypeError('offline'); }, signIn: async () => {} });
  assert.deepEqual(off, { error: 'offline' });
  const slow = await tryAnantf({ available: true, store: memStore(), timeoutMs: 20, signIn: async () => {},
    fetchFn: (u, o) => new Promise((_, rej) => { const keep = setTimeout(() => {}, 1000); o.signal.addEventListener('abort', () => { clearTimeout(keep); rej(o.signal.reason); }); }) });
  // (Node does not keep itself alive for AbortSignal.timeout's timer; the stand-in fetch holds a timer of its own)
  assert.deepEqual(slow, { error: 'timeout' });
  assert.match(anantfMessage('timeout'), /slow/);
  const bad = await tryAnantf({ available: true, store: memStore(), fetchFn: answer(200, { token: 'tok' }), signIn: async () => { throw new Error('auth/invalid-custom-token'); } });
  assert.deepEqual(bad, { error: 'error' });
});

test('page: off away from anantf hosts, and the silent try is skipped after a sign-out here until a button is used', async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; return answer(200, { token: 'tok' })(); };
  assert.deepEqual(await tryAnantf({ silent: true, available: false, store: memStore(), fetchFn, signIn: async () => {} }), { error: 'off' });
  const store = memStore({ [OFF_KEY]: '1' });
  assert.deepEqual(await tryAnantf({ silent: true, available: true, store, fetchFn, signIn: async () => {} }), { error: 'off' });
  assert.equal(calls, 0);
  assert.deepEqual(await tryAnantf({ silent: false, available: true, store, fetchFn, signIn: async () => {} }), { ok: true });
  assert.equal(store.get(OFF_KEY), null);
  assert.equal(calls, 1);
});

test('page: hosts, the sign-in address and the messages', () => {
  assert.equal(anantfHost('journalclub.anantf.com'), true);
  assert.equal(anantfHost('localhost'), false);
  assert.equal(anantfHost('journalclub.workers.dev'), false);
  assert.equal(anantfHost('anantf.com.evil.example'), false);
  assert.equal(signInUrl({ origin: 'https://journalclub.anantf.com', hash: '#/library' }),
    'https://id.anantf.com/signin?return=' + encodeURIComponent('https://journalclub.anantf.com/#/library'));
  assert.equal(signInUrl({ origin: 'https://journalclub.anantf.com', hash: '' }),
    'https://id.anantf.com/signin?return=' + encodeURIComponent('https://journalclub.anantf.com/'));
  assert.equal(anantfMessage('signed-out'), '');
  assert.equal(anantfMessage('off'), '');
  assert.match(anantfMessage('no-tag'), /Journal club tag/);
  assert.match(anantfMessage('firebase-unavailable'), /Sign in with Google/);
});

test('page: the quiet try never replaces someone who signed in meanwhile (another tab); a tap still does', async () => {
  let signed = 0;
  const quiet = await tryAnantf({ silent: true, available: true, store: memStore(), fetchFn: answer(200, { token: 'tok' }),
    signedIn: () => true, signIn: async () => { signed++; } });
  assert.deepEqual(quiet, { error: 'signed-in' });
  assert.equal(signed, 0);
  const tap = await tryAnantf({ silent: false, available: true, store: memStore(), fetchFn: answer(200, { token: 'tok' }),
    signedIn: () => true, signIn: async () => { signed++; } });
  assert.deepEqual(tap, { ok: true });
  assert.equal(signed, 1);
});

test('page: a user who came in through anantf is signed out here once anantf says signed out; nobody else ever is', async () => {
  const calls = [];
  const fetchFn = (status, body) => async (u) => { calls.push(u); return answer(status, body)(); };
  assert.equal(await followAnantf({ available: true, provider: 'custom', fetchFn: fetchFn(401, { error: 'signed-out' }) }), 'signed-out');
  // Google sign-ins, email links and anything else are left alone, and nothing is fetched for them
  for (const provider of ['google.com', 'password', 'anonymous', undefined]) {
    assert.equal(await followAnantf({ available: true, provider, fetchFn: fetchFn(401, { error: 'signed-out' }) }), 'keep');
  }
  assert.equal(calls.length, 1);
  // offline, slow, no tag, ntf-id down, odd answers: keep the user
  assert.equal(await followAnantf({ available: true, provider: 'custom', fetchFn: async () => { throw new TypeError('offline'); } }), 'keep');
  for (const [s, b] of [[503, { error: 'firebase-unavailable' }], [401, 'not json'], [200, { token: 't' }], [500, {}]]) {
    assert.equal(await followAnantf({ available: true, provider: 'custom', fetchFn: answer(s, b) }), 'keep', `${s}`);
  }
  assert.equal(await followAnantf({ available: false, provider: 'custom', fetchFn: answer(401, { error: 'signed-out' }) }), 'keep');
});

test('page: a second person signed in at anantf on this browser signs out the first person\'s anantf-made sign-in, with a note', async () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const tok = (uid) => `${b64({ alg: 'RS256' })}.${b64({ uid, aud: 'x' })}.sig`;
  assert.equal(tokenUid(tok('u-ana')), 'u-ana');
  assert.equal(tokenUid('nonsense'), null);
  const follow = (status, body) => followAnantf({ available: true, provider: 'custom', uid: 'u-ana', fetchFn: answer(status, body) });
  assert.equal(await follow(200, { token: tok('u-ana') }), 'keep', 'same person');
  assert.equal(await follow(200, { token: tok('u-ben') }), 'other', 'someone else now');
  assert.equal(await follow(403, { error: 'no-tag' }), 'no-tag', 'an account without the tag (or the tag taken)');
  assert.equal(await follow(403, { error: 'cross-site' }), 'keep');
  assert.equal(await followAnantf({ available: true, provider: 'google.com', uid: 'u-ana', fetchFn: answer(200, { token: tok('u-ben') }) }), 'keep');
  assert.match(followMessage('signed-out'), /signed out of anantf\.com/);
  assert.match(followMessage('other'), /different account/);
  assert.doesNotMatch(followMessage('other'), /without Journal club access/);
  assert.match(followMessage('no-tag'), /no Journal club access/);
  assert.match(followMessage('no-tag'), /Sign in with Google/);
  assert.doesNotMatch(followMessage('no-tag'), /Tap Sign in with anantf/);
  assert.match(followMessage('no-tag'), /on this browser/);   // the usual cause: another anantf account (review round 4)
  assert.match(followMessage('no-tag'), /another anantf account of yours/);
  assert.match(followMessage('no-tag'), /open id\.anantf\.com, sign out there/);   // a place to do it (review round 5)
  assert.equal(followMessage('keep'), '');
});
