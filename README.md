# journalclub

Journal club and paper library for the department, at journalclub.anantf.com. Members only, by invitation.

- `public/`: static shell. `src/app.js` is bundled to `public/app.js` (`npm run build`).
- Look: the NTF kit (`design.anantf.com/v1/`: `tokens.css`, then `app.css` for the screens' `app-*` classes) over the
  app core's theme (app-ui at one pinned version: `src/kit.js`, `public/style.css`, `public/sw.js`, kept in step by
  `test/kit.test.js`). The core theme sits in the cascade layer `kit`, so the NTF kit and `style.css` win; `kitoff` takes
  bare elements back to the browser's own. Light only. `SHOTS=1` runs `e2e/shots.spec.js`, a side-by-side look check
  against another build on port 5001.
- `worker/index.js`: Cloudflare Worker serving `public/` (`wrangler.jsonc`), `/ntf/firebase-token` (the anantf
  sign-in, below) and the members-only API:
  `GET /api/lookup?id=<DOI or PMID>` (Crossref, PubMed, Unpaywall; `worker/lookup.js`) and `/api/file/<paper>`
  (PDFs in the private R2 bucket `journalclub-files`), and `/api/slides/<session>` (`worker/slides.js`). The Worker has no service account: it reads the caller's own
  member row from the Firestore REST API with the caller's ID token, so the rules decide.
- PDFs: the person who added a paper (or an admin) can upload its PDF; there is no licence check. `#/import` takes many
  PDFs or a folder at once: it reads each DOI from the first pages (`src/doi.js`), fills in the details by lookup, names
  PDFs without a DOI from the file name, and skips papers already in the library.
- Library (`src/library.js`): papers, one note per member (Only me by default, or Members; a private note is readable only by its writer, admins included), private reading lists (anything shared is a tag). The catalogue (paper metadata) is
  kept in Firestore's persistent cache: a repeat open reads only papers whose `changedAt` is newer than the newest seen,
  plus one count (a mismatch, from a paper removed elsewhere, reads it all again). The list shows 50 at a time.
  `src/search.js` builds a MiniSearch index on the phone over titles, authors, journal, tags, why and abstracts.
- Search syntax (`src/query.js`): free words (AND, prefix), `"exact phrase"`, `a OR b`, `-word`, and operators that can be
  negated: `tag:` / `#tag`, `author:`, `journal:`, `year:2020` / `2018-2024` / `>2020`, `is:starred|presented|mine`,
  `has:pdf|abstract|doi|slides|tags`, `in:title|abstract|pdf|notes`. Operators filter the cached catalogue; free words go
  to MiniSearch and to the Worker (`ftsQuery` turns phrases, OR and -words into FTS5). The box suggests tags, authors,
  journals and operator values as you type; saved searches (`users/<uid>.searches`, private, 20 at most) show as chips,
  recent ones (this device) in the empty box. Rows with a presented session that has slides get a Slides pill.
- PDF and notes search (`worker/search.js`): PDF text is extracted in the browser with PDF.js at upload (`src/pdf.js`) and
  sent to `PUT /api/index/<paper>`; the Worker keeps one FTS5 row per page in the D1 database `journalclub-search`
  (binding `SEARCH`; the table is created on first use), plus page 0 for the paper's notes (`POST /api/index/<paper>/notes`
  after a note is saved; the Worker reads the shared notes from Firestore itself, so private notes are never indexed). `GET /api/search?q=` returns paper ids, the
  best page and a snippet, so a hit opens the PDF at its page. Removing the PDF or the paper removes its rows.
  Older uploads kept their text in Firestore `texts/<paper>` (no longer written or read by the app); PDF text is rebuilt
  with Reindex PDFs in select mode. `#/reindex` (`POST /api/backfill`, safe to repeat) re-indexes members' shared notes only.
  Long jobs (Rebuild, Fill, Refresh, Reindex PDFs) keep their place on the device (`src/jobstate.js`) and offer Resume.
