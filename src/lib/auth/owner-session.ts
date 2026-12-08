import { createHmac, timingSafeEqual } from "node:crypto";

// The owner's sign-in for shared AMC Analytics values. Signing in with the
// admin secret sets a signed, httpOnly cookie; every shared write in AMC
// Analytics checks it (or the x-admin-secret header, for scripts). The
// signature is keyed on ADMIN_SECRET, so rotating that secret signs every
// browser out. Nothing is stored server-side.

export const OWNER_COOKIE = "amc_owner";
export const OWNER_SESSION_DAYS = 90;
export const OWNER_SESSION_MAX_AGE_S = OWNER_SESSION_DAYS * 24 * 60 * 60;

function adminSecret(): string | null {
  return process.env.ADMIN_SECRET || null;
}

function signature(expiresAtMs: string, secret: string): string {
  return createHmac("sha256", secret).update(`amc-owner-session:${expiresAtMs}`).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** True when `provided` is the admin secret (constant-time). */
export function isAdminSecret(provided: string | null | undefined): boolean {
  const secret = adminSecret();
  return !!secret && typeof provided === "string" && provided.length > 0 && safeEqual(provided, secret);
}

/** A cookie value good until now + 90 days: "<expiresAtMs>.<hmac>". Null if no secret is configured. */
export function createOwnerToken(now = Date.now()): string | null {
  const secret = adminSecret();
  if (!secret) return null;
  const exp = String(now + OWNER_SESSION_MAX_AGE_S * 1000);
  return `${exp}.${signature(exp, secret)}`;
}

export function verifyOwnerToken(token: string | null | undefined, now = Date.now()): boolean {
  const secret = adminSecret();
  if (!secret || !token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const exp = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(exp) || Number(exp) <= now) return false;
  return safeEqual(sig, signature(exp, secret));
}

/** One cookie's value from the request's Cookie header. */
export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The owner: a valid session cookie, or the admin secret in x-admin-secret. */
export function isOwnerRequest(request: Request): boolean {
  return verifyOwnerToken(readCookie(request, OWNER_COOKIE)) || isAdminSecret(request.headers.get("x-admin-secret"));
}
