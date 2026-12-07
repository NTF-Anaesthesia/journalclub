import { test, expect, PROJECT, DOCS, BASE } from './emu.js';

// Going back (browser Back, the phone's back gesture, or the page's own ← link) lands where the list was scrolled to;
// opening a page goes to its top.
test.use({ viewport: { width: 390, height: 844 } });

const owner = { Authorization: 'Bearer owner' };
const s = (v) => ({ stringValue: v });
const at = (ms) => ({ timestampValue: new Date(ms).toISOString() });
const T0 = Date.UTC(2025, 0, 1);

async function seed(page) {
  await page.goto(`/?emulator=${PROJECT}#/library`);
  const uid = await page.evaluate(async () => { await window.__jc.signIn('scroll@example.org'); return window.__jc.auth.currentUser.uid; });
  const papers = Array.from({ length: 80 }, (_, i) => ({ update: { name: `${BASE}/papers/p${String(i).padStart(3, '0')}`, fields: {
    title: s(`Scroll trial ${String(i).padStart(3, '0')}`), doi: s(''), pmid: s(''), authors: { arrayValue: { values: [s('A Author')] } },
    journal: s('Anaesthesia'), year: { integerValue: '2020' }, addedBy: s(uid), addedAt: at(T0 + i * 1000), changedAt: at(T0 + i * 1000) } } }));
  const sessions = Array.from({ length: 30 }, (_, i) => ({ update: { name: `${BASE}/sessions/s${String(i).padStart(3, '0')}`, fields: {
    date: at(T0 + i * 7 * 86400000), paperId: s(`p${String(i).padStart(3, '0')}`), paperTitle: s(`Scroll trial ${String(i).padStart(3, '0')}`), createdBy: s(uid) } } }));
  const r = await page.request.post(`${DOCS}:commit`, { headers: owner, data: { writes: [...papers, ...sessions] } });
  expect(r.ok()).toBeTruthy();
  const m = await page.request.patch(`${DOCS}/members/${uid}`, { headers: owner, data: { fields: {
    email: s('scroll@example.org'), name: s('Res Scroll'), role: s('member'), inviteId: s('seed') } } });
  expect(m.ok()).toBeTruthy();
  await page.reload();
}

const y = (page) => page.evaluate(() => Math.round(scrollY));
// Scrolls down to about `to` and returns where the page settled (the library loads more rows as its end comes near).
async function scrollTo(page, to) {
  await page.evaluate((t) => window.scrollTo(0, t), to);
  await expect.poll(() => y(page)).toBeGreaterThan(to - 50);
  await page.waitForTimeout(300);
  return y(page);
}
const near = (page, want) => expect.poll(async () => Math.abs(await y(page) - want), { message: `scrollY near ${want}` }).toBeLessThan(3);

// Taps a link already on screen (so nothing scrolls to reach it) and checks the page it opens starts at the top.
async function openInView(page, links, opened) {
  const n = await links.evaluateAll((as) => as.findIndex((a) => { const r = a.getBoundingClientRect(); return r.top > 200 && r.bottom < innerHeight - 100; }));
  expect(n).toBeGreaterThanOrEqual(0);
  const before = await y(page);
  await links.nth(n).click();
  await expect(opened).toBeVisible();
  expect(await y(page)).toBe(0);
  return before;
}

test('back keeps the list scroll; opening a page starts at the top', async ({ page }) => {
  test.setTimeout(90000);
  await seed(page);
  const rows = page.locator('#res li a[href^="#/paper/"]');
  const paper = page.locator('.paperpage h1');

  // Library: scroll, open a paper (top of its page), browser Back (the phone's back gesture) returns to the same place.
  await expect(page.locator('#res li')).toHaveCount(50);
  await expect(page.getByText(/^80 papers/)).toBeVisible(); // the whole catalogue, not a first partial page
  await scrollTo(page, 1500);
  const libY = await openInView(page, rows, paper);
  expect(libY).toBeGreaterThan(1000);
  await page.goBack();
  await expect(rows.first()).toBeVisible();
  await near(page, libY);

  // The page's own ← Library link does the same.
  await scrollTo(page, 1100);
  const libY2 = await openInView(page, rows, paper);
  await page.locator('.paperpage .back a').click();
  await expect(rows.first()).toBeVisible();
  await near(page, libY2);

  // Forward (the tab bar to the club): a newly opened screen starts at the top.
  await page.locator('#tabs a[href="#/"]').click();
  await expect(page.locator('#past li').first()).toBeVisible();
  expect(await y(page)).toBe(0);
  await page.getByRole('button', { name: /^Show all 30 past sessions/ }).click();
  await scrollTo(page, 900);
  // Back from a session finds the list still open, at the same place.
  const sessions = page.locator('#past a.plain');
  const session = page.locator('.sessionpage');
  const clubY = await openInView(page, sessions, session);
  expect(clubY).toBeGreaterThan(500);
  await page.goBack();
  await expect(page.locator('#past li').first()).toBeVisible();
  await near(page, clubY);
  // Forward reopens the session at its top; Back again, then its ← Club link, both land on the club where it was.
  await page.goForward();
  await expect(session).toBeVisible();
  await near(page, 0);
  await page.goBack();
  await near(page, clubY);
  await openInView(page, sessions, session);
  await page.locator('.sessionpage .back a').click();
  await expect(page.locator('#past li').first()).toBeVisible();
  await near(page, clubY);
});