- Slides (`src/decks.js`): the Library has two sides, Journals (`#/library`) and Slides (`#/library/slides`). Slides lists teaching decks (`decks/<id>`, any member adds one at `#/deck/new`; the maker or an admin edits it) and past session slides. Files go through `/api/decks/<id>` (same Worker code as `/api/slides/<session>`, R2 `decks/<id>/`). After an upload the browser reads the PDF copy back and stores its text with `PUT /api/(decks|slides)/<id>/text`, kept in D1 as `deck_<id>` / `sess_<session>` beside the papers' pages; admins index older session slides from the Slides side. One search box: the Journals side shows matching slides above the papers, and a slide text hit opens the reader at that slide (`#/view/<key>/<slide>`).
- The club home (`#/`, also `#/home`) is the default page; tabs: Club, Calendar, Library (`#/library`), Saved, Settings (`#/settings`, also `#/me`: account, Admin, preferences, offline papers). Calendar (`src/calendar.js`, `#/calendar/<yyyy-mm>`): the month's sessions on a grid and as a list; an empty day from today on opens `#/plan?date=<yyyy-mm-dd>`. A tap anywhere on a list card (paper, session) opens its page. Journal club (`src/club.js`): the club home shows the next session (Today / In N days, your role, your take-home point, Add slides or Edit session), Upcoming, and the latest five Past sessions (Show all for the rest); a session page puts Join on Teams and your point under its details. Any member plans a
  session from the Plan a session sheet (`#/plan`, or `#/plan/<paper>` from a paper page): date, paper (search as you type),
  presenter, coordinator, optional Teams link. A session (`sessions/<id>`) is edited by its creator, presenter, member coordinator and
  admins; the creator and admins delete it. Each paper keeps a `presented: [{sid, date}]` summary, written in the session's batch, which
  gives the library list its Presented badge. The paper page lists its sessions and their take-home points. Voting and the rota are gone
  (old vote and rota data stay in Firestore, unreadable by the rules). Admins set the club's usual weekday in Admin.
- `firestore.rules`: members read only their own row, admins manage members and invites; joining needs an unused, unexpired invite.
- Tests: `npm run test:unit` (lookups on saved fixtures in `test/fixtures/`, DOI finder, Worker API, D1 search and backfill), `npm run test:rules` (Firestore emulator, needs Java) and `npm run test:e2e` (Playwright at 390 px).

## The anantf sign-in

Members signed in at the shared anantf sign-in (id.anantf.com, repo `NTF-Anaesthesia/ntf-id`) who hold its Journal club
tag open the club without a second sign-in. The page asks this Worker for `GET /ntf/firebase-token` (`worker/ntf.js`):
same-origin only, it passes only the `__Secure-ntf_sid` cookie to `ntf-id` over the service binding `ID`
(`wrangler.jsonc`), and answers `{ token }` (a one-hour Firebase custom token) or `{ error }` (`signed-out` 401,
`no-tag` 403, others 503), never cached. The page swaps the token with `signInWithCustomToken` (`src/anantf.js`): the
Firebase user is the person's existing one, found by their email, so their `members/<uid>` row, library, notes and
history stay theirs, and the rules (unchanged) see the same uid and email.

- On load, with nobody signed in, the page tries this once, quietly (giving up after 6 s). After a sign-out here the quiet try is skipped on
  that device until a sign-in button is used (`localStorage` flag `jc.anantf-off`, no token).
- The signed-out page shows "Sign in with anantf" first and "Sign in with Google" beside it. Invite links (`#/join/…`)
  and the Google button work as before.
- Who is a member stays the `members/<uid>` row. ntf-id's admins give or take the Journal club tag on its People page;
  with ntf-id's row sync on for `journalclub`, that writes or deletes the row (service account in ntf-id, not here), so a
  removed tag cuts access at once: the rules and this Worker's API read the row on every call.
- Only on the real host (`*.anantf.com`): never on localhost or with the emulator, so the e2e tests use the old path.
  `test/ntf.test.js` covers the Worker route and the page logic; `rules-test/rules.test.js` the custom sign-in.

## First admin

The first admin row is written once, out of band, in the Firebase console or with an admin credential:
`members/<uid>` = `{ email, name, role: "admin", inviteId: "seed" }`. After that, admins invite everyone else from `#/admin`.

## Config

`src/config.js` holds the public Firebase web config (the web client key is added after the project exists). Access is enforced by the rules, not by hiding the config.

## D1

Create the database once with `npx wrangler d1 create journalclub-search` and put its `database_id` in `wrangler.jsonc`.
Without the binding the search routes answer 503, uploads still work (their text is not indexed) and metadata search works.
Unit and e2e tests use a local D1 through wrangler (`test/d1.js`), with no Cloudflare account.

## R2

The Worker binds the bucket `journalclub-files` as `FILES`; create it once with `npx wrangler r2 bucket create journalclub-files`
(R2 must be enabled on the Cloudflare account). Without the binding the file routes answer 503 and the rest works.
`CONTACT_EMAIL` is the address Unpaywall asks API callers to send.

## Slides

A session's creator, presenter, coordinator or an admin uploads a PDF or PowerPoint (up to 50 MB), or pastes a share link
(Google Slides, Drive, OneDrive/SharePoint, Dropbox or a direct link): the Worker pulls the file itself and refuses a link it
cannot download. R2 keeps `slides/<session>/original` (PowerPoint) and `slides/<session>/pdf`; the session doc keeps
`slidesFile: {name, size, kind, pdf}`. PowerPoint is turned into a PDF by CloudConvert (Worker secret `CLOUDCONVERT_KEY`,
`npx wrangler secret put CLOUDCONVERT_KEY`); Google Slides links use Google's own PDF export. Without the key, PowerPoint
is still saved and the page says there is no PDF copy.
