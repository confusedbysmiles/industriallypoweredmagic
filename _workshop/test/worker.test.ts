import { afterEach, describe, expect, it, vi } from "vitest";
import type { Board, Status, Store, User } from "../src/db";
import { checkClaims, type GoogleClaims } from "../src/google";
import { handle, safeNext, type Env } from "../src/index";
import { renderBoard } from "../src/board";
import { SESSION_COOKIE, STATE_COOKIE, sign, type Session } from "../src/session";

const SECRET = "test-secret";
const ORIGIN = "https://industriallypoweredmagic.com";
const CLIENT = "client-id.apps.googleusercontent.com";
const DOMAINS = ["industriallypoweredmagic.com", "chronicallyiconicauthor.com"];
const now = () => Math.floor(Date.now() / 1000);

class MemStore implements Store {
  users = new Map<string, User>();
  boards = new Map<string, Board>();
  state = new Map<string, Record<string, string>>();
  async getUser(e: string) { return this.users.get(e) ?? null; }
  async upsertUser(email: string, name: string, admin: boolean) {
    const u = this.users.get(email) ?? { email, name, status: (admin ? "approved" : "pending") as Status, is_admin: admin ? 1 : 0,
      created_at: "2026-12-07", last_seen: null, decided_by: null, decided_at: null };
    u.name = name;
    if (admin) { u.status = "approved"; u.is_admin = 1; }
    this.users.set(email, u);
    return u;
  }
  async listUsers() { return [...this.users.values()]; }
  async setStatus(e: string, s: Status, by: string) { const u = this.users.get(e)!; u.status = s; u.decided_by = by; if (s !== "approved") u.is_admin = 0; }
  async setAdmin(e: string, a: boolean) { const u = this.users.get(e)!; if (u.status === "approved") u.is_admin = a ? 1 : 0; }
  async deleteUser(e: string) { this.users.delete(e); }
  async listBoards() { return [...this.boards.values()]; }
  async getBoard(s: string) { return this.boards.get(s) ?? null; }
  async getState(b: string) { return { ...(this.state.get(b) ?? {}) }; }
  async putState(b: string, k: string, v: string | null) {
    const s = this.state.get(b) ?? {}; if (v === null) delete s[k]; else s[k] = v; this.state.set(b, s);
  }
  async importState(b: string, entries: Record<string, string>) {
    const s = this.state.get(b) ?? {}; let n = 0;
    for (const [k, v] of Object.entries(entries)) if (!(k in s)) { s[k] = v; n++; }
    this.state.set(b, s); return n;
  }
}

const BOARD_HTML = "<!doctype html><html><head><title>T</title></head><body><script>var x=1</script></body></html>";

function setup() {
  const store = new MemStore();
  store.boards.set("sar-posting", { slug: "sar-posting", title: "Posting tracker", book: "Scoop and Run", updated_at: "2026-12-07T00:00:00Z", updated_by: "sam" });
  const kv = new Map([["board:sar-posting", BOARD_HTML]]);
  const env: Env = {
    DB: {} as D1Database,
    BOARDS: { get: async (k: string) => kv.get(k) ?? null } as unknown as KVNamespace,
    PUBLIC_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: CLIENT,
    GOOGLE_CLIENT_SECRET: "client-secret",
    ALLOWED_DOMAINS: DOMAINS.join(","),
    ADMIN_EMAILS: "sam@chronicallyiconicauthor.com",
    SESSION_DAYS: "30",
    SESSION_SECRET: SECRET,
  };
  return { store, env };
}

async function cookieFor(email: string) {
  const s: Session = { email, exp: now() + 3600 };
  return `${SESSION_COOKIE}=${await sign(SECRET, s)}`;
}

function req(path: string, init: RequestInit & { cookie?: string } = {}) {
  const h = new Headers(init.headers);
  if (init.cookie) h.set("Cookie", init.cookie);
  if (init.method && init.method !== "GET") h.set("Origin", h.get("Origin") ?? ORIGIN);
  return new Request(`${ORIGIN}${path}`, { ...init, headers: h });
}

function approve(store: MemStore, email: string, name: string, admin = false) {
  store.users.set(email, { email, name, status: "approved", is_admin: admin ? 1 : 0, created_at: "x", last_seen: null, decided_by: null, decided_at: null });
}

