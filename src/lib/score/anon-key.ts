// The AMC Score Supabase key is shipped to the browser (NEXT_PUBLIC_*), so it
// must be the public "anon" key -- the same one tusk-amc-dashboard already
// ships. A service-role key here would let any visitor write every table, so
// anything that isn't provably anon is refused rather than used.

export type AnonKeyCheck = { ok: true } | { ok: false; reason: string };

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = typeof atob === "function" ? atob(padded) : Buffer.from(padded, "base64").toString("binary");
    const payload: unknown = JSON.parse(json);
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function checkAnonKey(key: string | undefined | null): AnonKeyCheck {
  if (!key) return { ok: false, reason: "missing" };
  // Supabase's newer key formats: publishable is the anon equivalent, secret is not.
  if (key.startsWith("sb_publishable_")) return { ok: true };
  if (key.startsWith("sb_secret_")) return { ok: false, reason: "secret key, not the anon key" };
  const payload = decodeJwtPayload(key);
  if (!payload) return { ok: false, reason: "not a Supabase key" };
  if (payload.role !== "anon") return { ok: false, reason: `role "${String(payload.role)}", not "anon"` };
  return { ok: true };
}
