import "server-only";
import { and, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { indexDailyLevel, isinDailyPrice } from "@/lib/db/schema";
import { addDaysToDateString, getIstDateString } from "@/lib/utils/date";
import { isMarketOpen } from "@/lib/utils/market-hours";

// RTA live quotes from this app's own DHAN feed, in place of the old site's
// Yahoo /api/live (your call, 2026-12-04). It makes no DHAN call of its own:
// it reads the rows the live-AUM computation already writes on every run.
// CAMS and KFintech are fund holdings, so isin_daily_price prices them, and
// index_daily_level holds NIFTY 50 / NIFTY 500. Checked: 27 Oct–3 Nov 2026
// closes equal Ace Equity / NSE to the paisa.
export const RTA_ISINS: Record<string, string> = {
  CAMS: "INE596I01020",
  KFINTECH: "INE138Y01010",
};

export interface Quote {
  last: number;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
  time: string | null; // ISO time of the last price
}

export interface LivePayload {
  ok: true;
  marketOpen: boolean;
  d: string; // IST date of the quotes
  fetchedAt: string;
  quotes: Record<string, Quote>; // by company key
  nifty: Quote | null;
  nifty500: Quote | null;
}

type Row = { key: string; d: string; v: number; at: Date };

/** Today's row (if any), with the close before it as prevClose. */
export function quoteFor(rows: Row[], key: string, today: string): Quote | null {
  const mine = rows.filter((r) => r.key === key).sort((a, b) => (a.d < b.d ? 1 : -1));
  const t = mine[0];
  if (!t || t.d !== today || !(t.v > 0)) return null;
  const prev = mine[1];
  return { last: t.v, open: null, high: null, low: null, prevClose: prev && prev.v > 0 ? prev.v : null, time: t.at.toISOString() };
}

export async function rtaLiveQuotes(): Promise<LivePayload> {
  const today = getIstDateString();
  // Two weeks back covers the previous close across any holiday run.
  const from = addDaysToDateString(today, -14);
  const [px, ix] = await Promise.all([
    db
      .select({ key: isinDailyPrice.isin, d: isinDailyPrice.snapshotDate, v: isinDailyPrice.priceInr, at: isinDailyPrice.computedAt })
      .from(isinDailyPrice)
      .where(and(inArray(isinDailyPrice.isin, Object.values(RTA_ISINS)), gte(isinDailyPrice.snapshotDate, from), lte(isinDailyPrice.snapshotDate, today))),
    db
      .select({ key: indexDailyLevel.indexKey, d: indexDailyLevel.snapshotDate, v: indexDailyLevel.levelValue, at: indexDailyLevel.computedAt })
      .from(indexDailyLevel)
      .where(and(inArray(indexDailyLevel.indexKey, ["NIFTY_50", "NIFTY_500"]), gte(indexDailyLevel.snapshotDate, from), lte(indexDailyLevel.snapshotDate, today))),
  ]);
  const rows: Row[] = [...px, ...ix].map((r) => ({ key: r.key, d: String(r.d), v: Number(r.v), at: r.at }));
  const quotes: Record<string, Quote> = {};
  for (const [company, isin] of Object.entries(RTA_ISINS)) {
    const q = quoteFor(rows, isin, today);
    if (q) quotes[company] = q;
  }
  return {
    ok: true,
    marketOpen: isMarketOpen(),
    d: today,
    fetchedAt: new Date().toISOString(),
    quotes,
    nifty: quoteFor(rows, "NIFTY_50", today),
    nifty500: quoteFor(rows, "NIFTY_500", today),
  };
}