const claims = (o: Partial<GoogleClaims> = {}): GoogleClaims => ({
  iss: "https://accounts.google.com", aud: CLIENT, exp: now() + 300, nonce: "n1",
  email: "patrick@industriallypoweredmagic.com", email_verified: true, hd: "industriallypoweredmagic.com", given_name: "Patrick", ...o,
});

describe("checkClaims", () => {
  it("lets in a verified Workspace account on an allowed domain", () => {
    expect(checkClaims(claims(), CLIENT, "n1", DOMAINS)).toEqual({ ok: true, email: "patrick@industriallypoweredmagic.com", name: "Patrick" });
    expect(checkClaims(claims({ email: "Sam@ChronicallyIconicAuthor.com", hd: "chronicallyiconicauthor.com", given_name: "Sam" }), CLIENT, "n1", DOMAINS).ok).toBe(true);
  });
  it("turns away other domains, consumer Gmail, and mismatched hd", () => {
    expect(checkClaims(claims({ email: "x@gmail.com", hd: undefined }), CLIENT, "n1", DOMAINS)).toMatchObject({ ok: false, reason: "domain" });
    expect(checkClaims(claims({ hd: undefined }), CLIENT, "n1", DOMAINS)).toMatchObject({ ok: false, reason: "domain" });
    expect(checkClaims(claims({ hd: "evil.com" }), CLIENT, "n1", DOMAINS)).toMatchObject({ ok: false, reason: "domain" });
    expect(checkClaims(claims({ email: "a@notindustriallypoweredmagic.com", hd: "notindustriallypoweredmagic.com" }), CLIENT, "n1", DOMAINS).ok).toBe(false);
  });
  it("rejects unverified email, wrong audience, wrong nonce, expired, wrong issuer", () => {
    expect(checkClaims(claims({ email_verified: false }), CLIENT, "n1", DOMAINS)).toMatchObject({ reason: "unverified" });
    expect(checkClaims(claims({ aud: "other" }), CLIENT, "n1", DOMAINS)).toMatchObject({ reason: "bad-token" });
    expect(checkClaims(claims(), CLIENT, "n2", DOMAINS)).toMatchObject({ reason: "bad-token" });
    expect(checkClaims(claims({ exp: now() - 10 }), CLIENT, "n1", DOMAINS)).toMatchObject({ reason: "bad-token" });
    expect(checkClaims(claims({ iss: "https://evil.example" }), CLIENT, "n1", DOMAINS)).toMatchObject({ reason: "bad-token" });
  });
});

describe("safeNext", () => {
  it("keeps workshop paths and drops everything else", () => {
    expect(safeNext("/workshop/b/sar-posting")).toBe("/workshop/b/sar-posting");
    for (const bad of [null, "", "https://evil.com", "//evil.com", "/", "/workshop", "/workshopx", "/workshop/\\evil"]) {
      expect(safeNext(bad)).toBe("/workshop/");
    }
  });
});

describe("the gate", () => {
  it("only answers under /workshop", async () => {
    const { store, env } = setup();
    expect((await handle(req("/index.html"), env, store)).status).toBe(404);
    expect((await handle(req("/workshop"), env, store)).headers.get("Location")).toBe("/workshop/");
  });

  it("shows the sign-in page to strangers, never a board", async () => {
    const { store, env } = setup();
    for (const p of ["/workshop/", "/workshop/b/sar-posting", "/workshop//b/sar-posting", "/workshop/admin"]) {
      const res = await handle(req(p), env, store);
      const body = await res.text();
      expect(body).toContain("Sign in with Google");
      expect(body).not.toContain("var x=1");
      expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    }
    expect((await handle(req("/workshop/api/b/sar-posting/state"), env, store)).status).toBe(401);
  });

  it("holds pending and denied people at the door", async () => {
    const { store, env } = setup();
    await store.upsertUser("patrick@industriallypoweredmagic.com", "Patrick", false);
    const cookie = await cookieFor("patrick@industriallypoweredmagic.com");
    const res = await handle(req("/workshop/b/sar-posting", { cookie }), env, store);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("Waiting for approval");
    expect((await handle(req("/workshop/api/b/sar-posting/state", { cookie }), env, store)).status).toBe(403);
    await store.setStatus("patrick@industriallypoweredmagic.com", "denied", "sam");
    expect(await (await handle(req("/workshop/", { cookie }), env, store)).text()).toContain("Not approved");
  });

  it("rejects a forged cookie and one for a deleted user", async () => {
    const { store, env } = setup();
    const forged = `${SESSION_COOKIE}=${await sign("wrong-secret", { email: "sam@chronicallyiconicauthor.com", exp: now() + 99 })}`;
    approve(store, "sam@chronicallyiconicauthor.com", "Sam", true);
    expect(await (await handle(req("/workshop/", { cookie: forged }), env, store)).text()).toContain("Sign in with Google");
    const ghost = await cookieFor("gone@industriallypoweredmagic.com");
    expect(await (await handle(req("/workshop/", { cookie: ghost }), env, store)).text()).toContain("Sign in with Google");
  });
});

