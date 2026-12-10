// AMFI industry monthly flows (SIP contributions, equity net flows, bulk flows = net − SIP), ₹ Cr.
// Read-only copy of the AMC Live AUM Tracker's public /api/industry-monthly-flows, stored in
// app_settings "industry_monthly_flows" by the daily cron. Shared by the server (parse) and the browser (maths).
import { mean, sd } from "./stats";

export interface FlowPoint {
  m: string; // month end, YYYY-MM-DD
  sip: number;
  net: number;
  bulk: number;
}
export interface IndustryFlows {
  points: FlowPoint[];
  syncedAt: string | null;
}
export type FlowKey = "sip" | "net" | "bulk";

const fin = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Parse the AMC tracker's payload ({ points: [{ monthEndDate, sipContributionsCr, equityNetFlowsCr, equityBulkFlowsCr }] }). */
export function parseTrackerFlows(v: unknown): FlowPoint[] | null {
  const pts = (v as { points?: unknown })?.points;
  if (!Array.isArray(pts)) return null;
  const out: FlowPoint[] = [];
  for (const p of pts) {
    const o = (p ?? {}) as Record<string, unknown>;
    const m = typeof o.monthEndDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.monthEndDate) ? o.monthEndDate : null;
    const sip = fin(o.sipContributionsCr), net = fin(o.equityNetFlowsCr);
    if (!m || sip == null || net == null) continue;
    out.push({ m, sip, net, bulk: fin(o.equityBulkFlowsCr) ?? net - sip });
  }
  out.sort((a, b) => a.m.localeCompare(b.m));
  return out;
}

/** Parse what we stored (app_settings value). */
export function parseStoredFlows(v: unknown): IndustryFlows {
  const o = (v ?? {}) as Record<string, unknown>;
  const pts = Array.isArray(o.points) ? (o.points as Record<string, unknown>[]) : [];
  const points = pts
    .map((p) => ({ m: String(p.m ?? ""), sip: fin(p.sip), net: fin(p.net), bulk: fin(p.bulk) }))
    .filter((p): p is FlowPoint => /^\d{4}-\d{2}-\d{2}$/.test(p.m) && p.sip != null && p.net != null && p.bulk != null);
  return { points, syncedAt: typeof o.syncedAt === "string" ? o.syncedAt : null };
}

/** Last-N-months average vs the same N months a year earlier; null when the earlier average isn't positive. */
export function yoySeries(vals: number[], n: number): (number | null)[] {
  return vals.map((_, i) => {
    if (i - 12 - n + 1 < 0) return null;
    const cur = mean(vals.slice(i - n + 1, i + 1));
    const prev = mean(vals.slice(i - 12 - n + 1, i - 12 + 1));
    return prev > 0 ? cur / prev - 1 : null;
  });
}

/** Trailing N-month average. */
export function avgSeries(vals: number[], n: number): (number | null)[] {
  return vals.map((_, i) => (i - n + 1 < 0 ? null : mean(vals.slice(i - n + 1, i + 1))));
}

export function bandStats(vs: number[]) {
  const m = mean(vs), s = sd(vs), cur = vs[vs.length - 1];
  return { m, s, cur, z: s ? (cur - m) / s : 0, n: vs.length };
}

/** Pearson correlation of paired values (both present). */
export function pairCorr(pairs: [number, number][]) {
  if (pairs.length < 3) return null;
  const xs = pairs.map((p) => p[0]), ys = pairs.map((p) => p[1]);
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < pairs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  const r = sxy / Math.sqrt(sxx * syy);
  return Number.isFinite(r) ? { r, r2: r * r, n: pairs.length } : null;
}

/** "2026-10-31" → "October 2026" / "Oct 26" */
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLong = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const monthShort = (m: string) => `${MON[Number(m.slice(5, 7)) - 1].slice(0, 3)} ${m.slice(2, 4)}`;
/** Indian FY of a month end (Apr 2026 → 2027) and its fiscal quarter */
export const fyOf = (m: string) => (Number(m.slice(5, 7)) >= 4 ? Number(m.slice(0, 4)) + 1 : Number(m.slice(0, 4)));
export const fqOf = (m: string) => Math.floor(((Number(m.slice(5, 7)) + 8) % 12) / 3) + 1;
