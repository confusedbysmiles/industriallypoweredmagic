// industriallypoweredmagic.com/workshop: a hidden, approval-gated place for
// Sam and Patrick's shared book checklists. The rest of the domain is the
// public GitHub Pages site; this worker is routed only at /workshop.
//
// Two locks: Google says the account is a Workspace account on an allowed
// domain, and an admin has approved that person. Both are checked on every
// request (the second against D1), so revoking someone is immediate.

import { renderBoard } from "./board";
import { D1Store, type Store, type User } from "./db";
import { authorizeUrl, checkClaims, decodeIdToken, exchangeCode, type GoogleConfig } from "./google";
import { BASE, adminPage, homePage, messagePage, pendingPage, signInPage } from "./pages";
import { SESSION_COOKIE, STATE_COOKIE, clearCookie, randomId, readCookie, setCookie, sign, unsign, type Session } from "./session";

export interface Env {
  DB: D1Database;
  BOARDS: KVNamespace;
  PUBLIC_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ALLOWED_DOMAINS: string;
  ADMIN_EMAILS: string;
  SESSION_DAYS: string;
  SESSION_SECRET: string;
}

interface OAuthState {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  exp: number;
}

export const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MAX_KEY = 200;
const MAX_VALUE = 20_000;
const MAX_IMPORT = 5_000;

const list = (s: string) => s.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** Only same-site paths under the workshop; anything else goes home. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith(`${BASE}/`) || next.startsWith("//") || next.includes("\\")) return `${BASE}/`;
  return next;
}

function headers(extra: Record<string, string> = {}): Headers {
  return new Headers({
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    ...extra,
  });
}

const html = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: headers({ "Content-Type": "text/html; charset=utf-8", ...extra }) });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: headers({ "Content-Type": "application/json" }) });

function redirect(location: string, cookies: string[] = []): Response {
  const h = headers({ Location: location });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
}

function googleConfig(env: Env): GoogleConfig {
  return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: `${env.PUBLIC_ORIGIN}${BASE}/auth/callback` };
}

async function currentUser(request: Request, env: Env, store: Store): Promise<User | null> {
  const token = readCookie(request, SESSION_COOKIE);
  const session = token ? await unsign<Session>(env.SESSION_SECRET, token) : null;
  return session ? store.getUser(session.email) : null;
}

