# The workshop

`industriallypoweredmagic.com/workshop` is a hidden, sign-in-only place for Sam and Patrick's shared book checklists. Nothing on the public site links to it, and it tells search engines not to index it.

It's one Cloudflare Worker, routed only at `/workshop` on the apex domain. Everything else on the domain is still the GitHub Pages site. The folder name starts with `_` so Pages (Jekyll) leaves it out of the public site.

## Who gets in

There are two locks, and both are checked on every request:

1. **Google sign-in, from an allowed domain.** The account has to be a Google Workspace account on `industriallypoweredmagic.com` or `chronicallyiconicauthor.com` (`ALLOWED_DOMAINS`). Google's `hd` claim has to match, so a personal Gmail account with one of those addresses attached is still turned away. Anyone else is refused before a row is written.
2. **Approval.** A first sign-in creates the person as *pending*, and they see "Waiting for approval" until an admin approves them on **People** (`/workshop/admin`). Admins can also deny, revoke, and make or remove admins, and revoking takes effect on the person's next click. Nobody can change their own access.

Everyone on `ADMIN_EMAILS` (in `wrangler.jsonc`) is approved and made an admin the first time they sign in. That's how the first admin gets in.

Sessions are signed cookies that last `SESSION_DAYS` (30). The cookie only says who you are. Whether you're let in is read from D1 every time.

## Boards

A board is any HTML page, published here with:

```bash
npm run publish-board -- sar-posting ~/scoopandrunseries/Book1/editions/royalroad/posting_sheet.html \
  --title "Posting tracker" --book "Scoop and Run"
```

The page goes to KV (`BOARDS`), its listing to D1, and the home page groups boards by `--book`. Republishing under the same slug replaces the page and keeps every tick and note, because those are stored apart from the page and keyed by the page's own ids. `--remove <slug>` takes a page down (its ticks stay). `--local` publishes into `wrangler dev`'s local storage instead.

**Board pages hold book text, so they never go in this repo.** It's public. They live only in KV.

### Making a page shared

When the workshop serves a page, it adds `window.IPM` before the page's own scripts. A page opts in with three small hooks (the Scoop and Run posting tracker, built by `tools/editions/royalroad.py`, has all three):

```js
function store(k, v) { if (window.IPM) return IPM.store(k, v); /* ...localStorage as before */ }
function me() { return window.IPM ? IPM.me : /* local picker */ }
document.addEventListener('ipm-sync', repaint);   // someone else's changes arrived
```

`IPM.store` works like `localStorage` (read, write, remove) but saves to D1. `IPM.me` is the signed-in person's first name. The page checks for changes every 20 seconds and whenever its tab comes back into view. A page without the hooks still works but keeps its ticks in the browser.

**Carrying old ticks over.** Opened from disk, the tracker has an **Export ticks** button that copies what that browser holds. On the workshop board, **Import old ticks** (in the strip across the top) takes that text and adds whatever the board doesn't already have. It never overwrites a shared tick.

## One-time setup

1. **Google OAuth client.** In Google Cloud console: create or pick a project, set the OAuth consent screen to *Internal* if both domains are under one Workspace (otherwise *External*, which stays in testing mode with just the two of you as test users). Then create a credential of type *OAuth client ID → Web application*:
   - Authorized redirect URI: `https://industriallypoweredmagic.com/workshop/auth/callback`
   - Put the client ID in `GOOGLE_CLIENT_ID` in `wrangler.jsonc`, then `npx wrangler secret put GOOGLE_CLIENT_SECRET`.
2. **Admins.** Put Sam's (and Patrick's, if he should approve people too) Google Workspace addresses in `ADMIN_EMAILS`.
3. **Storage.** `npx wrangler d1 create ipm-workshop` and `npx wrangler kv namespace create BOARDS`, then paste both ids into `wrangler.jsonc` and run `npm run migrate`.
4. **Session secret.** `openssl rand -base64 32 | npx wrangler secret put SESSION_SECRET`. Rotating it signs everyone out.
5. **Deploy.** `npm run deploy`. The routes need the apex record proxied (orange cloud) on the `industriallypoweredmagic.com` zone, which it already is.
6. **First board.** Run the `publish-board` command above, sign in, and open it.

## Develop

```bash
npm install
npm test                 # vitest: domain rule, approval, gate, shared state
npm run typecheck
npm run migrate:local
npx wrangler d1 execute ipm-workshop --local --command \
  "INSERT INTO users (email,name,status,is_admin,created_at) VALUES ('you@chronicallyiconicauthor.com','You','approved',1,'2026-12-07')"
npm run publish-board -- sar-posting <file> --title "Posting tracker" --book "Scoop and Run" --local
npm run dev              # http://localhost:8787/workshop/
```

Google won't redirect back to localhost, so to sign in locally, mint a cookie with `sign()` from `src/session.ts` and the `SESSION_SECRET` in `.dev.vars`, then set it as `ipm_workshop` (path `/workshop`). `wrangler dev` rewrites requests to the route's host, so the page and its Origin header both read `http://industriallypoweredmagic.com` there. The origin check compares against the request's own origin, so it works in dev and in production alike.

## Files

```
src/index.ts       routing, the two locks, People, board pages, the state API
src/google.ts      Google OpenID Connect (PKCE + nonce) and the domain rule
src/db.ts          D1 queries behind a small Store interface
src/board.ts       serves a board with window.IPM and the top strip
src/pages.ts       sign-in, waiting, home, People
src/session.ts     signed cookies
migrations/        D1 schema
scripts/publish-board.mjs
```