describe("approval", () => {
  it("lets an admin approve, and the approved person in", async () => {
    const { store, env } = setup();
    approve(store, "sam@chronicallyiconicauthor.com", "Sam", true);
    await store.upsertUser("patrick@industriallypoweredmagic.com", "Patrick", false);
    const sam = await cookieFor("sam@chronicallyiconicauthor.com");
    const list = await (await handle(req("/workshop/admin", { cookie: sam }), env, store)).text();
    expect(list).toContain("patrick@industriallypoweredmagic.com");
    expect(list).toContain("1 waiting");
    const form = new URLSearchParams({ email: "patrick@industriallypoweredmagic.com", action: "approve" });
    const res = await handle(req("/workshop/admin/users", { method: "POST", body: form, cookie: sam }), env, store);
    expect(res.status).toBe(302);
    expect(store.users.get("patrick@industriallypoweredmagic.com")!.status).toBe("approved");
    const patrick = await cookieFor("patrick@industriallypoweredmagic.com");
    expect(await (await handle(req("/workshop/b/sar-posting", { cookie: patrick }), env, store)).text()).toContain("var x=1");
  });

  it("keeps non-admins out of People and refuses cross-site posts", async () => {
    const { store, env } = setup();
    approve(store, "sam@chronicallyiconicauthor.com", "Sam", true);
    approve(store, "patrick@industriallypoweredmagic.com", "Patrick");
    const patrick = await cookieFor("patrick@industriallypoweredmagic.com");
    expect((await handle(req("/workshop/admin", { cookie: patrick }), env, store)).status).toBe(403);
    const sam = await cookieFor("sam@chronicallyiconicauthor.com");
    const form = new URLSearchParams({ email: "patrick@industriallypoweredmagic.com", action: "revoke" });
    const cross = await handle(req("/workshop/admin/users", { method: "POST", body: form, cookie: sam, headers: { Origin: "https://evil.com" } }), env, store);
    expect(cross.status).toBe(403);
    expect(store.users.get("patrick@industriallypoweredmagic.com")!.status).toBe("approved");
  });

  it("won't let an admin lock themself out", async () => {
    const { store, env } = setup();
    approve(store, "sam@chronicallyiconicauthor.com", "Sam", true);
    const sam = await cookieFor("sam@chronicallyiconicauthor.com");
    const form = new URLSearchParams({ email: "sam@chronicallyiconicauthor.com", action: "revoke" });
    expect((await handle(req("/workshop/admin/users", { method: "POST", body: form, cookie: sam }), env, store)).status).toBe(400);
    expect(store.users.get("sam@chronicallyiconicauthor.com")!.status).toBe("approved");
  });
});

