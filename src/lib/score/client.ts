"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { checkAnonKey } from "./anon-key";

// AMC Score's Supabase project (tusk-amc-dashboard), read from the browser with
// its public anon key exactly as the old site does. Separate from the
// server-only AMC_SCORE_SUPABASE_* pair that src/lib/aum/amc-score.ts uses.
// Inlined at build time, so these must be literal process.env reads.
const SCORE_URL = process.env.NEXT_PUBLIC_AMC_SCORE_SUPABASE_URL;
const SCORE_KEY = process.env.NEXT_PUBLIC_AMC_SCORE_SUPABASE_ANON_KEY;

export type ScoreConfig = { ok: true } | { ok: false; reason: string };

export function scoreConfig(): ScoreConfig {
  if (!SCORE_URL) return { ok: false, reason: "NEXT_PUBLIC_AMC_SCORE_SUPABASE_URL is not set" };
  const key = checkAnonKey(SCORE_KEY);
  if (!key.ok) return { ok: false, reason: `NEXT_PUBLIC_AMC_SCORE_SUPABASE_ANON_KEY: ${key.reason}` };
  return { ok: true };
}

let client: SupabaseClient | null = null;

// Same name as the old site's helper so the ported pages read unchanged. One
// shared client (the old site made one per page; a singleton avoids several
// auth clients on one page). No login exists, so no session is kept: the RTA
// page's saved_by falls back to "unknown", as it does on the old site today.
export function createSupabaseBrowser(): SupabaseClient {
  if (client) return client;
  const cfg = scoreConfig();
  if (!cfg.ok) throw new Error(`AMC Score is not configured: ${cfg.reason}`);
  client = createClient(SCORE_URL!, SCORE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "amc-score-anon" },
  });
  return client;
}
