// Signed cookies: "v1.<payload>.<HMAC-SHA256>". The cookie only says who you
// are; whether you're let in is read from the user's row in D1 on every
// request, so approving or revoking someone takes effect at once.

export const SESSION_COOKIE = "ipm_workshop";
export const STATE_COOKIE = "ipm_workshop_oauth";

export const COOKIE_PATH = "/workshop";

export interface Session {
  email: string; // lowercased Google account address
  exp: number; // seconds since epoch
}

const encoder = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function sign(secret: string, value: unknown): Promise<string> {
  const payload = b64url(encoder.encode(JSON.stringify(value)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(`v1.${payload}`)));
  return `v1.${payload}.${b64url(sig)}`;
}

/** The signed value, or null if the token is malformed, forged, or past its `exp`. */
export async function unsign<T extends { exp: number }>(secret: string, token: string, now = Date.now()): Promise<T | null> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !secret) return null;
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromB64url(parts[2]!),
      encoder.encode(`v1.${parts[1]}`),
    );
    if (!ok) return null;
    const value = JSON.parse(new TextDecoder().decode(fromB64url(parts[1]!))) as T;
    if (typeof value.exp !== "number" || value.exp < now / 1000) return null;
    return value;
  } catch {
    return null;
  }
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export function setCookie(name: string, value: string, maxAge: number, path = COOKIE_PATH): string {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearCookie(name: string, path = COOKIE_PATH): string {
  return setCookie(name, "", 0, path);
}

export function randomId(bytes = 16): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