describe("sign-in flow", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends people to Google with PKCE and a nonce", async () => {
    const { store, env } = setup();
    const res = await handle(req("/workshop/auth/google?next=/workshop/b/sar-posting"), env, store);
    const loc = new URL(res.headers.get("Location")!);
    expect(loc.origin).toBe("https://accounts.google.com");
    expect(loc.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/workshop/auth/callback`);
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    expect(loc.searchParams.get("nonce")).toBeTruthy();
    expect(res.headers.get("Set-Cookie")).toContain(STATE_COOKIE);
  });

  async function callback(env: Env, store: Store, c: Partial<GoogleClaims>) {
    const st = { state: "s1", nonce: "n1", verifier: "v1", next: "/workshop/b/sar-posting", exp: now() + 600 };
    const payload = btoa(JSON.stringify(claims(c))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ id_token: `h.${payload}.s` })));
    return handle(req("/workshop/auth/callback?code=c1&state=s1", { cookie: `${STATE_COOKIE}=${await sign(SECRET, st)}` }), env, store);
  }

  it("signs up a new allowed person as pending", async () => {
    const { store, env } = setup();
    const res = await callback(env, store, {});
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/workshop/b/sar-posting");
    expect(res.headers.get("Set-Cookie")).toContain(SESSION_COOKIE);
    expect(store.users.get("patrick@industriallypoweredmagic.com")).toMatchObject({ status: "pending", is_admin: 0 });
  });

  it("approves an ADMIN_EMAILS person straight away", async () => {
    const { store, env } = setup();
    await callback(env, store, { email: "sam@chronicallyiconicauthor.com", hd: "chronicallyiconicauthor.com", given_name: "Sam" });
    expect(store.users.get("sam@chronicallyiconicauthor.com")).toMatchObject({ status: "approved", is_admin: 1 });
  });

  it("refuses a Gmail account and records nothing", async () => {
    const { store, env } = setup();
    const res = await callback(env, store, { email: "someone@gmail.com", hd: undefined });
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("can&#39;t sign up here");
    expect(store.users.size).toBe(0);
  });

  it("refuses a callback whose state doesn't match", async () => {
    const { store, env } = setup();
    const st = { state: "s1", nonce: "n1", verifier: "v1", next: "/workshop/", exp: now() + 600 };
    const res = await handle(req("/workshop/auth/callback?code=c1&state=other", { cookie: `${STATE_COOKIE}=${await sign(SECRET, st)}` }), env, store);
    expect(res.status).toBe(400);
  });
});

describe("shared state", () => {
  it("saves, reads back, and clears a tick", async () => {
    const { store, env } = setup();
    approve(store, "patrick@industriallypoweredmagic.com", "Patrick");
    const cookie = await cookieFor("patrick@industriallypoweredmagic.com");
    const put = (value: string | null) =>
      handle(req("/workshop/api/b/sar-posting/state", { method: "PUT", cookie, body: JSON.stringify({ key: "sar-rr-1", value }) }), env, store);
    expect((await put('{"v":true,"who":"Patrick","at":"x"}')).status).toBe(200);
    const got = await (await handle(req("/workshop/api/b/sar-posting/state", { cookie }), env, store)).json();
    expect(got).toEqual({ state: { "sar-rr-1": '{"v":true,"who":"Patrick","at":"x"}' } });
    await put(null);
    expect(store.state.get("sar-posting")).toEqual({});
  });

  it("rejects bad keys, oversized values, and unknown boards", async () => {
    const { store, env } = setup();
    approve(store, "patrick@industriallypoweredmagic.com", "Patrick");
    const cookie = await cookieFor("patrick@industriallypoweredmagic.com");
    const put = (body: unknown, board = "sar-posting") =>
      handle(req(`/workshop/api/b/${board}/state`, { method: "PUT", cookie, body: JSON.stringify(body) }), env, store);
    expect((await put({ key: "", value: "1" })).status).toBe(400);
    expect((await put({ key: "k", value: 5 })).status).toBe(400);
    expect((await put({ key: "k", value: "x".repeat(20_001) })).status).toBe(400);
    expect((await put({ key: "k", value: "1" }, "nope")).status).toBe(404);
    expect((await put({ key: "k", value: "1" }, "..%2Fetc")).status).toBe(404);
  });

  it("imports old ticks without overwriting shared ones", async () => {
    const { store, env } = setup();
    approve(store, "sam@chronicallyiconicauthor.com", "Sam");
    store.state.set("sar-posting", { "sar-rr-1": "shared" });
    const cookie = await cookieFor("sam@chronicallyiconicauthor.com");
    const res = await handle(req("/workshop/api/b/sar-posting/import", {
      method: "POST", cookie, body: JSON.stringify({ entries: { "sar-rr-1": "old", "sar-rr-2": "old", bad: 7 } }),
    }), env, store);
    expect(await res.json()).toEqual({ added: 1 });
    expect(store.state.get("sar-posting")).toEqual({ "sar-rr-1": "shared", "sar-rr-2": "old" });
  });
});

describe("renderBoard", () => {
  it("puts the shim before the page's scripts and escapes the state", () => {
    const out = renderBoard(BOARD_HTML, "sar-posting", "Sam", { "sar-cnote-1": '{"v":"</script><script>alert(1)</script>"}' });
    expect(out.indexOf("window.IPM=")).toBeLessThan(out.indexOf("var x=1"));
    expect(out).not.toContain("</script><script>alert(1)");
    expect(out).toContain('id="ipm-strip"');
  });
});
