import { NextResponse } from "next/server";
import { fetchLtps } from "@/lib/dhan/client";
import { levelsFromDhanLtps } from "@/lib/indices/index-series";
import { SUMMARY_INDEX_DHAN_IDS, SUMMARY_INDEX_KEYS, type IndexLivePayload } from "@/lib/indices/summary-indices";
import { isMarketOpen, isTradingDay } from "@/lib/utils/market-hours";

// AMC Analytics → INDICES: today's live index levels, read straight from this
// app's own DHAN feed (one LTP request for all 13 indices, the same token the
// live AUM computation uses). It used to borrow them from the Nifty Macro
// dashboard, whose feed can stall for days (user's choice, 2026-12-14).
// Before 9:15 AM IST and on non-trading days it makes no DHAN call: an LTP then
// is the previous close and would show up as a fake day.

export const dynamic = "force-dynamic";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MARKET_OPEN_MINUTES = 9 * 60 + 15;
const TTL = 30_000;

let cache: { at: number; body: IndexLivePayload } | null = null;

function hasOpenedToday(now: Date): boolean {
  if (!isTradingDay(now)) return false;
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes() >= MARKET_OPEN_MINUTES;
}

export async function GET() {
  const now = new Date();
  if (cache && now.getTime() - cache.at < TTL) return respond({ ...cache.body, marketOpen: isMarketOpen(now) });

  let body: IndexLivePayload = { marketOpen: isMarketOpen(now), asOf: null, levels: {} };
  if (hasOpenedToday(now)) {
    const result = await fetchLtps(SUMMARY_INDEX_KEYS.map((key) => ({ securityId: SUMMARY_INDEX_DHAN_IDS[key], exchangeSegment: "IDX_I" as const })));
    if (result.apiError) console.error(`[indices/live] ${result.apiError}`);
    const levels = levelsFromDhanLtps(result.pricesBySecurityId);
    // No live levels: the page falls back to the stored closes.
    if (Object.keys(levels).length > 0) body = { ...body, asOf: now.toISOString(), levels };
  }
  cache = { at: now.getTime(), body };
  return respond(body);
}

function respond(body: IndexLivePayload) {
  return NextResponse.json(body, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=30" } });
}
