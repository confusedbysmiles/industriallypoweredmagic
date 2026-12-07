// Sign in with Google (OpenID Connect, authorization-code flow with PKCE).
//
// The ID token comes straight back from Google's token endpoint over TLS, in
// exchange for our client secret, so its signature doesn't need checking here
// (OpenID Connect Core 3.1.3.7). Its claims still do: issuer, audience,
// expiry, and the nonce we sent.

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleClaims {
  iss: string;
  aud: string;
  exp: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  hd?: string; // the Workspace domain; absent for consumer Gmail accounts
  name?: string;
  given_name?: string;
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

export async function authorizeUrl(cfg: GoogleConfig, state: string, nonce: string, verifier: string): Promise<string> {
  const u = new URL(AUTH_URL);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", state);
  u.searchParams.set("nonce", nonce);
  u.searchParams.set("code_challenge", await pkceChallenge(verifier));
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

export async function exchangeCode(cfg: GoogleConfig, code: string, verifier: string): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: ${res.status}`);
  const body = (await res.json()) as { id_token?: string };
  if (!body.id_token) throw new Error("Google returned no id_token");
  return body.id_token;
}

export function decodeIdToken(idToken: string): GoogleClaims {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("Malformed id_token");
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))) as GoogleClaims;
}

export type Verdict =
  | { ok: true; email: string; name: string }
  | { ok: false; reason: "bad-token" | "unverified" | "domain"; email?: string };

/**
 * Checks the claims and the domain rule. A sign-in counts only if the address
 * is verified, its domain is on the list, and Google says the account is
 * managed by that same Workspace domain (`hd`). The `hd` check is what keeps
 * out a personal Gmail account that merely has a listed address attached.
 */
export function checkClaims(
  c: GoogleClaims,
  clientId: string,
  nonce: string,
  allowedDomains: string[],
  now = Date.now(),
): Verdict {
  if (!ISSUERS.has(c.iss) || c.aud !== clientId || typeof c.exp !== "number" || c.exp * 1000 < now || c.nonce !== nonce) {
    return { ok: false, reason: "bad-token" };
  }
  const email = (c.email ?? "").trim().toLowerCase();
  if (!email || c.email_verified !== true) return { ok: false, reason: "unverified", email };
  const domain = email.split("@")[1] ?? "";
  const allowed = allowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(domain) || (c.hd ?? "").toLowerCase() !== domain) {
    return { ok: false, reason: "domain", email };
  }
  const name = (c.given_name || c.name || email.split("@")[0] || email).trim().slice(0, 60);
  return { ok: true, email, name };
}
