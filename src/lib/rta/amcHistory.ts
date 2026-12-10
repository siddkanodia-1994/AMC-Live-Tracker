// Ported from saketmehrotratusk/rta-live-aum-tracker @ 9361553 (lib/amcHistory.ts), verbatim.
// AMC-wise daily equity AUM, read from the AMC Live AUM Tracker's public /api/aum-history-range
// (read-only GET, no credentials) and stored in our app_settings "amc_equity_history".
//
// The tracker has each AMC's live equity AUM (holdings × prices) from 1 Jan 2026, and only an
// industry total before that (modelled from month-end exit AUM on NIFTY 500 moves).
//
// RTA equity AUM, AMC-wise ("bottom-up"):
//   from the first AMC-wise day: CAMS = sum of the AMCs CAMS services; KFintech = industry − CAMS
//   (the market-share rule: KFintech is always the remainder).
//   before that: industry total × CAMS's reported equity share for the quarter × k, where k lines the
//   reported share up with the bottom-up share (mean of bottom-up ÷ reported over the AMC-wise days),
//   so the series has no step at the join.
import { AMC_RTA } from "./amcRta";
import type { RtaKey } from "./quarterly";
import { rtaShareFor } from "./rtaShare";
import { fq, fy, mean } from "./stats";

export interface AmcSeries {
  name: string;
  slug: string;
  live: (number | null)[]; // aligned to AmcHistory.dates from amcFrom
}

export interface AmcHistory {
  dates: string[]; // every tracker day (industry total exists for all)
  industry: number[]; // industry live equity AUM, ₹ Cr
  amcFrom: number; // index in dates of the first AMC-wise day
  amcs: AmcSeries[];
  source: string;
  syncedAt: string;
}

export const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const rtaOf = (slug: string): RtaKey | null => AMC_RTA[slug]?.rta ?? null;

type TrackerRow = { date?: unknown; amcName?: unknown; liveAumCr?: unknown };
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Tracker rows ({ rows: [{ date, amcName, liveAumCr }] }) -> compact history. */
export function parseTrackerHistory(j: unknown, source: string): AmcHistory | null {
  const rows = (j as { rows?: TrackerRow[] })?.rows;
  if (!Array.isArray(rows)) return null;
  const ind = new Map<string, number>();
  const byAmc = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const d = typeof r.date === "string" ? r.date.slice(0, 10) : null;
    const n = typeof r.amcName === "string" ? r.amcName.trim() : null;
    const v = typeof r.liveAumCr === "number" && Number.isFinite(r.liveAumCr) ? r.liveAumCr : null;
    if (!d || !n || v == null) continue;
    if (n === "Industry Total") ind.set(d, v);
    else {
      if (!byAmc.has(n)) byAmc.set(n, new Map());
      byAmc.get(n)!.set(d, v);
    }
  }
  const dates = [...ind.keys()].sort();
  if (!dates.length || !byAmc.size) return null;
  const amcDays = new Set<string>();
  for (const m of byAmc.values()) for (const d of m.keys()) amcDays.add(d);
  const first = [...amcDays].sort()[0];
  const amcFrom = Math.max(0, dates.findIndex((d) => d >= first));
  const tail = dates.slice(amcFrom);
  const amcs = [...byAmc.entries()]
    .map(([name, m]) => ({ name, slug: slugOf(name), live: tail.map((d) => (m.has(d) ? r1(m.get(d)!) : null)) }))
    .sort((a, b) => (b.live[b.live.length - 1] ?? 0) - (a.live[a.live.length - 1] ?? 0));
  return { dates, industry: dates.map((d) => r1(ind.get(d)!)), amcFrom, amcs, source, syncedAt: new Date().toISOString() };
}

export function parseStoredHistory(v: unknown): AmcHistory | null {
  const o = v as Partial<AmcHistory> | null;
  if (!o || !Array.isArray(o.dates) || !Array.isArray(o.industry) || !Array.isArray(o.amcs) || typeof o.amcFrom !== "number") return null;
  if (o.dates.length !== o.industry.length) return null;
  return o as AmcHistory;
}

const qKeyOf = (d: string) => `${fy(d)}-Q${fq(d)}`;

export interface RtaAmcPoint {
  d: string;
  v: number; // RTA equity AUM, ₹ Cr
  ind: number; // industry equity AUM, ₹ Cr
  share: number; // CAMS share of industry (0-1) used that day
  bottomUp: boolean; // true = AMC-wise sum, false = industry × calibrated reported share
}

export interface RtaAmcSeries {
  rows: RtaAmcPoint[];
  k: number; // bottom-up ÷ reported CAMS equity share, mean over the AMC-wise days
  from: string; // first AMC-wise day
  unmapped: string[]; // AMCs with no RTA mapping (counted in the industry, i.e. in KFintech's remainder)
}

/** Daily equity AUM of one RTA, AMC-wise from the first AMC-wise day, spliced on before it. */
export function rtaAmcSeries(h: AmcHistory, rta: RtaKey): RtaAmcSeries {
  const tail = h.dates.slice(h.amcFrom);
  const camsIdx = h.amcs.filter((a) => rtaOf(a.slug) === "CAMS");
  const unmapped = h.amcs.filter((a) => !rtaOf(a.slug)).map((a) => a.name);
  const camsBu = tail.map((_, i) => camsIdx.reduce((s, a) => s + (a.live[i] ?? 0), 0));
  const ratios = tail.map((d, i) => camsBu[i] / h.industry[h.amcFrom + i] / rtaShareFor("CAMS", qKeyOf(d), true)).filter((x) => Number.isFinite(x) && x > 0);
  const k = ratios.length ? mean(ratios) : 1;
  const rows: RtaAmcPoint[] = h.dates.map((d, i) => {
    const ind = h.industry[i];
    const bu = i >= h.amcFrom;
    const camsShare = bu ? camsBu[i - h.amcFrom] / ind : rtaShareFor("CAMS", qKeyOf(d), true) * k;
    const share = rta === "CAMS" ? camsShare : 1 - camsShare;
    return { d, v: ind * share, ind, share: camsShare, bottomUp: bu };
  });
  return { rows, k, from: tail[0] ?? "", unmapped };
}

/** Calendar-quarter-of-fiscal-year bounds for a date: [start, end] as YYYY-MM-DD. */
export function quarterBounds(d: string, back = 0): [string, string] {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  let qs = Math.floor((m - 1) / 3) * 3 + 1 - back * 3; // first month of the calendar quarter
  let yy = y;
  while (qs < 1) {
    qs += 12;
    yy -= 1;
  }
  const qe = qs + 2;
  const last = new Date(Date.UTC(yy, qe, 0)).getUTCDate();
  const p = (n: number) => String(n).padStart(2, "0");
  return [`${yy}-${p(qs)}-01`, `${yy}-${p(qe)}-${p(last)}`];
}

/** Fiscal quarter label for a date, e.g. "Q3FY27". */
export const fqLabel = (d: string) => `Q${fq(d)}FY${String(fy(d)).slice(2)}`;
