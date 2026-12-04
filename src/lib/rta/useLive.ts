"use client";
// Polls /api/rta/live (this app's DHAN prices, cached server-side for 15s) while the tab is visible.
// One shared poller for every component on the page.
import { useEffect, useSyncExternalStore } from "react";
import type { Quote } from "./server/dhan-live";

export type LiveState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ok"; marketOpen: boolean; d: string; fetchedAt: string; quotes: Record<string, Quote>; nifty: Quote | null; nifty500: Quote | null };

const POLL_MS = 30_000;
let state: LiveState = { status: "loading" };
let nextAt = 0;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let users = 0;

function emit() {
  subs.forEach((f) => f());
}

async function tick() {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    schedule();
    return;
  }
  try {
    const r = await fetch("/api/rta/live", { cache: "no-store" });
    const j = await r.json();
    state = j.ok ? { status: "ok", ...j } : { status: "error", error: j.error ?? "Live prices unavailable" };
  } catch {
    state = { status: "error", error: "Live prices unavailable" };
  }
  emit();
  schedule();
}

function schedule() {
  if (timer) clearTimeout(timer);
  nextAt = Date.now() + POLL_MS;
  timer = setTimeout(tick, POLL_MS);
}

export function useLive(): LiveState & { nextAt: number } {
  useEffect(() => {
    users++;
    if (users === 1) tick();
    return () => {
      users--;
      if (users === 0 && timer) clearTimeout(timer);
    };
  }, []);
  const s = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
    () => state,
  );
  return { ...s, nextAt };
}
