"use client";

import useSWR, { mutate as globalMutate } from "swr";

// Is this browser signed in as the dashboard's owner? The cookie is
// httpOnly, so the server answers. The save helpers ask resolveOwner() to
// pick shared (database) or private (this browser) saves.

export const OWNER_SESSION_KEY = "/api/owner/session";

let ownerNow = false;
let known = false;

/** The last known answer, asking the server first if nothing has yet. */
export async function resolveOwner(): Promise<boolean> {
  if (!known) await fetchSession(OWNER_SESSION_KEY).catch(() => undefined);
  return ownerNow;
}

async function fetchSession(url: string): Promise<{ owner: boolean }> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return { owner: false };
  const body = (await res.json()) as { owner?: boolean };
  ownerNow = body.owner === true;
  known = true;
  return { owner: ownerNow };
}

export function useOwnerSession() {
  const { data, isLoading } = useSWR(OWNER_SESSION_KEY, fetchSession, { revalidateOnFocus: true });
  return { owner: data?.owner === true, checked: !isLoading && data !== undefined };
}

/** Every AMC Analytics read that a private edit or a sign-in changes. */
export function revalidateAmcAnalyticsViews() {
  return globalMutate(
    (key) =>
      typeof key === "string" &&
      (key.startsWith("/api/amc-analytics/") || key === "/api/sip-quarterly" || key.startsWith("/api/amc-stock-correlations")),
    undefined,
    { revalidate: true }
  );
}

export async function signInAsOwner(secret: string): Promise<void> {
  const res = await fetch(OWNER_SESSION_KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret }) });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Sign-in failed");
  }
  ownerNow = true;
  known = true;
  await globalMutate(OWNER_SESSION_KEY, { owner: true }, { revalidate: false });
}

export async function signOutOwner(): Promise<void> {
  await fetch(OWNER_SESSION_KEY, { method: "DELETE" });
  ownerNow = false;
  await globalMutate(OWNER_SESSION_KEY, { owner: false }, { revalidate: false });
}

/** A shared save came back 403: the session ended. Mark signed out so later saves go private. */
export async function markSignedOut(): Promise<void> {
  ownerNow = false;
  await globalMutate(OWNER_SESSION_KEY, { owner: false }, { revalidate: false });
}