export async function handle(request: Request, env: Env, store: Store): Promise<Response> {
  const url = new URL(request.url);
  // Collapse doubled slashes so no spelling of a path slips past the routes below.
  const path = url.pathname.replace(/\/{2,}/g, "/");
  const method = request.method;

  if (!(path === BASE || path.startsWith(`${BASE}/`))) return new Response("Not found", { status: 404 });
  if (path === BASE) return redirect(`${BASE}/`);

  // Writes must come from our own pages. SameSite=Lax already keeps the
  // cookie off cross-site POSTs; this is the belt to that pair of braces.
  if (method !== "GET" && method !== "HEAD" && request.headers.get("Origin") !== url.origin) {
    return json({ error: "bad origin" }, 403);
  }

  // ---- Sign-in ---------------------------------------------------------
  if (path === `${BASE}/auth/google` && method === "GET") {
    const st: OAuthState = {
      state: randomId(),
      nonce: randomId(),
      verifier: randomId(32),
      next: safeNext(url.searchParams.get("next")),
      exp: Math.floor(Date.now() / 1000) + 600,
    };
    return redirect(await authorizeUrl(googleConfig(env), st.state, st.nonce, st.verifier), [
      setCookie(STATE_COOKIE, await sign(env.SESSION_SECRET, st), 600, `${BASE}/auth`),
    ]);
  }

  if (path === `${BASE}/auth/callback` && method === "GET") {
    const raw = readCookie(request, STATE_COOKIE);
    const st = raw ? await unsign<OAuthState>(env.SESSION_SECRET, raw) : null;
    const clearState = clearCookie(STATE_COOKIE, `${BASE}/auth`);
    const code = url.searchParams.get("code");
    if (!st || !code || url.searchParams.get("state") !== st.state) {
      return html(signInPage(`${BASE}/`, "That sign-in didn't go through. Try again."), 400, { "Set-Cookie": clearState });
    }
    let claims;
    try {
      claims = decodeIdToken(await exchangeCode(googleConfig(env), code, st.verifier));
    } catch {
      return html(signInPage(st.next, "Google didn't confirm the sign-in. Try again."), 502, { "Set-Cookie": clearState });
    }
    const verdict = checkClaims(claims, env.GOOGLE_CLIENT_ID, st.nonce, list(env.ALLOWED_DOMAINS));
    if (!verdict.ok) {
      const msg =
        verdict.reason === "domain"
          ? `${verdict.email ?? "That account"} can't sign up here. Use your Industrially Powered Magic or Chronically Iconic Author Google account.`
          : "Google didn't confirm the sign-in. Try again.";
      return html(signInPage(`${BASE}/`, msg), 403, { "Set-Cookie": clearState });
    }
    await store.upsertUser(verdict.email, verdict.name, list(env.ADMIN_EMAILS).includes(verdict.email));
    const days = Number(env.SESSION_DAYS) || 30;
    const session: Session = { email: verdict.email, exp: Math.floor(Date.now() / 1000) + days * 86400 };
    return redirect(st.next, [clearState, setCookie(SESSION_COOKIE, await sign(env.SESSION_SECRET, session), days * 86400)]);
  }

  if (path === `${BASE}/auth/signout` && method === "POST") {
    return redirect(`${BASE}/`, [clearCookie(SESSION_COOKIE)]);
  }

  // ---- Everything below needs an approved user -------------------------
  const user = await currentUser(request, env, store);
  const isApi = path.startsWith(`${BASE}/api/`);
  if (!user) {
    if (isApi) return json({ error: "signed out" }, 401);
    return html(signInPage(method === "GET" ? path + url.search : `${BASE}/`));
  }
  if (user.status !== "approved") {
    if (isApi) return json({ error: "not approved" }, 403);
    return html(pendingPage(user), 403);
  }

  if (path === `${BASE}/` && method === "GET") {
    return html(homePage(user, await store.listBoards()));
  }

  // ---- People (admins only) --------------------------------------------
  if (path === `${BASE}/admin` || path.startsWith(`${BASE}/admin/`)) {
    if (!user.is_admin) return html(messagePage("Admins only", "Ask Sam or Patrick.", user), 403);
    if (path === `${BASE}/admin` && method === "GET") return html(adminPage(user, await store.listUsers()));
    if (path === `${BASE}/admin/users` && method === "POST") {
      const form = await request.formData();
      const email = String(form.get("email") ?? "").toLowerCase();
      const action = String(form.get("action") ?? "");
      if (!email || email === user.email || !(await store.getUser(email))) {
        return html(messagePage("Can't do that", "You can't change your own access here.", user), 400);
      }
      if (action === "approve") await store.setStatus(email, "approved", user.email);
      else if (action === "deny" || action === "revoke") await store.setStatus(email, "denied", user.email);
      else if (action === "admin") await store.setAdmin(email, true);
      else if (action === "unadmin") await store.setAdmin(email, false);
      else if (action === "delete") await store.deleteUser(email);
      else return html(messagePage("Can't do that", "Unknown action.", user), 400);
      return redirect(`${BASE}/admin`);
    }
  }

  // ---- Boards ------------------------------------------------------------
  const page = path.match(/^\/workshop\/b\/([^/]+)\/?$/);
  if (page && method === "GET") {
    const slug = decodeURIComponent(page[1]!);
    const board = SLUG.test(slug) ? await store.getBoard(slug) : null;
    const body = board ? await env.BOARDS.get(`board:${slug}`) : null;
    if (!board || body === null) return html(messagePage("No such board", "That board isn't here.", user), 404);
    // The page is ours and needs its own inline scripts, so no CSP; the
    // headers still keep it out of frames and search engines.
    return html(renderBoard(body, slug, user.name, await store.getState(slug)));
  }

  const api = path.match(/^\/workshop\/api\/b\/([^/]+)\/(state|import)$/);
  if (api) {
    const slug = decodeURIComponent(api[1]!);
    if (!SLUG.test(slug) || !(await store.getBoard(slug))) return json({ error: "no such board" }, 404);
    if (api[2] === "state" && method === "GET") return json({ state: await store.getState(slug) });
    if (api[2] === "state" && method === "PUT") {
      const body = (await request.json().catch(() => null)) as { key?: unknown; value?: unknown } | null;
      const key = body?.key;
      const value = body?.value;
      if (typeof key !== "string" || !key || key.length > MAX_KEY) return json({ error: "bad key" }, 400);
      if (value !== null && (typeof value !== "string" || value.length > MAX_VALUE)) return json({ error: "bad value" }, 400);
      await store.putState(slug, key, value, user.name);
      return json({ ok: true });
    }
    if (api[2] === "import" && method === "POST") {
      const body = (await request.json().catch(() => null)) as { entries?: unknown } | null;
      const raw = body?.entries;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json({ error: "bad entries" }, 400);
      const entries: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof v === "string" && k && k.length <= MAX_KEY && v.length <= MAX_VALUE) entries[k] = v;
      }
      if (Object.keys(entries).length > MAX_IMPORT) return json({ error: "too many entries" }, 400);
      return json({ added: await store.importState(slug, entries, user.name) });
    }
    return json({ error: "method not allowed" }, 405);
  }

  return html(messagePage("Not found", "There's nothing at that address.", user), 404);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, new D1Store(env.DB));
  },
} satisfies ExportedHandler<Env>;
