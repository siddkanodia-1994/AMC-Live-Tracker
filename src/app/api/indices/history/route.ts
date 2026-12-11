import { NextResponse } from "next/server";
import { parseNiftyMacroHistory } from "@/lib/indices/index-series";
import type { IndexHistoryPayload } from "@/lib/indices/summary-indices";

// AMC Analytics → INDICES: daily closes for the 13 Index Summary indices,
// read from the Nifty Macro dashboard's public history file (rebuilt every
// trading day by that repo's own EOD GitHub Action). Read-only: no DHAN call
// and no database write here (user's choice, 2026-12-11). The ~2.6 MB file is
// trimmed to closes only before it reaches the browser.
const NIFTY_MACRO_HISTORY_URL = "https://raw.githubusercontent.com/siddkanodia-1994/nifty-macro-dashboard/main/data/historical.json";

export const dynamic = "force-dynamic";

// One GitHub read per ~30 min per server instance; the EOD file changes once a day.
let cache: { at: number; body: IndexHistoryPayload } | null = null;
const TTL = 30 * 60_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL) return respond(cache.body);
  try {
    const res = await fetch(NIFTY_MACRO_HISTORY_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`Nifty Macro history: HTTP ${res.status}`);
    const body = parseNiftyMacroHistory(await res.json());
    if (!body.lastDate) throw new Error("Nifty Macro history: no rows");
    cache = { at: Date.now(), body };
    return respond(body);
  } catch (err) {
    console.error(err);
    // A failed refresh keeps serving the last good copy.
    if (cache) return respond(cache.body);
    return NextResponse.json({ error: "Index history unavailable" }, { status: 502 });
  }
}

function respond(body: IndexHistoryPayload) {
  return NextResponse.json(body, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=900" } });
}
