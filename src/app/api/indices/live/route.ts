import { NextResponse } from "next/server";
import { parseNiftyMacroLive } from "@/lib/indices/index-series";
import type { IndexLivePayload } from "@/lib/indices/summary-indices";

// AMC Analytics → INDICES: today's live index levels, from the Nifty Macro
// dashboard's public /api/live-prices (refreshed there every minute during
// market hours). This app makes no DHAN call of its own for them.
const NIFTY_MACRO_LIVE_URL = "https://nifty-macro-dashboard.vercel.app/api/live-prices";

export const dynamic = "force-dynamic";

let cache: { at: number; body: IndexLivePayload } | null = null;
const TTL = 30_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL) return respond(cache.body);
  let body: IndexLivePayload;
  try {
    const res = await fetch(NIFTY_MACRO_LIVE_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`Nifty Macro live prices: HTTP ${res.status}`);
    body = parseNiftyMacroLive(await res.json());
  } catch (err) {
    console.error(err);
    // No live levels: the page falls back to the stored closes.
    body = { marketOpen: false, asOf: null, levels: {} };
  }
  cache = { at: Date.now(), body };
  return respond(body);
}

function respond(body: IndexLivePayload) {
  return NextResponse.json(body, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=30" } });
}
