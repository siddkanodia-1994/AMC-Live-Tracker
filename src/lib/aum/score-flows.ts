import { AMC_SCORE_SUPABASE_IDS } from "./amc-score";
import { lastDayOfReportMonth, nextReportPeriod } from "./report-period";

// The SCORE (tusk-amc-dashboard) database's own per-AMC equity net flows --
// the figures the SCORE > Flows page shows (compute_flows: AUM change minus
// each scheme's NAV-based mark-to-market, between two disclosure snapshots).
// Used by the "Incl. Est. Flow" toggle for the 8 AMCs mapped in
// AMC_SCORE_SUPABASE_IDS: the month the toggle patches (the one right after
// the current report period) is exactly the month SCORE has and this app's
// holdings file doesn't yet. Server-only (service key).

export interface ScoreGapFlows {
  /** Snapshot the flow is measured from: the report period's month-end. */
  dateFrom: string;
  /** Latest SCORE snapshot inside the following month (its month-end once loaded, else e.g. the 15th). */
  dateTo: string;
  /** true when dateTo is that month's own month-end (a closed month), false for a partial month. */
  isFullMonth: boolean;
  /** Equity net flow (₹ Cr) keyed by this app's amcs.overviewName. */
  netFlowCrByOverviewName: Map<string, number>;
}

interface FlowRow {
  amc_id: string;
  parent_category: string;
  net_flow: number | null;
}

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: ScoreGapFlows | null }>();

async function rpc<T>(name: string, body: Record<string, unknown>): Promise<T | null> {
  const url = process.env.AMC_SCORE_SUPABASE_URL;
  const key = process.env.AMC_SCORE_SUPABASE_KEY;
  if (!url || !key) return null;
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    console.error(`SCORE rpc ${name} failed:`, res.status, await res.text().catch(() => ""));
    return null;
  }
  return (await res.json()) as T;
}

/**
 * Picks the two SCORE snapshots for the toggle's gap month: `from` must be
 * the report period's own month-end (the basis this app's reported AUM sits
 * on); `to` is the latest snapshot after it, up to the next month's
 * month-end. null when either is missing (e.g. SCORE has no snapshot after
 * the report month yet). Pure, for tests.
 */
export function pickScoreWindow(
  snapshotDates: string[],
  reportPeriod: string
): { dateFrom: string; dateTo: string; isFullMonth: boolean } | null {
  const fromDate = lastDayOfReportMonth(reportPeriod);
  const toLimit = lastDayOfReportMonth(nextReportPeriod(reportPeriod));
  if (!snapshotDates.includes(fromDate)) return null;
  const after = snapshotDates.filter((d) => d > fromDate && d <= toLimit).sort();
  const dateTo = after.at(-1);
  if (!dateTo) return null;
  return { dateFrom: fromDate, dateTo, isFullMonth: dateTo === toLimit };
}

/** Sums each mapped AMC's equity net flow from compute_flows rows. Pure, for tests. */
export function equityFlowsByOverviewName(rows: FlowRow[]): Map<string, number> {
  const nameBySupabaseId = new Map(Object.entries(AMC_SCORE_SUPABASE_IDS).map(([name, id]) => [id, name]));
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.parent_category !== "equity" || r.net_flow === null || r.net_flow === undefined) continue;
    const name = nameBySupabaseId.get(r.amc_id);
    if (!name) continue;
    out.set(name, (out.get(name) ?? 0) + Number(r.net_flow));
  }
  return out;
}

/**
 * SCORE's equity net flow for the month after `reportPeriod` (partial up to
 * its latest snapshot until the month-end one lands). Fails soft to null --
 * the toggle then falls back to this app's own estimate.
 */
export async function getScoreGapFlows(reportPeriod: string): Promise<ScoreGapFlows | null> {
  const hit = cache.get(reportPeriod);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value: ScoreGapFlows | null = null;
  try {
    const snaps = await rpc<{ snapshot_date: string }[]>("get_snapshot_dates", {});
    const window = snaps ? pickScoreWindow(snaps.map((s) => s.snapshot_date), reportPeriod) : null;
    if (window) {
      const rows = await rpc<FlowRow[]>("compute_flows", { p_date_from: window.dateFrom, p_date_to: window.dateTo });
      const byName = rows ? equityFlowsByOverviewName(rows) : new Map<string, number>();
      if (byName.size > 0) value = { ...window, netFlowCrByOverviewName: byName };
    }
  } catch (err) {
    console.error("SCORE flows unavailable", err);
  }
  cache.set(reportPeriod, { at: Date.now(), value });
  return value;
}
