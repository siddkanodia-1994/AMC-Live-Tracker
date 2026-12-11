// AMC Analytics → INDICES: the 13 NSE indices on the Index Summary page.
// Codes are the Nifty Macro dashboard's own keys (its data/historical.json and
// /api/live-prices use them), so nothing here needs mapping on the way in.
// The four broad-market indices share the home page (2×2 tables); the other
// nine get one tab each (user's choice, 2026-12-11).

export const SUMMARY_INDICES = [
  { code: "NIFTY_50", name: "Nifty 50", tab: "Nifty 50", broad: true },
  { code: "NIFTY_500", name: "Nifty 500", tab: "Nifty 500", broad: true },
  { code: "NIFTY_MIDCAP_150", name: "Nifty Midcap 150", tab: "Midcap 150", broad: true },
  { code: "NIFTY_SMALLCAP_250", name: "Nifty Smallcap 250", tab: "Smallcap 250", broad: true },
  { code: "NIFTY_MICROCAP_250", name: "Nifty Microcap 250", tab: "Microcap 250", broad: false },
  { code: "NIFTY_BANK", name: "Nifty Bank", tab: "Bank Nifty", broad: false },
  { code: "NIFTY_PSU_BANK", name: "Nifty PSU Bank", tab: "PSU Bank", broad: false },
  { code: "NIFTY_CAPITAL_MARKETS", name: "Nifty Capital Markets", tab: "Capital Mkts", broad: false },
  { code: "NIFTY_REALTY", name: "Nifty Realty", tab: "Realty", broad: false },
  { code: "NIFTY_METAL", name: "Nifty Metal", tab: "Metal", broad: false },
  { code: "NIFTY_IT", name: "Nifty IT", tab: "IT", broad: false },
  { code: "NIFTY_INDIA_DEFENCE", name: "Nifty India Defence", tab: "Defence", broad: false },
  { code: "NIFTY_AUTO", name: "Nifty Auto", tab: "Auto", broad: false },
] as const;

export type SummaryIndexKey = (typeof SUMMARY_INDICES)[number]["code"];
export type SummaryIndex = (typeof SUMMARY_INDICES)[number];

export const SUMMARY_INDEX_KEYS: readonly SummaryIndexKey[] = SUMMARY_INDICES.map((i) => i.code);

/** History starts with FY 2023 (1 Apr 2022), the same span as AUM Summary (user's choice). */
export const INDEX_HISTORY_FROM = "2022-04-01";

/** One index's daily closes, oldest first: [YYYY-MM-DD, close]. */
export type IndexCloseRow = [string, number];

export interface IndexHistoryPayload {
  /** Latest date in Nifty Macro's history file. */
  lastDate: string | null;
  series: Record<SummaryIndexKey, IndexCloseRow[]>;
}

export interface IndexLivePayload {
  marketOpen: boolean;
  /** ISO time of Nifty Macro's last live refresh, or null. */
  asOf: string | null;
  /** Today's level per index; absent when Nifty Macro has nothing fresh. */
  levels: Partial<Record<SummaryIndexKey, number>>;
}
