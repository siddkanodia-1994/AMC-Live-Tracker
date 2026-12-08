"use client";

import { useSyncExternalStore } from "react";
import { EMPTY_PRIVATE_EDITS, parsePrivateEdits, type PrivateEdits } from "./overlay";

// The browser-side home of a visitor's private AMC Analytics edits
// (localStorage, this browser only). Components read it with
// usePrivateEdits(); every change notifies them, in this tab and others.

const STORAGE_KEY = "amc-analytics.private-edits.v1";
const listeners = new Set<() => void>();
let cache: { raw: string | null; edits: PrivateEdits } | null = null;

function readRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getPrivateEdits(): PrivateEdits {
  if (typeof window === "undefined") return EMPTY_PRIVATE_EDITS;
  const raw = readRaw();
  if (!cache || cache.raw !== raw) cache = { raw, edits: parsePrivateEdits(raw) };
  return cache.edits;
}

function notify() {
  for (const l of listeners) l();
}

export function updatePrivateEdits(change: (e: PrivateEdits) => PrivateEdits): void {
  const next = change(getPrivateEdits());
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private window, full): keep it for this page view only.
    cache = { raw: readRaw(), edits: next };
  }
  notify();
}

export function clearPrivateEdits(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
  cache = null;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === STORAGE_KEY || ev.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** This browser's private edits; the empty set during SSR and the first paint. */
export function usePrivateEdits(): PrivateEdits {
  return useSyncExternalStore(subscribe, getPrivateEdits, () => EMPTY_PRIVATE_EDITS);
}
